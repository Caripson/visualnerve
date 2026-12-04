import { readFile } from 'node:fs/promises';
import { isDeepStrictEqual } from 'node:util';

const surfaces = ['editor', 'player'];
const comparisonWindow = 5;
const minimumRegressions = 3;
const metrics = [
  { name: 'readyMs', read: (sample) => sample.readyMs },
  { name: 'playP95Ms', read: (sample) => sample.controlMs?.play?.p95Ms },
  { name: 'pauseP95Ms', read: (sample) => sample.controlMs?.pause?.p95Ms },
  { name: 'resetP95Ms', read: (sample) => sample.controlMs?.reset?.p95Ms },
  { name: 'frameTimeP95Ms', read: (sample) => sample.playback?.frameTimeP95Ms },
  {
    name: 'observedScoreUpdatesPerSecond',
    read: (sample) => sample.playback?.observedScoreUpdatesPerSecond,
    higherIsBetter: true,
    optional: true,
  },
  {
    name: 'scoreFramesPerSecond',
    read: (sample) => sample.playback?.scoreFramesPerSecond,
    higherIsBetter: true,
    optional: true,
  },
  {
    name: 'callbackHz',
    read: (sample) => sample.playback?.callbackHz,
    higherIsBetter: true,
    optional: true,
  },
];

function requireCondition(condition, message) {
  if (!condition) throw new Error(message);
}

async function loadReport(filename) {
  const report = JSON.parse(await readFile(filename, 'utf8'));
  const { environment } = report ?? {};
  requireCondition(
    report?.formatVersion === 1 && environment && Array.isArray(report.results),
    `${filename}: expected a format version 1 Studio browser report.`,
  );
  const { profiles, attempts, viewport, browserFlags } = environment;
  for (const field of ['cpu', 'browser', 'os', 'arch', 'editorMode', 'playerMode']) {
    requireCondition(
      typeof environment[field] === 'string' && environment[field].length > 0,
      `${filename}: missing environment.${field}.`,
    );
  }
  for (const field of [
    'logicalCpus',
    'memoryBytes',
    'cpuThrottle',
    'playbackMs',
    'cycles',
    'seed',
  ]) {
    requireCondition(
      Number.isFinite(environment[field]),
      `${filename}: missing environment.${field}.`,
    );
  }
  requireCondition(
    Number.isInteger(viewport?.width) &&
      Number.isInteger(viewport?.height) &&
      typeof environment.headless === 'boolean' &&
      Array.isArray(browserFlags) &&
      browserFlags.every((flag) => typeof flag === 'string'),
    `${filename}: viewport, headless mode and configured browser flags are required.`,
  );
  requireCondition(
    Array.isArray(profiles) &&
      profiles.length > 0 &&
      profiles.every((profile) => typeof profile === 'string' && profile.length > 0) &&
      new Set(profiles).size === profiles.length,
    `${filename}: expected distinct load profiles.`,
  );
  requireCondition(
    Number.isSafeInteger(attempts) && attempts >= comparisonWindow,
    `${filename}: at least ${comparisonWindow} attempts per profile and surface are required.`,
  );
  requireCondition(
    Array.isArray(report.fixtures) && report.fixtures.length === profiles.length,
    `${filename}: expected one source fixture per load profile.`,
  );
  const fixtures = new Map(
    report.fixtures.map(({ profile, sourceSha256, nodes, edges, sprites }) => {
      requireCondition(
        /^[\da-f]{64}$/.test(sourceSha256) &&
          [nodes, edges, sprites].every((count) => Number.isSafeInteger(count) && count >= 0),
        `${filename}: ${profile} has incomplete fixture identity or counts.`,
      );
      return [profile, { sourceSha256, nodes, edges, sprites }];
    }),
  );
  const groups = new Map();
  for (const profile of profiles) {
    requireCondition(fixtures.has(profile), `${filename}: missing fixture for ${profile}.`);
    for (const surface of surfaces) groups.set(groupKey(profile, surface), new Map());
  }
  for (const sample of report.results) {
    const { attempt, profile, surface } = sample;
    const group = groups.get(groupKey(profile, surface));
    requireCondition(
      group && Number.isSafeInteger(attempt) && attempt >= 1 && attempt <= attempts,
      `${filename}: unexpected ${profile} / ${surface} attempt ${attempt}.`,
    );
    requireCondition(
      !group.has(attempt),
      `${filename}: duplicate ${profile} / ${surface} attempt ${attempt}.`,
    );
    group.set(attempt, sample);
  }
  for (const [label, group] of groups) {
    requireCondition(
      group.size === attempts,
      `${filename}: ${label} has ${group.size} of ${attempts} completed attempts. Failed or missing attempts make this comparison incomplete.`,
    );
  }
  return { report, groups, fixtures };
}

function groupKey(profile, surface) {
  return `${profile} / ${surface}`;
}

function compareMetric(baseline, candidate, metric, label, attempts) {
  const pairs = Array.from({ length: attempts }, (_, index) => {
    const attempt = index + 1;
    return {
      attempt,
      baseline: metric.read(baseline.get(attempt)),
      candidate: metric.read(candidate.get(attempt)),
    };
  });
  if (
    metric.optional &&
    pairs.every((pair) => pair.baseline === undefined && pair.candidate === undefined)
  )
    return { metric: metric.name, status: 'unavailable' };
  const samples = pairs.map(({ attempt, baseline, candidate }) => {
    requireCondition(
      Number.isFinite(baseline) && baseline >= 0 && Number.isFinite(candidate) && candidate >= 0,
      `${label}: missing or invalid ${metric.name} at attempt ${attempt}.`,
    );
    return {
      attempt,
      baseline,
      candidate,
      changePercent:
        baseline === 0 ? (candidate === 0 ? 0 : null) : ((candidate - baseline) * 100) / baseline,
      exceedsThreshold: metric.higherIsBetter
        ? candidate < baseline * 0.8
        : candidate > baseline * 1.2,
    };
  });
  const regressions = samples.filter(({ exceedsThreshold }) => exceedsThreshold).length;
  // Compare attempt numbers in order. With more than five attempts, inspect every
  // consecutive five-attempt window so failures cannot be selected out of sequence.
  const flaggedWindows = [];
  for (let index = 0; index + comparisonWindow <= samples.length; index++) {
    const window = samples.slice(index, index + comparisonWindow);
    if (window.filter(({ exceedsThreshold }) => exceedsThreshold).length >= minimumRegressions)
      flaggedWindows.push([window[0].attempt, window.at(-1).attempt]);
  }
  return {
    metric: metric.name,
    better: metric.higherIsBetter ? 'higher' : 'lower',
    status: flaggedWindows.length ? 'regression' : 'clear',
    attempts: samples.length,
    regressions,
    flaggedWindows,
    samples,
  };
}

async function main() {
  const [baselinePath, candidatePath, ...extra] = process.argv.slice(2);
  requireCondition(
    baselinePath && candidatePath && extra.length === 0,
    'Usage: node perf/compare-browser.mjs BASELINE.json CANDIDATE.json',
  );
  const [baseline, candidate] = await Promise.all([
    loadReport(baselinePath),
    loadReport(candidatePath),
  ]);
  const { environment } = baseline.report;
  const otherEnvironment = candidate.report.environment;
  for (const key of new Set([...Object.keys(environment), ...Object.keys(otherEnvironment)])) {
    requireCondition(
      isDeepStrictEqual(environment[key], otherEnvironment[key]),
      `Reports are not comparable: environment.${key} differs (${JSON.stringify(environment[key])} vs ${JSON.stringify(otherEnvironment[key])}).`,
    );
  }
  for (const [profile, fixture] of baseline.fixtures) {
    requireCondition(
      isDeepStrictEqual(fixture, candidate.fixtures.get(profile)),
      `Reports are not comparable: source fixture or object counts differ for ${profile}.`,
    );
  }
  const groups = Array.from(baseline.groups, ([label, group]) => ({
    group: label,
    results: metrics.map((metric) =>
      compareMetric(group, candidate.groups.get(label), metric, label, environment.attempts),
    ),
  }));
  const hasRegression = groups.some(({ results }) =>
    results.some(({ status }) => status === 'regression'),
  );
  const source = ({ revision, capturedAt, trackedEditsAtStart, fixtures }) => ({
    revision,
    capturedAt,
    trackedEditsAtStart,
    fixtures,
  });
  process.stdout.write(
    `${JSON.stringify(
      {
        baseline: source(baseline.report),
        candidate: source(candidate.report),
        environment,
        hasRegression,
        groups,
      },
      null,
      2,
    )}\n`,
  );
  process.exitCode = hasRegression ? 1 : 0;
}

main().catch((error) => {
  process.stderr.write(`${error.message}\n`);
  process.exitCode = 2;
});
