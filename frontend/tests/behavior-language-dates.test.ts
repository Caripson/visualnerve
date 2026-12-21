import { expect, it } from 'vitest';
import { compileBehavior, compileStudioBehavior, runBehavior } from '../src/behaviors/language';
import { studioSystemDateReader } from '../src/behaviors/date-values';
import { LINGO_LIST_DEPTH } from '../src/behaviors/studio-values';
import { createMessageConsole } from '../src/studio/message-console';

const frame = {
  kind: 'frameEntered',
  sceneId: 'trip',
  frame: 2,
  tick: 3000,
  arrivalOrdinal: 1,
} as const;

function compile(body: string, declarations = '') {
  const script = compileStudioBehavior(
    declarations + '\non frameEntered\n' + body + '\nend',
    4,
    'frame',
  );
  if (!script.ok) throw new Error(JSON.stringify(script.error));
  return script.program;
}

function output(...entries: (string | number | boolean)[]) {
  return entries.map((value) => ({ text: String(value) }));
}

it('constructs the three dictionary forms, counts calendar days and preserves date types', () => {
  const program = compile(`set vacationStart = date(19980618)
  set first to date("19980618")
  local other as date = date(1998, 06, 18)
  put vacationStart
  put first == other and other == vacationStart
  myBirthDay = date(19650712)
  yourBirthDay = date(19450529)
  put "There are" && abs(yourBirthDay - myBirthDay) && "days between our birthdays."
  put myBirthDay.month
  put vacationStart.year
  put other.day
  put ilk(other)
  put ilk(first,#date)
  put ilk(first,#list)
  put vacationStart.ilk
  put string(date(1999,2,19))
  put date(20240301)-1
  put 1 + date("20240228")
  put (date(20000301) - 1).day
  put date(19000301) - date(19000228)
  put date(19991231) + 1 - date(20000101)
  put yourBirthDay < myBirthDay
  put other <= first and first >= vacationStart
  put vacationStart > myBirthDay and vacationStart != myBirthDay`);
  expect(runBehavior(program, {}, frame)).toMatchObject({
    ok: true,
    output: output(
      'date( 1998, 6, 18 )',
      true,
      'There are 7349 days between our birthdays.',
      7,
      1998,
      18,
      '#date',
      true,
      false,
      '#date',
      'date( 1999, 2, 19 )',
      'date( 2024, 2, 29 )',
      'date( 2024, 2, 29 )',
      29,
      1,
      0,
      true,
      true,
      true,
    ),
  });
});

it('uses the captured Gregorian day and seconds with typed calls, aliases and independent changes', () => {
  const program = compile(
    `set today = the systemDate
  set trialEndDate = extension(today, 90)
  put "Last day" && trialEndDate
  put trialEndDate.seconds
  put the systemdate.seconds
  put the systemDate.getProp(#year)
  put the systemdate.Year
  set trialEndDate.seconds to 3601
  put trialEndDate.seconds
  put today.seconds
  put trialEndDate - today
  put trialEndDate == date(20270401)
  put date(20270401) - trialEndDate
  put voidP(date("20270401").seconds)
  put trialEndDate[#day]
  put getProp(today, #month)
  put value("the systemDate + 90").year`,
    `function extension(day as date, period as number) as date
  return day + period
end function`,
  );
  const systemDate = studioSystemDateReader({
    epochMs: Date.UTC(2026, 11, 31, 22, 59, 59),
    locale: 'sv-SE',
    timeZone: 'Europe/Stockholm',
  });
  expect(runBehavior(program, {}, frame, { systemDate })).toMatchObject({
    ok: true,
    output: output(
      'Last day date( 2027, 4, 1 )',
      0,
      0,
      2027,
      2027,
      3601,
      0,
      90,
      true,
      0,
      true,
      1,
      1,
      2027,
    ),
  });
  for (const options of [{}, { systemDate: () => ({ year: 2026, month: 12, day: 31 }) }])
    expect(runBehavior(program, {}, frame, options)).toMatchObject({
      ok: false,
      error: { code: 'binding' },
    });
});

it('round-trips date state, nested list entries, computed keys and dynamic values without changing aliases', () => {
  const program = compile(
    `copy = stops
  stops.next.depart.day = 29
  stops.next.depart.seconds = 86399
  set deadline.month to 2
  set deadline[#day] to 29
  set deadline.seconds = 1
  set arrived to stops.next.depart + 1
  put copy.next.depart.day
  put stops.next.depart.day
  put stops.next.depart.seconds
  put deadline.seconds
  put stopped(arrived)
  put arrived.seconds
  put arrived - stops.next.depart
  put stops.next.depart == deadline
  put stops.next.depart < arrived
  put stops.next.depart.ilk`,
    `property stops as propList = [#next:[#depart:date(20240228)]]
property arrived as date = date(2024,1,1)
global deadline as date = date("20240101")
function stopped(d as date) as number
  return d.day
end function`,
  );
  const start = runBehavior(program, {}, frame);
  if (!start.ok) throw new Error(JSON.stringify(start.error));
  expect(start).toMatchObject({
    output: output(28, 29, 86399, 1, 1, 86399, 1, true, true, '#date'),
    state: { arrived: { year: 2024, month: 3, day: 1, seconds: 86399 } },
    globals: { deadline: { year: 2024, month: 2, day: 29, seconds: 1 } },
  });
  const saved = JSON.parse(JSON.stringify({ state: start.state, globals: start.globals }));
  const again = runBehavior(program, {}, frame, saved);
  expect(again).toMatchObject({
    ok: true,
    output: output(29, 29, 86399, 1, 1, 86399, 1, true, true, '#date'),
  });
  expect(saved).toEqual({ state: start.state, globals: start.globals });
  const malformed: (string | Record<string, number>)[] = [
    { year: 2024, month: 2, day: 29, seconds: 86400 },
    { year: 2023, month: 2, day: 29 },
    { year: 2024, month: 2, day: 29, epochMs: 0 },
    '20240229',
  ];
  for (const bad of malformed)
    for (const options of [
      { state: { ...saved.state, arrived: bad } },
      { globals: { deadline: bad } },
    ])
      expect(runBehavior(program, {}, frame, options)).toMatchObject({
        ok: false,
        error: { code: 'binding' },
      });
});

it('edits a date at maximum list depth without allowing another list level', () => {
  const nest = (entry: string, depth: number) => '['.repeat(depth) + entry + ']'.repeat(depth);
  const target = 'd' + '[1]'.repeat(LINGO_LIST_DEPTH);
  const program = compile(`d = ${nest('date(20240228)', LINGO_LIST_DEPTH)}
  put voidP(${target}.seconds)
  ${target}.seconds = 61
  set ${target}[#day] to 29
  put ${target}.seconds
  put ${target}.day`);
  expect(runBehavior(program, {}, frame)).toMatchObject({ ok: true, output: output(true, 61, 29) });
  const tooDeep = compile(`d = ${nest('date(20240228)', LINGO_LIST_DEPTH + 1)}
  put d`);
  expect(runBehavior(tooDeep, {}, frame)).toMatchObject({ ok: false, error: { code: 'limit' } });
});

it('retains the type from a formula and returns VOID for impossible dates without stopping the script', () => {
  const program = compile(`temp = value("date(20240228) + 1")
  temp.year = 2028
  put temp.month
  put temp - date(20240229)
  put temp.ilk
  put voidP(value("date(20230229)"))
  put voidP(value("date(20240101) + 1.0"))
  put voidP(value("date(99991231) + 1"))
  put value("date(20240229).year")`);
  expect(runBehavior(program, {}, frame)).toMatchObject({
    ok: true,
    output: output(2, 1461, '#date', true, true, true, 2024),
  });
});

it('prevents malformed literal dates, writes to the clock and lossy arithmetic and rejects bad day values atomically', () => {
  for (const body of [
    'put date()',
    'put date(3, 5)',
    'put date(1998.0,6,18)',
    'put d + 0.5',
    'put d + d',
    'put 4 - d',
    'put d / 2',
    'put d < 1',
    'put d.missing',
    'put the long systemDate',
    'the systemDate = d',
    'set the systemDate to d',
    'd.day = "1"',
    'set d.month to 2.0',
    'send "date" to sprite recipient with d',
  ])
    expect(
      compileStudioBehavior(
        'parameter recipient as text\nproperty d as date = date(20240229)\non frameEntered\n' +
          body +
          '\nend',
      ),
      body,
    ).toHaveProperty('ok', false);
  for (const initial of [
    'date(20230229)',
    'date("1998-06-18")',
    'the systemDate',
    'date(2024, 1+1, 23)',
  ])
    expect(
      compileStudioBehavior('property d as date = ' + initial + '\non frameEntered\n  put d\nend'),
      initial,
    ).toHaveProperty('ok', false);
  for (const body of [
    'd.year = 2023',
    'd.day = 30',
    'd.seconds = -1',
    'd.seconds = 86400',
    'put date(99991231) + 1',
    'put date(0,1,1)',
    'put date(20230229)',
    'put date("2024-01-01")',
    'put d + value("1.0")',
  ]) {
    const program = compile('put d\nd.seconds = 2\n' + body, 'global d as date = date(20240229)');
    const globals = { d: { year: 2024, month: 2, day: 29 } };
    const result = runBehavior(program, {}, frame, { globals });
    expect(result, body).toMatchObject({ ok: false, error: { line: 5 } });
    expect(result).not.toHaveProperty('output');
    expect(globals).toEqual({ d: { year: 2024, month: 2, day: 29 } });
  }
});

it('isolates date variables in Message and supports inspecting their time without changing the saved value on error', () => {
  const session = createMessageConsole();
  expect(session.execute('set d to date(20240229)')).toMatchObject({ ok: true });
  expect(session.execute('set d.seconds to 61')).toMatchObject({ ok: true });
  expect(session.execute('d.year = 2023')).toMatchObject({ ok: false });
  expect(
    session.execute('put d.year\nput d.seconds\nput d + 1\nput ilk(the systemDate,#date)'),
  ).toMatchObject({ ok: true, output: output(2024, 61, 'date( 2024, 3, 1 )', true) });
});

it('preserves old helpers, date-named locals and event fields, and confines new syntax to Studio v4', () => {
  const program = compile(
    'date = date(20240301)\nput date\nput systemDate(4)',
    `function date(n as number) as number
  return n + 1
end function
function systemDate(n as number) as number
  return n * 2
end function`,
  );
  expect(runBehavior(program, {}, frame)).toMatchObject({ ok: true, output: output(20240302, 8) });
  for (const version of [1, 2, 3])
    expect(
      compileBehavior(
        'on nodeActivated\n  rename event.target to string(date(19980618))\nend',
        version,
      ),
    ).toHaveProperty('ok', false);
});
