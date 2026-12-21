import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  compileBehavior,
  compilePreviewBehavior,
  compileStudioBehavior,
  createBehaviorInstanceState,
  initialStudioInputState,
  runBehavior,
  type BehaviorBindings,
  type BehaviorEvent,
  type BehaviorRunOptions,
  type BehaviorStudioEvent,
  type StudioFieldValue,
} from '../src/behaviors/language';
import {
  behaviorLanguageContract,
  studioBehaviorLanguageContract,
  studioNumericSuffixes,
} from '../src/behaviors/language-contract';
import { isWorkflowAction, planWorkflow } from '../src/behaviors/workflow-host';
import {
  defaultStudioBehaviorTrialEvent,
  evaluateStudioBehaviorTrial,
} from '../src/studio/behavior-diagnostics';
import { createMessageConsole } from '../src/studio/message-console';
import { RuntimeBitmaps } from '../src/studio/runtime-bitmaps';
import { RuntimeVectors } from '../src/studio/runtime-vectors';
import { headlineSource } from '../src/studio/headline-example';
import { printControlsSource } from '../src/studio/print-desk-example';
import { proofSource } from '../src/studio/proof-example';
import { digitsOnlySource } from '../src/studio/field-example';
import { sliderSource, sunSource } from '../src/studio/slider-example';
import quiz from '../src/studio/template-fixtures/quiz.json';
import { getDrawingLayer } from '../src/drawing/types';
import { blankGraph, newNode } from '../src/model/types';

const reference = readFileSync(
  resolve('../hugo/content/help/visual-nerve-script.md'),
  'utf8',
).replace(/\r\n/g, '\n');

const examples = Array.from(
  reference.matchAll(/<!-- vn-script: ([a-z-]+) v(\d+) -->\n```text\n([\s\S]*?)\n```/g),
  ([, id, version, source]) => ({ id, version: Number(version), source }),
);

const consoleExamples = Array.from(
  reference.matchAll(/<!-- vn-console: ([a-z-]+) v(\d+) -->\n```text\n([\s\S]*?)\n```/g),
  ([, id, version, source]) => ({ id, version: Number(version), source }),
);

const exampleVersions = {
  'draw-on-start': 4,
  'shared-beacon': 4,
  'outer-tiles': 4,
  'draw-wing': 4,
  'place-badge': 4,
  'turn-badge': 4,
  'signal-hinge': 4,
  'hold-card': 4,
  'release-card': 4,
  'moveable-card': 4,
  'check-tray': 4,
  'highlight-sprite': 4,
  'send-result-message': 4,
  'receive-result-message': 4,
  'send-group': 4,
  'receive-group': 4,
  'broadcast-highlight': 4,
  'receive-highlight': 4,
  'member-forward': 4,
  'movie-clocks': 4,
  'sprite-clock': 4,
  'switch-clock': 4,
  'watch-clock': 4,
  'bell-id': 4,
  'child-clock': 4,
  'wake-movie': 4,
  'pointer-release': 4,
  'turn-card': 4,
  'opening-tempo': 4,
  'transport-buttons': 4,
  'panorama-tour': 4,
  'runtime-gif': 4,
  'gif-buttons': 4,
  'direct-to-stage': 4,
  'vector-direct': 4,
  'track-switch': 4,
  'opening-media': 4,
  'media-buttons': 4,
  'media-ranges': 4,
  'count-cues': 4,
  'media-cues': 4,
  'sound-fades': 4,
  'wait-for-click': 4,
  'start-animation': 4,
  'repeat-animation': 4,
  'open-help': 4,
  'back-from-help': 4,
  'open-glossary': 4,
  'two-stops': 4,
  'primary-stamp': 4,
  'pointer-monitor': 4,
  'select-item': 4,
  'point-link': 4,
  'held-keys': 4,
  'director-keys': 4,
  'director-key-handlers': 4,
  'digits-only': 4,
  'calculate-field': 4,
  'scroll-field': 4,
  'measure-lines': 4,
  'field-clipboard': 4,
  'lock-fields': 4,
  'print-desk': 4,
  'proof-sheet': 4,
  'swap-word': 4,
  'slide-handle': 4,
  'lift-sun': 4,
  'move-and-resize': 4,
  'key-slides': 4,
  'pointer-slides': 4,
  'repeat-steps': 4,
  'score-quiz': 4,
  'sort-stops': 4,
  'read-stop': 4,
  'rank-bids': 4,
  'player-score': 4,
  'medal-table': 4,
  'points-id': 4,
  'counter-id': 4,
  'movie-id': 4,
  'tracked-id': 4,
  'count-calls-id': 4,
  'print-frame': 4,
  'show-variables': 4,
  'trace-loads': 4,
  'trace-visits': 4,
  'measure-second': 4,
  'return-ticket': 4,
  'read-expression': 4,
  'edit-titles': 4,
  'open-sign': 4,
  'publish-sign': 4,
  'decimal-places': 4,
  'circle-dot': 4,
  'repeat-roll': 4,
  'rename-card': 1,
  'queue-threshold': 1,
  'open-reserve': 1,
  'title-and-status': 2,
  'delayed-counter': 2,
  'counted-batch': 2,
  'animate-chart-node': 3,
  'connected-note-workflow': 3,
} as const;

function compileExample(id: keyof typeof exampleVersions) {
  const example = examples.find((entry) => entry.id === id);
  if (!example) throw new Error(`The Language Reference is missing ${id}.`);
  const result = compileReferenceSource(example);
  if (!result.ok) throw new Error(`${id}: ${JSON.stringify(result.error)}`);
  return result.program;
}

function compileReferenceSource({ source, version, id }: (typeof examples)[number]) {
  if (
    [
      'open-glossary',
      'wait-for-click',
      'repeat-animation',
      'print-frame',
      'trace-visits',
      'circle-dot',
    ].includes(id)
  )
    return compileStudioBehavior(source, version, 'frame', examples);
  const scope =
    id === 'member-forward' || id === 'turn-badge' || id === 'turn-card'
      ? 'cast'
      : id === 'points-id'
        ? 'module'
        : id === 'counter-id' || id === 'tracked-id' || id === 'bell-id'
          ? 'parent'
          : id === 'opening-tempo' ||
              id === 'runtime-gif' ||
              id === 'direct-to-stage' ||
              id === 'vector-direct' ||
              id === 'panorama-tour' ||
              id === 'opening-media' ||
              id === 'media-ranges' ||
              id === 'count-cues' ||
              id === 'media-cues' ||
              id === 'movie-id' ||
              id === 'count-calls-id' ||
              id === 'movie-clocks' ||
              id === 'wake-movie' ||
              id === 'show-variables' ||
              id === 'trace-loads' ||
              id === 'measure-second' ||
              id === 'return-ticket' ||
              id === 'read-stop' ||
              id === 'rank-bids' ||
              id === 'medal-table' ||
              id === 'read-expression' ||
              id === 'edit-titles' ||
              id === 'decimal-places' ||
              id === 'repeat-roll' ||
              id === 'repeat-steps' ||
              id === 'key-slides' ||
              id === 'pointer-slides' ||
              id === 'switch-clock' ||
              id === 'watch-clock' ||
              id === 'child-clock' ||
              id === 'pointer-monitor' ||
              id === 'select-item' ||
              id === 'primary-stamp' ||
              id === 'field-clipboard' ||
              id === 'draw-on-start' ||
              id === 'shared-beacon' ||
              id === 'outer-tiles' ||
              id === 'draw-wing' ||
              id === 'release-card' ||
              id === 'place-badge' ||
              id === 'signal-hinge'
            ? 'movie'
            : 'sprite';
  return version === 4
    ? compileStudioBehavior(source, version, scope, examples)
    : compileBehavior(source, version);
}

function execute(
  id: keyof typeof exampleVersions,
  bindings: BehaviorBindings,
  event: BehaviorEvent,
  options?: BehaviorRunOptions,
) {
  const result = runBehavior(compileExample(id), bindings, event, options);
  if (!result.ok) throw new Error(`${id}: ${JSON.stringify(result.error)}`);
  return result;
}

it('moves through the documented slides by arrow, digit or pointer and handles boundaries', () => {
  const event = defaultStudioBehaviorTrialEvent('movieKey');
  const pointer = defaultStudioBehaviorTrialEvent('moviePointer');
  if (event.kind !== 'movieKey' || pointer.kind !== 'moviePointer')
    throw Error('Expected Stage input');
  const press = (frame: number, code: string, key = code, repeat = false) =>
    execute(
      'key-slides',
      {},
      { ...event, frame, phase: 'down', repeat, code, key },
      {
        keyboard: { heldCodes: [code], lastCode: code, lastKey: key },
      },
    );
  const jump = (frame: number) => ({ actions: [{ kind: 'gotoScoreFrame', frame }] });
  expect(press(0, 'ArrowRight')).toMatchObject(jump(1));
  expect(press(1, 'ArrowRight')).toMatchObject(jump(2));
  expect(press(2, 'ArrowRight').actions).toEqual([]);
  expect(press(2, 'ArrowLeft')).toMatchObject(jump(1));
  expect(press(0, 'ArrowLeft').actions).toEqual([]);
  expect(press(2, 'KeyR', 'R')).toMatchObject(jump(0));
  expect(press(2, 'KeyR', 'r', true).actions).toEqual([]);
  expect(press(0, 'Digit3', '3')).toMatchObject(jump(2));
  expect(press(0, 'KeyQ', 'q').output).toMatchObject([{ text: 'Use the arrow keys or 1, 2, 3' }]);
  for (const x of [0, 319, 320, 639, 640, 959])
    expect(execute('pointer-slides', {}, { ...pointer, phase: 'down', x })).toMatchObject(
      jump(Math.floor(x / 320)),
    );
});

it('runs the Studio repeat examples including the skip and early exit', () => {
  const result = execute('repeat-steps', {}, defaultStudioBehaviorTrialEvent('movieStarted'));
  expect(result.output?.map((row) => row.text)).toEqual([
    '3',
    '2',
    '1',
    'Channel 1',
    'Channel 3',
    '12',
  ]);
});

const connection = {
  kind: 'connectionAdded',
  edgeId: 'edge-1',
  source: 'source-card',
  target: 'target-card',
} as const;

const queue = {
  kind: 'queueChanged',
  nodeId: 'intake',
  previous: 15,
  current: 16,
} as const;

const delivery = {
  kind: 'message',
  name: 'open checkout',
  source: 'intake',
  target: 'checkout',
} as const;

function referenceRows(table: string): string[][] {
  const start = reference.split(`<!-- vn-registry: ${table} -->\n`)[1];
  if (!start) throw new Error(`Missing reference table ${table}.`);
  return (start.split('\n\n')[0] ?? '')
    .split('\n')
    .slice(2)
    .map((row) =>
      row
        .split('|')
        .slice(1, -1)
        .map((cell) => cell.trim()),
    );
}

const inlineCode = (value: string) => `\`${value}\``;
const integer = (value: number) => value.toLocaleString('en-US');

describe('published Visual Nerve Script reference', () => {
  it('draws two wings and detaches the clicked wing while retaining the original curves', () => {
    const bank = new RuntimeVectors();
    const start = bank.begin(0);
    const result = execute('draw-wing', {}, defaultStudioBehaviorTrialEvent('movieStarted'), {
      vector: start.apply,
    });
    expect(result.actions.filter((a) => a.kind === 'placeVector')).toMatchObject([
      { channel: 1, vector: 'Wing' },
      { channel: 2, vector: 'Wing' },
    ]);
    start.commit();
    const event = defaultStudioBehaviorTrialEvent('moviePointer');
    if (event.kind !== 'moviePointer') throw Error('Missing Stage event.');
    const click = bank.begin(1);
    const press = (channel: number) =>
      execute(
        'draw-wing',
        {},
        {
          ...event,
          spriteId: '00000000-0000-4000-8000-000000000002',
          phase: 'down',
        },
        {
          vector: click.apply,
          spriteGeometry: () => ({
            channel,
            x: 310,
            y: 100,
            left: 220,
            right: 400,
            top: 40,
            bottom: 160,
          }),
        },
      ).actions;
    expect(press(1)).toEqual([]);
    expect(press(2)).toMatchObject([
      { kind: 'copyVector', vector: 'Solo', source: 'Wing' },
      { kind: 'setVectorPoint', index: 2, value: { x: 128, y: 30 } },
      { kind: 'setVectorFill', fill: { kind: 'solid', color: '#39c6ce' } },
      { kind: 'placeVector', channel: 2, vector: 'Solo' },
    ]);
    const target = { vector: 'Wing', path: 1, index: 2 };
    expect(click.apply({ kind: 'vectorPathCount', vector: 'Wing' })).toBe(2);
    expect(click.apply({ kind: 'vectorPointCount', vector: 'Wing', path: 1 })).toBe(3);
    expect(click.apply({ kind: 'vectorClosed', vector: 'Wing', path: 2 })).toBe(false);
    expect(click.apply({ kind: 'vectorPoint', ...target })).toEqual({ x: 153, y: 12 });
    expect(click.apply({ kind: 'vectorInHandle', ...target })).toEqual({ x: -70, y: 0 });
    expect(click.apply({ kind: 'vectorOutHandle', ...target, vector: 'Solo' })).toEqual({
      x: 34,
      y: 0,
    });
  });
  it('switches both shared lamps from a single pixel reading in the movie script', () => {
    const originals = new RuntimeBitmaps();
    const start = originals.begin(0);
    const result = execute('shared-beacon', {}, defaultStudioBehaviorTrialEvent('movieStarted'), {
      bitmap: start.apply,
    });
    start.commit();
    expect(result.actions.filter((action) => action.kind === 'placeBitmap')).toMatchObject([
      { bitmap: 'Beacon', channel: 1, width: 128 },
      { bitmap: 'Beacon', channel: 2, width: 64 },
    ]);
    const pointer = defaultStudioBehaviorTrialEvent('moviePointer');
    if (pointer.kind !== 'moviePointer') throw new Error('Missing Stage event.');
    for (const color of ['#22b790ff', '#f08c22ff']) {
      const click = originals.begin(1);
      execute(
        'shared-beacon',
        {},
        { ...pointer, phase: 'down', button: 'primary' },
        { bitmap: click.apply },
      );
      expect(click.apply({ kind: 'getPixel', bitmap: 'Beacon', x: 8, y: 8 })).toBe(color);
      expect(click.apply({ kind: 'getPixel', bitmap: 'Beacon', x: 5, y: 5 })).toBe('#ffffffff');
      click.commit();
    }
  });

  it('turns either outer tile only on a primary press without Shift', () => {
    const start = new RuntimeBitmaps().begin(0);
    const result = execute('outer-tiles', {}, defaultStudioBehaviorTrialEvent('movieStarted'), {
      bitmap: start.apply,
    });
    expect(result.actions.filter((action) => action.kind === 'placeBitmap')).toMatchObject([
      { bitmap: 'Tile', channel: 4, x: 40 },
      { bitmap: 'Tile', channel: 5, x: 140 },
      { bitmap: 'Tile', channel: 6, x: 240 },
    ]);
    const pointer = defaultStudioBehaviorTrialEvent('moviePointer');
    if (pointer.kind !== 'moviePointer') throw Error('Expected movie pointer');
    const press = (
      channel: number,
      override: Partial<Pick<typeof pointer, 'phase' | 'button' | 'shift'>> = {},
    ) => {
      const x = 72 + (channel - 4) * 100;
      return execute(
        'outer-tiles',
        {},
        { ...pointer, spriteId: 'tile-' + channel, x, y: 72, ...override },
        {
          spriteGeometry: () => ({
            channel,
            x,
            y: 72,
            left: x - 32,
            right: x + 32,
            top: 40,
            bottom: 104,
          }),
        },
      ).actions;
    };
    expect(press(5)).toEqual([]);
    for (const channel of [4, 6]) {
      expect(press(channel)).toMatchObject([{ kind: 'setSpriteAngle', channel, angle: 45 }]);
      expect(press(channel, { shift: true })).toEqual([]);
      expect(press(channel, { button: 'secondary' })).toEqual([]);
      expect(press(channel, { phase: 'up' })).toEqual([]);
    }
  });

  it('distinguishes a miss, an edge contact and full containment in the drop example', () => {
    const pointer = defaultStudioBehaviorTrialEvent('spritePointer');
    if (pointer.kind !== 'spritePointer') throw Error('Expected pointer');
    const spriteId = crypto.randomUUID();
    const tray = crypto.randomUUID();
    for (const [intersects, within, color] of [
      [false, false, '#bf4431'],
      [true, false, '#df8025'],
      [true, true, '#198361'],
    ] as const) {
      expect(
        execute(
          'check-tray',
          { tray },
          { ...pointer, spriteId, phase: intersects ? 'up' : 'upOutside' },
          {
            spriteHit: (firstId, secondId) => ({
              firstId,
              secondId,
              intersects,
              within,
              matte: false,
            }),
          },
        ).actions,
      ).toMatchObject([{ kind: 'setSpriteColor', color }]);
    }
  });

  it('moves and resizes the clicked sprite using points and rectangles', () => {
    const pointer = defaultStudioBehaviorTrialEvent('spritePointer');
    if (pointer.kind !== 'spritePointer') throw Error('Expected pointer');
    const click = (shift: boolean) =>
      execute(
        'move-and-resize',
        {},
        { ...pointer, shift },
        {
          spriteGeometry: () => ({ x: 10, y: 15, left: 10, top: 15, right: 110, bottom: 95 }),
        },
      ).actions;
    expect(click(false)).toMatchObject([{ kind: 'setSpritePosition', x: 22, y: 15 }]);
    expect(click(true)).toMatchObject([
      { kind: 'setSpriteRect', left: 10, top: 15, right: 130, bottom: 105 },
    ]);
  });

  it('holds the activated card and returns the first saved channel to the Score after two seconds', () => {
    expect(
      execute('hold-card', {}, defaultStudioBehaviorTrialEvent('spriteActivated')).actions,
    ).toMatchObject([
      { kind: 'puppetSprite', enabled: true },
      { kind: 'setSpriteOpacity', percent: 70 },
      { kind: 'startTimer', name: 'release-card', periodMs: 2000, repeating: false },
    ]);
    const timer = defaultStudioBehaviorTrialEvent('timer');
    if (timer.kind !== 'timer') throw Error('Expected timer');
    expect(
      execute(
        'release-card',
        {},
        {
          ...timer,
          timerName: 'release-card',
          periodMs: 2000,
          tick: 6000,
          dueTick: 6000,
          repeating: false,
        },
      ).actions,
    ).toMatchObject([{ kind: 'puppetSprite', scoreChannel: 1, enabled: false }]);
  });

  it('constrains and enables a card on entry, locking it on primary release', () => {
    const tray = crypto.randomUUID();
    expect(
      execute('moveable-card', { tray }, defaultStudioBehaviorTrialEvent('spriteEntered')).actions,
    ).toMatchObject([
      { kind: 'setSpriteConstraint', targetId: tray },
      { kind: 'setSpriteMoveable', enabled: true },
    ]);
    const pointer = defaultStudioBehaviorTrialEvent('spritePointer');
    if (pointer.kind !== 'spritePointer') throw Error('Expected pointer');
    const geometry = {
      x: 40,
      y: 50,
      left: 40,
      right: 100,
      top: 50,
      bottom: 110,
      moveable: true,
      constraintId: tray,
    };
    for (const phase of ['up', 'upOutside', 'cancel', 'drag'] as const) {
      const { actions } = execute(
        'moveable-card',
        { tray },
        { ...pointer, phase },
        { spriteGeometry: () => geometry },
      );
      expect(actions).toMatchObject(
        phase === 'up' || phase === 'upOutside'
          ? [{ kind: 'setSpriteMoveable', enabled: false }]
          : [],
      );
    }
  });

  it('places a third Signal yard arm from the documented movie script', () => {
    expect(
      execute('signal-hinge', {}, defaultStudioBehaviorTrialEvent('movieStarted')).actions,
    ).toMatchObject([
      {
        kind: 'placeSprite',
        channel: 1,
        member: 'Signal arm',
        x: 300,
        y: 70,
        width: 200,
        height: 40,
      },
      { kind: 'setSpriteAngle', channel: 1, angle: 25 },
    ]);
  });

  it('places a badge at startup and turns it on Cast pointer input', () => {
    expect(
      execute('place-badge', {}, defaultStudioBehaviorTrialEvent('movieStarted')).actions,
    ).toMatchObject([
      { kind: 'placeSprite', channel: 1, member: 'Badge', x: 40, y: 50, width: 60, height: 60 },
      { kind: 'placeSprite', channel: 2, member: 'Caption' },
      { kind: 'setSpriteText', channel: 2, text: 'Badge selected' },
      { kind: 'setSpriteVisible', channel: 2, visible: false },
    ]);
    const pointer = defaultStudioBehaviorTrialEvent('castPointer');
    const press = (channel: number) =>
      execute('turn-badge', {}, pointer, {
        spriteGeometry: () => ({
          channel,
          x: 40,
          y: 50,
          left: 40,
          right: 100,
          top: 50,
          bottom: 110,
        }),
      }).actions;
    expect(press(0)).toEqual([]);
    expect(press(1)).toMatchObject([
      { kind: 'setSpriteAngle', channel: 1, angle: 45 },
      { kind: 'setSpriteVisible', channel: 2, visible: true },
    ]);
  });

  it('runs the published one-shot stamp and rearms it on release of R', () => {
    const pointer = defaultStudioBehaviorTrialEvent('primaryPointer'),
      key = defaultStudioBehaviorTrialEvent('primaryKey');
    if (pointer.kind !== 'primaryPointer' || key.kind !== 'primaryKey')
      throw Error('Missing primary events.');
    const stamp = { kind: 'setPrimaryScript', slot: 'mouseDownScript', handler: 'stamp' };
    expect(
      execute('primary-stamp', {}, defaultStudioBehaviorTrialEvent('movieStarted')).actions,
    ).toMatchObject([stamp, { kind: 'setPrimaryScript', slot: 'keyUpScript', handler: 'reset' }]);
    expect(
      execute('primary-stamp', {}, { ...pointer, handler: 'stamp', phase: 'down', x: 50, y: 60 }),
    ).toMatchObject({
      propagation: 'pass',
      actions: [
        { kind: 'drawEllipse', name: 'pin', x: 38, y: 48 },
        { ...stamp, handler: '' },
      ],
    });
    const up = { ...key, handler: 'reset', phase: 'up' as const, repeat: false };
    expect(execute('primary-stamp', {}, { ...up, key: 'a', code: 'KeyA' })).toMatchObject({
      propagation: 'pass',
      actions: [],
    });
    expect(execute('primary-stamp', {}, { ...up, key: 'r', code: 'KeyR' }).actions).toMatchObject([
      { kind: 'eraseDrawing', name: 'pin' },
      { kind: 'flushInputEvents' },
      stamp,
    ]);
  });

  it('draws the published guide only during a drag inside Stage', () => {
    const event = defaultStudioBehaviorTrialEvent('timer');
    if (event.kind !== 'timer') throw Error('Expected timer');
    const sample = {
      ...initialStudioInputState(),
      inside: true,
      button: 'primary' as const,
      x: 91,
      y: 17,
      clickX: 9,
      clickY: 4,
    };
    const draw = (inputState: typeof sample) =>
      execute('pointer-monitor', {}, event, { inputState }).actions;
    expect(draw(sample)).toMatchObject([
      { kind: 'drawLine', name: 'guide', x: 9, y: 4, x2: 91, y2: 17 },
    ]);
    for (const input of [
      { ...sample, inside: false },
      { ...sample, x: 9, y: 4 },
    ])
      expect(draw(input)).toMatchObject([{ kind: 'eraseDrawing', name: 'guide' }]);
  });

  it('draws the panel at movie start and moves the dot after one second', () => {
    expect(
      execute('draw-on-start', {}, defaultStudioBehaviorTrialEvent('movieStarted')).actions,
    ).toMatchObject([
      { kind: 'drawRectangle', name: 'panel', x: 24, y: 24, width: 240, height: 80 },
      { kind: 'drawLine', name: 'guide', x: 64, y: 64, x2: 224, y2: 64 },
      { kind: 'drawEllipse', name: 'dot', x: 48, y: 48, width: 32, height: 32 },
      { kind: 'startTimer', name: 'move-dot', periodMs: 1000, repeating: false },
    ]);
    const timer = defaultStudioBehaviorTrialEvent('timer');
    if (timer.kind !== 'timer') throw Error('Expected timer');
    expect(
      execute('draw-on-start', {}, { ...timer, timerName: 'move-dot', repeating: false }).actions,
    ).toMatchObject([
      { kind: 'drawEllipse', name: 'dot', x: 208, y: 48, width: 32, height: 32 },
      { kind: 'eraseDrawing', name: 'guide' },
    ]);
  });

  it('runs the documented inactivity example with the Movie clock and callback', () => {
    const start = execute('wake-movie', {}, defaultStudioBehaviorTrialEvent('movieStarted'));
    expect(start.actions).toMatchObject([
      { property: 'timeoutLength', value: 120 },
      { property: 'timeoutLapsed', value: 60 },
      { property: 'timeoutMouse', value: false },
      { property: 'timeoutKeyDown', value: false },
      { property: 'timeoutPlay', value: true },
      { property: 'timeoutScript', value: 'wake' },
      { property: 'pauseState', value: true },
    ]);
    const event = defaultStudioBehaviorTrialEvent('timeOut');
    if (event.kind !== 'timeOut') throw Error('Expected timeOut');
    const wake = execute(
      'wake-movie',
      {},
      { ...event, handler: 'wake', activity: 'none' },
      {
        timeoutState: {
          timeoutLength: 120,
          timeoutLapsed: 0,
          timeoutMouse: false,
          timeoutKeyDown: false,
          timeoutPlay: true,
          timeoutScript: 'wake',
          pauseState: true,
        },
      },
    );
    expect(wake.output?.map((row) => row.text)).toEqual(['wake', 'true']);
    expect(wake.actions).toMatchObject([
      { property: 'timeoutScript', value: '' },
      { kind: 'cancelTimeout' },
      { property: 'pauseState', value: false },
    ]);
  });

  it('replays the documented keyboard chord through both releases', () => {
    const event = defaultStudioBehaviorTrialEvent('spriteKey');
    if (event.kind !== 'spriteKey') throw Error('Expected spriteKey');
    const on = (heldCodes: string[], phase: 'down' | 'up', code: string) =>
      execute(
        'held-keys',
        {},
        { ...event, phase, code, key: code.slice(-1).toLowerCase() },
        {
          keyboard: {
            heldCodes,
            lastCode: phase === 'down' ? code : 'KeyB',
            lastKey: phase === 'down' ? code.slice(-1).toLowerCase() : 'b',
          },
        },
      ).actions;
    expect(on(['KeyA'], 'down', 'KeyA')).toMatchObject([{ percent: 40 }]);
    expect(on(['KeyA', 'KeyB'], 'down', 'KeyB')).toMatchObject([{ percent: 80 }]);
    expect(on(['KeyB'], 'up', 'KeyA')).toMatchObject([{ percent: 80 }]);
    expect(on([], 'up', 'KeyB')).toMatchObject([{ percent: 100 }]);
  });

  it('runs the documented Director script on two different keyboard layouts', () => {
    const event = defaultStudioBehaviorTrialEvent('spriteKey');
    if (event.kind !== 'spriteKey') throw Error('Expected spriteKey');
    const on = (key: string) =>
      execute(
        'director-keys',
        {},
        {
          ...event,
          key,
          code: 'KeyA',
          phase: 'down',
        },
        {
          keyboard: {
            lastCode: 'KeyA',
            lastKey: key,
            heldCodes: ['KeyB', 'KeyA'],
            heldKeys: ['b', key],
          },
        },
      ).output?.map((row) => row.text);
    expect(on('a')).toEqual(['a', '0', 'A position held', 'Both letters held']);
    expect(on('q')).toEqual(['q', '0', 'A position held']);
  });

  it('selects the third field item on release with the published movie script', () => {
    const start = execute('select-item', {}, defaultStudioBehaviorTrialEvent('movieStarted'));
    expect(start.actions).toMatchObject([{ kind: 'setItemDelimiter', delimiter: '|' }]);
    const pointer = defaultStudioBehaviorTrialEvent('primaryPointer');
    if (pointer.kind !== 'primaryPointer') throw Error('Expected primaryPointer');
    const spriteId = crypto.randomUUID();
    const text = 'Red||Blue sky|Green';
    const click = (charIndex: number) =>
      execute(
        'select-item',
        {},
        {
          ...pointer,
          phase: 'up',
          spriteId,
          castId: crypto.randomUUID(),
          charIndex,
          wordIndex: 1,
          lineIndex: 1,
        },
        {
          itemDelimiter: '|',
          fields: { focus: spriteId, values: [{ spriteId, text, start: 0, end: 0 }] },
        },
      );
    expect(click(6).actions).toMatchObject([
      { kind: 'setFieldSelection', spriteId, start: 5, end: 13 },
    ]);
    expect(click(4)).toMatchObject({ actions: [], propagation: 'pass' });
  });

  it('publishes the Print desk proof script used by both placements', () => {
    expect(examples.find((e) => e.id === 'print-desk')?.source).toBe(printControlsSource);
  });

  it('publishes the tested Proof sheet script', () => {
    expect(examples.find((e) => e.id === 'proof-sheet')?.source).toBe(proofSource);
  });

  it('publishes the tested Headline editor script', () => {
    expect(examples.find((e) => e.id === 'swap-word')?.source).toBe(headlineSource);
  });

  it('publishes the tested Postal code script', () => {
    expect(examples.find((e) => e.id === 'digits-only')?.source).toBe(digitsOnlySource);
  });

  it('calculates the text in Formula on each Result activation, including after invalid input', () => {
    const event = defaultStudioBehaviorTrialEvent('spriteActivated');
    if (event.kind !== 'spriteActivated') throw Error('Expected spriteActivated');
    const formula = crypto.randomUUID();
    for (const [text, expected] of [
      ['3 + 2 * 4', '11'],
      ['penny', 'VOID'],
      ['the sqrt of 3.0', '1.7321'],
      ['TRUE & TAB & FALSE & RETURN & (EMPTY == "")', 'true\tfalse\ntrue'],
    ]) {
      const { actions } = execute('calculate-field', { formula }, event, {
        fields: { focus: formula, values: [{ spriteId: formula, text, start: 0, end: 0 }] },
      });
      expect(actions).toMatchObject([
        { kind: 'setFloatPrecision', precision: 4 },
        { kind: 'setFieldText', spriteId: event.spriteId, text: expected },
      ]);
    }
  });

  it('runs the published line, page and pixel shortcuts while letting other keys edit', () => {
    const event = defaultStudioBehaviorTrialEvent('spriteKey');
    if (event.kind !== 'spriteKey') throw Error('Expected spriteKey');
    const { spriteId } = event;
    const press = (
      key: string,
      phase: 'down' | 'up' = 'down',
      modifiers: { ctrl?: boolean; meta?: boolean } = {},
    ) =>
      execute(
        'scroll-field',
        {},
        { ...event, key, phase, ...modifiers },
        {
          fields: {
            focus: spriteId,
            values: [{ spriteId, text: 'Notes', start: 1, end: 3, scrollTop: 16 }],
          },
        },
      );
    for (const [key, kind, amount] of [
      ['j', 'scrollByLine', 1],
      ['k', 'scrollByLine', -1],
      ['f', 'scrollByPage', 1],
      ['b', 'scrollByPage', -1],
      ['p', 'setScrollTop', 40],
      ['0', 'setScrollTop', 0],
    ] as const) {
      expect(press(key)).toMatchObject({
        actions: [{ kind, spriteId, amount }],
        propagation: 'stopEvent',
      });
      expect(press(key, 'up')).toMatchObject({ actions: [], propagation: 'pass' });
    }
    expect(press('x')).toMatchObject({ actions: [], propagation: 'pass' });
    for (const modifiers of [{ ctrl: true }, { meta: true }])
      expect(press('p', 'down', modifiers)).toMatchObject({ actions: [], propagation: 'pass' });
  });

  it('keeps a line of context in the measured paging example', () => {
    const event = defaultStudioBehaviorTrialEvent('spriteKey');
    if (event.kind !== 'spriteKey') throw Error('Expected spriteKey');
    const { spriteId } = event;
    const run = (height: number, key = 'u') =>
      execute(
        'measure-lines',
        {},
        { ...event, key, phase: 'down' },
        {
          fields: {
            focus: spriteId,
            values: [
              {
                spriteId,
                text: 'Notes',
                start: 0,
                end: 0,
                scrollTop: 52,
                layout: {
                  lineTops: [0, 20, 50, 80, 100],
                  height,
                  maxTop: 120 - height,
                  lastLineHeight: 20,
                },
              },
            ],
          },
        },
      );
    expect(run(60)).toMatchObject({
      actions: [{ kind: 'setScrollTop', spriteId, amount: 20 }],
      propagation: 'stopEvent',
    });
    expect(run(25)).toMatchObject({
      actions: [{ kind: 'scrollByPage', spriteId, amount: -1 }],
      propagation: 'stopEvent',
    });
    expect(run(60, 'a')).toMatchObject({ actions: [], propagation: 'pass' });
  });

  it('toggles clipboard commands on Shift+Enter once per press and passes other keys', () => {
    const event = defaultStudioBehaviorTrialEvent('primaryKey');
    if (event.kind !== 'primaryKey') throw Error('Expected primaryKey');
    const toggle = {
      ...event,
      key: 'Enter',
      code: 'Enter',
      phase: 'down' as const,
      shift: true,
      repeat: false,
    };
    for (const editShortCutsEnabled of [true, false]) {
      expect(execute('field-clipboard', {}, toggle, { editShortCutsEnabled })).toMatchObject({
        actions: [{ kind: 'setEditShortCutsEnabled', enabled: !editShortCutsEnabled }],
        propagation: 'stopEvent',
      });
    }
    expect(execute('field-clipboard', {}, { ...toggle, repeat: true })).toMatchObject({
      actions: [],
      propagation: 'stopEvent',
    });
    expect(execute('field-clipboard', {}, { ...toggle, shift: false })).toMatchObject({
      actions: [],
      propagation: 'pass',
    });
    expect(execute('field-clipboard', {}, { ...toggle, phase: 'up' })).toMatchObject({
      actions: [],
      propagation: 'pass',
    });
  });

  it('probes linked text on keyboard activation with the MCP guide measurements', () => {
    const guide = readFileSync(resolve('../docs/STUDIO_DEV_MCP.md'), 'utf8');
    const sample = guide.split('### Probe a text link')[1].split('```json')[1].split('```')[0];
    const fields = JSON.parse(sample) as NonNullable<BehaviorRunOptions['fields']>;
    const [field] = fields.values;
    const event = defaultStudioBehaviorTrialEvent('spriteActivated');
    if (event.kind !== 'spriteActivated') throw Error('Expected activation');
    const probe = (sample: typeof field) =>
      execute(
        'point-link',
        {},
        { ...event, spriteId: field.spriteId, input: 'keyboard' },
        {
          fields: { ...fields, values: [sample] },
        },
      );
    const actions = [
      { kind: 'highlightSprite', spriteId: field.spriteId, color: '#e59a28', durationTicks: 1500 },
    ];
    expect(probe(field)).toMatchObject({
      state: { nearest: 4, hit: 4, target: 'Details' },
      actions,
    });
    expect(probe({ ...field, stageQuad: [46, 40, 206, 40, 206, 80, 46, 80] })).toMatchObject({
      state: { nearest: 4, hit: -1, target: 'Details' },
      actions,
    });
    const { runs, layout, ...unmeasured } = field;
    expect(probe({ ...unmeasured, layout })).toMatchObject({
      state: { nearest: 4, hit: 4, target: '' },
      actions: [],
    });
    expect(probe({ ...unmeasured, runs })).toMatchObject({
      state: { nearest: -1, hit: -1, target: '' },
      actions: [],
    });
  });

  it('locks a sprite on Enter or its Cast member on Shift+Enter in the field example', () => {
    const event = defaultStudioBehaviorTrialEvent('spriteKey');
    if (event.kind !== 'spriteKey') throw Error('Expected spriteKey');
    const { spriteId } = event;
    const fields = { focus: spriteId, values: [{ spriteId, text: 'Ada', start: 3, end: 3 }] };
    const enter = { ...event, key: 'Enter', code: 'Enter' };
    expect(execute('lock-fields', {}, event, { fields })).toMatchObject({
      propagation: 'pass',
      actions: [],
    });
    for (const shift of [false, true]) {
      expect(execute('lock-fields', {}, { ...enter, shift }, { fields })).toMatchObject({
        propagation: 'stopEvent',
        actions: [
          { kind: shift ? 'setMemberEditable' : 'setSpriteEditable', spriteId, editable: false },
        ],
      });
    }
  });

  it('publishes both scripts from the Daylight slider', () => {
    expect(examples.find((e) => e.id === 'slide-handle')?.source).toBe(sliderSource);
    expect(examples.find((e) => e.id === 'lift-sun')?.source).toBe(sunSource);
  });

  it('publishes the same score function used by the interactive quiz', () => {
    const score = quiz.graph.diagram.settings.behaviors.definitions.find(
      (d) => d.name === 'Score answers',
    );
    expect(examples.find((e) => e.id === 'score-quiz')!.source).toBe(score!.source);
  });

  it('prints the documented frame messages in order without changing playback', () => {
    const result = runBehavior(
      compileExample('print-frame'),
      {},
      {
        kind: 'frameEntered',
        sceneId: 'intro',
        frame: 10,
        tick: 1000,
        arrivalOrdinal: 1,
      },
    );
    expect(result).toMatchObject({
      ok: true,
      actions: [],
      output: [
        { text: 'Arrived', line: 2, column: 3 },
        { text: '10', line: 3, column: 3 },
      ],
    });
  });

  it('prints only the variables visible in the documented function, handler and movie', () => {
    const event = defaultStudioBehaviorTrialEvent('movieStarted');
    const result = execute('show-variables', {}, event);
    expect(result.actions).toEqual([]);
    expect(result.output).toEqual([
      { line: 5, column: 3, functionName: 'points', text: 'visit = 3' },
      { line: 5, column: 3, functionName: 'points', text: 'answer = 15' },
      { line: 11, column: 3, text: 'total = 20' },
      { line: 12, column: 3, text: 'score = 5' },
    ]);
  });

  it('traces the function and handler in order on all three visits to the opening frame', () => {
    const opening = execute('trace-loads', {}, defaultStudioBehaviorTrialEvent('movieStarted'));
    const traceSettings = { trace: false, traceLoad: 2, traceLogFile: '' } as const;
    expect(opening.nextTraceSettings).toEqual(traceSettings);
    expect(opening.output).toBeUndefined();
    for (const visit of [1, 2, 3]) {
      const position = {
        sceneId: 'intro',
        frame: 0,
        tick: 100 * (visit - 1),
        arrivalOrdinal: visit,
      };
      const entered = execute(
        'trace-visits',
        {},
        { kind: 'frameEntered', ...position },
        { traceSettings },
      );
      expect(entered.nextTraceSettings).toEqual(traceSettings);
      expect(entered.actions).toEqual([]);
      expect(entered.output).toMatchObject([
        { category: 'statement', text: 'put points(event.arrivalOrdinal)' },
        { category: 'statement', functionName: 'points', text: 'put visit' },
        { functionName: 'points', text: String(visit) },
        { category: 'statement', functionName: 'points', text: 'return visit * 5' },
        { text: String(visit * 5) },
        { category: 'statement', text: 'the trace = FALSE' },
      ]);
      expect(entered.output?.every((line) => line.logFile === 'Run.txt')).toBe(true);
      const exited = execute(
        'trace-visits',
        {},
        { kind: 'frameExited', ...position },
        { traceSettings: entered.nextTraceSettings },
      );
      expect(exited.output).toBeUndefined();
      expect(exited.actions).toMatchObject(visit < 3 ? [{ kind: 'gotoScoreFrame', frame: 0 }] : []);
    }
  });

  it('prints the documented movie clock readings and conversions after a second', () => {
    const start = defaultStudioBehaviorTrialEvent('movieStarted');
    const timer = defaultStudioBehaviorTrialEvent('timer');
    if (start.kind !== 'movieStarted' || timer.kind !== 'timer')
      throw Error('Expected movie events');
    const opening = execute(
      'measure-second',
      {},
      { ...start, frame: 7, tick: 0 },
      { clock: (tick, kind, format) => `${tick} ${format} ${kind}` },
    );
    expect(opening.actions).toMatchObject([
      { kind: 'startTimer', name: 'check', periodMs: 1000, repeating: false },
    ]);
    expect(opening.output?.map(({ text }) => text)).toEqual([
      '7',
      '0 short time',
      '0 long date',
      'Half of 7 = 3.5',
      '4',
      'true',
      'false',
    ]);
    const reading = execute(
      'measure-second',
      {},
      { ...timer, timerName: 'check', tick: 3000, dueTick: 3000 },
    );
    expect(reading.output?.map(({ text }) => text)).toEqual(['60', '1000', '60', '0']);
    expect(reading.actions).toMatchObject([{ kind: 'resetElapsedTimer' }]);
  });

  it('keeps sorted symbol stops between clicks and displays the plain stop name on Stage', () => {
    const event = defaultStudioBehaviorTrialEvent('spriteActivated');
    if (event.kind !== 'spriteActivated') throw Error('Expected spriteActivated');
    let options: BehaviorRunOptions = {};
    for (const [stops, nextStop] of [
      [['Bay', 'Pier'], 'Pier'],
      [['Bay', 'Lake', 'Pier'], 'Lake'],
      [['Bay', 'Lake', 'Pier'], 'Lake'],
    ] as const) {
      const { state, globals, actions, output } = execute('sort-stops', {}, event, options);
      expect(state).toEqual({ stops: { sorted: stops } });
      expect(globals).toEqual({ nextStop });
      expect(actions).toMatchObject([
        { kind: 'setFieldText', spriteId: event.spriteId, text: nextStop },
      ]);
      expect(output?.map(({ text }) => text)).toEqual([
        '[#' + stops.join(',#') + ']',
        '#' + nextStop,
      ]);
      options = JSON.parse(JSON.stringify({ state, globals }));
    }
  });

  it('infers a symbol list on insertion and preserves the symbol type through a formula', () => {
    const event = defaultStudioBehaviorTrialEvent('movieStarted');
    const { output } = execute('read-stop', {}, event);
    expect(output?.map(({ text }) => text)).toEqual(['true', '#symbol', '2', 'true']);
  });

  it('updates both player scores across two clicks in the property list example', () => {
    const event = defaultStudioBehaviorTrialEvent('spriteActivated');
    const first = execute('player-score', {}, event);
    const second = execute('player-score', {}, event, { state: first.state });
    expect(first.output?.map(({ text }) => text)).toEqual([
      '[#name:"Johan",#score:5,#rounds:[5,"two"]]',
    ]);
    expect(second.output?.map(({ text }) => text)).toEqual([
      '[#name:"Johan",#score:10,#rounds:[10,"two"]]',
    ]);
  });

  it('keeps the original medal table when changing the first matching winner', () => {
    const event = defaultStudioBehaviorTrialEvent('movieStarted');
    const { output } = execute('medal-table', {}, event);
    expect(output?.map(({ text }) => text)).toEqual([
      '[#Gold:["Blue",42],#Gold:["Green",42]]',
      '[#Gold:["Blue",43],#Gold:["Green",42]]',
      '#Gold',
      'Green',
      'true',
    ]);
  });

  it('edits the ranked copy and allows only a read inside a formula', () => {
    const event = defaultStudioBehaviorTrialEvent('movieStarted');
    const { actions, output } = execute('rank-bids', {}, event);
    expect(actions).toEqual([]);
    expect(output?.map(({ text }) => text)).toEqual([
      '[12,31,12]',
      '[18,31]',
      '18 31',
      '31',
      'true',
      '2',
    ]);
  });

  it('reads the published expressions in scope, checks VOID and prints both forms of list', () => {
    const { output } = execute(
      'read-expression',
      {},
      defaultStudioBehaviorTrialEvent('movieStarted'),
    );
    expect(output?.map(({ text }) => text)).toEqual([
      '11',
      '1.4142',
      'VOID',
      'true',
      'true',
      '["cat","dog"]',
      'cat\t3',
      '[1,2,3]',
    ]);
  });

  it('edits a nested word, prints only the three requested results and restores the separator', () => {
    const event = defaultStudioBehaviorTrialEvent('movieStarted');
    for (const delimiter of [',', '\t']) {
      const { actions, output } = execute('edit-titles', {}, event, { itemDelimiter: delimiter });
      expect(output?.map(({ text }) => text)).toEqual(['3', 'Evening River Walk!', 'Credits']);
      expect(actions).toMatchObject([
        { kind: 'setItemDelimiter', delimiter: '|' },
        { kind: 'setItemDelimiter', delimiter },
      ]);
    }
  });

  function clickSign(
    id: 'open-sign' | 'publish-sign',
    text: string,
    runs?: StudioFieldValue['runs'],
  ) {
    const event = defaultStudioBehaviorTrialEvent('spriteActivated');
    if (event.kind !== 'spriteActivated') throw Error('Expected spriteActivated');
    const { spriteId } = event;
    const field = { spriteId, text, editable: false, start: 0, end: 0, ...(runs && { runs }) };
    return { spriteId, ...execute(id, {}, event, { fields: { focus: 'score', values: [field] } }) };
  }

  it('edits a read-only sign twice on the first click and leaves it alone on the next', () => {
    const { spriteId, actions, output } = clickSign('open-sign', 'Café Luna');
    expect(actions).toMatchObject([
      { kind: 'setFieldText', spriteId, text: 'Open Café Luna' },
      { kind: 'setFieldText', spriteId, text: 'Open Café Luna!' },
    ]);
    expect(output).toBeUndefined();
    expect(clickSign('open-sign', 'Open Café Luna!').actions).toEqual([]);
  });

  it('extends the first and last inline styles when adding the opening and closing text', () => {
    const { actions } = clickSign('open-sign', 'Café Luna', [
      { start: 0, end: 4, fontStyle: 'italic' },
      { start: 5, end: 9, link: 'Luna' },
    ]);
    const first = { start: 0, end: 9, fontStyle: 'italic' };
    const last = { start: 10, end: 14, link: 'Luna' };
    expect(actions).toMatchObject([
      { text: 'Open Café Luna', runs: [first, last] },
      { text: 'Open Café Luna!', runs: [first, { ...last, end: 15 }] },
    ]);
  });

  it('deletes the draft label and keeps the remaining style and link on the renamed word', () => {
    const { spriteId, actions, output } = clickSign('publish-sign', 'Draft View map', [
      { start: 6, end: 10, fontStyle: 'italic' },
      { start: 11, end: 14, fontWeight: 'bold', link: 'Route' },
    ]);
    const view = { start: 0, end: 4, fontStyle: 'italic' } as const;
    const map = { start: 5, end: 8, fontWeight: 'bold', link: 'Route' } as const;
    const runs = [view, { ...map, end: 15 }];
    expect(actions).toMatchObject([
      { kind: 'setFieldText', spriteId, text: 'View map', runs: [view, map] },
      { kind: 'setFieldText', spriteId, text: 'View directions', runs },
    ]);
    expect(output).toBeUndefined();
    expect(clickSign('publish-sign', 'View directions', runs).actions).toEqual([]);
  });

  it('prints the documented decimal places without changing the root and restores the setting', () => {
    const event = defaultStudioBehaviorTrialEvent('movieStarted');
    const { actions, output } = execute('decimal-places', {}, event);
    expect(output?.map(({ text }) => text)).toEqual([
      '4',
      '1.7321',
      '7',
      '7.000',
      '1.732',
      '[2.500]',
      '{"x":7.000}',
      '2',
      '2.5',
      '1.73205081',
    ]);
    expect(actions).toMatchObject(
      [3, 0, -3, 8, 4].map((precision) => ({ kind: 'setFloatPrecision', precision })),
    );
    const changed = execute('decimal-places', {}, event, { floatPrecision: 2 });
    expect(changed.output?.slice(0, 2).map(({ text }) => text)).toEqual(['2', '1.73']);
    expect(changed.nextFloatPrecision).toBe(2);
  });

  it('draws the published dot clockwise at a constant radius on frames 4 through 7', () => {
    const event = defaultStudioBehaviorTrialEvent('frameEntered');
    for (const [frame, x, y] of [
      [4, 134, 94],
      [5, 94, 134],
      [6, 54, 94],
      [7, 94, 54],
    ]) {
      const { actions, output } = execute('circle-dot', {}, { ...event, frame });
      expect(actions).toMatchObject([
        { kind: 'drawEllipse', name: 'dot', x, y, width: 12, height: 12, color: '#2279bc' },
      ]);
      expect(output?.map(({ text }) => text)).toEqual(['true', String(frame % 4), '40']);
    }
    const { output } = execute('circle-dot', {}, { ...event, frame: 7 }, { floatPrecision: 4 });
    expect(output?.map(({ text }) => text)).toEqual(['true', '3', '40.0000']);
  });

  it('repeats the second roll from a saved state regardless of the incoming run seed', () => {
    const event = defaultStudioBehaviorTrialEvent('movieStarted');
    const roll = (randomSeed: number) => execute('repeat-roll', {}, event, { randomSeed });
    const { actions, output, nextRandomSeed } = roll(0);
    expect(actions).toMatchObject([
      { kind: 'setRandomSeed', seed: 42 },
      { kind: 'setRandomSeed', seed: expect.any(Number) },
    ]);
    expect(actions[1]).not.toMatchObject({ seed: 42 });
    const rolls = output?.map(({ text }) => text) ?? [];
    expect(rolls).toHaveLength(3);
    for (const value of rolls) expect(value).toMatch(/^[1-6]$/);
    expect(rolls[2]).toBe(rolls[1]);
    expect(roll(1234)).toMatchObject({ actions, output, nextRandomSeed });
  });

  it('runs the published leap-day return ticket', () => {
    const { output } = execute(
      'return-ticket',
      {},
      defaultStudioBehaviorTrialEvent('movieStarted'),
    );
    expect(output?.map((row) => row.text)).toEqual([
      'date( 2024, 2, 28 )',
      'date( 2024, 3, 1 )',
      '2',
      '3',
    ]);
  });

  it('identifies each published example and its language version', () => {
    expect(examples.map(({ id, version }) => [id, version])).toEqual(
      Object.entries(exampleVersions),
    );
    expect(reference.match(/^```text$/gm)).toHaveLength(examples.length + consoleExamples.length);
  });

  it('runs the published Message block and its follow-up expression in one console session', () => {
    expect(consoleExamples).toMatchObject([{ id: 'laps', version: 4 }]);
    const session = createMessageConsole();
    expect(session.execute(consoleExamples[0].source)).toMatchObject({
      ok: true,
      variables: ['laps', 'distance'],
      output: [{ text: '7' }],
    });
    expect(session.execute('(3 - laps) * distance')).toMatchObject({
      ok: true,
      output: [{ text: '3.5' }],
    });
  });

  it.each(examples)('compiles $id with language version $version', ({ id, source, version }) => {
    expect(compileReferenceSource({ id, source, version })).toMatchObject({
      ok: true,
      program: { version },
    });
    if (version === 1) expect(compilePreviewBehavior(source, version).ok).toBe(true);
    else
      expect(compilePreviewBehavior(source, version)).toMatchObject({
        ok: false,
        error: { code: 'version', line: 1, column: 1 },
      });
  });

  it('reproduces the documented shared module and parent script trial with the published MCP batch', () => {
    const mcp = readFileSync(resolve('../docs/STUDIO_DEV_MCP.md'), 'utf8');
    const batch = JSON.parse(
      mcp.split('## Save a shared module or parent script')[1].split('```json')[1].split('```')[0],
    );
    expect(batch).toHaveLength(3);
    for (const action of batch) {
      expect(action.definition.source).toEqual(
        examples
          .find((example) => example.id === action.definition.id)
          ?.source.replace(/\n\n/g, '\n'),
      );
    }
    const result = execute(
      'movie-id',
      {},
      { kind: 'movieStarted', sceneId: 'intro', frame: 0, tick: 0, arrivalOrdinal: 1 },
    );
    expect(result.state).toEqual({ 'left.total': 7, 'right.total': 4, combined: 11 });
  });

  it('runs the MCP guide example with a shared score and an explicit base method', () => {
    const guide = readFileSync(resolve('../docs/STUDIO_DEV_MCP.md'), 'utf8');
    const section = guide.split('## Inherit a parent and share a score')[1].split('## ')[0];
    const [tracked, movie] = Array.from(
      section.matchAll(/```text\n([\s\S]*?)\n```/g),
      ([, source]) => source,
    );
    const compiled = compileStudioBehavior(movie, 4, 'movie', [
      ...examples.filter(({ id }) => id === 'counter-id' || id === 'points-id'),
      { id: 'score-counter-id', source: tracked, version: 4 },
    ]);
    if (!compiled.ok) throw Error(compiled.error.message);
    expect(
      runBehavior(
        compiled.program,
        {},
        {
          kind: 'movieStarted',
          sceneId: 'intro',
          frame: 0,
          tick: 0,
          arrivalOrdinal: 1,
        },
      ),
    ).toMatchObject({
      ok: true,
      globals: { score: 4 },
      state: { 'left.total': 6, 'right.total': 4 },
    });
  });

  it('keeps totals private and counts only calls through the documented inherited override', () => {
    const event = {
      kind: 'movieStarted',
      sceneId: 'intro',
      frame: 0,
      tick: 0,
      arrivalOrdinal: 1,
    } as const;
    const first = execute('count-calls-id', {}, event);
    expect(first.state).toEqual({ 'left.total': 10, 'right.total': 6, observedHits: 3 });
    expect(first.globals).toEqual({ hits: 3 });
    const another = execute('count-calls-id', {}, event, { globals: first.globals });
    expect(another.state).toEqual({ 'left.total': 10, 'right.total': 6, observedHits: 6 });
    expect(another.globals).toEqual({ hits: 6 });
    expect(first.globals).toEqual({ hits: 3 });
  });

  it('executes the Studio sender and receiver examples with their documented values', () => {
    const senderSpriteId = 'sending-artwork';
    const recipientSpriteId = '00000000-0000-4000-8000-000000000033';
    const position = { sceneId: 'result-scene', frame: 0, tick: 20, arrivalOrdinal: 1 };
    const activation: BehaviorStudioEvent = {
      ...position,
      kind: 'spriteActivated',
      input: 'keyboard',
      spriteId: senderSpriteId,
      spanId: '',
      bodyId: '',
    };
    const received: BehaviorStudioEvent = {
      ...position,
      tick: 1520,
      kind: 'spriteMessage',
      message: 'show-result',
      senderSpriteId,
      senderBindingId: 'sending-binding',
      spriteId: recipientSpriteId,
      spanId: '',
      bodyId: '',
    };
    expect(
      runBehavior(
        compileExample('send-result-message'),
        { recipient: recipientSpriteId },
        activation,
      ),
    ).toMatchObject({
      ok: true,
      actions: [
        { kind: 'spriteSend', name: 'show-result', spriteId: recipientSpriteId, delayTicks: 1500 },
      ],
    });
    expect(runBehavior(compileExample('receive-result-message'), {}, received)).toMatchObject({
      ok: true,
      actions: [{ kind: 'setSpriteOpacity', spriteId: recipientSpriteId, percent: 60 }],
    });
  });

  it('delivers the group example to both counters and preserves typed message values', () => {
    const left = '00000000-0000-4000-8000-000000000033';
    const right = '00000000-0000-4000-8000-000000000034';
    const position = { sceneId: 'intro', frame: 0, tick: 0, arrivalOrdinal: 1, spanId: '' };
    const sent = execute(
      'send-group',
      { left, right },
      { ...position, kind: 'spriteActivated', spriteId: 'button', input: 'pointer' },
    );
    expect(sent.actions).toMatchObject(
      [left, right].map((spriteId) => ({
        kind: 'spriteSend',
        name: 'bump',
        spriteId,
        payload: { type: 'number', value: 2 },
        delayTicks: 1500,
      })),
    );
    for (const effect of sent.actions) {
      if (effect.kind !== 'spriteSend') throw Error('Expected a message');
      const event = {
        ...position,
        kind: 'spriteMessage' as const,
        tick: effect.delayTicks!,
        spriteId: effect.spriteId,
        message: effect.name,
        payload: effect.payload,
        senderSpriteId: 'button',
        senderBindingId: 'sender',
      };
      expect(execute('receive-group', {}, event).state).toEqual({ total: 2 });
      expect(
        execute('receive-group', {}, { ...event, payload: { type: 'number', value: 5 } }).state,
      ).toEqual({ total: 5 });
    }
  });

  it('broadcasts the documented arguments in trial order and uses the matching numeric reader', () => {
    const listeners = [
      '00000000-0000-4000-8000-000000000034',
      '00000000-0000-4000-8000-000000000033',
    ];
    const request = {
      scope: 'sprite' as const,
      source: examples.find(({ id }) => id === 'broadcast-highlight')!,
      event: defaultStudioBehaviorTrialEvent('spriteActivated'),
    };
    const sent = evaluateStudioBehaviorTrial({ ...request, listenerSpriteIds: listeners });
    expect(sent).toMatchObject({
      ok: true,
      properties: { heard: true },
      effects: [
        {
          kind: 'spriteBroadcast',
          spriteIds: listeners,
          name: 'flash',
          delayTicks: 1500,
          args: [
            { type: 'number', value: 65 },
            { type: 'text', value: '#e59a28' },
            { type: 'boolean', value: true },
          ],
        },
      ],
    });
    expect(evaluateStudioBehaviorTrial(request)).toMatchObject({
      ok: true,
      properties: { heard: false },
      effects: [{ kind: 'spriteBroadcast', spriteIds: [] }],
    });
    if (!sent.ok || sent.effects[0].kind !== 'spriteBroadcast')
      throw new Error('Expected broadcast');
    const message = sent.effects[0];
    const receiver = examples.find(({ id }) => id === 'receive-highlight')!;
    const delivery = {
      scope: 'sprite' as const,
      source: receiver,
      event: {
        ...defaultStudioBehaviorTrialEvent('spriteMessage'),
        message: message.name,
        args: message.args,
      },
    };
    expect(evaluateStudioBehaviorTrial(delivery)).toMatchObject({
      ok: true,
      effects: [
        { kind: 'setSpriteOpacity', percent: 65 },
        { kind: 'highlightSprite', color: '#e59a28', durationTicks: 1500 },
      ],
    });
    expect(
      evaluateStudioBehaviorTrial({
        ...delivery,
        source: {
          ...receiver,
          source: receiver.source.replace('numberArgument(1)', 'numberArgument(2)'),
        },
      }),
    ).toMatchObject({ ok: false, stage: 'evaluate', diagnostic: { code: 'type', line: 4 } });
  });

  it('schedules and handles the documented named clocks and separate idle timeout', () => {
    const artwork = '00000000-0000-4000-8000-000000000033';
    const movie = (event: BehaviorStudioEvent) =>
      execute('movie-clocks', { artwork }, event).actions;
    expect(movie(defaultStudioBehaviorTrialEvent('movieStarted'))).toMatchObject([
      { kind: 'startTimer', name: 'pulse', periodMs: 250, repeating: true },
      { kind: 'startTimer', name: 'dim', periodMs: 500, repeating: false, spriteId: artwork },
      { kind: 'setTimeout', activity: 'both', periodMs: 10000 },
    ]);
    const pulse = defaultStudioBehaviorTrialEvent('timer');
    const dim = defaultStudioBehaviorTrialEvent('spriteTimer');
    if (pulse.kind !== 'timer' || dim.kind !== 'spriteTimer') throw Error('Expected clock events');
    expect(movie({ ...pulse, timerName: 'pulse', iteration: 1 })).toMatchObject([
      { kind: 'setTimerPeriod', periodMs: 500, name: 'pulse' },
    ]);
    expect(movie({ ...pulse, timerName: 'pulse', iteration: 3 })).toMatchObject([
      { kind: 'cancelTimer', name: 'pulse' },
    ]);
    expect(movie(defaultStudioBehaviorTrialEvent('timeOut'))).toMatchObject([
      { kind: 'signalScore', signal: 'idle' },
      { kind: 'cancelTimeout' },
    ]);
    expect(
      execute('sprite-clock', {}, { ...dim, timerName: 'dim', spriteId: artwork }).actions,
    ).toMatchObject([{ kind: 'setSpriteOpacity', spriteId: artwork, percent: 35 }]);
  });

  it('changes and observes the published timer, then draws the final light and clears the bar', () => {
    const event = defaultStudioBehaviorTrialEvent('timer');
    if (event.kind !== 'timer') throw Error('Expected timer');
    const pulse = { ...event, timerName: 'pulse' };
    const screen = { ...event, tick: 120, timerName: 'screen', handler: 'refresh' };
    const timers = [
      {
        name: 'pulse',
        repeating: true,
        persistent: false,
        dueTick: 3000,
        iteration: 1,
        periodMs: 1000,
        senderBindingId: 'clock',
        senderSpriteId: '',
      },
    ];
    expect(execute('watch-clock', {}, screen, { timers }).actions).toMatchObject([
      { kind: 'drawRectangle', name: 'remaining', width: 960 },
    ]);
    expect(execute('switch-clock', {}, pulse).actions).toMatchObject([
      { kind: 'setTimerHandler', name: 'pulse', handler: 'finish' },
    ]);
    expect(execute('switch-clock', {}, { ...pulse, handler: 'finish' }).actions).toMatchObject([
      { kind: 'drawEllipse', name: 'go' },
      { kind: 'cancelTimer', name: 'pulse' },
    ]);
    expect(execute('watch-clock', {}, screen, { timers: [] }).actions).toMatchObject([
      { kind: 'eraseDrawing', name: 'remaining' },
      { kind: 'cancelTimer', name: 'screen' },
    ]);
  });

  it('calls the published child timer and frame methods on the same instance', () => {
    const event = defaultStudioBehaviorTrialEvent('timer');
    const frame = defaultStudioBehaviorTrialEvent('framePrepared');
    if (event.kind !== 'timer' || frame.kind !== 'framePrepared')
      throw Error('Expected timer and frame');
    expect(
      execute('child-clock', {}, defaultStudioBehaviorTrialEvent('movieStarted')).actions,
    ).toMatchObject([{ kind: 'startTimer', instance: 'bell', handler: 'ring', name: 'chime' }]);
    const result = execute(
      'child-clock',
      {},
      { ...event, instance: 'bell', timerName: 'chime', handler: 'ring' },
    );
    expect(result.state).toMatchObject({ 'bell.rings': 1, 'bell.frames': 0 });
    expect(
      execute('child-clock', {}, { ...frame, instance: 'bell' }, { state: result.state }).state,
    ).toMatchObject({ 'bell.rings': 1, 'bell.frames': 1 });
  });

  it('dims, releases or cancels the documented rectangle on its original placement', () => {
    const event = defaultStudioBehaviorTrialEvent('spritePointer');
    if (event.kind !== 'spritePointer') throw Error('Expected pointer event');
    const on = (phase: typeof event.phase, button: typeof event.button = 'primary') =>
      execute('pointer-release', {}, { ...event, button, phase }).actions;
    expect(on('down')).toMatchObject([{ kind: 'setSpriteOpacity', percent: 55 }]);
    expect(on('down', 'secondary')).toEqual([]);
    expect(on('up')).toMatchObject([
      { kind: 'setSpriteColor', color: '#198361' },
      { kind: 'setSpriteOpacity', percent: 100 },
    ]);
    expect(on('upOutside')).toMatchObject([
      { kind: 'setSpriteColor', color: '#df8025' },
      { kind: 'setSpriteOpacity', percent: 100 },
    ]);
    expect(on('cancel')).toMatchObject([{ kind: 'setSpriteOpacity', percent: 100 }]);
  });

  it('opens the bound marker on primary release in the postcard example', () => {
    const event = defaultStudioBehaviorTrialEvent('castPointer');
    if (event.kind !== 'castPointer') throw Error('Expected Cast pointer event');
    const target = '00000000-0000-4000-8000-000000000033';
    const on = (phase: typeof event.phase, button: typeof event.button = 'primary') =>
      execute('turn-card', { target }, { ...event, button, phase }).actions;
    expect(on('up')).toMatchObject([{ kind: 'gotoScoreMarker', markerId: target }]);
    expect(on('down')).toEqual([]);
    expect(on('up', 'secondary')).toEqual([]);
    expect(on('upOutside')).toEqual([]);
    expect(on('cancel')).toEqual([]);
  });

  it('proposes all six controls from the stop-motion viewer', () => {
    const start = defaultStudioBehaviorTrialEvent('movieStarted');
    expect(execute('opening-tempo', {}, start).actions).toMatchObject([
      { kind: 'puppetTempo', fps: 12 },
      { kind: 'holdScore' },
    ]);
    const button = defaultStudioBehaviorTrialEvent('spriteActivated');
    const press = (choice: string) =>
      execute('transport-buttons', { choice }, button, { frameTempo: 12 }).actions;
    expect(press('Play')).toMatchObject([{ kind: 'playScore' }]);
    expect(press('Hold')).toMatchObject([{ kind: 'holdScore' }]);
    expect(press('Back')).toMatchObject([{ kind: 'holdScore' }, { kind: 'stepScoreBackward' }]);
    expect(press('Next')).toMatchObject([{ kind: 'holdScore' }, { kind: 'stepScoreForward' }]);
    expect(press('Faster')).toMatchObject([{ kind: 'puppetTempo', fps: 18 }]);
    expect(press('Score')).toMatchObject([{ kind: 'puppetTempo', fps: 0 }]);
  });

  it('sets the first panorama camera and selectively cancels the link to room two', () => {
    const tour = '00000000-0000-4000-8000-000000000033';
    const entry = {
      ...defaultStudioBehaviorTrialEvent('nodeEnter'),
      spriteId: tour,
      panoramaNode: 1,
      targetNodeId: 1,
    };
    const click = {
      ...defaultStudioBehaviorTrialEvent('hotspotClick'),
      spriteId: tour,
      panoramaNode: 1,
      targetNodeId: 2,
    };
    if (click.kind !== 'hotspotClick') throw new Error('Expected a panorama click.');
    expect(execute('panorama-tour', { tour }, entry).actions).toMatchObject([
      { kind: 'setPan', spriteId: tour, value: 15.5 },
      { kind: 'setTilt', spriteId: tour, value: -5 },
      { kind: 'setFieldOfView', spriteId: tour, value: 60 },
    ]);
    expect(execute('panorama-tour', { tour }, click).actions).toMatchObject([
      { kind: 'cancelNavigation' },
    ]);
    expect(execute('panorama-tour', { tour, unlocked: true }, click).actions).toEqual([]);
    expect(execute('panorama-tour', { tour }, { ...click, targetNodeId: 3 }).actions).toEqual([]);
  });

  it('places and controls the documented GIF copies by runtime channel', () => {
    const start = defaultStudioBehaviorTrialEvent('movieStarted');
    expect(execute('runtime-gif', {}, start).actions).toMatchObject([
      { kind: 'placeSprite', channel: 1, member: 'Light', x: 40, y: 60, width: 144, height: 96 },
      { kind: 'placeSprite', channel: 2, member: 'Light', x: 220, y: 60, width: 144, height: 96 },
      { kind: 'pauseChannelGif', channel: 1 },
      { kind: 'setChannelGifFrame', channel: 1, frame: 1 },
    ]);
    const pointer = defaultStudioBehaviorTrialEvent('moviePointer');
    if (pointer.kind !== 'moviePointer') throw new Error('Missing Stage event.');
    expect(execute('runtime-gif', {}, { ...pointer, phase: 'down' }).actions).toMatchObject([
      { kind: 'resumeChannelGif', channel: 1 },
      { kind: 'rewindChannelGif', channel: 2 },
    ]);
    expect(execute('runtime-gif', {}, { ...pointer, phase: 'up' }).actions).toEqual([]);
  });

  it('controls one GIF placement with the four documented buttons', () => {
    const light = '00000000-0000-4000-8000-000000000034';
    const button = defaultStudioBehaviorTrialEvent('spriteActivated');
    const press = (choice: string) => execute('gif-buttons', { light, choice }, button).actions;
    expect(press('Pause')).toMatchObject([{ kind: 'pauseGif', spriteId: light }]);
    expect(press('Second')).toMatchObject([
      { kind: 'pauseGif', spriteId: light },
      { kind: 'setGifFrame', spriteId: light, frame: 1 },
    ]);
    expect(press('Resume')).toMatchObject([{ kind: 'resumeGif', spriteId: light }]);
    expect(press('Rewind')).toMatchObject([{ kind: 'rewindGif', spriteId: light }]);
  });

  it('toggles the video plane in the documented movie handler', () => {
    for (const before of [false, true]) {
      const result = execute(
        'direct-to-stage',
        {},
        defaultStudioBehaviorTrialEvent('movieStarted'),
        {
          directToStage(member) {
            expect(member).toBe('Ferry');
            return before;
          },
        },
      );
      expect(result.actions).toMatchObject([
        { kind: 'setDirectToStage', member: 'Ferry', enabled: !before },
      ]);
    }
  });

  it('keeps saved and runtime vector placements independent in the Direct to Stage example', () => {
    const wing = '00000000-0000-4000-8000-000000000033';
    for (const before of [false, true]) {
      const result = execute(
        'vector-direct',
        { wing },
        defaultStudioBehaviorTrialEvent('movieStarted'),
        {
          spriteDirectToStage(target, pending) {
            expect(pending[0]).toMatchObject({ kind: 'placeSprite', channel: 1, member: 'Wing' });
            if (target === 1) return false;
            expect(target).toBe(wing);
            expect(pending[1]).toMatchObject({
              kind: 'setChannelDirectToStage',
              channel: 1,
              enabled: true,
            });
            return before;
          },
        },
      );
      expect(result.actions).toMatchObject([
        { kind: 'placeSprite', member: 'Wing', channel: 1, x: 40, y: 50, width: 120, height: 80 },
        { kind: 'setChannelDirectToStage', channel: 1, enabled: true },
        { kind: 'setSpriteDirectToStage', spriteId: wing, enabled: !before },
      ]);
    }
  });

  it('switches narration and subtitles from the documented button', () => {
    const screen = '00000000-0000-4000-8000-000000000034';
    const click = defaultStudioBehaviorTrialEvent('spriteActivated');
    const press = (narrated: boolean, kinds = ['video', 'sound', 'sound', 'text']) =>
      execute('track-switch', { screen }, click, {
        mediaTracks(reader, spriteId, track) {
          expect(spriteId).toBe(screen);
          if (reader === 'trackCount') return kinds.length;
          if (!track || track > kinds.length) throw new Error('Invalid track.');
          if (reader === 'trackType') return kinds[track - 1];
          if (reader === 'trackEnabled' && track === 3) return narrated;
          throw new Error('Unexpected track read.');
        },
      }).actions;
    expect(press(false)).toMatchObject([
      { kind: 'setTrackEnabled', spriteId: screen, track: 3, enabled: true },
      { kind: 'setTrackEnabled', spriteId: screen, track: 4, enabled: true },
    ]);
    expect(press(true)).toMatchObject([
      { kind: 'setTrackEnabled', spriteId: screen, track: 2, enabled: true },
      { kind: 'setTrackEnabled', spriteId: screen, track: 4, enabled: false },
    ]);
    expect(press(false, ['video', 'sound'])).toEqual([]);
    expect(press(false, ['video', 'sound', 'text', 'sound'])).toEqual([]);
  });

  it('starts the video at three seconds and controls playback from all five media buttons', () => {
    const screen = '00000000-0000-4000-8000-000000000034';
    const start = defaultStudioBehaviorTrialEvent('movieStarted');
    expect(execute('opening-media', { screen }, start).actions).toMatchObject([
      { kind: 'holdScore' },
      { kind: 'setMovieTime', spriteId: screen, time: 180 },
      { kind: 'setMovieRate', spriteId: screen, rate: 1 },
      { kind: 'setSoundVolume', channel: 1, volume: 0.5 },
      { kind: 'setSoundLoop', channel: 1, enabled: false },
      { kind: 'playSound', channel: 1, member: 'Theme' },
      { kind: 'queueSound', channel: 1, member: 'Outro' },
    ]);
    const button = defaultStudioBehaviorTrialEvent('spriteActivated');
    const press = (choice: string) => execute('media-buttons', { screen, choice }, button).actions;
    expect(press('Pause')).toMatchObject([
      { kind: 'setMovieRate', spriteId: screen, rate: 0 },
      { kind: 'pauseSound', channel: 1 },
    ]);
    expect(press('Resume')).toMatchObject([
      { kind: 'setMovieRate', spriteId: screen, rate: 1 },
      { kind: 'resumeSound', channel: 1 },
    ]);
    expect(press('Rewind')).toMatchObject([
      { kind: 'setMovieRate', spriteId: screen, rate: 0 },
      { kind: 'setMovieTime', spriteId: screen, time: 0 },
      { kind: 'stopSound', channel: 1 },
    ]);
    expect(press('Mute')).toMatchObject([{ kind: 'setSoundMute', channel: 1, enabled: true }]);
    expect(press('Unmute')).toMatchObject([{ kind: 'setSoundMute', channel: 1, enabled: false }]);
  });

  it('cuts a two-second video and queues separate sections of the same sound', () => {
    const screen = '00000000-0000-4000-8000-000000000034';
    const start = defaultStudioBehaviorTrialEvent('movieStarted');
    expect(execute('media-ranges', { screen }, start).actions).toMatchObject([
      { kind: 'holdScore' },
      { kind: 'setMovieStartTime', spriteId: screen, time: 60 },
      { kind: 'setMovieStopTime', spriteId: screen, time: 180 },
      { kind: 'setMovieRate', spriteId: screen, rate: 1 },
      { kind: 'playSound', channel: 1, member: 'Theme', startTimeMs: 1000, endTimeMs: 2500 },
      { kind: 'queueSound', channel: 1, member: 'Theme', endTimeMs: 500 },
    ]);
  });

  it('releases the documented crossing on the second named cue', () => {
    const id = 'count-cues';
    const cue = defaultStudioBehaviorTrialEvent('cuePassed');
    if (cue.kind !== 'cuePassed') throw Error('Expected media event');
    expect(execute(id, {}, defaultStudioBehaviorTrialEvent('movieStarted')).actions).toMatchObject([
      { kind: 'playSound', channel: 1, member: 'Bell' },
    ]);
    for (const [index, name] of ['Departure', '', 'Departure'].entries()) {
      const result = execute(
        id,
        {},
        { ...cue, cuePointName: name, cuePointNumber: index + 1, timeMs: (index + 1) * 1000 },
        {
          mediaCues(reader, target, match) {
            expect([reader, target, match]).toEqual(['isPastCuePoint', 1, 'Departure']);
            return index === 2 ? 2 : 1;
          },
        },
      );
      expect(result.actions).toMatchObject(
        index === 2 ? [{ kind: 'signalScore', signal: 'depart' }] : [],
      );
    }
  });

  it('releases two Score waits at the named audio cue and at the end of the sound', () => {
    const id = 'media-cues';
    const cue = defaultStudioBehaviorTrialEvent('cuePassed');
    const ended = defaultStudioBehaviorTrialEvent('mediaEnded');
    expect(execute(id, {}, defaultStudioBehaviorTrialEvent('movieStarted')).actions).toMatchObject([
      { kind: 'playSound', channel: 1, member: 'Theme' },
    ]);
    expect(execute(id, {}, cue).actions).toMatchObject([
      { kind: 'signalScore', signal: 'release' },
    ]);
    expect(execute(id, {}, ended).actions).toMatchObject([
      { kind: 'signalScore', signal: 'finish' },
    ]);
    if (cue.kind !== 'cuePassed' || ended.kind !== 'mediaEnded')
      throw Error('Expected media events');
    expect(execute(id, {}, { ...cue, cuePointName: 'Verse' }).actions).toEqual([]);
    expect(execute(id, {}, { ...cue, mediaKind: 'video', spriteId: 'film' }).actions).toEqual([]);
    expect(execute(id, {}, { ...ended, channel: 2 }).actions).toEqual([]);
  });

  it('restores a nonzero level before fading in and schedules a pan after the fade', () => {
    const button = defaultStudioBehaviorTrialEvent('spriteActivated');
    const press = (choice: string) => execute('sound-fades', { choice }, button).actions;
    expect(press('Fade in')).toMatchObject([
      { kind: 'setSoundVolume', channel: 1, volume: 0.8 },
      { kind: 'setSoundPan', channel: 1, pan: -100 },
      { kind: 'fadeInSound', channel: 1, durationMs: 2000 },
      { kind: 'setSoundPan', channel: 1, pan: 0 },
    ]);
    expect(press('Soften')).toMatchObject([
      { kind: 'fadeSoundTo', channel: 1, volume: 0.25, durationMs: 1000 },
    ]);
    expect(press('Fade out')).toMatchObject([
      { kind: 'fadeOutSound', channel: 1, durationMs: 1500 },
    ]);
  });

  it('repeats the title, opens the animation and loops from the last frame in the guide', () => {
    const exit = defaultStudioBehaviorTrialEvent('frameExited');
    const activate = defaultStudioBehaviorTrialEvent('spriteActivated');
    expect(execute('wait-for-click', {}, { ...exit, frame: 10 }).actions).toMatchObject([
      { kind: 'gotoScoreFrame', frame: 10 },
    ]);
    expect(execute('start-animation', {}, activate).actions).toMatchObject([
      { kind: 'gotoScoreFrame', frame: 15 },
    ]);
    expect(execute('repeat-animation', {}, { ...exit, frame: 50 }).actions).toMatchObject([
      { kind: 'loopScoreMarker' },
    ]);
  });

  it('proposes calls and returns in the documented help sequence', () => {
    const target = '00000000-0000-4000-8000-000000000033';
    const button = defaultStudioBehaviorTrialEvent('spriteActivated');
    const frame = defaultStudioBehaviorTrialEvent('frameEntered');
    const play = [{ kind: 'playScoreMarker', markerId: target }];
    expect(execute('open-help', { target }, button).actions).toMatchObject(play);
    expect(execute('open-glossary', { target }, frame).actions).toMatchObject(play);
    expect(execute('back-from-help', {}, button).actions).toMatchObject([{ kind: 'playDone' }]);
  });

  it('runs the documented two-stop tour one return at a time', () => {
    const event = defaultStudioBehaviorTrialEvent('spriteActivated');
    const tower = '00000000-0000-4000-8000-000000000033';
    const lens = '00000000-0000-4000-8000-000000000034';
    const enter = execute('two-stops', { tower, lens }, event);
    expect(enter.actions).toMatchObject([
      { kind: 'eraseDrawing' },
      { kind: 'eraseDrawing' },
      { kind: 'playScoreMarker', markerId: tower },
    ]);
    const first = execute('two-stops', { tower, lens }, event, {
      continuation: enter.continuation,
    });
    expect(first.actions).toMatchObject([
      { kind: 'drawEllipse', name: 'tower stamp', x: 24 },
      { kind: 'playScoreMarker', markerId: lens },
    ]);
    const last = execute('two-stops', { tower, lens }, event, { continuation: first.continuation });
    expect(last.actions).toMatchObject([{ kind: 'drawEllipse', name: 'lens stamp', x: 48 }]);
    expect(last.continuation).toBeUndefined();
  });

  it('tries the documented Cast handler with both forwarding and local consumption', () => {
    const run = (message: string) =>
      execute(
        'member-forward',
        {},
        {
          ...defaultStudioBehaviorTrialEvent('castMessage'),
          kind: 'castMessage',
          castId: 'member',
          spriteId: 'recipient',
          spanId: '',
          message,
          senderBindingId: 'source',
          senderSpriteId: '',
        },
      );
    expect(run('flash')).toMatchObject({ propagation: 'pass', actions: [] });
    expect(run('hide')).toMatchObject({
      propagation: 'stopEvent',
      actions: [{ kind: 'setSpriteOpacity', spriteId: 'recipient', percent: 0 }],
    });
  });

  it('executes the Studio highlight example with its documented color and duration', () => {
    const spriteId = 'result-artwork';
    const activation: BehaviorStudioEvent = {
      kind: 'spriteActivated',
      input: 'keyboard',
      sceneId: 'result-scene',
      frame: 0,
      tick: 20,
      arrivalOrdinal: 1,
      spriteId,
      spanId: '',
    };
    expect(execute('highlight-sprite', {}, activation).actions).toMatchObject([
      { kind: 'highlightSprite', spriteId, color: '#e59a28', durationTicks: 1500 },
    ]);
  });

  it('keeps reference types, operators, handlers and action spellings in step with the registry', () => {
    const preview = behaviorLanguageContract(1)!;
    const development = behaviorLanguageContract(2)!;
    const workflows = behaviorLanguageContract(3)!;
    expect(referenceRows('types').map(([type]) => type)).toEqual(
      workflows.parameterTypes.map(inlineCode),
    );
    expect(referenceRows('precedence').map(([operators]) => operators)).toEqual(
      workflows.precedence.map((level) => level.map(inlineCode).join(', ')),
    );
    expect(
      referenceRows('events').map(([handler, context, , fields]) => [handler, context, fields]),
    ).toEqual(
      Object.values(workflows.events).map(({ syntax, context, fields }) => [
        inlineCode(syntax),
        context === 'editor' ? 'Editor' : 'Simulation',
        Object.entries(fields)
          .map(([field, type]) => `\`${field}\` (${type})`)
          .join(', ') || 'None',
      ]),
    );
    const actionEventLabels = {
      connectionAdded: '`connectionAdded`',
      queueChanged: '`queueChanged`',
      message: 'quoted message handlers',
      run: '`run`',
    };
    expect(
      referenceRows('actions')
        .map(([syntax, , context]) => [syntax, context])
        .sort(),
    ).toEqual(
      Object.values(workflows.actions)
        .map(({ syntax, events }) => {
          const label = events.map((event) => actionEventLabels[event]).join(' and ');
          const context =
            workflows.events[events[0]]?.context === 'editor' ? 'the editor' : 'simulation';
          return [inlineCode(syntax), `${label} in ${context}`];
        })
        .sort(),
    );
    expect(preview.actions.setStatus).toBeUndefined();
    expect(preview.actions.send?.optionalArguments).toBeUndefined();
    expect(development.actions.setStatus?.events).toEqual(['connectionAdded']);
    expect(development.actions.send?.optionalArguments).toEqual({ seconds: 'number' });
    expect(development.events.run).toBeUndefined();
    expect(workflows.actions.exportVideo?.events).toEqual(['run']);
    expect(Object.keys(workflows.diagramSettings!)).toEqual(['grid', 'snap', 'rulers']);
  });

  it('documents every version 4 Studio handler, field and action from the Studio registry', () => {
    const studio = studioBehaviorLanguageContract();
    const events = Object.values(studio.events);
    expect(
      referenceRows('studio-events').map(([handler, context, , fields]) => [
        handler,
        context,
        fields,
      ]),
    ).toEqual(
      events.map(({ syntax, context, fields }) => [
        inlineCode(syntax),
        context === 'studio-cast'
          ? 'Cast member'
          : context === 'studio-sprite'
            ? 'Sprite or Score span'
            : context === 'studio-movie'
              ? 'Movie'
              : context === 'studio-scene'
                ? 'Scene'
                : 'Score frame',
        Object.entries(fields)
          .map(([field, type]) => `${inlineCode(field)} (${type})`)
          .join(', '),
      ]),
    );
    expect(referenceRows('studio-actions').map(([syntax, handlers]) => [syntax, handlers])).toEqual(
      Object.values(studio.actions).map(({ syntax, events: allowed }) => [
        inlineCode(syntax),
        allowed.length === events.length
          ? 'All Studio handlers'
          : allowed.map(inlineCode).join(', '),
      ]),
    );
  });

  it('lists Studio operators in precedence order and each numeric suffix', () => {
    expect(referenceRows('studio-precedence').map(([operators]) => operators)).toEqual(
      studioBehaviorLanguageContract().precedence.map((level) => level.map(inlineCode).join(', ')),
    );
    expect(referenceRows('studio-numeric-suffixes').map(([form]) => form)).toEqual(
      studioNumericSuffixes.map((suffix) => inlineCode(`x.${suffix}`)),
    );
  });

  it('publishes the interpreter bounds for all supported language versions', () => {
    const preview = behaviorLanguageContract(1)!;
    const development = behaviorLanguageContract(2)!;
    const workflows = behaviorLanguageContract(3)!;
    const { limits } = preview;
    expect(development.limits).toEqual(limits);
    expect(workflows.limits).toEqual(limits);
    expect(studioBehaviorLanguageContract().limits).toEqual(limits);
    expect(Object.fromEntries(referenceRows('limits'))).toEqual({
      'Source length': `${integer(limits.sourceLength)} UTF-16 code units`,
      'Source lines': integer(limits.lines),
      'Parameters per definition': integer(limits.parameters),
      'Identifier length': `${integer(limits.parameterNameLength)} UTF-16 code units`,
      'Nested blocks': integer(limits.nestingDepth),
      'Instructions per handler': integer(limits.instructionsPerHandler),
      'Action proposals per handler': integer(limits.actionsPerHandler),
      'Message name length': `${integer(limits.messageLength)} UTF-16 code units`,
      'Message hops per cause': integer(limits.messageDepth),
      'Sends per originating timestamp': integer(limits.messagesPerTime),
      'Sends per run': integer(limits.messagesPerRun),
      'Properties in versions 2 and 3': integer(development.properties!.limit),
      'Globals per Studio run': integer(limits.globals),
      'Named recipients per Studio group': integer(limits.spriteMessageTargets),
      'Arguments per Studio message': integer(limits.spriteMessageArguments),
      'Combined text per Studio message': `${integer(limits.sourceLength)} UTF-16 code units`,
      'Recipients per Studio broadcast': integer(limits.messagesPerTime),
      'Distinct ordered sprite pairs per Studio handler': integer(limits.spriteHitPairs),
      'Active named Studio timers': integer(limits.studioTimers),
      'Timer firings per Studio run': integer(limits.studioTimerFirings),
      'Studio timer period in milliseconds': `1–${integer(limits.studioTimerPeriodMs)}`,
      'Maximum absolute Stage pointer coordinate': `${integer(limits.studioPointerCoordinate)} px`,
      'Simultaneous held Stage keys': integer(limits.studioHeldKeys),
      'Repeat count in versions 2 and 3': `0–${integer(development.repeatCount!)}`,
      'Delay in seconds in versions 2 and 3': `0–${integer(development.delayedSendSeconds!)}`,
    });
  });

  it('renames the target with the default or the configured name', () => {
    expect(execute('rename-card', {}, connection).actions).toMatchObject([
      { kind: 'rename', nodeId: connection.target, title: 'Quality check' },
    ]);
    expect(execute('rename-card', { nextName: 'Read results' }, connection).actions).toMatchObject([
      { kind: 'rename', nodeId: connection.target, title: 'Read results' },
    ]);
  });

  it('plans native graph changes and the final video request in the v3 workflow example', () => {
    const graph = blankGraph('Workflow reference');
    const anchor = newNode(graph.diagram.id);
    const noteId = 'c0d3a250-d4fe-4239-8e16-14d6efc927a8';
    graph.nodes = [anchor];
    graph.diagram.settings.grid = false;
    const program = execute(
      'connected-note-workflow',
      { anchor: anchor.id },
      { kind: 'run' },
      {
        nodeExists: (id) => id === anchor.id,
        allocateNodeId: () => noteId,
      },
    );
    expect(program.actions.map(({ kind }) => kind)).toEqual([
      'setDiagram',
      'createNode',
      'connectNodes',
      'drawRectangle',
      'exportVideo',
    ]);
    const plan = planWorkflow(graph, program.actions.filter(isWorkflowAction));
    if (!plan.ok) throw new Error(JSON.stringify(plan.error));
    expect(plan.graph.diagram.settings.grid).toBe(true);
    expect(plan.graph.nodes[1]).toMatchObject({ id: noteId, title: 'Follow up', x: 240, y: 180 });
    expect(plan.graph.edges[0]).toMatchObject({ sourceNodeId: anchor.id, targetNodeId: noteId });
    expect(getDrawingLayer(plan.graph.diagram.settings.drawing)?.strokes).toMatchObject([
      { color: '#334455', width: 3 },
    ]);
    expect(plan.video).toMatchObject({ source: 'nodes', line: 8 });
    expect(graph.nodes).toEqual([anchor]);
  });

  it('sends on the queue threshold crossing and proposes reserve work at the recipient', () => {
    const refs = {
      nodeExists: (id: string) => id === 'checkout',
      resourceExists: (id: string) => id === 'cashier-team',
    };
    expect(execute('queue-threshold', { receiver: 'checkout' }, queue, refs).actions).toMatchObject(
      [{ kind: 'send', nodeId: 'checkout', message: delivery.name }],
    );
    expect(
      execute(
        'queue-threshold',
        { receiver: 'checkout' },
        { ...queue, previous: 16, current: 17 },
        refs,
      ).actions,
    ).toEqual([]);
    expect(
      execute('open-reserve', { staffing: 'cashier-team' }, delivery, refs).actions,
    ).toMatchObject([{ kind: 'openReserve', nodeId: 'checkout', resourceId: 'cashier-team' }]);
  });

  it('proposes the title before the status in the v2 editor example', () => {
    const proposed = (title: string) => [
      { kind: 'rename', nodeId: connection.target, title },
      { kind: 'setStatus', nodeId: connection.target, status: 'in-progress' },
    ];
    expect(execute('title-and-status', {}, connection).actions).toMatchObject(
      proposed('Standard review'),
    );
    expect(execute('title-and-status', { urgent: true }, connection).actions).toMatchObject(
      proposed('Priority review'),
    );
  });

  it('tracks v2 queue increases independently and proposes a three-second delay once', () => {
    const start = Object.freeze(createBehaviorInstanceState(compileExample('delayed-counter')));
    const binding = { receiver: 'checkout' };
    const first = execute('delayed-counter', binding, queue, { state: start });
    expect(first).toMatchObject({ actions: [], state: { increases: 1 } });
    const fall = execute(
      'delayed-counter',
      binding,
      { ...queue, previous: 16, current: 15 },
      {
        state: first.state,
      },
    );
    expect(fall).toMatchObject({ actions: [], state: { increases: 1 } });
    const second = execute('delayed-counter', binding, queue, { state: fall.state });
    expect(second).toMatchObject({
      actions: [{ kind: 'send', nodeId: 'checkout', message: delivery.name, delaySeconds: 3 }],
      state: { increases: 2 },
    });
    const separateBinding = execute('delayed-counter', { receiver: 'checkout-b' }, queue, {
      state: start,
    });
    expect(separateBinding).toMatchObject({ actions: [], state: { increases: 1 } });
    const third = execute('delayed-counter', binding, queue, { state: second.state });
    expect(third).toMatchObject({ actions: [], state: { increases: 3 } });
  });

  it('proposes exactly the bounded batch count chosen by the binding', () => {
    const message = { ...delivery, name: 'batch ready' };
    const binding = { receiver: 'inspector' };
    const proposal = { kind: 'send', nodeId: 'inspector', message: 'inspect item' };
    expect(execute('counted-batch', binding, message).actions).toMatchObject([proposal, proposal]);
    expect(execute('counted-batch', { ...binding, count: 0 }, message).actions).toEqual([]);
    expect(execute('counted-batch', { ...binding, count: 32 }, message).actions).toHaveLength(32);
  });
});
