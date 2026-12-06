import {
  BEHAVIOR_STUDIO_VERSION,
  behaviorLanguageContract,
  studioBehaviorLanguageContract,
  type BehaviorLanguageContract,
  type BehaviorLanguageEventKind,
  type BehaviorParameterType,
} from './language-contract';
import type { BehaviorLocation } from './language';
import { behaviorLineBreak, scanBehaviorLine, type BehaviorSourceToken } from './source-lexer';

export type BehaviorSource = Readonly<{ name: string; version: number; source: string }>;
export type BehaviorSourceSelection = BehaviorSource & {
  location: BehaviorLocation;
};

type SourceContract = BehaviorLanguageContract<never, BehaviorLanguageEventKind>;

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

function words(line: string, allowDecimals = false) {
  return [...scanBehaviorLine(line, allowDecimals)].filter(
    ({ kind }) => kind !== 'space' && kind !== 'comment',
  );
}

function handlerEvent(token: BehaviorSourceToken | undefined, contract: SourceContract) {
  if (token?.kind === 'string' && contract.events.message) return 'message';
  if (token && token.text !== 'message' && Object.hasOwn(contract.events, token.text))
    return token.text as BehaviorLanguageEventKind;
}

function actionParts(syntax: string) {
  const [before, bracketed] = syntax.split(' [');
  const prefix = words(before).map(({ text }) => text);
  if (!bracketed) return { required: prefix };
  const [optional, after = ''] = bracketed.split(']');
  const suffix = words(after).map(({ text }) => text);
  return {
    required: [...prefix, ...suffix],
    withOptional: [...prefix, ...words(optional).map(({ text }) => text), ...suffix],
  };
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

export function highlightBehaviorSource(source: string, version: number) {
  const contract = sourceContract(version);
  if (!contract) return source.split(behaviorLineBreak).map((text) => [{ text }]);
  const types = new Set<string>(contract.parameterTypes);
  let event: BehaviorLanguageEventKind | undefined;
  return source.split(behaviorLineBreak).map((line) => {
    const tokens = [...scanBehaviorLine(line, version === BEHAVIOR_STUDIO_VERSION)];
    const content = tokens.filter(({ kind }) => kind !== 'space' && kind !== 'comment');
    const [head, second, separator, declaredType] = content;
    if (head?.text === 'on') event = handlerEvent(second, contract);
    const context = event ? contract.events[event] : undefined;
    const commandWords = new Set<BehaviorSourceToken>();
    if (event) {
      for (const command of Object.values(contract.actions)) {
        if (!command.events.includes(event)) continue;
        const prefix = actionPrefix(actionParts(command.syntax).required, command.arguments);
        if (prefix.every((part, index) => content[index]?.text === part)) {
          content.slice(0, prefix.length).forEach((token) => commandWords.add(token));
        }
      }
    }
    if (head?.text === 'end' && !second) event = undefined;
    return tokens.map((token) => {
      const { kind, text } = token;
      if (
        types.has(text) &&
        (text !== 'decimal' || (separator?.text === 'as' && token === declaredType))
      )
        return { kind: 'type', text };
      if (head?.text === 'on' && token === second && context) return { kind: 'event', text };
      if (context && Object.hasOwn(context.fields, text)) return { kind: 'field', text };
      if (contract.keywords.has(text) || commandWords.has(token)) return { kind: 'keyword', text };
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

interface Scope {
  event?: BehaviorLanguageEventKind;
  hasHandler: boolean;
  blocks: {
    kind: 'if' | 'repeat';
    otherwise?: boolean;
    locals: Map<string, BehaviorParameterType>;
  }[];
  locals: Map<string, BehaviorParameterType>;
  parameters: Map<string, BehaviorParameterType>;
  properties: Map<string, BehaviorParameterType>;
}

function readScope(lines: string[], contract: SourceContract): Scope {
  const scope: Scope = {
    hasHandler: false,
    blocks: [],
    locals: new Map(),
    parameters: new Map(),
    properties: new Map(),
  };
  for (const line of lines) {
    const tokens = words(line, contract.version === BEHAVIOR_STUDIO_VERSION);
    const [head, second, separator, type] = tokens.map(({ text }) => text);
    if (head === 'on') {
      scope.hasHandler = true;
      scope.event = handlerEvent(tokens[1], contract);
      scope.blocks = [];
      scope.locals.clear();
    } else if (head === 'end') {
      if (second && scope.blocks.at(-1)?.kind === second) scope.blocks.pop();
      if (!second) {
        scope.event = undefined;
        scope.blocks = [];
        scope.locals.clear();
      }
    } else if (head === 'else') {
      const block = scope.blocks.at(-1);
      if (block?.kind === 'if' && !block.otherwise) {
        block.otherwise = true;
        block.locals.clear();
      }
    } else if (
      scope.event &&
      (head === 'if' || (head === 'repeat' && contract.repeatCount !== undefined))
    ) {
      scope.blocks.push({ kind: head, locals: new Map() });
    } else if (separator === 'as' && tokens[1]?.kind === 'word') {
      const registered = contract.parameterTypes.find((candidate) => candidate === type);
      if (!registered) continue;
      if (head === 'parameter' && !scope.hasHandler) scope.parameters.set(second, registered);
      if (
        head === 'property' &&
        !scope.hasHandler &&
        contract.properties?.types.some((type) => type === registered)
      )
        scope.properties.set(second, registered);
      if (
        head === 'local' &&
        scope.event &&
        contract.keywords.has('local') &&
        tokens[4]?.text === '=' &&
        tokens[5]
      )
        (scope.blocks.at(-1)?.locals ?? scope.locals).set(second, registered);
    } else if (scope.event && tokens.at(-2)?.text === 'as') {
      const name = tokens.at(-1);
      if (name?.kind !== 'word' || name.text.includes('.') || contract.keywords.has(name.text))
        continue;
      const declaration = Object.values(contract.actions).find(
        ({ events, syntax, arguments: args, result }) => {
          if (!result || !events.includes(scope.event!)) return false;
          const parts = actionParts(syntax).required;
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

interface SyntaxValue {
  type: BehaviorParameterType;
  alternatives?: readonly BehaviorParameterType[];
  message?: boolean;
  preferred?: Candidate[];
  declaration?: boolean;
}

function completePattern(
  tokens: BehaviorSourceToken[],
  pattern: (string | SyntaxValue)[],
  operands: (type?: BehaviorParameterType) => Candidate[],
  extended: boolean,
  operandType?: (token: BehaviorSourceToken) => BehaviorParameterType | undefined,
): Candidate[] {
  let index = 0;
  for (const part of pattern) {
    const current = tokens[index];
    if (typeof part === 'string') {
      if (!current) return [choice(part)];
      if (current.text !== part) return [];
      index += 1;
    } else if (part.message) {
      if (!current) return [messageChoice];
      if (current.kind !== 'string') return [];
      index += 1;
    } else if (part.declaration) {
      if (!current) return part.preferred ?? [];
      if (current.kind !== 'word') return [];
      index += 1;
    } else {
      if (!current)
        return [
          ...(part.preferred ?? []),
          ...[part.type, ...(part.alternatives ?? [])].flatMap((type) => operands(type)),
        ];
      index += 1;
      const integerExpression =
        part.type === 'number' && (!part.alternatives || operandType?.(current) === 'number');
      while (extended && integerExpression && tokens[index]?.text === '+') {
        index += 1;
        if (!tokens[index]) return operands('number');
        index += 1;
      }
    }
  }
  return [];
}

function candidateList(
  tokens: BehaviorSourceToken[],
  scope: Scope,
  contract: SourceContract,
): Candidate[] {
  const [first, second, third, fourth] = tokens.map(({ text }) => text);
  if (first === 'on') {
    if (scope.event || second) return [];
    return Object.entries(contract.events).map(([event, entry]) =>
      event === 'message' ? messageChoice : choice(event, `${entry.context} event`),
    );
  }
  if (first === 'parameter' || first === 'property' || first === 'local') {
    const types = first === 'property' ? contract.properties?.types : contract.parameterTypes;
    if (
      !types ||
      (first === 'local' ? !scope.event || !contract.keywords.has('local') : scope.hasHandler)
    )
      return [];
    if (!second) return [];
    if (!third) return [choice('as')];
    if (third === 'as' && !fourth) return types.map((type) => choice(type, 'Type'));
    if (
      tokens[4]?.text === '=' &&
      tokens.length === 5 &&
      first !== 'local' &&
      types.some((type) => type === fourth)
    )
      return sample[fourth as BehaviorParameterType] ?? [];
  }
  const event = scope.event;
  const currentEvent = event ? contract.events[event] : undefined;
  if (!event || !currentEvent) {
    if (tokens.length) return [];
    return [
      choice('on', 'Event handler'),
      ...(!scope.hasHandler ? [choice('parameter', 'Parameter declaration')] : []),
      ...(!scope.hasHandler && contract.properties ? [choice('property', 'Simulation state')] : []),
    ];
  }
  const extended = contract.keywords.has('local');
  const usesProperties =
    currentEvent.context === contract.properties?.context ||
    contract.properties?.additionalContexts?.includes(currentEvent.context);
  const assignable = new Map([
    ...(usesProperties ? scope.properties : []),
    ...scope.locals,
    ...scope.blocks.flatMap(({ locals }) => [...locals]),
  ]);
  const variables = new Map([...scope.parameters, ...assignable]);
  const fields = Object.entries(currentEvent.fields);
  const operandType = (token: BehaviorSourceToken): BehaviorParameterType | undefined =>
    variables.get(token.text) ??
    (Object.hasOwn(currentEvent.fields, token.text)
      ? currentEvent.fields[token.text]
      : undefined) ??
    (token.kind === 'number'
      ? token.text.includes('.')
        ? 'decimal'
        : 'number'
      : token.kind === 'string'
        ? 'text'
        : ['true', 'false'].includes(token.text)
          ? 'boolean'
          : undefined);
  const operands = (type?: BehaviorParameterType) => [
    ...fields
      .filter(([, value]) => !type || value === type)
      .map(([name, value]) => choice(name, `${value} event field`)),
    ...[...variables]
      .filter(([, value]) => !type || value === type)
      .map(([name, value]) => choice(name, value)),
    ...(type
      ? (sample[type] ?? [])
      : contract.parameterTypes.flatMap((candidate) => sample[candidate] ?? [])),
  ];

  const actions = Object.values(contract.actions).filter((entry) => entry.events.includes(event));
  const block = scope.blocks.at(-1);
  if (!first) {
    return [
      ...actions.map((entry) => {
        const parts = actionParts(entry.syntax).required;
        const arguments_ = entry.arguments;
        const prefix = actionPrefix(parts, arguments_);
        return choice(prefix.join(' '), entry.syntax);
      }),
      choice('if', 'Conditional block'),
      choice(block ? `end ${block.kind}` : 'end'),
      ...(extended && block?.kind === 'if' && !block.otherwise ? [choice('else')] : []),
      ...(extended ? [choice('local', 'Local declaration')] : []),
      ...(assignable.size ? [choice('set', 'Assignment')] : []),
      ...(contract.repeatCount !== undefined ? [choice('repeat', 'Repeat block')] : []),
    ];
  }

  const matchingActions = actions.flatMap((entry) => {
    const { required, withOptional } = actionParts(entry.syntax);
    if (required[0] !== first) return [];
    const arguments_ = { ...entry.arguments, ...entry.optionalArguments } as Record<
      string,
      BehaviorParameterType
    >;
    const forms = withOptional ? [required, withOptional] : [required];
    return forms.flatMap((parts) => {
      const pattern = parts.map<string | SyntaxValue>((part, index) => {
        if (part.startsWith('"')) return { type: 'text', message: true };
        if (part === entry.result?.name && index === parts.length - 1) {
          return {
            type: entry.result.type,
            declaration: true,
            preferred: [choice('card', 'Name for the new node')],
          };
        }
        if (entry === contract.actions.setExploreControl && part === 'value')
          return { type: 'number', alternatives: ['decimal', 'boolean'] };
        if (!argumentAt(parts, index, arguments_)) return part;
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
      return completePattern(tokens, pattern, operands, extended, operandType);
    });
  });
  if (first === 'set') {
    if (!second)
      return [...matchingActions, ...[...assignable].map(([name, type]) => choice(name, type))];
    const type = assignable.get(second);
    if (type && third !== 'of')
      return [
        ...matchingActions,
        ...completePattern(tokens, ['set', second, 'to', { type }], operands, extended),
      ];
  }
  if (
    first === 'local' &&
    third === 'as' &&
    tokens[4]?.text === '=' &&
    contract.parameterTypes.some((type) => type === fourth)
  ) {
    return completePattern(
      tokens,
      ['local', second, 'as', fourth, '=', { type: fourth as BehaviorParameterType }],
      operands,
      extended,
    );
  }
  if (first === 'repeat' && contract.repeatCount !== undefined)
    return completePattern(tokens, ['repeat', { type: 'number' }], operands, extended);
  if (first === 'end' && block && !second) return [choice(block.kind)];
  if (first === 'if') {
    const condition = tokens.slice(
      Math.max(0, tokens.map(({ text }) => text).lastIndexOf('and')) + 1,
    );
    const last = condition.at(-1);
    if (!last) return operands();
    const leftType = operandType(condition[0]);
    if (last.text === '+' && extended) return leftType === 'decimal' ? [] : operands('number');
    const comparison = condition.findIndex(({ text }) =>
      contract.comparisons.some((operator) => operator === text),
    );
    if (comparison === condition.length - 1) return operands(leftType);
    if (comparison > 0) return [choice('then'), choice('and')];
    return [
      ...contract.comparisons
        .filter(
          (operator) =>
            leftType === 'number' ||
            leftType === 'decimal' ||
            operator === '==' ||
            operator === '!=',
        )
        .map((operator) => choice(operator)),
      ...(leftType === 'boolean' ? [choice('then'), choice('and')] : []),
    ];
  }
  return matchingActions;
}

export function behaviorCompletions(
  source: string,
  version: number,
  cursor: number,
): BehaviorCompletion[] {
  const contract = sourceContract(version);
  if (!contract) return [];
  const previous = source.slice(0, cursor).split(behaviorLineBreak);
  const before = previous.pop()!;
  const lineStart = cursor - before.length;
  const line = source.slice(lineStart).split(behaviorLineBreak, 1)[0];
  const allowDecimals = version === BEHAVIOR_STUDIO_VERSION;
  const lineTokens = [...scanBehaviorLine(line, allowDecimals)];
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
  const fragment =
    atCursor?.kind === 'word'
      ? atCursor
      : lineTokens.find(({ kind, column }) => kind === 'word' && column - 1 === before.length);
  const start = fragment ? fragment.column - 1 : before.length;
  const prefix = before.slice(start);
  const end = fragment ? start + fragment.text.length : before.length;
  const tokens = words(before.slice(0, start), allowDecimals);
  const existing = new Set<string>();
  return candidateList(tokens, readScope(previous, contract), contract)
    .filter(({ label }) => {
      if (
        !label.toLowerCase().startsWith(prefix.toLowerCase()) ||
        label === fragment?.text ||
        existing.has(label)
      )
        return false;
      existing.add(label);
      return true;
    })
    .map((candidate) => ({ ...candidate, from: lineStart + start, to: lineStart + end }));
}
