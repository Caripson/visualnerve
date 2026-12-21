import {
  BEHAVIOR_STUDIO_VERSION,
  behaviorLanguageContract,
  studioBehaviorLanguageContract,
  studioHandlerAliases,
  studioAliasForEvent,
  studioEventForAlias,
  studioClassicKeyPhase,
  studioScopedKeyEvent,
  studioBitmapReaders,
  studioVectorReaders,
  studioGeometryReaders,
  studioPanoramaReaders,
  studioMediaTrackReaders,
  isStudioPanoramaEvent,
  isStudioSpriteHitReader,
  studioStateReaders,
  studioKeyboardProperties,
  studioKeyPressedSignatures,
  studioClockModifiers,
  studioClockProperties,
  studioDateParts,
  studioMathProperties,
  studioTraceProperties,
  studioTimeoutProperties,
  studioVariableCommands,
  studioNumericSuffixes,
  studioListReaders,
  studioPropertyReaders,
  studioPropertyCommands,
  studioTextChunks,
  studioTextConstants,
  studioBooleanConstants,
  studioMediaReaders,
  isStudioCastCueReader,
  studioTimerReaders,
  studioFieldReaders,
  studioKeyPhasesFor,
  isStudioKeyEvent,
  studioMessageReaders,
  studioPointerButtons,
  studioPrimarySlots,
  studioSetTargets,
  defaultPrimaryScripts,
  studioPointerPhases,
  studioPointerTypes,
  studioTimeoutActivities,
  isStudioMessageEvent,
  isStudioMediaEvent,
  isStudioPointerEvent,
  type BehaviorLanguageContract,
  type BehaviorLanguageEventKind,
  type BehaviorParameterType,
} from './language-contract';
import { selectionAttributes } from './field-text';
import type { BehaviorLocation, BehaviorStudioScope } from './language';
import {
  behaviorLineBreak,
  scanBehaviorLine,
  splitStudioNumericSuffixes,
  startsChunkIndex,
  type BehaviorSourceToken as SourceToken,
} from './source-lexer';
import {
  studioScriptKind,
  studioScriptReferences,
  type StudioScriptKind,
  type StudioScriptReference,
  type StudioScriptSource,
} from './studio-scripts';
import {
  dateOperationType,
  geometryOperationType,
  isCollectionType,
  isGeometryType,
  isLingoListType,
  LINGO_LIST_DEPTH,
  isStudioListCommand,
  studioBuiltinNames,
  studioBuiltinSignatures,
  studioIlkNames,
  studioListCommandArgs,
  studioListCommands,
  studioValueTypes,
  type StudioScalar,
  type LingoListType,
  type StudioValueType,
} from './studio-values';

export type BehaviorSource = Readonly<{ name: string; version: number; source: string }>;
export type BehaviorSourceSelection = BehaviorSource & {
  location: BehaviorLocation;
};

type SourceContract = BehaviorLanguageContract<never, BehaviorLanguageEventKind>;
type EditorScope = BehaviorStudioScope | StudioScriptKind;
type KeyPhase = ReturnType<typeof studioClassicKeyPhase>;
export const classicKeyHandlers = { down: 'keyDown', up: 'keyUp' } as const;
type DeclaredType = BehaviorParameterType | StudioValueType;
type SourceType = DeclaredType | 'dynamic';
interface ListHint {
  type?: SourceType;
  entries?: Map<string, ListHint>;
}
type BehaviorSourceToken = SourceToken & { hint?: ListHint; dateMember?: string };

function sourceContract(version: number): SourceContract | undefined {
  return version === BEHAVIOR_STUDIO_VERSION
    ? studioBehaviorLanguageContract()
    : behaviorLanguageContract(version);
}

export function behaviorSourceOffset(source: string, { line, column }: BehaviorLocation) {
  const starts = [
    0,
    ...Array.from(source.matchAll(/\r\n|\r|\n/gu), (match) => match.index + match[0].length),
  ];
  const lines = source.split(behaviorLineBreak);
  const index = Math.max(0, Math.min(line - 1, lines.length - 1));
  return starts[index] + Math.max(0, Math.min(column - 1, lines[index].length));
}

function words(line: string, allowDecimals = false, caseLabel = false) {
  return [...scanBehaviorLine(line, allowDecimals, false, caseLabel)].filter(
    ({ kind }) => kind !== 'space' && kind !== 'comment',
  );
}

function keyHandlerEvent(scope?: EditorScope) {
  if (scope === 'scene' || scope === 'module' || scope === 'parent') return;
  return studioScopedKeyEvent(scope);
}

function handlerEvent(
  token: BehaviorSourceToken | undefined,
  contract: SourceContract,
  scope?: EditorScope,
) {
  if (token?.kind === 'string' && contract.events.message) return 'message';
  if (contract.version === BEHAVIOR_STUDIO_VERSION) {
    if (studioClassicKeyPhase(token?.text)) return keyHandlerEvent(scope);
    const event = studioEventForAlias(token?.text);
    if (event) return event;
  }
  if (token && token.text !== 'message' && Object.hasOwn(contract.events, token.text))
    return token.text as BehaviorLanguageEventKind;
}

function startsAlias(head?: string, second?: string) {
  return (
    head?.toLowerCase() === 'on' && !!(studioEventForAlias(second) || studioClassicKeyPhase(second))
  );
}

function handlerAlias(event?: BehaviorLanguageEventKind, phase?: KeyPhase) {
  return phase ? classicKeyHandlers[phase] : studioAliasForEvent(event);
}

function recordKeyHeader(handlers: Set<string>, name?: string) {
  const phase = studioClassicKeyPhase(name);
  if (phase) handlers.add(classicKeyHandlers[phase]);
  else if (isStudioKeyEvent(name) && name !== 'primaryKey') handlers.add(name);
}

function endsAlias(alias?: string, head?: string, second?: string) {
  return (
    head?.toLowerCase() === 'end' &&
    !!alias &&
    (!second || second.toLowerCase() === alias.toLowerCase())
  );
}

function sourceActions(contract: SourceContract) {
  const actions = Object.values(contract.actions);
  const frame = contract.actions.gotoScoreFrame;
  if (frame)
    for (const syntax of ['go the frame', 'go to the frame']) actions.push({ ...frame, syntax });
  const play = contract.actions.playScore;
  if (play) actions.push({ ...play, syntax: 'resume score' });
  const seed = contract.actions.setRandomSeed;
  if (seed) actions.push({ ...seed, syntax: 'the randomSeed = seed' });
  const precision = contract.actions.setFloatPrecision;
  if (precision) actions.push({ ...precision, syntax: 'the floatPrecision = precision' });
  const delimiter = contract.actions.setItemDelimiter;
  if (delimiter)
    for (const syntax of ['set the itemDelimiter to delimiter', 'the itemDelimiter = delimiter'])
      actions.push({ ...delimiter, syntax });
  return actions;
}

// Registry brackets are independent. In particular a sound can have just
// an in point, just an out point, both or neither. Parse each spelling once.
const formsBySyntax = new Map<string, string[][]>();
function actionForms(syntax: string) {
  const cached = formsBySyntax.get(syntax);
  if (cached) return cached;
  const [before, ...groups] = syntax.split(' [');
  let forms = [words(before).map(({ text }) => text)];
  for (const group of groups) {
    const [optional, after = ''] = group.split(']');
    const parts = words(optional).map(({ text }) => text);
    const suffix = words(after).map(({ text }) => text);
    forms = [
      ...forms.map((form) => [...form, ...suffix]),
      ...forms.map((form) => [...form, ...parts, ...suffix]),
    ];
  }
  formsBySyntax.set(syntax, forms);
  return forms;
}

/** Registry syntax names an argument at its last occurrence, e.g. "set status of target to status". */
function argumentAt(parts: string[], index: number, args: object) {
  const word = parts[index];
  return Object.hasOwn(args, word) && parts.lastIndexOf(word) === index;
}

function actionPrefix(parts: string[], args: object) {
  const index = parts.findIndex((part, i) => part.startsWith('"') || argumentAt(parts, i, args));
  return parts.slice(0, index < 0 ? parts.length : index);
}

/** Command words such as width, layer and scene can also appear as variables. */
function highlightAction(
  tokens: BehaviorSourceToken[],
  parts: string[],
  args: object,
  commandWords: Set<BehaviorSourceToken>,
) {
  let index = 0;
  for (const [part, word] of parts.entries()) {
    if (!tokens[index]) return;
    if (word.startsWith('"')) {
      if (tokens[index].kind !== 'string') return;
      index++;
      continue;
    }
    if (!argumentAt(parts, part, args)) {
      if (tokens[index].text !== word) return;
      if (tokens[index].kind === 'word') commandWords.add(tokens[index]);
      index++;
      continue;
    }
    index = afterTerm(tokens, index);
    while (isExpressionOperator(tokens[index])) {
      if (!tokens[++index]) return;
      index = afterTerm(tokens, index);
    }
  }
}

// Only the classic switches can turn off both inputs and produce "none" in the event.
const timeoutFilters = studioTimeoutActivities.filter((activity) => activity !== 'none');

/** Timer words are contextual. In particular, "set timeout to value" can be an assignment. */
function highlightTimer(tokens: BehaviorSourceToken[], commandWords: Set<BehaviorSourceToken>) {
  const startTimer = tokens[0].text === 'start';
  const timeout = tokens[1].text === 'timeout';
  let index = 3;
  if (!timeout) {
    const name = startTimer ? 2 : 4;
    if (!tokens[name]) return;
    index = afterTerm(tokens, name);
    if (!tokens[index] || !(startTimer ? ['every', 'after'] : ['to']).includes(tokens[index].text))
      return;
    commandWords.add(tokens[index++]);
  }
  if (!tokens[index]) return;
  index = afterTerm(tokens, index);
  while (isArithmeticOperator(tokens[index])) {
    if (!tokens[++index]) return;
    index = afterTerm(tokens, index);
  }
  if (tokens[index]?.text !== 'ms') return;
  if (timeout) commandWords.add(tokens[1]);
  commandWords.add(tokens[index++]);
  if (timeout && tokens[index]?.text === 'using') {
    commandWords.add(tokens[index++]);
    if (tokens[index] && timeoutFilters.some((item) => item === tokens[index].text))
      commandWords.add(tokens[index]);
  }
  if (!startTimer) return;
  if (
    tokens[index]?.text === 'to' &&
    (tokens[index + 1]?.text === 'sprite' || tokens[index + 1]?.text === 'instance')
  ) {
    commandWords.add(tokens[index]);
    commandWords.add(tokens[index + 1]);
    index += 3;
  }
  if (tokens[index]?.text === 'handler') {
    commandWords.add(tokens[index++]);
    if (!tokens[index]) return;
    index = afterTerm(tokens, index);
  }
  if (tokens[index]?.text === 'persistent') commandWords.add(tokens[index]);
}

function variableType(scope: Scope, name: string) {
  for (let i = scope.blocks.length - 1; i >= 0; i--) {
    const type = scope.blocks[i].locals.get(name);
    if (type) return type;
  }
  return (
    scope.locals.get(name) ??
    (scope.currentFunction ? undefined : scope.parameters.get(name)) ??
    (!scope.currentFunction || scope.scriptKind === 'parent'
      ? scope.properties.get(name)
      : undefined)
  );
}

function hasVariable(scope: Scope, name: string) {
  return variableType(scope, name) !== undefined;
}

function introducesLocal(scope: Scope, target: BehaviorSourceToken, operator: string) {
  if (target?.kind !== 'word' || target.text.includes('.') || hasVariable(scope, target.text))
    return false;
  // An inaccessible movie variable cannot be introduced by "set … to".
  return (
    operator === '=' ||
    (operator === 'to' &&
      !studioSetTargets.has(target.text) &&
      !scope.parameters.has(target.text) &&
      !scope.properties.has(target.text) &&
      !scope.importedGlobals.has(target.text))
  );
}

function isList(type?: string): type is `list of ${StudioScalar}` {
  return !!type?.startsWith('list of ') && isCollectionType(type);
}

function symbolLiteral(token?: BehaviorSourceToken) {
  return token?.kind === 'symbol' && token.text.startsWith('#');
}

// Keep literal keys local to the declaration's block. Their types give the
// editor useful hints even though individual entries may change at runtime.
function listHint(token: BehaviorSourceToken | undefined, scope: Scope): ListHint | undefined {
  if (!token) return;
  if (token.hint) return token.hint;
  const type = variableType(scope, token.text);
  if (!type || !isLingoListType(type)) return;
  const names = [scope.locals, ...scope.blocks.map((block) => block.locals), scope.properties].find(
    (map) => map.has(token.text),
  );
  return (names && scope.lists.get(names)?.get(token.text)) ?? { type };
}

function listEntry(info: ListHint, key: string) {
  if (info.type === 'propList' && info.entries && /^\d+$/u.test(key))
    return [...info.entries.values()][Number(key) - 1];
  return info.entries?.get(key);
}

function literalHint(
  tokens: BehaviorSourceToken[],
  start: number,
  end: number,
  scope: Scope,
  depth = 0,
): ListHint & { type: SourceType } {
  const prop =
    tokens[start + 1]?.text === ':' ||
    (tokens[start + 1]?.text !== '[' && tokens[start + 2]?.text === ':');
  const entries = new Map<string, ListHint>();
  const type = prop ? 'propList' : 'list';
  if (depth >= LINGO_LIST_DEPTH) return { type };
  for (let i = start + 1; i < end - 1; i++) {
    const key = prop ? tokens[i].text : String(entries.size + 1);
    if (prop) i += 2;
    if (i >= end - 1) break;
    const item = tokens[i];
    let hint = listHint(item, scope) ?? {
      type: variableType(scope, item.text) ?? sourceLiteralType(item, true),
    };
    if (item.text === 'date' && tokens[i + 1]?.text === '(' && !scope.functions.has('date'))
      hint = { type: 'date' };
    if (item.text === '[') {
      const next = afterGroup(tokens, i);
      if (next < 0) break;
      hint = literalHint(tokens, i, next, scope, depth + 1);
    }
    entries.set(key, hint);
    while (i < end - 1 && tokens[i].text !== ',') {
      if (tokens[i].text === '(' || tokens[i].text === '[') {
        i = afterGroup(tokens, i);
        if (i < 0) return { type };
      } else i++;
    }
  }
  const first = entries.get('1')?.type;
  const typed = 'list of ' + first;
  if (!prop && isList(typed) && [...entries.values()].every((item) => item.type === first))
    return { type: typed };
  return { type, entries };
}

function declareVariable(
  scope: Scope,
  names: Map<string, SourceType>,
  name: string,
  type: SourceType,
  hint?: ListHint,
) {
  names.set(name, type);
  if (!hint?.entries || !isLingoListType(type)) return;
  const lists = scope.lists.get(names) ?? new Map<string, ListHint>();
  lists.set(name, { type, entries: hint.entries });
  scope.lists.set(names, lists);
}

function sourceLiteralType(token: BehaviorSourceToken, studio: boolean): SourceType | undefined {
  if (token.hint) return token.hint.type;
  if (token.kind === 'number') return token.text.includes('.') ? 'decimal' : 'number';
  if (token.kind === 'string') return 'text';
  if (['true', 'false'].includes(token.text)) return 'boolean';
  if (!studio) return;
  if (symbolLiteral(token)) return 'symbol';
  if (token.text === 'PI') return 'decimal';
  if (Object.hasOwn(studioTextConstants, token.text)) return 'text';
  if (Object.hasOwn(studioBooleanConstants, token.text)) return 'boolean';
  if (isList(token.text)) return token.text;
  return studioProperties.get(token.text) ?? chunkReads.get(token.text);
}

const studioProperties = new Map<string, SourceType>([
  ['the frameTempo', 'decimal'],
  ['the itemDelimiter', 'text'],
]);
const chunkNames = new Set<string>(studioTextChunks);
const chunkReads = new Map<string, SourceType>();
for (const name of studioTextChunks) {
  chunkReads.set(`the number of ${name}s in`, 'number');
  chunkReads.set(`the last ${name} of`, 'text');
}
const lastCharacterHint = 'Last character (text). Fixed during repeat.';
const functionWrites = Object.entries(studioTraceProperties);
const handlerWrites = [
  ...functionWrites,
  ...Object.entries(studioTimeoutProperties).filter(([name]) => name !== 'pauseState'),
];
const propertyHints = new Map([
  ['the frameTempo', 'Current Score tempo (decimal)'],
  ['the frame', 'Current Score frame (number)'],
  ['the milliseconds', 'Playback time in milliseconds (number)'],
  ['the ticks', 'Playback time in 1/60 seconds (number)'],
  ['the timer', 'Time since startTimer in 1/60 seconds (number)'],
  ['the timeoutLength', 'Inactivity interval in 1/60 seconds. Defaults to 10800 (number)'],
  ['the timeoutLapsed', 'Elapsed inactivity in 1/60 seconds (number)'],
  ['the timeoutMouse', 'Restart the inactivity clock on a pointer press (boolean)'],
  ['the timeoutKeyDown', 'Restart the inactivity clock on a key press (boolean)'],
  ['the timeoutPlay', 'Run the inactivity clock during a script pause (boolean)'],
  ['the timeoutScript', 'Named movie timeOut handler or EMPTY for the default (text)'],
  ['the pauseState', 'True during a script pause (boolean, read only)'],
  ['the systemDate', 'Calendar date and seconds in the playback time zone (date)'],
  ['the key', lastCharacterHint],
  ['the keyPressed', lastCharacterHint],
  ['the keyCode', 'Last Director key code (number). Fixed during repeat.'],
  ['the shiftDown', 'Shift is down (boolean)'],
  ['the controlDown', 'Control is down (boolean)'],
  ['the optionDown', 'Option or Alt is down (boolean)'],
  ['the commandDown', 'Command on macOS, Control on Windows or Linux (boolean)'],
  ['the randomSeed', 'Current random seed (number)'],
  ['the floatPrecision', 'Decimal display precision (number)'],
  ['the itemDelimiter', 'Separator between items (text)'],
  ['the trace', 'Trace each executed statement (boolean)'],
  ['the traceLoad', 'Cast loading detail from 0 to 2 (number)'],
  ['the traceLogFile', 'Log name up to 128 UTF-16 units without control characters (text)'],
]);
for (const [name, type] of Object.entries({
  ...studioClockProperties,
  ...studioKeyboardProperties,
  ...studioMathProperties,
  ...studioTraceProperties,
  ...studioTimeoutProperties,
})) {
  studioProperties.set(`the ${name}`, type);
  if (name === 'time' || name === 'date')
    for (const modifier of Object.keys(studioClockModifiers))
      studioProperties.set(`the ${modifier} ${name}`, type);
}

// Keep multi-word reads together when matching command arguments. At the
// cursor, return the part already typed so we only insert the missing words.
function groupStudioProperties(
  tokens: BehaviorSourceToken[],
  keywords?: Set<BehaviorSourceToken>,
  functions?: Set<BehaviorSourceToken>,
) {
  const first = tokens[0]?.text;
  if (['parameter', 'property', 'global', 'function'].includes(first)) return '';
  const start = first === 'set' ? 1 : 0;
  if (
    keywords &&
    tokens[start]?.text === 'the' &&
    handlerWrites.some(([name]) => name === tokens[start + 1]?.text) &&
    tokens[start + 2]?.text === (start ? 'to' : '=')
  ) {
    keywords.add(tokens[start]);
    keywords.add(tokens[start + 1]);
  }
  for (let i = 1; i < tokens.length; i++) {
    const token = tokens[i];
    if (token.text !== 'the') continue;
    if (first === 'go' && (i === 1 || (i === 2 && tokens[1].text === 'to'))) continue;
    if ((first === 'local' || first === 'set') && i === 1) continue;
    const modifier = tokens[i + 1]?.text;
    const length =
      modifier === 'number'
        ? 5
        : modifier === 'last'
          ? 4
          : modifier === 'sqrt' || Object.hasOwn(studioClockModifiers, modifier)
            ? 3
            : 2;
    const property = tokens.slice(i, i + length);
    let name = property.map(({ text }) => text).join(' ');
    if (name === 'the systemdate') name = 'the systemDate';
    if (!keywords && property.length < length) {
      tokens.splice(i);
      return name + ' ';
    }
    // Both prepositions are accepted. Offer one spelling for each read.
    if (length === 5) name = name.replace(/ of$/, ' in');
    if (length === 4) name = name.replace(/ in$/, ' of');
    if (!studioProperties.has(name) && !chunkReads.has(name) && name !== 'the sqrt of') continue;
    for (const word of property) {
      if (word.text === 'sqrt') functions?.add(word);
      else keywords?.add(word);
    }
    tokens.splice(i, length, { ...token, text: name });
  }
  return '';
}

const suffixes = new Set<string>([...studioNumericSuffixes, 'length', 'symbol', 'symbolP', 'ilk']);
const dateReaders = new Set(['getProp', 'getaProp', 'getAProp']);
const dateParts = new Set<string>(studioDateParts);
const listReads: ReadonlySet<string> = new Set([...studioListReaders, ...studioPropertyReaders]);
const propertyReads: ReadonlySet<string> = new Set(studioPropertyReaders);
const listCommands: ReadonlySet<string> = new Set([
  ...studioListCommands,
  ...studioPropertyCommands,
]);

function listSupports(type: SourceType, name: string) {
  if (type === 'propList') return !['add', 'append', 'addAt'].includes(name);
  if (['getaProp', 'getAProp', 'deleteProp'].includes(name)) return true;
  return isStudioListCommand(name) || studioListReaders.some((reader) => reader === name);
}

function linearReader(name: string) {
  return name === 'getaProp' || name === 'getAProp' ? 'getAt' : name;
}

function listArgs(name: string, type: SourceType) {
  if (['sort', 'count', 'duplicate', 'getLast', 'min', 'max'].includes(name)) return [];
  if (['setAt', 'addAt'].includes(name)) return ['position', 'value'];
  if (['getAt', 'getPropAt', 'deleteAt'].includes(name)) return ['position'];
  if (['addProp', 'setProp', 'setaProp', 'setAProp'].includes(name)) return ['key', 'value'];
  if (['getaProp', 'getAProp', 'deleteProp'].includes(name))
    return [type === 'propList' ? 'key' : 'position'];
  if (propertyReads.has(name) || (name === 'findPosNear' && type === 'propList')) return ['key'];
  return ['value'];
}

// Keep qualified names of imported functions intact. A typed list can use
// the same spelling as a module, but its method takes an implicit receiver.
function splitStudioMembers(token: BehaviorSourceToken, line: string, scope: Scope) {
  if (token.kind === 'word' && token.text.includes('.') && !scope.functions.has(token.text)) {
    const [name, member, extra] = token.text.split('.');
    const type = variableType(scope, name);
    if (
      type === 'propList' ||
      type === 'list' ||
      type === 'date' ||
      ((name === 'systemDate' || name === 'systemdate') &&
        /\bthe\s+$/u.test(line.slice(0, token.column - 1))) ||
      line[token.column - 2] === '.' ||
      (isList(type) && extra === undefined && (listCommands.has(member) || listReads.has(member)))
    ) {
      let column = token.column;
      return token.text
        .split(/(\.)/u)
        .filter(Boolean)
        .map((text) => {
          const member: BehaviorSourceToken = {
            kind: text === '.' ? 'symbol' : 'word',
            text,
            column,
          };
          column += text.length;
          return member;
        });
    }
  }
  return splitStudioNumericSuffixes(token, line);
}
const putPositions = ['into', 'before', 'after'];
const textComparisons = ['contains', 'starts'];

// An infix operator can also be the name of the second physics coordinate.
function followsValue(
  tokens: BehaviorSourceToken[],
  index: number,
  scope: Scope,
  operator: string,
) {
  const previous = tokens[index - 1];
  if (index < 2 || !previous) return false;
  const first = tokens[0].text;
  if (
    index > 2 &&
    (first === 'apply' || (first === 'set' && tokens[1].text === 'velocity')) &&
    (hasVariable(scope, operator) ||
      (tokens[index + 1]?.text === '(' && scope.functions.has(operator)))
  ) {
    let end = afterTerm(tokens, 2);
    while (end >= 0 && end < index && isArithmeticOperator(tokens[end]))
      end = afterTerm(tokens, end + 1);
    if (end === index) return false;
  }
  const name = previous.text;
  return (
    previous.kind === 'string' ||
    symbolLiteral(previous) ||
    previous.kind === 'number' ||
    name === ')' ||
    name === ']' ||
    name.startsWith('event.') ||
    hasVariable(scope, name) ||
    studioProperties.has(name) ||
    Object.hasOwn(studioTextConstants, name) ||
    Object.hasOwn(studioBooleanConstants, name) ||
    ['true', 'false', 'PI', 'VOID'].includes(name)
  );
}

type ChunkHint =
  | 'index'
  | 'propIndex'
  | 'dateIndex'
  | 'source'
  | 'count'
  | 'of'
  | 'to'
  | '..'
  | ']';

// A slice has the type of its text source. Keep just the source when
// matching completed arguments and report the next part of an unfinished slice.
function studioChunkTerms(
  tokens: BehaviorSourceToken[],
  scope: Scope,
  keywords?: Set<BehaviorSourceToken>,
  functions?: Set<BehaviorSourceToken>,
): ChunkHint | undefined {
  for (let i = 1; i < tokens.length; i++) {
    const token = tokens[i];
    if (chunkReads.has(token.text) && !tokens[i + 1]) return 'source';
    const dotted = tokens[i - 1].text === '.';
    if (
      !chunkNames.has(token.text) ||
      (i === 1 && ['local', 'set', 'draw'].includes(tokens[0].text)) ||
      (i === 2 && tokens[0].text === 'repeat' && tokens[1].text === 'with')
    )
      continue;
    if (dotted && tokens[i + 1]?.text === '.') {
      keywords?.add(token);
      if (!tokens[i + 2]) return 'count';
      if (tokens[i + 2].text === 'count') {
        functions?.add(tokens[i + 2]);
        // Like .length, .word.count reads a number from text.
        tokens.splice(i, 3, { ...token, text: 'length' });
      }
      continue;
    }
    if (
      dotted
        ? tokens[i + 1]?.text !== '['
        : (hasVariable(scope, token.text) && !startsChunkIndex(tokens[i + 1], tokens[i + 2])) ||
          (scope.functions.has(token.text) && tokens[i + 1]?.text === '(')
    )
      continue;
    let end = i + (dotted ? 2 : 1);
    if (!tokens[end]) return 'index';
    const range = dotted ? '..' : 'to';
    const close = dotted ? ']' : 'of';
    let extended = false;
    while (true) {
      end = afterTerm(tokens, end);
      if (end < 0) break;
      if (!tokens[end]) return extended ? close : range;
      if (tokens[end].text === range && !extended) {
        extended = true;
        if (!dotted) keywords?.add(tokens[end]);
      } else if (!isArithmeticOperator(tokens[end])) break;
      if (!tokens[++end]) return 'index';
    }
    if (tokens[end]?.text !== close) continue;
    keywords?.add(token);
    if (!dotted) {
      keywords?.add(tokens[end]);
      if (!tokens[end + 1]) return 'source';
    }
    const start = dotted ? i - 1 : i;
    tokens.splice(start, end - start + 1);
    i = start - 1;
  }
}

function receiverStart(tokens: BehaviorSourceToken[], end: number, scope: Scope) {
  let start = end - 1;
  if (tokens[start].text !== ')') return start;
  let depth = 1;
  while (start > 0 && depth) {
    const part = tokens[--start].text;
    if (part === ')') depth++;
    if (part === '(') depth--;
  }
  if (depth) return -1;
  return start > 1 && signatures(scope, tokens[start - 1].text).length ? start - 1 : start;
}

// The shorthand forms always use the builtin, even when the script declares
// a function with the same name. Preserve the original tokens for display.
function studioExpressionTerms(
  tokens: BehaviorSourceToken[],
  scope: Scope,
  keywords?: Set<BehaviorSourceToken>,
  functions?: Set<BehaviorSourceToken>,
) {
  const first = tokens[0]?.text;
  if (['function', 'parameter', 'property', 'global', 'use', 'instance', 'parent'].includes(first))
    return;
  const hint = studioChunkTerms(tokens, scope, keywords, functions);
  for (let i = 1; i < tokens.length; i++) {
    const token = tokens[i];
    if (!keywords && (token.text === '.' || token.text === '[')) {
      const base = tokens[i - 1];
      const info = listHint(base, scope);
      const dotted = token.text === '.';
      const member = tokens[i + 1]?.text;
      const target = i === 1 || (first === 'set' && i === 2);
      if (
        (!dotted || (target && member && dateParts.has(member.toLowerCase()))) &&
        termType(
          tokens,
          i - 1,
          scope,
          (t) => variableType(scope, t.text) ?? sourceLiteralType(t, true),
        ) === 'date'
      ) {
        const end = dotted ? i + 2 : afterGroup(tokens, i);
        if (end < 0) {
          if (!tokens[i + 1]) return 'dateIndex';
          if (afterTerm(tokens, i + 1) === tokens.length) return ']';
          continue;
        }
        const start = receiverStart(tokens, i, scope);
        if (start < 0) continue;
        tokens.splice(start, end - start, {
          ...base,
          text: 'date member',
          kind: 'word',
          dateMember: (member ?? '').replace(/^[#"]|["]$/gu, '').toLowerCase(),
          hint: { type: 'number' },
        });
        i = start;
        continue;
      }
      if (info && info.type && isLingoListType(info.type)) {
        const key = tokens[i + 1]?.text;
        const end = dotted ? i + 2 : afterGroup(tokens, i);
        if (!dotted && end < 0) {
          if (!key) return info.type === 'propList' ? 'propIndex' : 'index';
          if (afterTerm(tokens, i + 1) === tokens.length) return ']';
          continue;
        }
        if (
          !dotted ||
          (key &&
            info.type === 'propList' &&
            !listReads.has(key) &&
            !listCommands.has(key) &&
            !suffixes.has(key))
        ) {
          const entry = listEntry(info, dotted ? '#' + key : key) ?? {};
          const text = tokens
            .slice(i - 1, end)
            .map((part) => part.text)
            .join('');
          tokens.splice(i - 1, end - i + 1, { ...base, text, hint: entry });
          i--;
          continue;
        }
      }
    }
    // Collapse completed list literals for argument matching. The commas
    // belong to the list, even when it is nested inside a function call.
    if (
      !keywords &&
      (token.text === '[' ||
        (token.text === 'list' && tokens[i + 1]?.text === '(' && !scope.functions.has('list')))
    ) {
      const previous = tokens[i - 1];
      const indexed =
        token.text === '[' &&
        isList(variableType(scope, previous.text) ?? sourceLiteralType(previous, true));
      const target = indexed && (i === 1 || (i === 2 && first === 'set'));
      if (!target && tokens[i - 1].text !== 'sprites') {
        const start = token.text === '[' ? i : i + 1;
        const end = afterGroup(tokens, start);
        if (indexed) {
          if (end < 0) {
            if (!tokens[i + 1]) return 'index';
            if (afterTerm(tokens, i + 1) === tokens.length) return ']';
          }
          if (end > 0) {
            tokens[end - 1] = { ...token, text: ')' };
            tokens.splice(
              i - 1,
              2,
              { ...token, kind: 'word', text: '.getAt' },
              { ...token, text: '(' },
              tokens[i - 1],
              { ...token, text: ',' },
            );
            i += 2;
          }
        } else if (end > 0) {
          const literal = literalHint(tokens, start, end, scope);
          tokens.splice(i, end - i, { ...token, kind: 'word', text: literal.type, hint: literal });
        }
      }
    }
    if (
      (token.text === 'PI' ||
        token.text === 'VOID' ||
        Object.hasOwn(studioBooleanConstants, token.text) ||
        Object.hasOwn(studioTextConstants, token.text)) &&
      !(first === 'local' && i === 1) &&
      !hasVariable(scope, token.text) &&
      tokens[i + 1]?.text !== '('
    )
      keywords?.add(token);
    if (
      (token.text === 'mod' ||
        textComparisons.includes(token.text) ||
        (first === 'put' && putPositions.includes(token.text))) &&
      followsValue(tokens, i, scope, token.text)
    ) {
      keywords?.add(token);
      tokens[i] = { ...token, kind: 'symbol' };
    }
    // sqrt preserves its operand's numeric type.
    if (token.text === 'the sqrt of' && tokens[i + 1]) {
      tokens.splice(i--, 1);
      continue;
    }
    if (token.text !== '.') continue;
    const suffix = tokens[i + 1];
    if (!suffix) continue;
    const datePart = dateParts.has(suffix.text.toLowerCase());
    if (!suffixes.has(suffix.text) && !listReads.has(suffix.text) && !datePart) continue;
    functions?.add(suffix);
    // Assignments need the receiver and member separately at the caret.
    if (datePart && (i === 1 || (i === 2 && first === 'set'))) continue;
    const name = { ...suffix, text: '.' + suffix.text };
    const start = receiverStart(tokens, i, scope);
    if (start < 0) continue;
    const receiver = tokens.slice(start, i);
    if (tokens[i + 2]?.text === '(' && listReads.has(suffix.text)) {
      const comma = tokens[i + 3]?.text === ')' ? [] : [{ ...token, text: ',' }];
      tokens.splice(start, i + 3 - start, name, tokens[i + 2], ...receiver, ...comma);
      i = start + receiver.length + 1;
      continue;
    }
    if (tokens[start].text !== '(') {
      receiver.unshift({ ...token, text: '(' });
      receiver.push({ ...token, text: ')' });
    }
    tokens.splice(start, i + 2 - start, name, ...receiver);
    i = start + receiver.length;
  }
  if (!keywords) groupDateArithmetic(tokens, scope);
  return hint;
}

// The count in "repeat while + 1" can be an existing variable named while.
function whileLoop(tokens: BehaviorSourceToken[], scope: Scope) {
  if (tokens[0]?.text !== 'repeat' || tokens[1]?.text !== 'while') return false;
  return !hasVariable(scope, 'while') && !(tokens[2]?.text === '(' && scope.functions.has('while'));
}

function withLoop(tokens: BehaviorSourceToken[]) {
  return (
    tokens[0]?.text === 'repeat' &&
    tokens[1]?.text === 'with' &&
    tokens[2]?.kind === 'word' &&
    (tokens[3]?.text === '=' || tokens[3]?.text === 'in')
  );
}

function loopControl(token?: BehaviorSourceToken) {
  return token?.text === 'exit' || token?.text === 'next';
}

function caseHeader(tokens: BehaviorSourceToken[]) {
  return tokens[0]?.text === 'case' && !['=', '.', '['].includes(tokens[1]?.text);
}

// Commas and colons in lists, property lists and calls are part of the expression.
function caseLabelSize(tokens: BehaviorSourceToken[], block?: Block) {
  if (block?.kind !== 'case' || !tokens.length) return 0;
  if (tokens[0].text === 'otherwise' && !['=', '[', '.'].includes(tokens[1]?.text))
    return tokens[1]?.text === ':' ? 2 : 1;
  let depth = 0;
  const colon = tokens.findIndex(({ text }) => {
    if (['(', '[', '{'].includes(text)) depth++;
    if ([')', ']', '}'].includes(text)) depth--;
    return depth === 0 && text === ':';
  });
  return colon > 0 ? colon + 1 : 0;
}

// Each inline command has the same argument grammar as a command on a fresh line.
// Keep token identities so highlighting and replacements refer to the original source.
function branchParts(tokens: BehaviorSourceToken[], labelSize = 0) {
  const parts: BehaviorSourceToken[][] = [];
  let openIfs = 0;
  let start = 0;
  function split(end: number) {
    parts.push(tokens.slice(start, end));
    start = end;
  }
  if (labelSize) split(labelSize);
  if (tokens[start]?.text === 'else') split(start + 1);
  // A nested inline if consumes the nearest else first.
  for (let i = start; i < tokens.length; i++) {
    if (tokens[i].text === 'then' && tokens[start]?.text === 'if') {
      split(i + 1);
      openIfs++;
    } else if (openIfs && tokens[i].text === 'else') {
      split(i);
      split(i + 1);
      openIfs--;
    }
  }
  parts.push(tokens.slice(start));
  const playsDone = parts.some(([a, b]) => a?.text === 'play' && b?.text === 'done');
  return { parts, openIfs, playsDone };
}

// These names were legal before Studio gained logical expressions. An infix
// `or` follows a complete operand, while `not` must start one.
function logicalWords(tokens: BehaviorSourceToken[], scope: Scope) {
  const operators = new Set<BehaviorSourceToken>();
  const first = tokens[0]?.text;
  if (['function', 'parameter', 'property', 'global', 'use', 'instance', 'parent'].includes(first))
    return operators;
  const shadowed = hasVariable(scope, 'not');
  // Outside calls and groups the expression begins after a command's
  // target. A sprite channel or a physics coordinate can be called or.
  let expression = first === 'if' || first === 'return' || first === 'put' || caseHeader(tokens);
  let depth = 0;
  let operand = false;
  for (let i = 1; i < tokens.length; i++) {
    const token = tokens[i];
    const next = tokens[i + 1]?.text;
    if (token.text === '(') depth++;
    if (token.text === ')') depth--;
    if (!depth && !expression) {
      expression =
        (i === 1 && whileLoop(tokens, scope)) ||
        (first === 'local' && token.text === '=') ||
        (first === 'set' && token.text === 'to') ||
        (first === 'send' && token.text === 'with') ||
        (['puppetSprite', 'call', 'callAncestor'].includes(first) && token.text === ',');
      operand = false;
      continue;
    }
    if (
      token.text === 'and' ||
      (token.text === 'or' && operand) ||
      (token.text === 'not' &&
        !operand &&
        !shadowed &&
        !(next === '(' && scope.functions.has('not')))
    ) {
      operators.add(token);
      operand = false;
    } else {
      operand =
        token.text === ')' ||
        token.kind === 'number' ||
        token.kind === 'string' ||
        symbolLiteral(token) ||
        (token.kind === 'word' && !['to', 'with', 'into', 'of'].includes(token.text));
    }
  }
  return operators;
}

export function highlightBehaviorSource(
  source: string,
  version: number,
  studioScope?: EditorScope,
) {
  const contract = sourceContract(version);
  if (!contract) return source.split(behaviorLineBreak).map((text) => [{ text }]);
  const types = new Set<string>(contract.parameterTypes);
  const actions = sourceActions(contract);
  const studio = version === BEHAVIOR_STUDIO_VERSION;
  const logicalScope = studio ? readScope([], contract, []) : undefined;
  let event: BehaviorLanguageEventKind | undefined;
  const highlightPart = (
    content: BehaviorSourceToken[],
    isLabel: boolean,
    commandWords: Set<BehaviorSourceToken>,
    typeWords: Set<BehaviorSourceToken>,
    functionNames: Set<BehaviorSourceToken>,
  ) => {
    const [head, second] = content;
    if (logicalScope) {
      if (isLabel) {
        if (head.text === 'otherwise' || logicalScope.blocks.at(-1)?.selector?.leadingOf)
          commandWords.add(head);
      } else if (caseHeader(content)) {
        commandWords.add(head);
        if (content.length > 2 && content.at(-1)?.text === 'of') commandWords.add(content.at(-1)!);
      } else if (head?.text === 'end' && second?.text === 'case') commandWords.add(second);
      for (const word of logicalWords(content, logicalScope)) commandWords.add(word);
      if (whileLoop(content, logicalScope)) commandWords.add(second);
      if (withLoop(content)) {
        commandWords.add(second);
        if (content[3]?.text === 'in') commandWords.add(content[3]);
        if (content[3]?.text === '=')
          for (const [index, word] of content.entries())
            if (
              index > 4 &&
              word.text === 'down' &&
              content[index + 1]?.text === 'to' &&
              !isArithmeticOperator(content[index - 1])
            )
              commandWords.add(word);
      }
      if (loopControl(head) && second?.text === 'repeat') commandWords.add(head);
      // Capture names before grouping ranges such as word max(1, n) of title.
      for (const [index, token] of content.entries())
        if (token.kind === 'word' && content[index + 1]?.text === '(') functionNames.add(token);
      if (['parameter', 'property', 'global'].includes(head?.text)) {
        const literal = content.at(-1);
        if (
          literal &&
          content.at(-2)?.text === '=' &&
          (literal.text === 'PI' ||
            Object.hasOwn(studioTextConstants, literal.text) ||
            Object.hasOwn(studioBooleanConstants, literal.text))
        )
          commandWords.add(literal);
      }
      if (!hasVariable(logicalScope, 'the'))
        groupStudioProperties(content, commandWords, functionNames);
      studioExpressionTerms(content, logicalScope, commandWords, functionNames);
    }
    if (studio) {
      if (
        head &&
        !second &&
        (studioVariableCommands.some((name) => name === head.text) ||
          head.text === 'pause' ||
          head.text === 'continue')
      )
        commandWords.add(head);
      if (head && listCommands.has(head.text) && second?.kind === 'word') commandWords.add(head);
      if (content[1]?.text === '.' || content[1]?.text === '[') {
        const method = content.findIndex(
          (token, i) =>
            listCommands.has(token.text) &&
            content[i - 1]?.text === '.' &&
            content[i + 1]?.text === '(',
        );
        if (method >= 0) commandWords.add(content[method]);
      }
      if (
        head &&
        [
          'function',
          'return',
          'module',
          'parent',
          'use',
          'instance',
          'global',
          'clearGlobals',
          'put',
          'delete',
          'call',
          'callAncestor',
          'pass',
          'stopEvent',
        ].includes(head.text)
      )
        commandWords.add(head);
      if (head?.text === 'parent' && second?.text === 'extends') commandWords.add(second);
      if (head?.text === 'instance' && content[3]?.text === 'new') commandWords.add(content[3]);
      if (head?.text === 'send' && content[2]?.text === 'to') {
        const target = content[3];
        if (target?.text === 'sprite' || target?.text === 'sprites' || target?.text === 'all') {
          commandWords.add(target);
          if (target.text === 'all' && content[4]?.text === 'sprites') commandWords.add(content[4]);
          const suffix =
            target.text === 'sprites' ? content.findIndex(({ text }) => text === ']') + 1 : 5;
          if (content[suffix]?.text === 'with') commandWords.add(content[suffix]);
          const into = content.at(-2);
          if (
            into?.text === 'into' &&
            content.length >= suffix + 2 &&
            content.at(-1)?.kind === 'word'
          )
            commandWords.add(into);
        }
      }
      if (head?.text === 'end' && second?.text === 'function') commandWords.add(second);
      for (const [index, token] of content.entries()) {
        if (token.text !== 'as') continue;
        const type = content[index + 1];
        if (
          type &&
          (type.text === 'decimal' ||
            type.text === 'date' ||
            type.text === 'symbol' ||
            type.text === 'propList' ||
            isGeometryType(type.text))
        )
          typeWords.add(type);
        if (type?.text !== 'list' && type?.text !== 'map') continue;
        typeWords.add(type);
        if (content[index + 2]?.text === 'of') {
          commandWords.add(content[index + 2]);
          if (['decimal', 'symbol'].includes(content[index + 3]?.text))
            typeWords.add(content[index + 3]);
        }
      }
    }
    if (event) {
      for (const command of actions) {
        if (!command.events.includes(event)) continue;
        const forms = actionForms(command.syntax);
        const prefix = actionPrefix(forms[0], command.arguments);
        const vector = Object.hasOwn(command.arguments, 'vectorName');
        if (vector && head?.text === 'set' && content[2]?.text === 'to') continue;
        if (prefix.every((part, index) => content[index]?.text === part)) {
          if (
            command === contract.actions.createScene ||
            command === contract.actions.keyframePosition ||
            command === contract.actions.setPan ||
            command === contract.actions.setTilt ||
            command === contract.actions.setFieldOfView ||
            command === contract.actions.setPanoramaNode ||
            command === contract.actions.enableHotspot ||
            command === contract.actions.setDirectToStage ||
            command === contract.actions.setSpriteDirectToStage ||
            command === contract.actions.setChannelDirectToStage ||
            command === contract.actions.setTrackEnabled ||
            command === contract.actions.setGifFrame ||
            command === contract.actions.setChannelGifFrame ||
            command === contract.actions.setMovieRate ||
            command === contract.actions.setMovieTime ||
            command === contract.actions.setMovieStartTime ||
            command === contract.actions.setMovieStopTime ||
            prefix.includes('sound') ||
            head?.text === 'place' ||
            (studio &&
              (head?.text === 'draw' || vector || Object.hasOwn(command.arguments, 'bitmapName')))
          ) {
            const args = { ...command.arguments, ...command.optionalArguments };
            for (const parts of forms) highlightAction(content, parts, args, commandWords);
          }
          if (
            command === contract.actions.startTimer ||
            command === contract.actions.setTimeout ||
            command === contract.actions.setTimerPeriod
          )
            highlightTimer(content, commandWords);
          if (command === contract.actions.setTimeout) continue;
          content.slice(0, prefix.length).forEach((token) => commandWords.add(token));
        }
      }
    }
  };
  return source.split(behaviorLineBreak).map((line) => {
    const block = logicalScope?.blocks.at(-1);
    const raw = [...scanBehaviorLine(line, studio, false, block?.kind === 'case')];
    const tokens =
      logicalScope && line.includes('.')
        ? raw.flatMap((token) => splitStudioMembers(token, line, logicalScope))
        : raw;
    const content = tokens.filter(({ kind }) => kind !== 'space' && kind !== 'comment');
    const [head, second] = content;
    const opening = head?.text === 'on' || (studio && startsAlias(head?.text, second?.text));
    if (opening) event = handlerEvent(second, contract, studioScope);
    const closing = endsAlias(
      handlerAlias(event, logicalScope?.keyPhase),
      head?.text,
      second?.text,
    );
    const context = event ? contract.events[event] : undefined;
    const commandWords = new Set<BehaviorSourceToken>();
    const typeWords = new Set<BehaviorSourceToken>();
    const functionNames = new Set<BehaviorSourceToken>();
    const labelSize = caseLabelSize(content, block);
    const parts = studio ? branchParts(content, labelSize).parts : [content];
    if (studio && (opening || closing)) commandWords.add(head);
    parts.forEach((part, index) =>
      highlightPart(part, index === 0 && labelSize > 0, commandWords, typeWords, functionNames),
    );
    if (logicalScope) readScope([line], contract, [], studioScope, logicalScope);
    if ((head?.text === 'end' && !second) || closing) event = undefined;
    return tokens.map((token) => {
      const { kind, text } = token;
      if (studio && symbolLiteral(token)) return { kind: 'string', text };
      if (commandWords.has(token) || (studio && isConcatenation(token)))
        return { kind: 'keyword', text };
      if (typeWords.has(token) || (text !== 'decimal' && types.has(text)))
        return { kind: 'type', text };
      if ((opening || closing) && token === second && context) return { kind: 'event', text };
      if (context && Object.hasOwn(context.fields, text)) return { kind: 'field', text };
      if (contract.keywords.has(text)) return { kind: 'keyword', text };
      if (functionNames.has(token)) return { kind: 'function', text };
      return { kind, text };
    });
  });
}

interface Candidate {
  label: string;
  detail?: string;
  cursor?: number;
}

export interface BehaviorCompletion extends Candidate {
  from: number;
  to: number;
}

interface Block {
  kind: 'if' | 'repeat' | 'case';
  otherwise?: boolean;
  playDoneInBranch?: boolean;
  locals: Map<string, SourceType>;
  selector?: { name?: string; type?: SourceType; leadingOf: boolean };
  branch?: 'inline' | 'pending' | 'multiline';
}

interface Scope {
  event?: BehaviorLanguageEventKind;
  keyPhase?: KeyPhase;
  keyHandlers: Set<string>;
  scoreNames?: { scenes: string[]; placements: string[] };
  scriptKind?: StudioScriptKind;
  hasHandler: boolean;
  hasDeclaration: boolean;
  endsWithPlayDone?: boolean;
  functions: Map<string, FunctionSignature>;
  currentFunction?: FunctionSignature;
  blocks: Block[];
  inlineIf?: 'if' | 'guard';
  locals: Map<string, SourceType>;
  parameters: Map<string, BehaviorParameterType>;
  bindingTargets: string[];
  instances: string[];
  properties: Map<string, SourceType>;
  importedGlobals: Set<string>;
  lists: WeakMap<Map<string, SourceType>, Map<string, ListHint>>;
  symbols: Set<string>;
}

interface FunctionSignature {
  args: Map<string, SourceType>;
  result: SourceType;
  parent?: boolean;
}

function declaredType(
  tokens: BehaviorSourceToken[],
  index: number,
  contract: SourceContract,
): { type: DeclaredType; end: number } | undefined {
  const type = tokens[index]?.text;
  if (
    contract.version === BEHAVIOR_STUDIO_VERSION &&
    (isGeometryType(type) || type === 'date' || type === 'symbol')
  )
    return { type, end: index + 1 };
  if (contract.version === BEHAVIOR_STUDIO_VERSION && tokens[index + 1]?.text === 'of') {
    const collection = `${type} of ${tokens[index + 2]?.text}`;
    if (isCollectionType(collection)) return { type: collection, end: index + 3 };
  }
  if (contract.version === BEHAVIOR_STUDIO_VERSION && isLingoListType(type))
    return { type, end: index + 1 };
  const scalar = contract.parameterTypes.find((candidate) => candidate === type);
  if (scalar) return { type: scalar, end: index + 1 };
}

function functionSignature(tokens: BehaviorSourceToken[], contract: SourceContract) {
  if (tokens[1]?.kind !== 'word' || tokens[2]?.text !== '(') return;
  const args = new Map<string, SourceType>();
  let index = 3;
  while (tokens[index]?.text !== ')') {
    const name = tokens[index];
    if (name?.kind !== 'word' || tokens[index + 1]?.text !== 'as') return;
    const arg = declaredType(tokens, index + 2, contract);
    if (!arg) return;
    args.set(name.text, arg.type);
    index = arg.end;
    if (tokens[index]?.text === ',') index++;
  }
  if (tokens[index + 1]?.text !== 'as') return;
  const result = declaredType(tokens, index + 2, contract);
  if (result) return { args, result: result.type };
}

/** Oldest ancestor first. Incomplete drafts may have missing or cyclic references. */
export function studioScriptLineage(
  script: StudioScriptSource,
  definitions: readonly StudioScriptSource[],
) {
  const chain = [script];
  if (studioScriptKind(script.source) !== 'parent') return chain;
  const seen = new Set([script.id]);
  while (true) {
    const ref = studioScriptReferences(chain[0].source).find(({ inherited }) => inherited);
    if (!ref || seen.has(ref.id)) break;
    const base = definitions.find(({ id }) => id === ref.id);
    if (!base || base.version !== script.version || studioScriptKind(base.source) !== 'parent')
      break;
    seen.add(base.id);
    chain.unshift(base);
  }
  return chain;
}

function readImport(
  scope: Scope,
  reference: StudioScriptReference,
  definitions: readonly StudioScriptSource[],
  contract: SourceContract,
) {
  const saved = definitions.find(({ id }) => id === reference.id);
  if (
    !saved ||
    saved.version !== contract.version ||
    studioScriptKind(saved.source) !== reference.kind
  )
    return;
  const instance = reference.kind === 'parent' && !reference.inherited;
  for (const script of studioScriptLineage(saved, definitions)) {
    for (const line of script.source.split(behaviorLineBreak)) {
      const parts = words(line, true);
      if (parts[0]?.text === 'global' && parts[1]?.kind === 'word' && parts[2]?.text === 'as')
        scope.importedGlobals.add(parts[1].text);
      if (reference.inherited && parts[0]?.text === 'property' && parts[2]?.text === 'as') {
        const declaration = declaredType(parts, 3, contract);
        if (declaration) scope.properties.set(parts[1].text, declaration.type);
      }
      if (parts[0]?.text !== 'function') continue;
      const signature = functionSignature(parts, contract);
      if (!signature) continue;
      const method = { ...signature, parent: instance };
      scope.functions.set(`${reference.alias}.${parts[1].text}`, method);
      if (reference.inherited) scope.functions.set(parts[1].text, method);
      if (instance && script !== saved)
        scope.functions.set(`${reference.alias}.ancestor.${parts[1].text}`, method);
    }
  }
}

function readLoopCounter(
  tokens: BehaviorSourceToken[],
  line: string,
  scope: Scope,
  body: Map<string, SourceType>,
) {
  const name = tokens[2].text;
  const current = variableType(scope, name);
  if (current && current !== 'dynamic') return;
  // The counter survives end repeat. Inside the body its source tells us more
  // than the value after a potentially empty list or a subsequent iteration.
  const enclosing = scope.blocks.at(-1)?.locals ?? scope.locals;
  if (tokens[3].text === '=') {
    (current ? body : enclosing).set(name, 'number');
    return;
  }
  const rhs = tokens.slice(3).flatMap((token) => splitStudioMembers(token, line, scope));
  groupStudioProperties(rhs);
  studioExpressionTerms(rhs, scope);
  const type = termType(
    rhs,
    rhs.length - 1,
    scope,
    (token) => variableType(scope, token.text) ?? sourceLiteralType(token, true),
  );
  if (!current) enclosing.set(name, 'dynamic');
  if (isList(type)) body.set(name, studioListCommandArgs('add', type)[0]);
}

function nextBranch(scope: Scope, block: Block, otherwise: boolean) {
  block.otherwise = otherwise;
  block.playDoneInBranch ||= scope.endsWithPlayDone;
  block.locals = new Map();
  scope.endsWithPlayDone = false;
}

function inferredType(tokens: BehaviorSourceToken[], scope: Scope, contract: SourceContract) {
  const fields = scope.event && contract.events[scope.event]?.fields;
  return termType(
    tokens,
    tokens.length - 1,
    scope,
    (token) =>
      variableType(scope, token.text) ??
      (fields && Object.hasOwn(fields, token.text) ? fields[token.text] : undefined) ??
      sourceLiteralType(token, true),
  );
}

function readCaseSelector(
  tokens: BehaviorSourceToken[],
  line: string,
  scope: Scope,
  contract: SourceContract,
) {
  const leadingOf = tokens.length < 3 || tokens.at(-1)?.text !== 'of';
  const selector = (leadingOf ? tokens : tokens.slice(0, -1)).flatMap((token) =>
    splitStudioMembers(token, line, scope),
  );
  if (!hasVariable(scope, 'the')) groupStudioProperties(selector);
  studioExpressionTerms(selector, scope);
  const type = inferredType(selector, scope, contract);
  const name = selector.filter(({ text }) => text !== '(' && text !== ')');
  return { leadingOf, type, name: name.length === 2 ? name[1].text : undefined };
}

function readScope(
  lines: string[],
  contract: SourceContract,
  definitions: readonly StudioScriptSource[],
  studioScope?: EditorScope,
  scope: Scope = {
    hasHandler: false,
    hasDeclaration: false,
    functions: new Map(),
    blocks: [],
    locals: new Map(),
    parameters: new Map(),
    bindingTargets: [],
    instances: [],
    properties: new Map(),
    importedGlobals: new Set(),
    lists: new WeakMap(),
    symbols: new Set(),
    keyHandlers: new Set(),
  },
): Scope {
  for (const line of lines) {
    const block = scope.blocks.at(-1);
    const studio = contract.version === BEHAVIOR_STUDIO_VERSION;
    const tokens = words(line, studio, block?.kind === 'case');
    if (!tokens.length) continue;
    for (const token of tokens) if (symbolLiteral(token)) scope.symbols.add(token.text);
    const [head, second, separator] = tokens.map(({ text }) => text);
    const closing = endsAlias(handlerAlias(scope.event, scope.keyPhase), head, second);
    const inlineIf = scope.inlineIf;
    scope.inlineIf = undefined;
    if (studio && (scope.event || scope.currentFunction)) {
      const labelSize = caseLabelSize(tokens, block);
      if (labelSize && block) {
        nextBranch(scope, block, head === 'otherwise');
        block.branch = tokens.length > labelSize ? 'inline' : 'pending';
        scope.endsWithPlayDone = branchParts(tokens, labelSize).playsDone;
        continue;
      }
      if (block?.branch === 'pending') block.branch = 'multiline';
      if (caseHeader(tokens)) {
        const selector = readCaseSelector(tokens, line, scope, contract);
        scope.blocks.push({ kind: 'case', locals: new Map(), selector });
        continue;
      }
      // An inline if ends at the newline unless an else follows it. A chain
      // of else-if clauses shares one end if and each has a fresh local scope.
      if (head === 'if' || head === 'else') {
        const { parts, openIfs, playsDone } = branchParts(tokens);
        if (head === 'if' && parts[1]?.length) {
          if (openIfs) scope.inlineIf = loopControl(parts[1][0]) ? 'guard' : 'if';
          scope.endsWithPlayDone ||= playsDone;
          continue;
        }
        if (head === 'else') {
          // A pre-existing one-line repeat guard leaves a bare outer else alone.
          const outer = inlineIf === 'guard' && !second && block?.kind === 'if' && !block.otherwise;
          if (inlineIf && !outer) scope.blocks.push({ kind: 'if', locals: new Map() });
          const current = scope.blocks.at(-1);
          if (current?.kind === 'if' && !current.otherwise) {
            nextBranch(scope, current, second !== 'if' || !openIfs);
            current.branch = parts.at(-1)!.length ? 'inline' : 'multiline';
            scope.endsWithPlayDone = playsDone;
          }
          continue;
        }
      }
    }
    if (contract.version === BEHAVIOR_STUDIO_VERSION && !scope.hasDeclaration) {
      if (head === 'module' || head === 'parent') scope.scriptKind = head;
      if (head === 'use' || head === 'instance' || head === 'parent') {
        const [reference] = studioScriptReferences(line);
        if (reference) {
          if (reference.kind === 'parent' && !reference.inherited)
            scope.instances.push(reference.alias);
          readImport(scope, reference, definitions, contract);
        }
      } else if (head && head !== 'module') scope.hasDeclaration = true;
    }
    if (contract.version === BEHAVIOR_STUDIO_VERSION && head === 'function') {
      scope.currentFunction = functionSignature(tokens, contract);
      if (scope.currentFunction) scope.functions.set(second, scope.currentFunction);
      scope.locals = new Map(scope.currentFunction?.args);
      scope.blocks = [];
    } else if (
      head === 'on' ||
      (contract.version === BEHAVIOR_STUDIO_VERSION && startsAlias(head, second))
    ) {
      scope.hasHandler = true;
      scope.event = handlerEvent(tokens[1], contract, studioScope);
      scope.keyPhase = isStudioKeyEvent(scope.event) ? studioClassicKeyPhase(second) : undefined;
      if (studio) recordKeyHeader(scope.keyHandlers, second);
      scope.scoreNames = scope.event === 'run' ? { scenes: [], placements: [] } : undefined;
      scope.endsWithPlayDone = false;
      scope.currentFunction = undefined;
      scope.blocks = [];
      scope.locals = new Map();
    } else if (head === 'end' || closing) {
      if (second && scope.blocks.at(-1)?.kind === second) {
        const closed = scope.blocks.pop();
        if (closed?.playDoneInBranch) scope.endsWithPlayDone = true;
      }
      if (!second || closing || (scope.currentFunction && second === 'function')) {
        scope.event = undefined;
        scope.keyPhase = undefined;
        scope.endsWithPlayDone = false;
        scope.currentFunction = undefined;
        scope.blocks = [];
        scope.locals = new Map();
      }
    } else if (head === 'else') {
      const block = scope.blocks.at(-1);
      if (block?.kind === 'if' && !block.otherwise) nextBranch(scope, block, true);
    } else if (
      head === 'play' &&
      second === 'done' &&
      scope.event &&
      contract.actions.playDone?.events.includes(scope.event)
    ) {
      scope.endsWithPlayDone = true;
    } else if (
      (scope.event || scope.currentFunction) &&
      (head === 'if' || (head === 'repeat' && contract.repeatCount !== undefined))
    ) {
      const locals = new Map<string, SourceType>();
      if (contract.version === BEHAVIOR_STUDIO_VERSION) {
        if (withLoop(tokens)) readLoopCounter(tokens, line, scope, locals);
      }
      scope.blocks.push({ kind: head, locals });
    } else if (separator === 'as' && tokens[1]?.kind === 'word') {
      const declaration = declaredType(tokens, 3, contract);
      if (!declaration) continue;
      const { type, end } = declaration;
      const hint =
        isLingoListType(type) && tokens[end + 1]?.text === '['
          ? literalHint(tokens, end + 1, tokens.length, scope)
          : undefined;
      if (
        head === 'parameter' &&
        !scope.hasHandler &&
        type !== 'symbol' &&
        type !== 'date' &&
        !isLingoListType(type) &&
        !isCollectionType(type) &&
        !isGeometryType(type)
      ) {
        scope.parameters.set(second, type);
        if (type === 'text' && !tokens[end]) scope.bindingTargets.push(second);
      }
      if (
        (head === 'property' ||
          (head === 'global' && contract.version === BEHAVIOR_STUDIO_VERSION)) &&
        !scope.hasHandler &&
        (isCollectionType(type) ||
          isLingoListType(type) ||
          isGeometryType(type) ||
          type === 'date' ||
          type === 'symbol' ||
          contract.properties?.types.some((entry) => entry === type))
      )
        declareVariable(scope, scope.properties, second, type, hint);
      if (
        head === 'local' &&
        (scope.event || scope.currentFunction) &&
        contract.keywords.has('local') &&
        tokens[end]?.text === '=' &&
        tokens[end + 1]
      )
        declareVariable(scope, scope.blocks.at(-1)?.locals ?? scope.locals, second, type, hint);
    } else if (
      contract.version === BEHAVIOR_STUDIO_VERSION &&
      (scope.event || scope.currentFunction) &&
      (second === '=' || (head === 'set' && (separator === '=' || separator === 'to')))
    ) {
      const name = tokens[head === 'set' ? 1 : 0];
      if (!introducesLocal(scope, name, head === 'set' ? separator : second)) continue;
      // Include the separator so postfix and list inference can see the first operand.
      const rhs = tokens
        .slice(head === 'set' ? 2 : 1)
        .flatMap((token) => splitStudioMembers(token, line, scope));
      groupStudioProperties(rhs);
      studioExpressionTerms(rhs, scope);
      const type = inferredType(rhs, scope, contract);
      if (type)
        declareVariable(
          scope,
          scope.blocks.at(-1)?.locals ?? scope.locals,
          name.text,
          type,
          listHint(rhs[1], scope),
        );
    } else if (
      contract.version === BEHAVIOR_STUDIO_VERSION &&
      head === 'put' &&
      tokens.length >= 4 &&
      tokens.at(-2)?.text === 'into'
    ) {
      const name = tokens.at(-1)!;
      if (name.kind === 'word' && !name.text.includes('.') && !hasVariable(scope, name.text))
        (scope.blocks.at(-1)?.locals ?? scope.locals).set(name.text, 'text');
    } else if (scope.scoreNames && head === 'create' && second === 'scene') {
      if (tokens[2]?.kind === 'string') scope.scoreNames.scenes.push(separator);
    } else if (scope.event && tokens.at(-2)?.text === 'as') {
      const name = tokens.at(-1);
      if (scope.scoreNames && head === 'place' && second === 'node' && name?.kind === 'string')
        scope.scoreNames.placements.push(name.text);
      if (name?.kind !== 'word' || name.text.includes('.') || contract.keywords.has(name.text))
        continue;
      const declaration = Object.values(contract.actions).find(
        ({ events, syntax, arguments: args, result }) => {
          if (!result || !events.includes(scope.event!)) return false;
          const [parts] = actionForms(syntax);
          const prefix = actionPrefix(parts, args);
          return (
            parts.at(-1) === result.name &&
            prefix.every((part, index) => tokens[index]?.text === part)
          );
        },
      );
      if (declaration?.result)
        (scope.blocks.at(-1)?.locals ?? scope.locals).set(name.text, declaration.result.type);
    }
  }
  return scope;
}

const choice = (label: string, detail?: string): Candidate => ({ label, detail });
const textConstants = Object.entries(studioTextConstants).map(([name, text]) =>
  choice(name, `Text constant ${JSON.stringify(text)}`),
);
const booleanConstants = Object.keys(studioBooleanConstants).map((name) =>
  choice(name, 'Boolean constant'),
);
const pi = choice('PI', 'Circle constant (decimal)');
const noValue = choice('VOID', 'No value');
const dateDetails = {
  year: 'Calendar year from 1 to 9999 (number)',
  month: 'Month from 1 to 12 (number)',
  day: 'Day of the month from 1 to 31 (number)',
  seconds: 'Seconds since midnight from 0 to 86399, or VOID until set',
};
const dateMembers = (prefix = '') =>
  studioDateParts.map((part) => choice(prefix + part, dateDetails[part]));
const dateLiteral = choice('date(2000, 1, 1)', 'Calendar date with year, month and day');
const joins = [choice('&', 'Join values as text'), choice('&&', 'Join values with a space')];
const messageChoice: Candidate = {
  label: '"message name"',
  detail: 'Message name',
  cursor: 1,
};
const sample: Partial<Record<BehaviorParameterType, Candidate[]>> = {
  text: [{ label: '""', detail: 'Text literal', cursor: 1 }],
  number: [choice('0', 'Number literal')],
  decimal: [choice('0.5', 'Decimal literal')],
  boolean: [choice('true', 'Boolean literal'), choice('false', 'Boolean literal')],
};

function literals(type: SourceType) {
  if (isLingoListType(type)) return [choice(type === 'propList' ? '[:]' : '[]', type)];
  if (isCollectionType(type)) return [choice(type.startsWith('list') ? '[]' : '{}', type)];
  if (type === 'symbol') return [choice('#ready', 'Symbol literal')];
  if (isGeometryType(type) || type === 'date' || type === 'dynamic') return [];
  return sample[type] ?? [];
}

function listLiteralChoices(
  tokens: BehaviorSourceToken[],
  type: LingoListType,
  values: () => Candidate[],
) {
  const last = tokens.at(-1);
  let start = tokens.length;
  let depth = 0;
  while (--start >= 0) {
    const text = tokens[start].text;
    if (text === ')' || text === ']') depth++;
    if (text === '(' || text === '[') {
      if (!depth) break;
      depth--;
    }
  }
  if (tokens[start]?.text !== '[') return;
  const prop =
    (type === 'propList' && ['=', 'to'].includes(tokens[start - 1]?.text)) ||
    tokens[start + 2]?.text === ':';
  if (last?.text === ':' || last?.text === ',' || last?.text === '[') {
    if (prop && last.text !== ':') return [...literals('symbol'), ...literals('text')];
    return [...literals('symbol'), ...literals('list'), ...literals('propList'), ...values()];
  }
  if (
    prop &&
    (symbolLiteral(last) || last?.kind === 'string') &&
    ['[', ','].includes(tokens.at(-2)?.text ?? '')
  )
    return [choice(':', 'Property value')];
}

function typeChoices(
  tokens: BehaviorSourceToken[],
  types: readonly BehaviorParameterType[],
  contract: SourceContract,
  collections: boolean,
) {
  const last = tokens.at(-1)?.text;
  if (last === 'as') {
    return [
      ...types.map((type) => choice(type, 'Type')),
      ...(collections
        ? [
            choice('point', 'Stage point'),
            choice('rect', 'Stage rectangle'),
            choice('date', 'Calendar date'),
            choice('symbol', 'Symbol'),
            choice('list of', 'Typed list'),
            choice('list', 'Mixed or nested list'),
            choice('propList', 'Property list'),
            choice('map of', 'Text keys'),
          ]
        : []),
    ];
  }
  if (!collections) return [];
  if (last === 'list' || last === 'map') return [choice('of')];
  if (last === 'of')
    return [...contract.parameterTypes, 'symbol'].map((type) => choice(type, 'Type'));
  return [];
}

const mediaArgs: Record<
  keyof typeof studioMediaReaders | 'directToStage' | 'spriteDirectToStage',
  string
> = {
  directToStage: '"member name"',
  spriteDirectToStage: 'vector sprite or runtime channel',
  cuePointNames: '"member" [, first]',
  cuePointTimes: '"member" [, first]',
  cuePointCount: '"member"',
  mostRecentCuePoint: 'sound channel or sprite ID',
  isPastCuePoint: 'sound channel or sprite ID, cue number or name',
};

const spriteReaders = {
  ...studioGeometryReaders,
  ...studioPanoramaReaders,
  ...studioMediaTrackReaders,
};

// The type of value(text) is determined by the expression at run time.
const valueSignatures = studioValueTypes.map((result) => ({ args: ['text' as const], result }));
const valueTests = new Set(['voidP', 'listP', 'stringP', 'symbolP']);
const voidTestSignatures = studioValueTypes.map((type) => ({
  args: [type],
  result: 'boolean' as const,
}));

function signatures(scope: Scope, name: string) {
  if (name.startsWith('.') && dateParts.has(name.slice(1).toLowerCase()))
    return [{ args: ['date' as const], result: 'number' as const }];
  if (name.startsWith('.')) return studioBuiltinSignatures(linearReader(name.slice(1)));
  const declared = scope.functions.get(name);
  if (declared) return [{ args: [...declared.args.values()], result: declared.result }];
  if (name === 'value') return valueSignatures;
  if (name === 'voidP') return voidTestSignatures;
  if (name === 'keyPressed')
    return studioKeyPressedSignatures.map(({ args, result }) => ({ args: [...args], result }));
  if (scope.event && name === 'spriteDirectToStage')
    return [
      { args: ['text' as const], result: 'boolean' as const },
      { args: ['number' as const], result: 'boolean' as const },
    ];
  if (scope.event && name === 'directToStage')
    return [{ args: ['text' as const], result: 'boolean' as const }];
  if (Object.hasOwn(studioMediaReaders, name)) {
    const { args, result } = studioMediaReaders[name as keyof typeof studioMediaReaders];
    return args.map((types) => ({ args: [...types], result }));
  }
  if (Object.hasOwn(studioStateReaders, name)) {
    const signature = studioStateReaders[name as keyof typeof studioStateReaders];
    return [{ args: [...signature.args], result: signature.result }];
  }
  if (scope.event && Object.hasOwn(spriteReaders, name)) {
    const signature = spriteReaders[name as keyof typeof spriteReaders];
    return [{ args: [...signature.args], result: signature.result }];
  }
  if (scope.event && name === 'getPixel') {
    const signature = studioBitmapReaders.getPixel;
    return [{ args: [...signature.args], result: signature.result }];
  }
  if (scope.event && Object.hasOwn(studioVectorReaders, name)) {
    const signature = studioVectorReaders[name as keyof typeof studioVectorReaders];
    return [{ args: [...signature.args], result: signature.result }];
  }
  if (isStudioMessageEvent(scope.event) && Object.hasOwn(studioMessageReaders, name))
    return [
      {
        args: ['number' as const],
        result: studioMessageReaders[name as keyof typeof studioMessageReaders],
      },
    ];
  return studioBuiltinSignatures(linearReader(name));
}

/** Resolve a completed call before a comma or arithmetic operator, including nested calls. */
function termType(
  tokens: BehaviorSourceToken[],
  end: number,
  scope: Scope,
  operandType: (token: BehaviorSourceToken) => SourceType | undefined,
): SourceType | undefined {
  const token = tokens[end];
  if (!token) return;
  if (token.text !== ')') return operandType(token);
  let depth = 1;
  let arity = tokens[end - 1]?.text === '(' ? 0 : 1;
  for (let i = end - 1; i > 0; i--) {
    if (tokens[i].text === ')') depth++;
    if (depth === 1 && tokens[i].text === ',') arity++;
    if (tokens[i].text !== '(' || --depth) continue;
    const overloads =
      i === 1 && tokens[0].text === 'put' ? [] : signatures(scope, tokens[i - 1].text);
    const firstType = tokens[i + 1] && operandType(tokens[i + 1]);
    const reader = tokens[i - 1].text.replace(/^\./u, '');
    if (firstType === 'date' && dateReaders.has(reader) && !scope.functions.has(tokens[i - 1].text))
      return 'number';
    if (
      firstType &&
      isLingoListType(firstType) &&
      listReads.has(reader) &&
      !scope.functions.has(tokens[i - 1].text)
    ) {
      if (['count', 'getPos', 'findPos', 'findPosNear'].includes(reader)) return 'number';
      if (reader === 'duplicate') return firstType;
      const info = listHint(tokens[i + 1], scope);
      if (!info?.entries) return;
      if (reader === 'getLast') return [...info.entries.values()].at(-1)?.type;
      if (['getAt', 'getProp', 'getaProp', 'getAProp'].includes(reader))
        return listEntry(info, tokens[end - 1].text)?.type;
      return;
    }
    if (
      arity > 2 &&
      ['min', 'max'].includes(tokens[i - 1].text) &&
      !scope.functions.has(tokens[i - 1].text)
    )
      return firstType;
    if (!overloads.length) return firstType;
    const results = overloads
      .filter(
        ({ args }) =>
          args.length === arity && (overloads.length === 1 || !firstType || args[0] === firstType),
      )
      .map(({ result }) => result);
    if (results.length && results.every((type) => type === results[0])) return results[0];
    return;
  }
}

// A whole-day offset shifts a date. The interval between two dates is a number.
// Collapse completed terms for comparisons, suffixes and inferred locals.
function groupDateArithmetic(tokens: BehaviorSourceToken[], scope: Scope) {
  const operandType = (token: BehaviorSourceToken) =>
    variableType(scope, token.text) ?? sourceLiteralType(token, true);
  for (let i = 1; i < tokens.length - 1; i++) {
    const operator = tokens[i].text;
    if (operator !== '+' && operator !== '-') continue;
    const end = afterTerm(tokens, i + 1);
    if (end < 0) continue;
    const left = termType(tokens, i - 1, scope, operandType);
    const right = termType(tokens, end - 1, scope, operandType);
    const type = left && right && dateOperationType(left, operator, right);
    if (!type) continue;
    const start = receiverStart(tokens, i, scope);
    if (start < 0) continue;
    tokens.splice(start, end - start, {
      ...tokens[start],
      kind: 'word',
      text: 'date expression',
      hint: { type },
    });
    i = start;
  }
}

/** Match the unfinished call nearest the caret, ignoring commas in nested expressions. */
function argumentTypes(
  tokens: BehaviorSourceToken[],
  scope: Scope,
  operandType: (token: BehaviorSourceToken) => SourceType | undefined,
) {
  let depth = 0;
  let compared = false;
  const previous: (SourceType | undefined)[] = [];
  for (let index = tokens.length - 1; index >= 0; index--) {
    const token = tokens[index];
    if (token.text === ')') depth++;
    if (token.text === ',' && !depth) {
      previous.push(termType(tokens, index - 1, scope, operandType));
      compared = false;
    }
    if (
      !depth &&
      previous.length &&
      token.kind === 'symbol' &&
      ['==', '!=', '<', '>', '<=', '>=', ...textComparisons].includes(token.text)
    ) {
      previous[previous.length - 1] = 'boolean';
      compared = true;
    }
    if (!depth && previous.length && isConcatenation(token) && !compared)
      previous[previous.length - 1] = 'text';
    if (token.text !== '(') continue;
    if (depth) {
      depth--;
      continue;
    }
    const name = tokens[index - 1]?.text;
    if (!name || (index === 1 && name === 'put')) return;
    const overloads = signatures(scope, name);
    const builtin = !scope.functions.has(name);
    const variadic =
      builtin && (name === 'list' || (['min', 'max'].includes(name) && previous.length >= 2));
    const reader = name.replace(/^\./u, '');
    const listRead = builtin && listReads.has(reader);
    if (!overloads.length && !variadic && !listRead) return;
    previous.reverse();
    const types = variadic
      ? previous[0]
        ? [previous[0]]
        : studioValueTypes.filter((t) => isList('list of ' + t))
      : overloads
          .filter(({ args }) => previous.every((type, i) => !type || type === args[i]))
          .flatMap(({ args }) => args.slice(previous.length, previous.length + 1));
    if (listRead && !previous.length)
      for (const type of ['list', 'propList'] as const)
        if (listSupports(type, reader)) types.push(type);
    if (builtin && dateReaders.has(reader) && !previous.length) types.push('date');
    return {
      dateKey:
        builtin && dateReaders.has(reader) && previous.length === 1 && previous[0] === 'date',
      dateConstructor: builtin && name === 'date',
      listArgument:
        listRead && previous[0] && isLingoListType(previous[0])
          ? listArgs(reader, previous[0])[previous.length - 1]
          : undefined,
      types: [...new Set(types)],
      index: previous.length,
      builtin,
      acceptsVoid: builtin && (valueTests.has(name) || name === 'ilk') && !previous.length,
      ilkName: builtin && name === 'ilk' && previous.length === 1,
      listPosition: builtin && linearReader(reader) === 'getAt' && previous.length === 1,
      randomLimit: builtin && name === 'random',
      castMember:
        builtin && !previous.length && (isStudioCastCueReader(name) || name === 'directToStage'),
      directSpriteTarget: builtin && !previous.length && name === 'spriteDirectToStage',
      cueTarget:
        builtin && !previous.length && (name === 'mostRecentCuePoint' || name === 'isPastCuePoint'),
      oneBased:
        builtin &&
        (Object.hasOwn(studioMessageReaders, name) ||
          Object.hasOwn(studioMediaReaders, name) ||
          Object.hasOwn(studioMediaTrackReaders, name) ||
          Object.hasOwn(studioVectorReaders, name) ||
          name === 'getHotSpotRect' ||
          name === 'timerName'),
      characterIndex:
        builtin &&
        ((previous.length === 1 && name === 'charPosToLoc') ||
          (previous.length > 0 && name === 'chars')),
      visualLine:
        builtin && previous.length === 1 && (name === 'lineHeight' || name === 'linePosToLocV'),
      timerLookup:
        builtin &&
        !previous.length &&
        Object.hasOwn(studioTimerReaders, name) &&
        studioTimerReaders[name as keyof typeof studioTimerReaders].args[0] === 'text',
      spriteTarget:
        builtin &&
        Object.hasOwn(spriteReaders, name) &&
        (!previous.length || (previous.length === 1 && isStudioSpriteHitReader(name))),
      heldKey: builtin && !previous.length && name === 'keyPressed',
      bitmapName: builtin && !previous.length && name === 'getPixel',
      vectorName: builtin && !previous.length && Object.hasOwn(studioVectorReaders, name),
      selectionAttribute: builtin && previous.length === 1 && name === 'selectionStyle',
      fieldId:
        builtin &&
        !previous.length &&
        name !== 'fieldFocus' &&
        Object.hasOwn(studioFieldReaders, name),
    };
  }
}

interface PredicateFrame {
  start: number;
  enabled: boolean;
  type?: SourceType;
  comparison?: number;
  logical?: boolean;
  closing?: string;
  call?: string;
  open?: number;
}

// Work only at the caret's nesting level. Comparisons in completed calls and
// groups belong to that expression, not to the containing condition.
function studioPredicate(
  tokens: BehaviorSourceToken[],
  root: number,
  scope: Scope,
  contract: SourceContract,
  operandType: (token: BehaviorSourceToken) => SourceType | undefined,
) {
  if (root < 0 && !tokens.some(({ text }) => text === '(')) return;
  const logical = logicalWords(tokens, scope);
  const stack: PredicateFrame[] = [];
  let frame: PredicateFrame = {
    start: root,
    enabled: root >= 0,
    closing: tokens[0].text === 'if' ? 'then' : undefined,
  };
  for (let i = Math.max(0, root); i < tokens.length; i++) {
    const token = tokens[i],
      previous = tokens[i - 1];
    if (token.text === '(') {
      const call =
        i > root &&
        previous &&
        !logical.has(previous) &&
        (signatures(scope, previous.text).length ||
          propertyReads.has(previous.text.replace(/^\./u, '')))
          ? previous.text
          : undefined;
      stack.push(frame);
      frame = {
        start: i + 1,
        open: i,
        call,
        closing: ')',
        enabled: frame.enabled && (frame.comparison === undefined || frame.type === 'boolean'),
      };
    } else if (token.text === ')') {
      const inner = frame;
      const parent = stack.pop();
      if (!parent) return;
      frame = parent;
      if (frame.start === inner.open)
        frame.type = inner.logical || inner.comparison !== undefined ? 'boolean' : inner.type;
      else if (inner.call && frame.start + 1 === inner.open)
        frame.type = termType(tokens, i, scope, operandType);
    } else if (token.text === ',' && frame.call) {
      frame = { ...frame, start: i + 1, comparison: undefined, logical: false, type: undefined };
    } else if (logical.has(token)) {
      frame.logical = true;
      frame.start = i + 1;
      frame.comparison = undefined;
      frame.type = undefined;
    } else if (isConcatenation(token) && frame.comparison === undefined) frame.type = 'text';
    else if (
      token.kind === 'symbol' &&
      (contract.comparisons.some((operator) => operator === token.text) ||
        (token.text === '=' && (tokens[0].text === 'if' || whileLoop(tokens, scope))))
    )
      frame.comparison = i;
    else if (i === frame.start) frame.type = operandType(token);
  }
  const call = frame.call ? frame : stack.reverse().find((entry) => entry.call);
  if (call) {
    const args = argumentTypes(tokens.slice(0, call.start), scope, operandType);
    if (!args?.types.length || !args.types.every((type) => type === 'boolean')) return;
    if (frame.call) {
      const count = scope.functions.get(frame.call)?.args.size;
      if (count && args.index + 1 < count) frame.closing = ',';
    }
  } else if (!frame.enabled) return;
  return frame;
}

interface SyntaxValue {
  type: SourceType;
  alternatives?: readonly BehaviorParameterType[];
  quoted?: Candidate;
  preferred?: Candidate[];
  identifier?: boolean;
}

const arithmeticOperators = ['+', '-', '*', '/', '%', 'mod'];
function isConcatenation(token: BehaviorSourceToken | undefined) {
  return token?.kind === 'symbol' && (token.text === '&' || token.text === '&&');
}

function isExpressionOperator(token: BehaviorSourceToken | undefined) {
  return isArithmeticOperator(token) || isConcatenation(token);
}
function isArithmeticOperator(token: BehaviorSourceToken | undefined) {
  return token?.kind === 'symbol' && arithmeticOperators.includes(token.text);
}
const pointerValues = new Map<string, readonly string[]>([
  ['event.phase', studioPointerPhases],
  ['event.pointerType', studioPointerTypes],
  ['event.button', studioPointerButtons],
]);
const navigationKeys = ['Enter', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Escape'];
const fieldFocusModes = [
  choice('"score"', 'Follow Score focus'),
  choice('"disabled"', 'Disable editable field focus'),
];
const keyCodeExamples = ['Space', ...navigationKeys, 'KeyA', 'KeyD', 'KeyS', 'KeyW'];
const keyCharacters = [' ', 'a', 'd', 's', 'w'].map((char) =>
  choice(JSON.stringify(char), 'Character on the active layout'),
);
const directorCodes = [
  choice('0', 'Director code for KeyA'),
  choice('123', 'Director code for ArrowLeft'),
];
const keyValues = new Map<string, readonly string[]>([
  ['event.key', [' ', ...navigationKeys, 'a', 'd', 's', 'w']],
  ['event.code', keyCodeExamples],
]);

/** Skip a complete term, including nested calls, when matching the next command argument. */
function afterTerm(tokens: BehaviorSourceToken[], index: number) {
  if (
    tokens[index].kind === 'word' &&
    tokens[index + 1]?.text === '(' &&
    tokens[index + 1].kind === 'symbol'
  )
    index++;
  if (tokens[index].text !== '(' || tokens[index].kind !== 'symbol') return index + 1;
  return afterGroup(tokens, index);
}

function afterGroup(tokens: BehaviorSourceToken[], index: number) {
  const open = tokens[index].text;
  const close = open === '[' ? ']' : ')';
  let depth = 1;
  while (++index < tokens.length) {
    if (tokens[index].text === open) depth++;
    if (tokens[index].text === close && --depth === 0) return index + 1;
  }
  return -1;
}

function completePattern(
  tokens: BehaviorSourceToken[],
  pattern: (string | SyntaxValue)[],
  operands: (type?: SourceType) => Candidate[],
  extended: boolean,
): Candidate[] {
  let index = 0;
  for (const part of pattern) {
    const current = tokens[index];
    if (typeof part === 'string') {
      if (!current) return [choice(part)];
      if (current.text !== part) return [];
      index += 1;
    } else if (part.quoted) {
      if (!current) return [part.quoted];
      if (current.kind !== 'string') return [];
      index += 1;
    } else if (part.identifier) {
      if (!current) return part.preferred ?? [];
      if (current.kind !== 'word') return [];
      index += 1;
    } else {
      if (!current)
        return [
          ...(part.preferred ?? []),
          ...[part.type, ...(part.alternatives ?? [])].flatMap((type) => operands(type)),
        ];
      index = afterTerm(tokens, index);
      if (index < 0) return [];
      while (
        extended &&
        (part.type === 'text'
          ? isExpressionOperator(tokens[index])
          : (part.type === 'number' || part.type === 'point') &&
            isArithmeticOperator(tokens[index]))
      ) {
        index += 1;
        if (!tokens[index]) return operands(part.type);
        index = afterTerm(tokens, index);
        if (index < 0) return [];
      }
    }
  }
  return [];
}

function repeatWithChoices(
  tokens: BehaviorSourceToken[],
  assignable: ReadonlyMap<string, SourceType>,
  variables: ReadonlyMap<string, SourceType>,
  operands: (type?: SourceType) => Candidate[],
) {
  const [, , name, mode] = tokens;
  if (!name)
    return [
      ...(!variables.has('i') ? [choice('i', 'New loop variable')] : []),
      ...[...assignable].map(([label, type]) => choice(label, type)),
    ];
  if (name.kind !== 'word' || (variables.has(name.text) && !assignable.has(name.text))) return [];
  const type = assignable.get(name.text);
  if (!mode) {
    return [
      ...(!type || type === 'number' || type === 'dynamic'
        ? [choice('=', 'Whole-number range')]
        : []),
      choice('in', 'Visit each list value in order'),
    ];
  }
  if (mode.text === 'in' && !tokens[4])
    return [
      ...operands('list'),
      ...operands('propList'),
      ...studioValueTypes
        .filter(
          (entry) => isList(entry) && (!type || type === 'dynamic' || entry === 'list of ' + type),
        )
        .flatMap(operands),
    ];
  if (mode.text !== '=') return [];
  const value = { type: 'number' } as const;
  if (!tokens[4]) return operands(value.type);
  return [
    ...completePattern(tokens.slice(4), [value, 'to', value], operands, true),
    ...completePattern(tokens.slice(4), [value, 'down', 'to', value], operands, true).map(
      (option) => (option.label === 'down' ? choice('down to', 'Count backwards') : option),
    ),
  ];
}

/** Studio messages accept a target, a group or all listeners, then optional arguments, delay and result. */
function spriteSendChoices(
  tokens: BehaviorSourceToken[],
  scope: Scope,
  contract: SourceContract,
  operands: (type?: SourceType) => Candidate[],
  assignable: ReadonlyMap<string, SourceType>,
) {
  if (!tokens[1]) return [messageChoice];
  if (tokens[1].kind !== 'string') return [];
  if (!tokens[2]) return [choice('to')];
  if (tokens[2].text !== 'to') return [];
  if (!tokens[3])
    return [
      choice('sprite'),
      choice('sprites', 'Ordered list of sprite parameters'),
      choice('all sprites', 'All active listeners'),
    ];
  const targets = scope.bindingTargets.map((name) => choice(name, 'Required text parameter'));
  let index = 4;
  if (tokens[3].text === 'all') {
    if (!tokens[index]) return [choice('sprites')];
    if (tokens[index++].text !== 'sprites') return [];
  } else if (tokens[3].text === 'sprites') {
    if (!tokens[index]) return [choice('[')];
    if (tokens[index++].text !== '[') return [];
    for (let count = 1; ; count++) {
      if (!tokens[index]) return targets;
      if (tokens[index++].kind !== 'word') return [];
      const full = count >= contract.limits.spriteMessageTargets;
      if (!tokens[index]) return full ? [choice(']')] : [choice(','), choice(']')];
      if (tokens[index++].text === ']') break;
      if (full || tokens[index - 1].text !== ',') return [];
    }
  } else {
    if (tokens[3].text !== 'sprite') return [];
    if (!tokens[index]) return targets;
    if (tokens[index++].kind !== 'word') return [];
  }
  const after = choice('after', 'Delay in ticks');
  const into = choice('into', 'Store whether a listener was found');
  if (!tokens[index]) return [choice('with', 'Typed message arguments'), after, into];
  if (tokens[index].text === 'with') {
    index++;
    for (let count = 1; ; count++) {
      if (!tokens[index]) return contract.parameterTypes.flatMap(operands);
      index = afterTerm(tokens, index);
      if (index < 0) return;
      while (isExpressionOperator(tokens[index])) {
        if (!tokens[++index]) return;
        index = afterTerm(tokens, index);
        if (index < 0) return;
      }
      const full = count >= contract.limits.spriteMessageArguments;
      if (!tokens[index]) return full ? [after, into] : [choice(',', 'Next argument'), after, into];
      if (tokens[index].text !== ',') break;
      if (full) return [];
      index++;
    }
  }
  const last = tokens.at(-1)!.text;
  // Let the normal expression completer handle a nested argument or an unfinished delay.
  if (last === '(' || last === ',' || isExpressionOperator(tokens.at(-1))) return;
  const pattern: (string | SyntaxValue)[] = [];
  if (tokens[index].text === 'after') pattern.push('after', { type: 'number' }, 'ticks');
  pattern.push('into', {
    type: 'boolean',
    identifier: true,
    preferred: [...assignable].flatMap(([name, type]) =>
      type === 'boolean' ? [choice(name, 'Boolean result')] : [],
    ),
  });
  return completePattern(tokens.slice(index), pattern, operands, true);
}

/** A dynamic call takes a method name, then an instance or a list of instances. */
function dispatchChoices(
  tokens: BehaviorSourceToken[],
  scope: Scope,
  operands: (type?: SourceType) => Candidate[],
) {
  const ancestor = tokens[0].text === 'callAncestor';
  const methods = [...scope.functions].flatMap(([name, signature]) => {
    if (!signature.parent || name.includes('.ancestor.') !== ancestor) return [];
    const parts = name.split('.');
    return [{ receiver: parts[0], message: JSON.stringify(parts.at(-1)), signature }];
  });
  if (!tokens[1])
    return [...methods.map(({ message }) => choice(message, 'Method name')), ...operands('text')];
  const delimiter = afterTerm(tokens, 1);
  if (delimiter < 0 || tokens[delimiter]?.text !== ',') return;
  const matching = methods.filter(
    ({ message }) => tokens[1].kind !== 'string' || tokens[1].text === message,
  );
  const receivers = tokens.slice(delimiter + 1);
  const list = receivers[0]?.text === '[';
  const end = list ? receivers.findIndex(({ text }) => text === ']') + 1 : 1;
  if (!receivers.length || (list && !end && ['[', ','].includes(tokens.at(-1)!.text))) {
    return matching
      .filter(({ receiver }) => !receivers.some(({ text }) => text === receiver))
      .map(({ receiver }) => choice(receiver, 'Parent instance'));
  }
  if (tokens[1].kind !== 'string' || !end || receivers[end]?.text !== ',') return;
  const target = receivers[list ? 1 : 0]?.text;
  const signature = matching.find(({ receiver }) => receiver === target)?.signature;
  if (!signature) return;
  const args = [...signature.args.values()];
  let index = 0;
  let depth = 0;
  let argumentStart = delimiter + end + 2;
  for (let i = argumentStart; i < tokens.length; i++) {
    const { text } = tokens[i];
    if (text === '(') depth++;
    if (text === ')') depth--;
    if (text === ',' && !depth) {
      index++;
      argumentStart = i + 1;
    }
  }
  if (args[index] === 'boolean') return { predicateStart: argumentStart };
  if (!depth && tokens.at(-1)?.text === ',') return args[index] ? operands(args[index]) : [];
}

/** A final if may still have an else. Only its sibling branch can contain further statements. */
function canFinishHandler(scope: Scope, afterLine: string) {
  if (scope.blocks.some(({ kind }) => kind === 'repeat')) return false;
  const enclosing = scope.blocks.slice();
  let siblingDepth = 0;
  for (const line of afterLine.split(behaviorLineBreak)) {
    const block = enclosing.at(-1);
    const tokens = words(line, true, block?.kind === 'case');
    const [head, second] = tokens;
    if (!head) continue;
    if (head.text === 'end') {
      if (!second) return true;
      if (siblingDepth) siblingDepth--;
      if (!siblingDepth) enclosing.pop();
    } else if (siblingDepth) {
      if (
        (head.text === 'if' && tokens.at(-1)?.text === 'then') ||
        head.text === 'repeat' ||
        caseHeader(tokens)
      )
        siblingDepth++;
    } else if (head.text === 'else' || caseLabelSize(tokens, block)) siblingDepth++;
    else return false;
  }
  return true;
}

// A label can also start with a variable, e.g. "first, second:". Keep parsing
// the statement normally while inside an argument or on an assignment.
function completeCaseValue(tokens: BehaviorSourceToken[], first: number) {
  let index = first;
  while (tokens[index]) {
    index = afterTerm(tokens, index);
    if (index < 0) return false;
    if (!tokens[index]) return true;
    if (!isExpressionOperator(tokens[index]) && tokens[index].text !== ',') return false;
    index++;
  }
  return false;
}

type InlineCommand = 'statement' | 'otherwise';

// Commands share their argument types across the prefix and dotted forms.
// Leave a nested call to argumentTypes until its closing parenthesis.
function listCommandChoices(
  tokens: BehaviorSourceToken[],
  assignable: ReadonlyMap<string, SourceType>,
  positions: () => Candidate[],
  operands: (type: SourceType) => Candidate[],
  dynamicArgument: (arg?: string, receiver?: BehaviorSourceToken) => Candidate[],
) {
  const first = tokens[0].text,
    second = tokens[1]?.text,
    third = tokens[2]?.text;
  const last = tokens.at(-1)?.text;
  const method = second === '.';
  const receiver = method ? first : second;
  const type = assignable.get(receiver) ?? tokens[method ? 0 : 1]?.hint?.type;
  const rawCommand = method ? third : first;
  const command = rawCommand === 'deleteProp' && isList(type) ? 'deleteAt' : rawCommand;
  if (!type || !(isList(type) || isLingoListType(type))) return;
  if (method && !third)
    return [...listCommands]
      .filter((name) => listSupports(type, name))
      .map((name) => {
        const args =
          isList(type) && isStudioListCommand(name)
            ? studioListCommandArgs(name, type)
            : listArgs(name, type);
        return {
          label: name + '()',
          detail: `(${args.join(', ')})`,
          cursor: name.length + (args.length ? 1 : 2),
        };
      });
  if (
    listCommands.has(command) &&
    listSupports(type, command) &&
    (method || third === ',') &&
    (last === '(' || last === ',')
  ) {
    const parts = tokens.slice(method ? 4 : 3);
    let depth = 0,
      index = 0;
    for (const part of parts) {
      if (part.text === '(' || part.text === '[') depth++;
      if (part.text === ')' || part.text === ']') depth--;
      if (part.text === ',' && !depth) index++;
    }
    if (!depth) {
      if (isLingoListType(type))
        return dynamicArgument(listArgs(command, type)[index], tokens[method ? 0 : 1]);
      if (!isStudioListCommand(command)) return;
      const arg = studioListCommandArgs(command, type)[index];
      if (!arg) return [];
      if (!index && ['addAt', 'deleteAt', 'setAt'].includes(command)) return positions();
      return operands(arg);
    }
  }
}

function candidateList(
  tokens: BehaviorSourceToken[],
  scope: Scope,
  contract: SourceContract,
  studioScope: BehaviorStudioScope | StudioScriptKind | undefined,
  prefix: string,
  afterLine: string,
  primaryNames: (kind: string) => Candidate[],
  chunkHint?: ChunkHint,
  inline?: InlineCommand,
): Candidate[] {
  const [first, second, third] = tokens.map(({ text }) => text);
  const studio = contract.version === BEHAVIOR_STUDIO_VERSION;
  const helper =
    studioScope === 'parent' || studioScope === 'module' ? studioScope : scope.scriptKind;
  const fn = scope.currentFunction;
  const last = tokens.at(-1)?.text;
  if (first === 'on' || (studio && first?.toLowerCase() === 'on')) {
    if (helper || scope.event || fn) return [];
    if (second) {
      if (
        studio &&
        first === 'on' &&
        tokens.length === 2 &&
        (second === 'timer' || second === 'spriteTimer') &&
        (!studioScope || contract.events[second]?.context === `studio-${studioScope}`)
      )
        return [{ label: '"pulse"', detail: 'Named timer handler', cursor: 1 }];
      if (
        studio &&
        first === 'on' &&
        tokens.length === 2 &&
        second === 'timeOut' &&
        (!studioScope || studioScope === 'movie')
      )
        return [{ label: '"idle"', detail: 'Named movie inactivity handler', cursor: 1 }];
      if (
        studio &&
        first === 'on' &&
        tokens.length === 2 &&
        (second === 'primaryPointer' || second === 'primaryKey') &&
        (!studioScope || studioScope === 'movie')
      )
        return [{ label: '"gate"', detail: 'Named primary handler', cursor: 1 }];
      return [];
    }
    // Both classic phases may coexist, but the native event covers both.
    // Also check below the caret when inserting a handler before another one.
    const keyEvent = studio ? keyHandlerEvent(studioScope) : undefined;
    const handlers = scope.keyHandlers;
    if (keyEvent) {
      for (const line of afterLine.split(behaviorLineBreak)) {
        const [start, name] = words(line, true);
        if (start?.text.toLowerCase() === 'on') recordKeyHeader(handlers, name?.text);
      }
    }
    const hasPhase = handlers.has(classicKeyHandlers.down) || handlers.has(classicKeyHandlers.up);
    const options = Object.entries(contract.events)
      .filter(([, entry]) => !studioScope || entry.context === `studio-${studioScope}`)
      .filter(([name]) => !hasPhase || !isStudioKeyEvent(name) || name === 'primaryKey')
      .map(([event, entry]) =>
        event === 'message' ? messageChoice : choice(event, `${entry.context} event`),
      );
    const aliases = studio
      ? studioHandlerAliases
          .filter(
            ({ event }) =>
              !studioScope || contract.events[event]?.context === `studio-${studioScope}`,
          )
          .map(({ alias, event }) => choice(alias, `Alias for ${event}`))
      : [];
    if (keyEvent && ![...handlers].some(isStudioKeyEvent)) {
      for (const name of Object.values(classicKeyHandlers))
        if (!handlers.has(name))
          aliases.push(choice(name, `${keyEvent} · ${studioClassicKeyPhase(name)}`));
    }
    return first === 'on' ? [...options, ...aliases] : aliases;
  }
  if (first === 'function' && studio && !scope.hasHandler && !fn) {
    if (
      last === ')' ||
      (tokens.length > 3 && tokens.at(-2)?.text === '(') ||
      tokens.at(-2)?.text === ','
    )
      return [choice('as')];
    return typeChoices(tokens, contract.parameterTypes, contract, true);
  }
  if (studio && first === 'parent' && !second && !scope.hasDeclaration && !scope.scriptKind)
    return [choice('extends', 'Inherit from a saved parent')];
  const stateDeclaration = first === 'property' || (studio && first === 'global');
  if (first === 'parameter' || stateDeclaration || first === 'local') {
    if (helper && (first === 'parameter' || (helper === 'module' && stateDeclaration))) return [];
    const types = stateDeclaration ? contract.properties?.types : contract.parameterTypes;
    if (
      !types ||
      (first === 'local'
        ? (!scope.event && !fn) || !contract.keywords.has('local')
        : scope.hasHandler || fn)
    )
      return [];
    if (!second) return [];
    if (!third) return [choice('as')];
    if (third === 'as' && !tokens.some(({ text }) => text === '='))
      return typeChoices(tokens, types, contract, studio && first !== 'parameter');
    const declaration = declaredType(tokens, 3, contract);
    if (first !== 'local' && declaration && tokens[declaration.end]?.text === '=') {
      let { type } = declaration;
      if (stateDeclaration && isLingoListType(type)) {
        if (tokens.length === declaration.end + 1) return literals(type);
        return (
          listLiteralChoices(tokens, type, () => [
            ...contract.parameterTypes.flatMap(literals),
            dateLiteral,
          ]) ?? []
        );
      }
      if (
        stateDeclaration &&
        isList(type) &&
        tokens[declaration.end + 1]?.text === '[' &&
        (last === '[' || last === ',')
      ) {
        type = studioListCommandArgs('add', type)[0];
      } else if (tokens.length !== declaration.end + 1) return [];
      if (studio && type === 'text') return [...literals(type), ...textConstants];
      if (studio && type === 'boolean') return [...literals(type), ...booleanConstants];
      if (studio && type === 'decimal') return [...literals(type), pi];
      if (stateDeclaration && type === 'symbol') return literals(type);
      if (stateDeclaration && type === 'date') return [dateLiteral];
      if (stateDeclaration && isGeometryType(type))
        return [choice(type === 'point' ? 'point(0, 0)' : 'rect(0, 0, 100, 100)', 'Initial value')];
      if (
        types.some((candidate) => candidate === type) ||
        (stateDeclaration && isCollectionType(type))
      )
        return literals(type);
    }
  }
  const event = scope.event;
  const currentEvent = event ? contract.events[event] : undefined;
  if (!currentEvent && !fn) {
    if (tokens.length) return [];
    if (helper && !scope.scriptKind && !scope.hasDeclaration) return [choice(helper)];
    return [
      ...(!helper ? [choice('on', 'Event handler')] : []),
      ...(studio && !scope.hasDeclaration
        ? [
            choice('use', 'Import a module'),
            ...(!helper ? [choice('instance', 'Create a parent instance')] : []),
          ]
        : []),
      ...(studio && !scope.hasHandler ? [choice('function', 'Reusable function')] : []),
      ...(!helper && !scope.hasHandler ? [choice('parameter', 'Parameter declaration')] : []),
      ...(helper !== 'module' && !scope.hasHandler && contract.properties
        ? [choice('property', 'Instance state')]
        : []),
      ...(studio && helper !== 'module' && !scope.hasHandler
        ? [choice('global', 'State shared for this run')]
        : []),
    ];
  }
  const extended = contract.keywords.has('local');
  const usesProperties =
    currentEvent &&
    (currentEvent.context === contract.properties?.context ||
      contract.properties?.additionalContexts?.includes(currentEvent.context));
  const assignable = new Map([
    ...(usesProperties || (fn && helper === 'parent') ? scope.properties : []),
    ...scope.locals,
    ...scope.blocks.flatMap(({ locals }) => [...locals]),
  ]);
  const variables = new Map([...(fn ? [] : scope.parameters), ...assignable]);
  const lists = studio
    ? [...assignable].filter(([, type]) => isList(type) || isLingoListType(type))
    : [];
  const eventFields = currentEvent?.fields ?? {};
  const spriteTargets = () => [
    ...(Object.hasOwn(eventFields, 'event.spriteId')
      ? [choice('event.spriteId', 'Current sprite')]
      : []),
    ...scope.bindingTargets.map((name) => choice(name, 'Stage sprite')),
  ];
  const fields = Object.entries(eventFields);
  const operandType = (token: BehaviorSourceToken): SourceType | undefined =>
    variables.get(token.text) ??
    (Object.hasOwn(eventFields, token.text) ? eventFields[token.text] : undefined) ??
    sourceLiteralType(token, studio);
  const calls = [...scope.functions.keys()].filter(
    (name) => !fn || !scope.functions.get(name)?.parent,
  );
  const hasGeometry =
    studio &&
    (tokens.some(
      ({ text }) =>
        isGeometryType(text) ||
        text === 'loc' ||
        text === 'spriteLoc' ||
        text === 'spriteRect' ||
        text === 'vector',
    ) ||
      [...variables.values()].some(isGeometryType));
  const textOperation =
    studio &&
    tokens.some(
      (token, index) =>
        isConcatenation(token) ||
        ((token.text === 'value' || valueTests.has(token.text)) &&
          tokens[index + 1]?.text === '(' &&
          !scope.functions.has(token.text)),
    );
  const offerExpressions =
    studio &&
    (studioScope ||
      prefix ||
      scope.functions.size ||
      tokens.some(
        ({ text }) =>
          text === 'date' || text === 'the systemDate' || variables.get(text) === 'date',
      ) ||
      first === 'put' ||
      first === 'repeat' ||
      first === 'case' ||
      textOperation ||
      chunkHint);
  if (offerExpressions || hasGeometry)
    calls.push(...studioBuiltinNames.filter((name) => !scope.functions.has(name)));
  if (
    offerExpressions ||
    (studio && (first === 'local' || first === 'return' || (first === 'if' && !second)))
  )
    calls.push(...['value', 'voidP'].filter((name) => !scope.functions.has(name)));
  const offerStateReaders =
    offerExpressions ||
    (studio &&
      (isStudioKeyEvent(event) ||
        first === 'puppetTempo' ||
        (tokens.at(-2)?.text === 'keyPressed' && !scope.functions.has('keyPressed'))));
  if (offerStateReaders) {
    calls.push(...Object.keys(studioStateReaders).filter((name) => !scope.functions.has(name)));
    calls.push(...Object.keys(studioMediaReaders).filter((name) => !scope.functions.has(name)));
  }
  if (studio && currentEvent && (studioScope || prefix)) {
    if (!scope.functions.has('directToStage')) calls.push('directToStage');
    if (!scope.functions.has('spriteDirectToStage')) calls.push('spriteDirectToStage');
  }
  if (studio && currentEvent && !scope.functions.has('getPixel')) calls.push('getPixel');
  if (studio && currentEvent && (studioScope || prefix || hasGeometry))
    calls.push(...Object.keys(studioVectorReaders).filter((name) => !scope.functions.has(name)));
  if (
    studio &&
    currentEvent &&
    (studioScope || prefix || hasGeometry) &&
    (scope.bindingTargets.length || Object.hasOwn(eventFields, 'event.spriteId'))
  )
    calls.push(...Object.keys(spriteReaders).filter((name) => !scope.functions.has(name)));
  if (isStudioMessageEvent(event)) calls.push(...Object.keys(studioMessageReaders));
  const chunks = (type?: SourceType) => [
    ...studioTextChunks
      .filter((name) => (!type || type === 'text') && !variables.has(name))
      .map((name) => choice(name, `${name} 1 of text`)),
    ...(!hasVariable(scope, 'the')
      ? [...chunkReads]
          .filter(([, result]) => !type || type === result)
          .map(([phrase, result]) => choice(phrase, result))
      : []),
  ];
  const typedOperands = (type?: SourceType) => [
    ...fields
      .filter(([, value]) => !type || value === type)
      .map(([name, value]) => choice(name, `${value} event field`)),
    ...[...variables]
      .filter(([, value]) => !type || value === type || value === 'dynamic')
      .map(([name, value]) => choice(name, value)),
    ...(type ? literals(type) : contract.parameterTypes.flatMap(literals)),
    ...(studio && (!type || type === 'symbol')
      ? [...scope.symbols].map((name) => choice(name, 'Symbol'))
      : []),
    ...(offerExpressions &&
    (!type || isList(type) || type === 'list') &&
    !scope.functions.has('list')
      ? [{ label: 'list()', cursor: 5, detail: 'Linear list' }]
      : []),
    ...(offerExpressions && !type
      ? studioPropertyReaders
          .filter((name) => !scope.functions.has(name))
          .map((name) => ({
            label: name + '()',
            cursor: name.length + 1,
            detail: 'Read a property list',
          }))
      : []),
    ...(studio && (!type || type === 'text')
      ? textConstants.filter(({ label }) => !variables.has(label))
      : []),
    ...(studio && (!type || type === 'boolean')
      ? booleanConstants.filter(({ label }) => !variables.has(label))
      : []),
    ...(studio && (!type || last === '==' || last === '!=') && !variables.has('VOID')
      ? [noValue]
      : []),
    ...(offerStateReaders && (!type || type === 'decimal') && !variables.has('PI') ? [pi] : []),
    ...(offerStateReaders &&
    !hasVariable(scope, 'the') &&
    (!type || type === 'number' || type === 'decimal')
      ? [choice('the sqrt of', 'Square root with the same numeric type')]
      : []),
    ...(offerStateReaders && !hasVariable(scope, 'the')
      ? [...studioProperties]
          .filter(([, value]) => !type || type === value)
          .map(([name, value]) => choice(name, propertyHints.get(name) ?? value))
      : []),
    ...(offerExpressions ? chunks(type) : []),
    ...calls.flatMap((name) => {
      const signature = signatures(scope, name).find(({ result }) => !type || result === type);
      if (!signature) return [];
      if (name === 'keyPressed' && !scope.functions.has(name))
        return [
          {
            label: 'keyPressed()',
            detail:
              type === 'text'
                ? lastCharacterHint
                : '(character or code) → boolean, () → text. Fixed during repeat.',
            cursor: type === 'text' ? 'keyPressed()'.length : 'keyPressed('.length,
          },
        ];
      if (!scope.functions.has(name) && (name === 'value' || valueTests.has(name)))
        return [
          {
            label: `${name}()`,
            detail: name === 'value' ? '(text) → type determined at run time' : '(value) → boolean',
            cursor: name.length + 1,
          },
        ];
      const inputs =
        !scope.functions.has(name) && Object.hasOwn(mediaArgs, name)
          ? mediaArgs[name as keyof typeof mediaArgs]
          : signature.args.join(', ');
      return [
        {
          label: `${name}()`,
          detail:
            !scope.functions.has(name) && name === 'date'
              ? '(YYYYMMDD as number or text) or (year, month, day) → date'
              : `(${inputs}) → ${signature.result}`,
          cursor: name.length + (signature.args.length ? 1 : 2),
        },
      ];
    }),
  ];
  const operands = (type?: SourceType) => typedOperands(type === 'dynamic' ? undefined : type);

  const block = scope.blocks.at(-1);
  const inLoop = studio && scope.blocks.some(({ kind }) => kind === 'repeat');
  const loopCommands = inLoop
    ? [
        choice('next repeat', 'Skip to the next iteration of the innermost loop'),
        choice('exit repeat', 'Leave the innermost loop'),
      ]
    : [];
  const pending = block?.kind === 'case' && (!block.branch || block.branch === 'pending');
  if ((pending || inline) && first === 'end') return [];
  const closing = pending
    ? []
    : [choice(block ? `end ${block.kind}` : fn ? 'end function' : 'end')];
  if (extended && (scope.inlineIf || (block?.kind === 'if' && !block.otherwise)))
    closing.push(choice('else'));
  if (!inline && block?.selector && !block.otherwise && block.branch !== 'pending') {
    const selector = block.selector;
    const caseValues =
      selector.name && isStudioKeyEvent(event) ? keyValues.get(selector.name) : undefined;
    const matches = () => [
      ...(selector.name === 'the keyCode' ? directorCodes : []),
      ...(selector.name === 'the key' ? keyCharacters : []),
      ...(caseValues ?? []).map((value) => choice(JSON.stringify(value), selector.name)),
      ...operands(selector.type).filter(({ label }) => !block.locals.has(label)),
    ];
    if (!first) {
      if (block.branch) closing.push(choice('otherwise:', 'When no label matched'));
      closing.push(...(selector.leadingOf ? [choice('of')] : matches()));
      if (!block.branch) return closing;
    } else if (first !== 'end' && !chunkHint) {
      const start = selector.leadingOf ? 1 : 0;
      if (selector.leadingOf && first === 'of' && !second) return matches();
      const atLabel = !selector.leadingOf || first === 'of';
      if (atLabel && last === ',' && completeCaseValue(tokens.slice(0, -1), start))
        return matches();
      if (
        atLabel &&
        completeCaseValue(tokens, start) &&
        (operandType(tokens[start]) ||
          ['(', 'VOID'].includes(tokens[start].text) ||
          (tokens[start + 1]?.text === '(' && signatures(scope, tokens[start].text).length))
      )
        return [choice(':'), choice(',', 'Another matching value')];
    }
  }
  if (!inline && !first && (scope.endsWithPlayDone || block?.branch === 'inline')) return closing;
  if (inLoop && loopControl(tokens[0]) && !second) return [choice('repeat')];
  if (studio && caseHeader(tokens) && !chunkHint) {
    if (!second) return operands();
    if (completeCaseValue(tokens, 1)) return [choice('of')];
  }
  const canPlayDone =
    event &&
    contract.actions.playDone?.events.includes(event) &&
    canFinishHandler(scope, afterLine);
  const propertyWrites =
    studio && !hasVariable(scope, 'the') ? (currentEvent ? handlerWrites : functionWrites) : [];
  const actions = sourceActions(contract).filter(
    (entry) =>
      event &&
      entry.events.includes(event) &&
      (entry !== contract.actions.playDone || canPlayDone) &&
      (entry !== contract.actions.setFieldFocus || !variables.has('fieldFocus')) &&
      (entry !== contract.actions.setItemDelimiter || !variables.has('itemDelimiter')) &&
      (entry !== contract.actions.setEditShortCutsEnabled ||
        !variables.has('editShortCutsEnabled')),
  );
  const alias = handlerAlias(event, scope.keyPhase);
  if (!block && !second && alias && endsAlias(alias, first)) return [choice(alias)];
  if (!first) {
    return [
      ...actions.flatMap((entry) => {
        if (entry === contract.actions.flushInputEvents)
          return choice(entry.syntax, 'Discard waiting pointer and keyboard events');
        if (entry === contract.actions.resetElapsedTimer)
          return choice(entry.syntax, 'Reset the timer to zero');
        if (entry === contract.actions.setPrimaryScript)
          return studioPrimarySlots
            .filter((slot) => !variables.has(slot))
            .map((slot) => choice(`set ${slot} to`, 'Choose a movie handler'));
        const [parts] = actionForms(entry.syntax);
        const arguments_ = entry.arguments;
        const prefix = actionPrefix(parts, arguments_);
        return choice(prefix.join(' '), entry.syntax);
      }),
      choice('if', 'Conditional block'),
      ...(inline === 'otherwise' ? [choice(':')] : []),
      ...(!inline ? closing : []),
      ...(studio && !inline ? [choice('case', 'Run the first matching branch')] : []),
      ...(fn ? [choice('return', fn.result)] : []),
      ...(studio ? [choice('put', 'Display a value or write text')] : []),
      ...(studio
        ? studioVariableCommands.map((name) =>
            choice(
              name,
              name === 'showGlobals'
                ? 'Display all movie globals in Message'
                : 'Display arguments and visible local variables in Message',
            ),
          )
        : []),
      ...(studio && currentEvent
        ? [
            choice('pause', 'Pause the Score and respect the timeoutPlay setting'),
            choice('continue', 'Resume a script pause'),
          ]
        : []),
      ...propertyWrites.flatMap(([name]) => [
        choice(`the ${name} =`, propertyHints.get('the ' + name)),
        choice(`set the ${name} to`, propertyHints.get('the ' + name)),
      ]),
      ...(studio ? [choice('delete', 'Remove a character, word, item or line')] : []),
      ...[...listCommands]
        .filter((name) => lists.some(([, type]) => listSupports(type, name)))
        .map((name) => choice(name, 'Modify a list')),
      ...(prefix ? lists.map(([name, type]) => choice(name + '.', type)) : []),
      ...(studio &&
      !fn &&
      (isStudioMessageEvent(event) ||
        isStudioPointerEvent(event) ||
        isStudioKeyEvent(event) ||
        isStudioMediaEvent(event) ||
        isStudioPanoramaEvent(event))
        ? [
            choice('pass', 'Leave this handler immediately and forward the event'),
            choice('stopEvent', 'Finish this handler and stop further delivery of this event'),
          ]
        : []),
      ...(studio && (currentEvent || helper === 'parent')
        ? [choice('clearGlobals', 'Reset all globals to their initial values')]
        : []),
      ...(studio && currentEvent && calls.some((name) => scope.functions.get(name)?.parent)
        ? [choice('call', 'Call a method on one or more instances')]
        : []),
      ...(studio && currentEvent && calls.some((name) => name.includes('.ancestor.'))
        ? [choice('callAncestor', 'Call the base implementation')]
        : []),
      ...(extended ? [choice('local', 'Local declaration')] : []),
      ...(assignable.size ? [choice('set', 'Assignment')] : []),
      ...(contract.repeatCount !== undefined && !inline ? [choice('repeat', 'Repeat block')] : []),
      ...(studio && !inline
        ? [
            choice('repeat with', 'Count up, count down or visit a list'),
            ...(!variables.has('while')
              ? [choice('repeat while', 'Test a condition before each iteration')]
              : []),
          ]
        : []),
      ...loopCommands,
    ];
  }

  const positions = () =>
    operands('number').map((item) => (item.label === '0' ? choice('1', 'First position') : item));
  const memberNames = (receiver = tokens.at(-2), dotted = true): Candidate[] => {
    const info = listHint(receiver, scope);
    if (info?.type !== 'propList' || !info.entries) return [];
    return [...info.entries].flatMap(([key, item]) => {
      if (dotted && !key.startsWith('#')) return [];
      return [choice(dotted ? key.slice(1) : key, item.type ?? 'Property')];
    });
  };
  const dynamicArgument = (arg?: string, receiver?: BehaviorSourceToken) => {
    if (arg === 'position') return positions();
    if (arg === 'key')
      return [...memberNames(receiver, false), ...operands('symbol'), ...operands('text')];
    if (arg === 'value') return [...literals('list'), ...literals('propList'), ...operands()];
    return [];
  };
  if (studio) {
    if (listCommands.has(first) && !second)
      return [
        ...lists
          .filter(([, type]) => listSupports(type, first))
          .map(([name, type]) => choice(name, type)),
        ...(first === 'add' &&
        contract.actions.addBody &&
        actions.includes(contract.actions.addBody)
          ? [choice('body', contract.actions.addBody.syntax)]
          : []),
      ];
    if (chunkHint === 'propIndex') return [...dynamicArgument('key'), ...positions()];
    if (chunkHint === 'dateIndex')
      return [...dateMembers('#'), ...operands('symbol'), ...operands('text')];
    if (
      first === 'set' &&
      third === '.' &&
      tokens.length === 3 &&
      operandType(tokens[1]) === 'propList'
    )
      return memberNames();
    const listOptions = listCommandChoices(
      tokens,
      assignable,
      positions,
      operands,
      dynamicArgument,
    );
    if (listOptions) return last === '.' ? [...memberNames(), ...listOptions] : listOptions;
    const target = first === 'set' ? 1 : 0;
    const targetType = assignable.get(tokens[target]?.text);
    if (tokens.length === target + 2 && last === '.' && operandType(tokens[target]) === 'date')
      return dateMembers();
    const newSetLocal =
      first === 'set' && third === 'to' && introducesLocal(scope, tokens[1], third);
    if (tokens[target]?.hint && !targetType) {
      if (tokens.length === target + 1)
        return first === 'set' ? [choice('to'), choice('=')] : [choice('=')];
      if (tokens.length === target + 2 && (last === 'to' || last === '=')) {
        const part = tokens[target].dateMember;
        if (part === undefined) return dynamicArgument('value');
        return operands('number').map((item) => {
          if (item.label !== '0') return item;
          if (part === 'year') return choice('2000', dateDetails.year);
          if (part === 'month' || part === 'day') return choice('1', dateDetails[part]);
          return item;
        });
      }
    }
    if (isList(targetType) && tokens[target + 1]?.text === '[') {
      if (tokens.length === target + 2) return positions();
      const end = afterGroup(tokens, target + 1);
      if (end < 0 && afterTerm(tokens, target + 2) === tokens.length) return [choice(']')];
      if (end === tokens.length)
        return first === 'set' ? [choice('to'), choice('=')] : [choice('=')];
      if (end > 0 && end === tokens.length - 1 && (last === '=' || last === 'to'))
        return operands(studioListCommandArgs('setAt', targetType)[1]);
    }
    if (
      tokens.length === target + 2 &&
      (last === '=' || newSetLocal) &&
      (fn || !scope.parameters.has(tokens[target].text))
    )
      return operands(targetType);
    if (tokens.some((token) => token.text === '[') && !chunkHint) {
      const declared = first === 'local' && declaredType(tokens, 3, contract);
      const type = declared ? declared.type : targetType;
      const start = declared ? declared.end + 1 : target + 2;
      if (
        (type && isLingoListType(type)) ||
        (!type &&
          (first === 'put' ||
            tokens[start - 1]?.text === '=' ||
            newSetLocal ||
            (first === 'repeat' && second === 'with' && tokens[3]?.text === 'in')))
      ) {
        const options = listLiteralChoices(tokens, type ?? 'list', () => operands());
        if (options) return options;
      }
      if (
        (last === '[' || last === ',') &&
        isList(type) &&
        tokens[start]?.text === '[' &&
        afterGroup(tokens, start) < 0 &&
        !tokens.slice(start + 1).some((token) => token.text === '(')
      )
        return operands(studioListCommandArgs('add', type)[0]);
    }
  }

  // Keep the registered vector command on its own argument path.
  const deleting = studio && first === 'delete' && (second !== 'point' || third === '.');
  const writing =
    deleting ||
    (studio &&
      first === 'put' &&
      tokens.some((token) => token.kind === 'symbol' && putPositions.includes(token.text)));
  const writeField =
    writing &&
    event &&
    contract.actions.setFieldText?.events.includes(event) &&
    !scope.functions.has('fieldText');
  if (chunkHint === 'index') return positions();
  if (chunkHint === 'to') return [choice('of'), choice('to')];
  if (chunkHint === '..') return [choice(']'), choice('..')];
  if (chunkHint && chunkHint !== 'source')
    return writing && chunkHint === 'count' ? [] : [choice(chunkHint)];
  const deleteStart = deleting && !second;
  if (writing && (deleteStart || chunkHint === 'source' || (last && putPositions.includes(last)))) {
    // A bare container is valid after 'of'. At the start of delete, prompt
    // for a dotted slice to complete the required range.
    if (last && chunkReads.get(last) === 'number') return [];
    const vectorPoint = contract.actions.deleteVectorPoint;
    return [
      ...(deleteStart && vectorPoint && actions.includes(vectorPoint)
        ? [choice('point', vectorPoint.syntax)]
        : []),
      ...[...assignable].flatMap(([name, type]) =>
        type === 'text' ? [choice(deleteStart ? name + '.' : name, type)] : [],
      ),
      ...chunks('text'),
      ...(writeField
        ? [
            deleteStart
              ? choice('fieldText(event.spriteId).', 'Current field sprite')
              : { label: 'fieldText()', detail: 'Stage text field', cursor: 'fieldText('.length },
          ]
        : []),
    ];
  }
  if (chunkHint === 'source') return operands('text');
  if (studio && isConcatenation(tokens.at(-1))) return operands();
  if (studio && last === '.') {
    if (writing) {
      const currentField =
        writeField &&
        tokens
          .slice(-5, -1)
          .map(({ text }) => text)
          .join('') === 'fieldText(event.spriteId)';
      if (!currentField && assignable.get(tokens.at(-2)!.text) !== 'text') return [];
    }
    const type = termType(tokens, tokens.length - 2, scope, operandType);
    const options = [...suffixes].flatMap((name) => {
      if (writing) return [];
      const signature = studioBuiltinSignatures(name).find(
        ({ args }) => args.length === 1 && (!type || args[0] === type),
      );
      return signature ? [choice(name, `Returns ${signature.result}`)] : [];
    });
    if (type === 'date' && !writing) {
      options.push(...dateMembers());
      for (const name of dateReaders)
        options.push({
          label: name + '()',
          detail: 'Read a date property',
          cursor: name.length + 1,
        });
    }
    if (type === 'propList' || type === 'list') {
      options.push(...memberNames());
      if (!writing)
        for (const name of listReads) {
          if (!listSupports(type, name)) continue;
          const args = listArgs(name, type);
          const detail = '(' + args.join(', ') + ')';
          if (!args.length) options.push(choice(name, detail));
          options.push({ label: name + '()', detail, cursor: name.length + (args.length ? 1 : 2) });
        }
    }
    if (isList(type) && !writing)
      for (const name of listReads) {
        const signature = studioBuiltinSignatures(linearReader(name)).find(
          ({ args }) => args[0] === type,
        );
        if (!signature) continue;
        const args = signature.args.slice(1);
        const detail = `(${args.join(', ')}) → ${signature.result}`;
        if (!args.length) options.push(choice(name, detail));
        options.push({ label: name + '()', detail, cursor: name.length + (args.length ? 1 : 2) });
      }
    if (!type || type === 'text')
      for (const name of studioTextChunks) {
        options.push({ label: name + '[]', detail: 'Text range', cursor: name.length + 1 });
        if (!writing) options.push(choice(name + '.count', 'Number of ' + name + 's'));
      }
    return options;
  }
  if (studio && last === 'the sqrt of') return [...operands('number'), ...operands('decimal')];
  const mod =
    studio &&
    followsValue(tokens, tokens.length, scope, 'mod') &&
    termType(tokens, tokens.length - 1, scope, operandType) === 'number'
      ? [choice('mod', 'Integer remainder')]
      : [];
  if (studio && currentEvent && first === 'send') {
    const suggestions = spriteSendChoices(tokens, scope, contract, operands, assignable);
    if (suggestions) return suggestions;
  }
  let predicateStart = -1;
  if (studio && currentEvent && (first === 'call' || first === 'callAncestor')) {
    const suggestions = dispatchChoices(tokens, scope, operands);
    if (Array.isArray(suggestions)) return suggestions;
    if (suggestions) predicateStart = suggestions.predicateStart;
  }
  if (studio) {
    if (
      first === 'if' ||
      (first === 'put' && !writing) ||
      (first === 'return' && fn?.result === 'boolean')
    )
      predicateStart = 1;
    else if (whileLoop(tokens, scope)) predicateStart = 2;
    else if (first === 'local' && tokens[3]?.text === 'boolean' && tokens[4]?.text === '=')
      predicateStart = 5;
    else if (
      first === 'the' &&
      third === '=' &&
      propertyWrites.some(([name, type]) => name === second && type === 'boolean')
    )
      predicateStart = 3;
    else if (
      first === 'set' &&
      second === 'the' &&
      propertyWrites.some(([name, type]) => name === third && type === 'boolean') &&
      tokens[3]?.text === 'to'
    )
      predicateStart = 4;
    else if (first === 'set') {
      const to = tokens.findIndex(({ text }) => text === 'to');
      if (
        to >= 0 &&
        (assignable.has(second) && to === 2
          ? assignable.get(second) === 'boolean'
          : actions.some(
              ({ syntax, arguments: args }) =>
                syntax.startsWith('set ' + second + ' ') && Object.values(args).includes('boolean'),
            ))
      )
        predicateStart = to + 1;
    } else if (first === 'puppetSprite') {
      const comma = tokens.findIndex(({ text }) => text === ',');
      if (comma >= 0) predicateStart = comma + 1;
    }
  }
  const predicate = studio
    ? studioPredicate(tokens, predicateStart, scope, contract, operandType)
    : undefined;
  const textTarget =
    (first === 'return' && fn?.result === 'text') ||
    (first === 'local' && tokens[3]?.text === 'text' && tokens[4]?.text === '=') ||
    (first === 'set' && third === 'to' && assignable.get(second) === 'text');
  if (studio && textTarget && (last === ')' || last === 'VOID' || operandType(tokens.at(-1)!)))
    return [...mod, ...joins];
  if (
    !predicate &&
    mod.length &&
    (first === 'return' ||
      (first === 'local' && tokens[4]?.text === '=') ||
      (first === 'set' && third === 'to' && assignable.has(second)))
  )
    return mod;
  if (predicate && predicate.start === tokens.length) {
    return [
      ...(!hasVariable(scope, 'not') ? [choice('not', 'Negate the following condition')] : []),
      choice('(', 'Group the following expression'),
      ...operands(
        first === 'if' || first === 'put' || first === 'repeat' || predicate.logical || prefix
          ? undefined
          : 'boolean',
      ),
    ];
  }
  const argumentStart = studio && (last === '(' || last === ',');
  const args = argumentStart ? argumentTypes(tokens, scope, operandType) : undefined;
  // For commands mixing text and numbers let the command pattern supply
  // the next value after a comma outside any nested call.
  const mixedArguments =
    (first === 'set' && second === 'fill' && third === 'of') ||
    first === 'scrollByLine' ||
    first === 'scrollByPage';
  if (argumentStart && (args || !mixedArguments)) {
    if (!args && first === 'puppetSprite' && last === ',') return operands('boolean');
    if (!args)
      return operands(
        first === 'draw' ||
          first === 'fill' ||
          first === 'copy' ||
          first === 'create' ||
          first === 'place' ||
          (first === 'set' &&
            (second === 'position' || second === 'fieldSelection' || second === 'pixel') &&
            third === 'of')
          ? 'number'
          : undefined,
      );
    if (args.listArgument) return dynamicArgument(args.listArgument);
    if (args.dateKey) return [...dateMembers('#'), ...operands('symbol'), ...operands('text')];
    if (args.acceptsVoid) return operands();
    if (args.ilkName)
      return [
        ...studioIlkNames.map((name) => choice('#' + name, 'Value type')),
        ...operands('symbol'),
      ];
    if (args.castMember) return [{ label: '"name"', detail: 'Exact Cast member name', cursor: 1 }];
    if (args.directSpriteTarget)
      return [
        choice('1', 'Runtime vector channel'),
        ...spriteTargets(),
        ...operands('number').filter(({ label }) => label !== '0'),
      ];
    if (args.cueTarget)
      return [
        choice('1', 'Sound channel (1–8)'),
        ...spriteTargets(),
        ...operands('number').filter(({ label }) => label !== '0'),
        ...operands('text').filter(({ label }) => label !== '""'),
      ];
    if (args.spriteTarget) return spriteTargets();
    if (args.bitmapName || args.vectorName)
      return operands('text').map((item) =>
        item.label === '""'
          ? { label: '"name"', detail: args.bitmapName ? 'Bitmap name' : 'Vector name', cursor: 1 }
          : item,
      );
    if (writing && args.fieldId && tokens.at(-2)?.text === 'fieldText')
      return writeField ? [choice('event.spriteId', 'Current field sprite')] : [];
    if (args.fieldId)
      return [
        ...(Object.hasOwn(eventFields, 'event.spriteId')
          ? [choice('event.spriteId', 'Current sprite')]
          : []),
        ...scope.bindingTargets.map((name) => choice(name, 'Field sprite ID')),
        ...operands('text').filter(({ label }) => !label.startsWith('event.')),
      ];
    if (args.selectionAttribute)
      return [
        ...selectionAttributes.map((key) => choice(JSON.stringify(key), 'Selection attribute')),
        ...operands('text'),
      ];
    if (args.timerLookup)
      return operands('text').map((item) =>
        item.label === '""' ? { label: '"blink"', detail: 'Timer name', cursor: 1 } : item,
      );
    if (args.heldKey)
      return [
        ...keyCharacters,
        ...directorCodes,
        ...keyCodeExamples.map((code) => choice(JSON.stringify(code), 'Physical key code')),
        ...[...operands('text'), ...operands('number')].filter(
          ({ label }) =>
            label !== '""' &&
            label !== '0' &&
            (label !== 'EMPTY' || variables.has('EMPTY')) &&
            (!label.startsWith('event.') || label === 'event.code') &&
            (label !== 'lastKey()' || scope.functions.has('lastKey')),
        ),
      ];
    return args.types
      .flatMap(operands)
      .map((item) => {
        if (args.dateConstructor) {
          if (item.label === '""') return choice('"20000101"', 'Date as YYYYMMDD text');
          if (item.label === '0')
            return args.index === 0
              ? choice('20000101', 'Date as YYYYMMDD')
              : choice('1', args.index === 1 ? dateDetails.month : dateDetails.day);
        }
        if (item.label !== '0') return item;
        if (args.randomLimit) return choice('6', 'Random integer from 1 through 6');
        if (args.listPosition) return choice('1', 'First list position');
        if (args.characterIndex) return choice('1', 'First character');
        if (args.visualLine) return choice('1', 'First visual line');
        return args.oneBased ? choice('1', 'First argument') : item;
      })
      .filter(({ label }) => !args.builtin || (label !== '[]' && label !== '{}'));
  }
  const beforeOperator = tokens.at(-2);
  if (studio && last && beforeOperator && isArithmeticOperator(tokens.at(-1))) {
    const leftType = termType(tokens, tokens.length - 2, scope, operandType);
    if (last === 'mod') return leftType && leftType !== 'number' ? [] : operands('number');
    if (last === '%' && (leftType === 'number' || leftType === 'decimal'))
      return operands(leftType);
    if (leftType && isGeometryType(leftType))
      return (['number', 'point'] as const)
        .filter((right) => geometryOperationType(leftType, last, right))
        .flatMap(operands);
    if (leftType === 'date')
      return (['number', 'date'] as const)
        .filter((right) => dateOperationType(leftType, last, right))
        .flatMap(operands);
    if (leftType && leftType !== 'number' && leftType !== 'decimal') return [];
    if (first === 'fade' && tokens.some(({ text }) => text === 'over')) return operands('number');
    return [
      ...operands('number'),
      ...operands('decimal'),
      ...(leftType && geometryOperationType(leftType, last, 'point') ? operands('point') : []),
      ...(leftType && dateOperationType(leftType, last, 'date') ? operands('date') : []),
    ];
  }
  if (first === 'return' && fn && !second) return operands(fn.result);

  const matchingActions = actions.flatMap((entry) => {
    let forms = actionForms(entry.syntax);
    const [required] = forms;
    if (required[0] !== first) return [];
    if (entry === contract.actions.setPrimaryScript) {
      if (!second)
        return studioPrimarySlots
          .filter((slot) => !variables.has(slot))
          .map((slot) => choice(slot, 'Primary event handler'));
      const slot = studioPrimarySlots.find((slot) => slot === second);
      if (!slot || variables.has(slot)) return [];
      const kind = defaultPrimaryScripts[slot];
      return completePattern(
        tokens,
        [
          'set',
          slot,
          'to',
          {
            type: 'text',
            preferred: [
              ...primaryNames(kind),
              choice('""', 'Disconnect this primary handler'),
              choice(JSON.stringify(kind), 'Restore the default handler'),
            ],
          },
        ],
        operands,
        extended,
      );
    }
    const bitmap = Object.hasOwn(entry.arguments, 'bitmapName');
    const vector = Object.hasOwn(entry.arguments, 'vectorName');
    if (vector && first === 'set' && third === 'to') return [];
    const arguments_ = { ...entry.arguments, ...entry.optionalArguments } as Record<
      string,
      SourceType
    >;
    if (entry === contract.actions.startTimer) {
      // Child objects must name a method. Movies and sprites can use the default handler.
      const receivers = [['to', 'sprite', 'target'], []];
      if (currentEvent?.context === 'studio-movie' && scope.instances.length)
        receivers.push(['to', 'instance', 'alias']);
      forms = receivers.flatMap((receiver) =>
        ['every', 'after'].flatMap((frequency) => {
          const base = [
            ...required.map((part) => (part === 'every' ? frequency : part)),
            ...receiver,
          ];
          const explicit = [...base, 'handler', 'method', 'persistent'];
          return receiver[1] === 'instance' ? [explicit] : [explicit, [...base, 'persistent']];
        }),
      );
    }
    return forms.flatMap((parts) => {
      const pattern = parts.map<string | SyntaxValue>((part, index) => {
        if (part.startsWith('"'))
          return {
            type: 'text',
            quoted:
              entry === contract.actions.setDirectToStage ||
              entry === contract.actions.placeSprite ||
              entry === contract.actions.playSound ||
              entry === contract.actions.queueSound
                ? { label: part, detail: 'Exact Cast member name', cursor: 1 }
                : bitmap || vector
                  ? { label: part, detail: bitmap ? 'Bitmap name' : 'Vector name', cursor: 1 }
                  : messageChoice,
          };
        if (part === entry.result?.name && index === parts.length - 1) {
          return {
            type: entry.result.type,
            identifier: true,
            preferred: [choice('card', 'Name for the new node')],
          };
        }
        if (entry === contract.actions.setExploreControl && part === 'value')
          return { type: 'number', alternatives: ['decimal', 'boolean'] };
        if (scope.scoreNames && entry === contract.actions.placeNode && part === 'sceneName')
          return {
            type: 'text',
            preferred: scope.scoreNames.scenes.map((name) =>
              choice(name, 'Scene created in this workflow'),
            ),
          };
        if (scope.scoreNames && entry === contract.actions.keyframePosition && part === 'name')
          return {
            type: 'text',
            preferred: scope.scoreNames.placements.map((name) =>
              choice(name, 'Placement in this workflow'),
            ),
          };
        if (entry === contract.actions.puppetTempo && part === 'fps')
          return {
            type: 'number',
            alternatives: ['decimal'],
            preferred: [
              choice('0', 'Restore the authored tempo'),
              choice('30', '30 frames per second'),
            ],
          };
        if (!argumentAt(parts, index, arguments_)) return part;
        if (studio && part === 'precision')
          return {
            type: 'number',
            preferred: [
              choice('2', 'Show two decimal places'),
              choice('-2', 'Show up to two decimal places, trimming trailing zeros'),
              choice('0', 'Display the nearest whole number'),
              choice('4', 'Show four decimal places'),
              choice('-4', 'Show up to four decimal places, trimming trailing zeros'),
            ],
          };
        if (entry === contract.actions.startTimer && part === 'alias')
          return {
            type: 'text',
            identifier: true,
            preferred: scope.instances.map((alias) => choice(alias, 'Parent instance')),
          };
        if (
          entry === contract.actions.startTimer &&
          part === 'method' &&
          parts.includes('instance')
        ) {
          const instance = tokens.at(-2)?.text;
          const preferred = [...scope.functions].flatMap(([qualified, fn]) => {
            const [owner, method, inherited] = qualified.split('.');
            if (
              owner !== instance ||
              !fn.parent ||
              inherited ||
              (fn.args.size && (fn.args.size !== 1 || [...fn.args.values()][0] !== 'text'))
            )
              return [];
            return [choice(JSON.stringify(method), 'Timer method')];
          });
          return { type: 'text', preferred };
        }
        const scroll =
          entry === contract.actions.scrollByLine ||
          entry === contract.actions.scrollByPage ||
          entry === contract.actions.setScrollTop;
        if (scroll && part === 'target')
          return {
            type: 'text',
            preferred: [
              ...(Object.hasOwn(eventFields, 'event.spriteId') && !variables.has('sprite')
                ? [choice('sprite', 'Current field sprite')]
                : []),
              ...scope.bindingTargets.map((name) => choice(name, 'Field sprite ID')),
            ],
          };
        if (scroll && part === 'amount' && entry !== contract.actions.setScrollTop)
          return {
            type: 'number',
            preferred: [choice('1', 'Scroll down'), choice('-1', 'Scroll up')],
          };
        if (entry === contract.actions.setFieldFocus)
          return { type: 'text', preferred: fieldFocusModes };
        if (entry === contract.actions.setSpriteConstraint)
          return {
            type: 'text',
            identifier: true,
            preferred: scope.bindingTargets.map((name) => choice(name, 'Stage sprite')),
          };
        if (
          part === 'target' &&
          (entry === contract.actions.setPan ||
            entry === contract.actions.setTilt ||
            entry === contract.actions.setFieldOfView ||
            entry === contract.actions.setPanoramaNode ||
            entry === contract.actions.enableHotspot ||
            entry === contract.actions.setSpriteDirectToStage ||
            entry === contract.actions.setTrackEnabled ||
            entry === contract.actions.setGifFrame ||
            entry === contract.actions.pauseGif ||
            entry === contract.actions.resumeGif ||
            entry === contract.actions.rewindGif ||
            entry === contract.actions.setMovieRate ||
            entry === contract.actions.setMovieTime ||
            entry === contract.actions.setMovieStartTime ||
            entry === contract.actions.setMovieStopTime)
        )
          return { type: 'text', identifier: true, preferred: spriteTargets() };
        if (entry === contract.actions.setTimeout && part === 'activity')
          return {
            type: 'text',
            identifier: true,
            preferred: timeoutFilters.map((activity) => choice(activity, 'Activity filter')),
          };
        if (
          studio &&
          part === 'target' &&
          (entry === contract.actions.gotoScoreMarker ||
            entry === contract.actions.playScoreMarker ||
            entry === contract.actions.startTimer)
        )
          return {
            type: 'text',
            identifier: true,
            preferred: scope.bindingTargets.map((name) => choice(name, 'Required text parameter')),
          };
        return {
          type: arguments_[part],
          alternatives: entry.decimalArguments?.includes(part) ? ['decimal'] : undefined,
          preferred:
            entry === contract.actions.setDiagram && part === 'setting'
              ? Object.keys(contract.diagramSettings ?? {}).map((name) =>
                  choice(JSON.stringify(name), 'Diagram setting'),
                )
              : undefined,
        };
      });
      const options = completePattern(tokens, pattern, operands, extended);
      if (
        studio &&
        parts.at(-1) === 'delimiter' &&
        options.length &&
        (last === 'to' || last === '=')
      )
        return [
          choice('","', 'Default item separator'),
          ...options.filter(({ label }) => !['""', 'EMPTY', 'RETURN'].includes(label)),
        ];
      if (last === 'to' && entry === contract.actions.setMovieStopTime)
        return options.map((item) =>
          item.label === '0' ? choice('60', 'One second in sixtieths') : item,
        );
      if (
        last === 'to' &&
        (entry === contract.actions.playSound || entry === contract.actions.queueSound)
      ) {
        const from = tokens.at(-3);
        const start =
          tokens.at(-4)?.text === 'from' && from?.kind === 'number' ? Number(from.text) : 0;
        const end = Math.min(604_800_000, start + 1000);
        return options.map((item) =>
          item.label === '0' ? choice(String(end), 'Sound out point in milliseconds') : item,
        );
      }
      if (first === 'fade' && last === 'over')
        return options.map((item) =>
          item.label === '0' ? choice('1000', 'One second in milliseconds') : item,
        );
      if (entry === contract.actions.setFieldOfView && last === 'to' && options.length)
        return [
          choice('60', '60° vertical field of view'),
          ...options.filter(({ label }) => label !== '0' && label !== '0.5'),
        ];
      if (entry === contract.actions.setTrackEnabled && options.some(({ label }) => label === '0'))
        return [
          choice('1', 'Video picture'),
          choice('2', 'Original sound'),
          choice('3', 'First attached track'),
          ...options.filter(({ label }) => label !== '0'),
        ];
      if (
        (entry === contract.actions.setPanoramaNode && last === 'to') ||
        entry === contract.actions.enableHotspot
      )
        return options.map((item) => (item.label === '0' ? choice('1', 'Positive ID') : item));
      if (entry === contract.actions.setSoundPan && last === 'to' && options.length)
        return [choice('-100', 'Left'), choice('0', 'Center'), choice('100', 'Right'), ...options];
      if (last === 'sound' && parts.includes('sound'))
        return options.map((item) =>
          item.label === '0' ? choice('1', 'Sound channel (1–8)') : item,
        );
      if (
        (entry === contract.actions.createScene && last === 'frames') ||
        (entry === contract.actions.placeNode && last === 'for')
      )
        return options.map((item) =>
          item.label === '0' ? choice('30', 'One second at 30 fps') : item,
        );
      if (entry === contract.actions.puppetTempo && !second)
        return options.map((item) =>
          item.label === '0.5' ? choice('7.5', '7.5 frames per second') : item,
        );
      if (entry === contract.actions.startTimer && parts.includes('instance') && last === 'handler')
        return options.filter(({ label }) => label !== '""');
      if (
        (entry === contract.actions.puppetSprite && !second) ||
        (entry === contract.actions.setChannelMoveable && last === 'channel')
      )
        return options.map((item) =>
          item.label === '0' ? choice('1', 'First saved Score channel') : item,
        );
      if (studio && (last === 'sprite' || (first === 'set' && second === 'layer' && last === 'to')))
        return options.map((item) => (item.label === '0' ? choice('1', 'One-based index') : item));
      if (bitmap && (last === 'color' || (first === 'set' && last === 'to')))
        return options.map((item) =>
          item.label === '""' ? choice('"#21765fff"', 'Hex color with alpha') : item,
        );
      if (
        vector &&
        last &&
        (last === 'path' || (first !== 'add' && ['point', 'inHandle', 'outHandle'].includes(last)))
      )
        return options.map((item) => (item.label === '0' ? choice('1', 'One-based index') : item));
      if (vector && first === 'set' && (second === 'fill' || second === 'stroke'))
        return options.map((item) =>
          item.label === '""' ? choice('"#21765f"', 'Hex color') : item,
        );
      if ((entry === contract.actions.placeSprite || bitmap || vector) && last === 'size')
        return options.map((item) =>
          item.label === '0' ? choice('100', 'Positive integer') : item,
        );
      if (studio && (first === 'draw' || first === 'erase'))
        return options.map((item) => {
          if (item.label === '""')
            return last === 'color'
              ? choice('"#21765f"', 'Hex color')
              : { label: '"guide"', detail: 'Drawing name', cursor: 1 };
          if (item.label === '0' && (last === 'width' || last === 'size'))
            return choice(last === 'width' ? '2' : '100', 'Positive integer');
          return item;
        });
      if (
        entry === contract.actions.startTimer ||
        entry === contract.actions.setTimerPeriod ||
        entry === contract.actions.setTimerHandler ||
        entry === contract.actions.cancelTimer ||
        entry === contract.actions.setTimeout
      )
        return options.map((item) =>
          item.label === '0'
            ? choice('250', 'Milliseconds')
            : item.label === '""'
              ? last === 'handler' || (entry === contract.actions.setTimerHandler && last === 'to')
                ? { label: '"pulse"', detail: 'Handler name', cursor: 1 }
                : { label: '"blink"', detail: 'Timer name', cursor: 1 }
              : item,
        );
      return options;
    });
  });
  if ((first === 'the' || first === 'set') && !predicate) {
    for (const [name, type] of propertyWrites) {
      const prefix = first === 'set' ? ['set', 'the', name, 'to'] : ['the', name, '='];
      const options = completePattern(tokens, [...prefix, { type }], operands, extended);
      if (!options.length || tokens.length !== prefix.length) {
        matchingActions.push(...options);
        continue;
      }
      if (name === 'traceLoad')
        matchingActions.push(
          choice('0', 'Off'),
          choice('1', 'Cast member names'),
          choice('2', 'Names, frame and movie'),
        );
      if (name === 'traceLogFile')
        matchingActions.push(choice('"Run.txt"', propertyHints.get('the traceLogFile')));
      if (name === 'timeoutLength')
        matchingActions.push(choice('600', 'Ten seconds'), choice('10800', 'Three minutes'));
      if (name === 'timeoutScript')
        matchingActions.push(
          ...primaryNames('timeOut'),
          choice('""', 'Restore the default timeOut handler'),
        );
      matchingActions.push(
        ...options.filter(({ label }) => {
          if (name === 'timeoutLength') return label !== '0';
          if (name !== 'traceLogFile' && name !== 'timeoutScript') return true;
          if (variables.has(label)) return true;
          return (
            label !== 'TAB' &&
            label !== 'RETURN' &&
            (name !== 'timeoutScript' || (label !== 'SPACE' && label !== 'QUOTE'))
          );
        }),
      );
    }
  }
  if (first === 'set' && !predicate) {
    if (!second)
      return [...matchingActions, ...[...assignable].map(([name, type]) => choice(name, type))];
    const type = assignable.get(second);
    if (type && third !== 'of')
      return [
        ...matchingActions,
        ...completePattern(tokens, ['set', second, 'to', { type }], operands, extended),
      ];
  }
  if (first === 'local' && third === 'as' && !predicate) {
    const declaration = declaredType(tokens, 3, contract);
    if (!declaration || tokens[declaration.end]?.text !== '=') return [];
    return completePattern(
      tokens,
      [
        ...tokens.slice(0, declaration.end).map(({ text }) => text),
        '=',
        { type: declaration.type },
      ],
      operands,
      extended,
    );
  }
  if (first === 'repeat' && contract.repeatCount !== undefined && !predicate) {
    if (studio && !second)
      return [
        choice('with', 'i = 1 to 5, i = 5 down to 1 or i in [1, 2, 3]'),
        ...(!variables.has('while')
          ? [
              choice(
                'while',
                `Test before each iteration, up to ${contract.repeatCount} iterations`,
              ),
            ]
          : []),
        ...operands('number'),
      ];
    if (studio && second === 'with')
      return repeatWithChoices(tokens, assignable, variables, operands);
    return completePattern(tokens, ['repeat', { type: 'number' }], operands, extended);
  }
  if (first === 'end' && block && !second) return [choice(block.kind)];
  if (first === 'end' && fn && !second) return [choice('function')];
  if (predicate || (!studio && first === 'if')) {
    const condition = tokens.slice(
      predicate?.start ?? Math.max(0, tokens.map(({ text }) => text).lastIndexOf('and')) + 1,
    );
    const last = condition.at(-1);
    if (!last) return operands();
    const leftType = predicate?.type ?? operandType(condition[0]);
    const putOptions =
      first === 'put' && !predicate?.closing
        ? putPositions.map((placement) => choice(placement, 'Write to a text container'))
        : [];
    if (
      first === 'put' &&
      predicate?.comparison === undefined &&
      leftType &&
      isCollectionType(leftType)
    )
      return [...joins, ...putOptions];
    if (leftType && isCollectionType(leftType)) return [];
    if (last.text === '+' && extended) return operands('number');
    const comparison = predicate
      ? (predicate.comparison ?? -1) - predicate.start
      : condition.findIndex(({ text }) =>
          contract.comparisons.some((operator) => operator === text),
        );
    if (comparison === condition.length - 1) {
      if (studio && comparison === 1 && condition[0].text === 'the keyCode')
        return [...directorCodes, ...operands('number')];
      if (
        studio &&
        ((comparison === 1 && ['the key', 'the keyPressed'].includes(condition[0].text)) ||
          (comparison === 3 &&
            condition[0].text === 'keyPressed' &&
            condition[1].text === '(' &&
            condition[2].text === ')' &&
            !scope.functions.has('keyPressed')))
      )
        return [...keyCharacters, ...operands('text')];
      if (
        studio &&
        comparison === 3 &&
        condition[0].text === 'fieldFocus' &&
        !scope.functions.has('fieldFocus')
      )
        return [...fieldFocusModes, ...operands('text')];
      if (
        comparison === 1 &&
        isStudioMediaEvent(event) &&
        condition[0].text === 'event.mediaKind'
      ) {
        return [
          choice('"video"', 'Video sprite'),
          ...(event.startsWith('sprite') ? [] : [choice('"audio"', 'Sound channel')]),
          ...operands('text'),
        ];
      }
      if (comparison === 1 && event === 'timeOut') {
        if (condition[0].text === 'event.activity')
          return [
            ...studioTimeoutActivities.map((activity) =>
              choice(JSON.stringify(activity), 'Activity filter'),
            ),
            ...operands('text'),
          ];
        if (condition[0].text === 'event.handler')
          return [
            ...primaryNames('timeOut'),
            choice('"timeOut"', 'Default inactivity handler'),
            ...operands('text'),
          ];
      }
      if (comparison === 1 && (isStudioPointerEvent(event) || isStudioKeyEvent(event))) {
        const field = condition[0].text;
        const values = isStudioKeyEvent(event)
          ? field === 'event.phase'
            ? scope.keyPhase
              ? [scope.keyPhase]
              : studioKeyPhasesFor(event)
            : keyValues.get(field)
          : pointerValues.get(field);
        if (values)
          return [
            ...values.map((value) => choice(JSON.stringify(value), condition[0].text)),
            ...operands('text'),
          ];
      }
      return operands(leftType);
    }
    const continuations = predicate
      ? [...(predicate.closing ? [choice(predicate.closing)] : []), choice('and'), choice('or')]
      : [choice('then'), choice('and')];
    if (comparison > 0) return [...continuations, ...putOptions];
    const dynamic =
      leftType === 'dynamic' ||
      (studio &&
        !leftType &&
        condition[0].text === 'value' &&
        condition[1]?.text === '(' &&
        !scope.functions.has('value'));
    return [
      ...(leftType === 'boolean' ? [] : mod),
      ...(first === 'put' ? joins : []),
      ...putOptions,
      ...(studio && (first === 'if' || whileLoop(tokens, scope)) ? [choice('=', 'Equal to')] : []),
      ...contract.comparisons
        .filter(
          (operator) =>
            dynamic ||
            (textComparisons.includes(operator)
              ? leftType === 'text'
              : leftType === 'number' || leftType === 'decimal' || leftType === 'date') ||
            operator === '==' ||
            operator === '!=',
        )
        .map((operator) => choice(operator)),
      ...(leftType === 'boolean' || dynamic ? continuations : []),
    ];
  }
  return matchingActions;
}

export function behaviorCompletions(
  source: string,
  version: number,
  cursor: number,
  studioScope?: BehaviorStudioScope | StudioScriptKind,
  definitions: readonly StudioScriptSource[] = [],
): BehaviorCompletion[] {
  const contract = sourceContract(version);
  if (!contract) return [];
  const previous = source.slice(0, cursor).split(behaviorLineBreak);
  const before = previous.pop()!;
  const lineStart = cursor - before.length;
  const line = source.slice(lineStart).split(behaviorLineBreak, 1)[0];
  const allowDecimals = version === BEHAVIOR_STUDIO_VERSION;
  const scope = readScope(previous, contract, definitions, studioScope);
  const block = scope.blocks.at(-1);
  const inCase = block?.kind === 'case';
  const lineTokens = [...scanBehaviorLine(line, allowDecimals, false, inCase)];
  const atCursor = lineTokens.find(
    (token) =>
      token.column - 1 < before.length && token.column - 1 + token.text.length >= before.length,
  );
  if (
    atCursor?.kind === 'comment' ||
    (atCursor?.kind === 'invalid' && atCursor.text.startsWith('"')) ||
    (atCursor?.kind === 'string' && atCursor.column - 1 + atCursor.text.length > before.length)
  )
    return [];
  // A leading minus belongs to the precision literal. Replace it together
  // with any digits so a negative completion cannot insert a second sign.
  const precisionLiteral =
    allowDecimals &&
    (atCursor?.kind === 'number' || atCursor?.text === '-') &&
    /^\s*(?:the\s+floatPrecision\s*=|set\s+the\s+floatPrecision\s+to)\s*$/u.test(
      line.slice(0, atCursor.column - 1),
    );
  const fragment =
    atCursor?.kind === 'word' || precisionLiteral || symbolLiteral(atCursor)
      ? atCursor
      : lineTokens.find(({ kind, column }) => kind === 'word' && column - 1 === before.length);
  let start = fragment ? fragment.column - 1 : before.length;
  let prefix = before.slice(start);
  let end = fragment ? start + fragment.text.length : before.length;
  let raw = words(before.slice(0, start), allowDecimals, inCase);
  let inline: InlineCommand | undefined;
  let canAddElse = false;
  if (allowDecimals && (scope.event || scope.currentFunction)) {
    const labelSize = caseLabelSize(raw, block);
    if (labelSize && block) {
      if (
        (!block.branch && raw[0].text === 'otherwise') ||
        block.otherwise ||
        block.branch === 'pending'
      )
        return [];
      nextBranch(scope, block, raw[0].text === 'otherwise');
    } else if (raw[0]?.text === 'else' && !scope.inlineIf) {
      if (block?.kind !== 'if' || block.otherwise) return [];
      nextBranch(scope, block, raw[1]?.text !== 'if');
    }
    const { parts, openIfs } = branchParts(raw, labelSize);
    canAddElse = openIfs > 0;
    if (parts.length > 1)
      inline = labelSize === 1 && parts.length === 2 ? 'otherwise' : 'statement';
    raw = parts.at(-1)!;
  }
  const tokens = allowDecimals
    ? raw.flatMap((token) => splitStudioMembers(token, line, scope))
    : raw;
  const dot = prefix.lastIndexOf('.');
  if (allowDecimals && fragment && dot > 0) {
    const base = splitStudioMembers({ ...fragment, text: prefix.slice(0, dot) }, line, scope);
    const name = base[0].text;
    const fields = scope.event && contract.events[scope.event]?.fields;
    if (
      name === 'PI' ||
      tokens.at(-1)?.text === '.' ||
      Object.hasOwn(studioTextConstants, name) ||
      Object.hasOwn(studioBooleanConstants, name) ||
      hasVariable(scope, name) ||
      (fields && Object.hasOwn(fields, name)) ||
      (tokens.at(-1)?.text === 'the' &&
        (name === 'systemdate' || studioProperties.has('the ' + name)))
    ) {
      tokens.push(...base, { kind: 'symbol', text: '.', column: fragment.column + dot });
      const next = fragment.text.indexOf('.', prefix.length);
      if (next >= 0) end = start + next;
      start += dot + 1;
      prefix = prefix.slice(dot + 1);
    }
  }
  const propertyPrefix =
    version === BEHAVIOR_STUDIO_VERSION && !hasVariable(scope, 'the')
      ? groupStudioProperties(tokens)
      : '';
  const chunkHint = allowDecimals ? studioExpressionTerms(tokens, scope) : undefined;
  const existing = new Set<string>();
  const existingPair = line[end] === '(' ? '()' : line[end] === '[' ? '[]' : undefined;
  const candidates = candidateList(
    tokens,
    scope,
    contract,
    studioScope,
    propertyPrefix + prefix,
    source.slice(lineStart + line.length),
    (kind) =>
      [source, ...definitions.filter((d) => d.version === version).map((d) => d.source)].flatMap(
        (text) =>
          text.split(behaviorLineBreak).flatMap((line) => {
            if (!line.includes(kind)) return [];
            const [start, event, name, end] = words(line, true);
            return start?.text === 'on' && event?.text === kind && name?.kind === 'string' && !end
              ? [choice(name.text, `Named ${kind} handler`)]
              : [];
          }),
      ),
    chunkHint,
    inline,
  );
  // Avoid offering else in an argument slot, e.g. after "then go to marker".
  const addElse =
    canAddElse &&
    tokens.length &&
    !chunkHint &&
    ((!candidates.length && !isExpressionOperator(tokens.at(-1))) ||
      (['put', 'return'].includes(tokens[0].text) &&
        followsValue(tokens, tokens.length, scope, 'else')));
  const options = (addElse ? [...candidates, choice('else')] : candidates)
    .filter(({ label }) => label.startsWith(propertyPrefix))
    .map((candidate) =>
      propertyPrefix
        ? { ...candidate, label: candidate.label.slice(propertyPrefix.length) }
        : candidate,
    )
    .map((candidate) =>
      existingPair && candidate.label.endsWith(existingPair)
        ? { ...candidate, label: candidate.label.slice(0, -2), cursor: candidate.label.length - 1 }
        : candidate,
    )
    .filter(({ label }) => {
      if (
        !label.toLowerCase().startsWith(prefix.toLowerCase()) ||
        label === line.slice(start, end) ||
        existing.has(label)
      )
        return false;
      existing.add(label);
      return true;
    })
    .map((candidate) => ({ ...candidate, from: lineStart + start, to: lineStart + end }));
  if (allowDecimals && options.length && atCursor?.text === '&')
    options.unshift({ ...joins[1], from: cursor - 1, to: cursor });
  return options;
}
