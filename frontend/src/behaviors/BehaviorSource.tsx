import {
  forwardRef,
  useImperativeHandle,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type RefObject,
} from 'react';
import { BEHAVIOR_STUDIO_VERSION, behaviorLanguageContract } from './language-contract';
import type { BehaviorLocation, BehaviorStudioScope } from './language';
import type { StudioScriptKind, StudioScriptSource } from './studio-scripts';
import {
  behaviorCompletions,
  behaviorSourceOffset,
  highlightBehaviorSource,
  type BehaviorCompletion,
  type BehaviorSource,
} from './source-tools';
import './behavior-source.css';

interface SourceCodeProps {
  source: BehaviorSource;
  location?: BehaviorLocation;
}

export function BehaviorSourceCode({ source, location }: SourceCodeProps) {
  const selectedLine = useRef<HTMLSpanElement>(null);
  const lines = useMemo(
    () => highlightBehaviorSource(source.source, source.version),
    [source.source, source.version],
  );
  useLayoutEffect(() => {
    selectedLine.current?.focus({ preventScroll: true });
    selectedLine.current?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [location, source.source, source.version]);
  return (
    <>
      {location && (
        <p>
          Line {location.line}, column {location.column}
        </p>
      )}
      <pre className="behavior-source-code" tabIndex={0} aria-label={`${source.name} source`}>
        <code>
          {lines.map((tokens, index) => {
            const active = location?.line === index + 1;
            return (
              <span
                key={index}
                className="behavior-source-line"
                data-line={index + 1}
                aria-current={active ? 'location' : undefined}
                tabIndex={active ? -1 : undefined}
                ref={active ? selectedLine : undefined}
              >
                <SourceTokens tokens={tokens} />
                {index < lines.length - 1 ? '\n' : ''}
              </span>
            );
          })}
        </code>
      </pre>
    </>
  );
}

function SourceTokens({ tokens }: { tokens: { text: string; kind?: string }[] }) {
  return tokens.map(({ text, kind }, index) => (
    <span key={index} data-token={kind}>
      {text}
    </span>
  ));
}

export function BehaviorSourceLocationButton({
  location,
  sourceName,
  onClick,
}: {
  location: BehaviorLocation;
  sourceName: string;
  onClick: (event: MouseEvent<HTMLButtonElement>) => void;
}) {
  const text = `Line ${location.line}, column ${location.column}`;
  return (
    <button
      type="button"
      className="behavior-source-location"
      aria-label={`Open ${sourceName} at line ${location.line}, column ${location.column}`}
      onClick={onClick}
    >
      {text}
    </button>
  );
}

export interface BehaviorSourceEditorHandle {
  goTo(location: BehaviorLocation): void;
}

interface SourceEditorProps {
  value: string;
  version: number;
  maxLength: number;
  diagnosticId?: string;
  studioScope?: BehaviorStudioScope | StudioScriptKind;
  studioDefinitions?: readonly StudioScriptSource[];
  inputRef?: RefObject<HTMLTextAreaElement | null>;
  disabled?: boolean;
  onChange(next: string): void;
}

export const BehaviorCodeEditor = forwardRef<BehaviorSourceEditorHandle, SourceEditorProps>(
  function BehaviorCodeEditor(
    {
      value,
      version,
      maxLength,
      diagnosticId,
      onChange,
      studioScope,
      studioDefinitions,
      inputRef,
      disabled,
    },
    ref,
  ) {
    const internalInput = useRef<HTMLTextAreaElement>(null);
    const input = inputRef ?? internalInput;
    const overlay = useRef<HTMLPreElement>(null);
    const list = useRef<HTMLUListElement>(null);
    const composing = useRef(false);
    const pendingCursor = useRef<number | null>(null);
    const id = useId();
    const [cursor, setCursor] = useState(0);
    const [open, setOpen] = useState(false);
    const [showEmpty, setShowEmpty] = useState(false);
    const [active, setActive] = useState(0);
    const supported = version === BEHAVIOR_STUDIO_VERSION || !!behaviorLanguageContract(version);
    const editorValue = value.replace(/\r\n|\r/gu, '\n');
    const lines = useMemo(
      () => highlightBehaviorSource(editorValue, version, studioScope),
      [editorValue, version, studioScope],
    );
    const options = useMemo(
      () =>
        open && !disabled
          ? behaviorCompletions(editorValue, version, cursor, studioScope, studioDefinitions)
          : [],
      [open, disabled, editorValue, version, cursor, studioScope, studioDefinitions],
    );
    const choiceIndex = Math.min(active, Math.max(0, options.length - 1));
    const visible = open && !disabled && (!!options.length || showEmpty);

    useImperativeHandle(
      ref,
      () => ({
        goTo(location) {
          const area = input.current;
          if (!area) return;
          const offset = behaviorSourceOffset(area.value, location);
          setOpen(false);
          area.focus({ preventScroll: true });
          area.setSelectionRange(offset, offset);
          const lineHeight = Number.parseFloat(getComputedStyle(area).lineHeight);
          area.scrollTop = Math.max(0, (location.line - 2) * lineHeight);
          area.scrollIntoView?.({ block: 'nearest' });
        },
      }),
      [],
    );

    const syncScroll = () => {
      if (!input.current || !overlay.current) return;
      overlay.current.scrollTop = input.current.scrollTop;
      overlay.current.scrollLeft = input.current.scrollLeft;
    };

    useLayoutEffect(() => {
      const area = input.current;
      if (pendingCursor.current !== null && area) {
        area.focus({ preventScroll: true });
        area.setSelectionRange(pendingCursor.current, pendingCursor.current);
        pendingCursor.current = null;
      }
      syncScroll();
    }, [value]);

    const show = () => {
      if (input.current) {
        setCursor(input.current.selectionStart);
        input.current.focus({ preventScroll: true });
      }
      setActive(0);
      setShowEmpty(true);
      setOpen(true);
    };

    const apply = (option: BehaviorCompletion) => {
      const text = option.label;
      const next = editorValue.slice(0, option.from) + text + editorValue.slice(option.to);
      if (next.length > maxLength) return;
      pendingCursor.current = option.from + (option.cursor ?? text.length);
      setOpen(false);
      onChange(next);
    };

    const keyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
      if (!supported || composing.current || event.nativeEvent.isComposing) return;
      if ((event.ctrlKey || event.metaKey) && !event.altKey && event.code === 'Space') {
        event.preventDefault();
        event.stopPropagation();
        show();
        return;
      }
      if (!visible || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        setOpen(false);
      } else if (options.length && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
        event.preventDefault();
        const step = event.key === 'ArrowDown' ? 1 : -1;
        const index = (choiceIndex + step + options.length) % options.length;
        setActive(index);
        list.current?.querySelectorAll('button')[index]?.scrollIntoView?.({ block: 'nearest' });
      } else if (options.length && (event.key === 'Enter' || event.key === 'Tab')) {
        event.preventDefault();
        apply(options[choiceIndex]);
      }
    };

    return (
      <div className="behavior-code-editor">
        <label htmlFor={id}>
          {studioScope ? `Visual Nerve Script · v${version}` : 'Behavior source'}
        </label>
        <div
          className={`behavior-code-input${supported ? ' behavior-code-input-highlighted' : ''}`}
        >
          {supported && (
            <pre ref={overlay} aria-hidden="true">
              {lines.map((tokens, index) => (
                <span key={index}>
                  <SourceTokens tokens={tokens} />
                  {index < lines.length - 1 && '\n'}
                </span>
              ))}{' '}
            </pre>
          )}
          <textarea
            ref={input}
            id={id}
            value={editorValue}
            maxLength={maxLength}
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            rows={studioScope ? 7 : 9}
            disabled={disabled}
            wrap="off"
            aria-invalid={!!diagnosticId}
            aria-describedby={diagnosticId}
            aria-autocomplete={supported ? 'list' : undefined}
            aria-keyshortcuts={supported ? 'Control+Space' : undefined}
            aria-controls={options.length ? `${id}-suggestions` : undefined}
            aria-activedescendant={options.length ? `${id}-suggestion-${choiceIndex}` : undefined}
            onChange={(event) => {
              onChange(event.target.value);
              if (supported && !composing.current && (!studioScope || open)) {
                setCursor(event.target.selectionStart);
                setActive(0);
                setShowEmpty(false);
                setOpen(true);
              }
            }}
            onSelect={(event) => {
              const area = event.currentTarget;
              if (pendingCursor.current === null) setCursor(area.selectionStart);
              if (area.selectionStart !== area.selectionEnd) setOpen(false);
            }}
            onScroll={syncScroll}
            onKeyDown={keyDown}
            onCompositionStart={() => {
              composing.current = true;
              setOpen(false);
            }}
            onCompositionEnd={(event) => {
              composing.current = false;
              setCursor(event.currentTarget.selectionStart);
            }}
          />
        </div>
        {supported && (
          <button
            type="button"
            className="behavior-suggestions-toggle"
            title="Show source suggestions (Ctrl+Space)"
            disabled={disabled}
            aria-expanded={visible}
            onClick={visible ? () => setOpen(false) : show}
          >
            Suggestions
          </button>
        )}
        {visible &&
          (options.length ? (
            <ul
              ref={list}
              id={`${id}-suggestions`}
              className="behavior-suggestions"
              role="listbox"
              aria-label="Source suggestions"
            >
              {options.map((option, index) => (
                <li key={option.label} role="presentation">
                  <button
                    type="button"
                    id={`${id}-suggestion-${index}`}
                    role="option"
                    aria-selected={index === choiceIndex}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => apply(option)}
                  >
                    <code>{option.label}</code>
                    {option.detail && <small>{option.detail}</small>}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="behavior-suggestions-empty">No suggestions here.</p>
          ))}
      </div>
    );
  },
);
