import React, { createContext, forwardRef, useCallback, useContext, useEffect, useId, useMemo, useRef, useState } from 'react';
import * as TooltipPrimitive from '@radix-ui/react-tooltip';
import { LexicalComposer } from '@lexical/react/LexicalComposer';
import { PlainTextPlugin } from '@lexical/react/LexicalPlainTextPlugin';
import { ContentEditable } from '@lexical/react/LexicalContentEditable';
import { HistoryPlugin } from '@lexical/react/LexicalHistoryPlugin';
import { OnChangePlugin } from '@lexical/react/LexicalOnChangePlugin';
import { LexicalErrorBoundary } from '@lexical/react/LexicalErrorBoundary';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import {
  $createLineBreakNode,
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $getSelection,
  $isLineBreakNode,
  $isRangeSelection,
  $isTextNode,
  CLEAR_HISTORY_COMMAND,
  COPY_COMMAND,
  COMMAND_PRIORITY_LOW,
  COMMAND_PRIORITY_HIGH,
  CUT_COMMAND,
  HISTORY_MERGE_TAG,
  KEY_ENTER_COMMAND,
  KEY_ESCAPE_COMMAND,
  PASTE_COMMAND,
  SKIP_DOM_SELECTION_TAG,
  type LexicalNodeReplacement,
  type LexicalNode,
} from 'lexical';
import {
  BeautifulMentionsPlugin,
  BeautifulMentionNode,
  $createBeautifulMentionNode,
  useBeautifulMentions,
  type BeautifulMentionsItem,
  type BeautifulMentionComponentProps,
  type BeautifulMentionsMenuItemProps,
  type SerializedBeautifulMentionNode,
} from 'lexical-beautiful-mentions';
import { formatRecallToken, parseRecallText } from '@dculus/types';
import { cn } from '../utils';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '../components/tooltip';
import { MentionMenu, MentionMenuItem } from './MentionPlainTextEditor';
import { serializeRecallSelection } from './recallClipboard';

/**
 * A plain-text input for question text that can quote earlier answers. The
 * value is the stored string itself, with each quote as a `{{fieldId}}` token;
 * the editor shows every token as a pill carrying the field's current label.
 * Typing `@` (or the "Insert answer" button) offers the fields that may be quoted.
 */

const TRIGGERS = ['@']; // stable reference: a new array re-registers the plugin

export interface RecallFieldOption {
  fieldId: string;
  label: string;
}

export interface RecallPillInfo {
  label: string;
  /** Deleted, missing, later in the form or the field itself: shown as a warning. */
  broken?: boolean;
}

interface RecallTextInputProps {
  value: string;
  onChange: (value: string) => void;
  /** Fields the picker offers, in form order. */
  options: RecallFieldOption[];
  /** How to show a token already in the text, whether or not the picker offers it. */
  describe: (fieldId: string) => RecallPillInfo;
  multiline?: boolean;
  placeholder?: string;
  id?: string;
  ariaLabel?: string;
  disabled?: boolean;
  autoFocus?: boolean;
  className?: string;
  /** Text of the button that opens the picker; no button when absent or nothing can be quoted. */
  insertLabel?: string;
  /** Show the button as "@" alone (the label becomes its accessible name), for narrow inputs. */
  compactInsert?: boolean;
  /** Why nothing can be quoted: with no options, the button stays visible but inactive and explains this. */
  insertUnavailableHint?: string;
  onEnter?: () => void;
  onEscape?: () => void;
  onBlur?: () => void;
  'data-testid'?: string;
}

const PillContext = createContext<(fieldId: string) => RecallPillInfo>((fieldId) => ({ label: fieldId }));

const RecallPill = forwardRef<HTMLSpanElement, BeautifulMentionComponentProps>(
  ({ value, data: _data, trigger: _trigger, ...props }, ref) => {
    const info = useContext(PillContext)(value);
    return (
      <span
        {...props}
        ref={ref}
        data-recall-field-id={value}
        data-recall-broken={info.broken ? 'true' : undefined}
        title={info.label}
        className={cn(
          'inline-block mx-0.5 px-1.5 py-px rounded-md text-[0.85em] font-medium align-baseline border',
          info.broken
            ? 'bg-amber-50 text-amber-800 border-amber-300 dark:bg-amber-950 dark:text-amber-200 dark:border-amber-800'
            : 'bg-[#ddd6fa] text-[#5c2e6b] border-[#c6b8fe] dark:bg-purple-950 dark:text-purple-200 dark:border-purple-800'
        )}
      >
        {info.label}
      </span>
    );
  }
);
RecallPill.displayName = 'RecallPill';

class RecallBeautifulMentionNode extends BeautifulMentionNode {
  static getType(): string {
    return 'recall-beautifulMention';
  }

  static clone(node: RecallBeautifulMentionNode): RecallBeautifulMentionNode {
    return new RecallBeautifulMentionNode(node.__trigger, node.__value, node.__data, node.__key);
  }

  static importJSON(serializedNode: SerializedBeautifulMentionNode): RecallBeautifulMentionNode {
    return new RecallBeautifulMentionNode(serializedNode.trigger, serializedNode.value, serializedNode.data);
  }

  exportJSON(): SerializedBeautifulMentionNode {
    return {
      trigger: this.__trigger,
      value: this.__value,
      ...(this.__data ? { data: this.__data } : {}),
      type: 'recall-beautifulMention',
      version: 1,
    };
  }

  component(): typeof RecallPill {
    return RecallPill;
  }
}

const recallMentionNodeReplacement: LexicalNodeReplacement = {
  replace: BeautifulMentionNode,
  with: (node) =>
    new RecallBeautifulMentionNode(node.getTrigger(), node.getValue(), node.getData()),
  withKlass: RecallBeautifulMentionNode,
};

/** A picked item must not blur the editor first: inline editors save and close on blur. */
const RecallMenuItem = forwardRef<HTMLLIElement, BeautifulMentionsMenuItemProps>((props, ref) => (
  <MentionMenuItem
    {...props}
    ref={ref}
    onMouseDown={(event: React.MouseEvent<HTMLLIElement>) => event.preventDefault()}
  />
));
RecallMenuItem.displayName = 'RecallMenuItem';

/** The stored string: pills become `{{fieldId}}`, line breaks `\n`. */
const $serialize = (): string =>
  $getRoot()
    .getChildren()
    .map((block) => {
      const children = (block as { getChildren?: () => LexicalNode[] }).getChildren?.() ?? [];
      return children
        .map((node) => {
          if (node instanceof BeautifulMentionNode) return formatRecallToken(node.getValue());
          if ($isLineBreakNode(node)) return '\n';
          return node.getTextContent();
        })
        .join('');
    })
    .join('\n');

const $createRecallNodes = (value: string): LexicalNode[] => {
  const nodes: LexicalNode[] = [];
  value.split('\n').forEach((line, index) => {
    if (index > 0) nodes.push($createLineBreakNode());
    for (const segment of parseRecallText(line)) {
      nodes.push(
        segment.kind === 'ref'
          ? $createBeautifulMentionNode('@', segment.fieldId)
          : $createTextNode(segment.text)
      );
    }
  });
  return nodes;
};

const $load = (value: string): void => {
  const paragraph = $createParagraphNode();
  paragraph.append(...$createRecallNodes(value));
  $getRoot().clear().append(paragraph);
};

/** Applies a value changed elsewhere (a collaborator, a reset) without echoing our own edits back. */
const ValueSyncPlugin: React.FC<{ value: string; lastEmitted: React.MutableRefObject<string> }> = ({
  value,
  lastEmitted,
}) => {
  const [editor] = useLexicalComposerContext();
  useEffect(() => {
    if (value === lastEmitted.current) return;
    lastEmitted.current = value;
    const root = editor.getRootElement();
    const focused = root !== null && root === root.ownerDocument.activeElement;
    // Undo must never bring back what was here before: after a field switch that is another
    // field's text. The merge tag makes the loaded value the new starting point.
    editor.dispatchCommand(CLEAR_HISTORY_COMMAND, undefined);
    editor.update(() => $load(value), {
      // Writing the DOM selection would pull focus here from wherever the user is typing
      tag: focused ? [HISTORY_MERGE_TAG] : [HISTORY_MERGE_TAG, SKIP_DOM_SELECTION_TAG],
    });
  }, [editor, value, lastEmitted]);
  return null;
};

const KeysPlugin: React.FC<Pick<RecallTextInputProps, 'multiline' | 'onEnter' | 'onEscape'>> = ({
  multiline,
  onEnter,
  onEscape,
}) => {
  const [editor] = useLexicalComposerContext();
  useEffect(() => {
    // LOW priority: the mention menu (NORMAL) handles Enter/Escape first while it is open
    const offEnter = editor.registerCommand(
      KEY_ENTER_COMMAND,
      (event) => {
        if (multiline && event?.shiftKey) return false;
        if (multiline && !onEnter) return false;
        event?.preventDefault();
        onEnter?.();
        return true;
      },
      COMMAND_PRIORITY_LOW
    );
    const offEscape = editor.registerCommand(
      KEY_ESCAPE_COMMAND,
      (event) => {
        if (!onEscape) return false;
        event?.preventDefault();
        onEscape();
        return true;
      },
      COMMAND_PRIORITY_LOW
    );
    return () => {
      offEnter();
      offEscape();
    };
  }, [editor, multiline, onEnter, onEscape]);
  return null;
};

const EditableSync: React.FC<{ disabled?: boolean }> = ({ disabled }) => {
  const [editor] = useLexicalComposerContext();
  useEffect(() => editor.setEditable(!disabled), [editor, disabled]);
  return null;
};

const RecallClipboardPlugin: React.FC = () => {
  const [editor] = useLexicalComposerContext();

  useEffect(() => {
    const writeRecallTokens = (
      event: ClipboardEvent | KeyboardEvent | null,
      shouldCut: boolean
    ): boolean => {
      if (!event || !('clipboardData' in event) || !event.clipboardData) return false;
      const selection = $getSelection();
      if (!$isRangeSelection(selection)) return false;

      const mentions = selection
        .getNodes()
        .filter((node): node is BeautifulMentionNode => node instanceof BeautifulMentionNode);
      if (mentions.length === 0) return false;

      const text = serializeRecallSelection(
        selection.getTextContent(),
        mentions.map((mention) => ({ trigger: mention.getTrigger(), value: mention.getValue() }))
      );

      event.clipboardData.setData('text/plain', text);
      event.preventDefault();
      if (shouldCut) selection.removeText();
      return true;
    };

    const unregisterCopy = editor.registerCommand(
      COPY_COMMAND,
      (event) => writeRecallTokens(event, false),
      COMMAND_PRIORITY_HIGH
    );
    const unregisterCut = editor.registerCommand(
      CUT_COMMAND,
      (event) => writeRecallTokens(event, true),
      COMMAND_PRIORITY_HIGH
    );
    const unregisterPaste = editor.registerCommand(
      PASTE_COMMAND,
      (event) => {
        if (!event || !('clipboardData' in event) || !event.clipboardData) return false;
        const text = event.clipboardData.getData('text/plain');
        if (!text.includes('{{')) return false;
        const selection = $getSelection();
        if (!$isRangeSelection(selection)) return false;
        event.preventDefault();
        selection.insertNodes($createRecallNodes(text));
        return true;
      },
      COMMAND_PRIORITY_HIGH
    );

    return () => {
      unregisterCopy();
      unregisterCut();
      unregisterPaste();
    };
  }, [editor]);

  return null;
};

const AutoFocus: React.FC = () => {
  const [editor] = useLexicalComposerContext();
  useEffect(() => {
    editor.focus(() => {
      editor.update(() => $getRoot().selectEnd());
    });
  }, [editor]);
  return null;
};

const INSERT_BUTTON_CLASS =
  'shrink-0 self-start mt-1 mr-1 inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium text-[#5c2e6b] dark:text-purple-200';

const InsertAnswerUnavailable: React.FC<{ label: string; hint: string; compact?: boolean }> = ({
  label,
  hint,
  compact,
}) => {
  const [open, setOpen] = useState(false);
  const hintId = useId();
  return (
    <TooltipProvider delayDuration={150}>
      <Tooltip open={open} onOpenChange={setOpen}>
        <TooltipTrigger asChild>
          <button
            type="button"
            // aria-disabled rather than disabled, so hover, keyboard and tap can still reach the explanation
            aria-disabled="true"
            aria-describedby={hintId}
            aria-label={compact ? label : undefined}
            // Preventing these keeps the caret in the editor and stops the tooltip closing on press
            onPointerDown={(event) => event.preventDefault()}
            onMouseDown={(event) => event.preventDefault()}
            onClick={(event) => {
              event.preventDefault();
              setOpen(true);
            }}
            data-testid="recall-insert-answer"
            className={cn(INSERT_BUTTON_CLASS, 'cursor-default opacity-50')}
          >
            <span aria-hidden="true">@</span>
            {!compact && label}
          </button>
        </TooltipTrigger>
        <TooltipPrimitive.Portal>
          <TooltipContent className="z-[9999] max-w-60 text-xs">{hint}</TooltipContent>
        </TooltipPrimitive.Portal>
      </Tooltip>
      <span id={hintId} className="sr-only">
        {hint}
      </span>
    </TooltipProvider>
  );
};

const InsertAnswerButton: React.FC<{ label: string; compact?: boolean; disabled?: boolean }> = ({
  label,
  compact,
  disabled,
}) => {
  const [editor] = useLexicalComposerContext();
  const { openMentionMenu } = useBeautifulMentions();
  return (
    <button
      type="button"
      disabled={disabled}
      // Keep the caret where it is: a mousedown on the button would otherwise blur the editor first
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => {
        editor.focus();
        // The picker only opens after whitespace, so "product?" becomes "product? @"
        editor.update(
          () => {
            const selection = $getSelection();
            if (!$isRangeSelection(selection)) return;
            const { anchor } = selection;
            const node = anchor.getNode();
            const before = $isTextNode(node) ? node.getTextContent().slice(0, anchor.offset).slice(-1) : anchor.offset > 0 ? 'x' : '';
            if (before && !/\s/.test(before)) selection.insertText(' ');
          },
          { onUpdate: () => openMentionMenu({ trigger: '@' }) }
        );
      }}
      data-testid="recall-insert-answer"
      aria-label={compact ? label : undefined}
      title={compact ? label : undefined}
      className={cn(INSERT_BUTTON_CLASS, 'hover:bg-[#ddd6fa]/60 dark:hover:bg-purple-950 disabled:opacity-50')}
    >
      <span aria-hidden="true">@</span>
      {!compact && label}
    </button>
  );
};

export const RecallTextInput: React.FC<RecallTextInputProps> = ({
  value,
  onChange,
  options,
  describe,
  multiline = false,
  placeholder,
  id,
  ariaLabel,
  disabled,
  autoFocus,
  className,
  insertLabel,
  compactInsert,
  insertUnavailableHint,
  onEnter,
  onEscape,
  onBlur,
  'data-testid': testId,
}) => {
  const initialValue = useRef(value);
  const lastEmitted = useRef(value);

  const items = useMemo(() => options.map((option) => ({ value: option.fieldId, label: option.label })), [options]);

  const handleSearch = useCallback(
    async (_trigger: string, query?: string | null): Promise<BeautifulMentionsItem[]> => {
      if (!query) return items;
      const needle = query.toLowerCase();
      return items
        .map((item) => ({ item, index: item.label.toLowerCase().indexOf(needle) }))
        .filter(({ index }) => index !== -1)
        .sort((a, b) => a.index - b.index)
        .map(({ item }) => item);
    },
    [items]
  );

  const initialConfig = {
    namespace: 'RecallTextInput',
    theme: {},
    editable: !disabled,
    onError: (error: Error) => console.error(error),
    // Both are needed: the class registers the node, the replacement swaps it in for the library's
    nodes: [RecallBeautifulMentionNode, recallMentionNodeReplacement],
    editorState: () => $load(initialValue.current),
  };

  return (
    <PillContext.Provider value={describe}>
      <div
        className={cn(
          'relative flex w-full items-start rounded-lg border border-[rgba(81,76,84,0.15)] bg-white/80 text-sm text-[#4c414e] transition-colors duration-150 focus-within:border-[#3c323e] dark:bg-white/5 dark:border-white/10 dark:text-foreground',
          disabled && 'cursor-not-allowed opacity-50',
          className
        )}
        style={{ overflow: 'visible' }}
        // The editor and its button are one focus area: inline editors save and close on blur,
        // so tabbing to the button must not count as leaving
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) onBlur?.();
        }}
      >
        <LexicalComposer initialConfig={initialConfig}>
          <div className="relative min-w-0 flex-1">
            <PlainTextPlugin
              contentEditable={
                <ContentEditable
                  id={id}
                  aria-label={ariaLabel}
                  aria-multiline={multiline}
                  aria-disabled={disabled || undefined}
                  // Lexical defaults a non-editable root to tabindex=-1, which takes
                  // read-only question titles out of the keyboard order.
                  tabIndex={0}
                  data-testid={testId}
                  className={cn(
                    'w-full px-3 py-1.5 outline-none whitespace-pre-wrap break-words [overflow-wrap:anywhere]',
                    multiline ? 'min-h-[3.25rem]' : 'min-h-9 leading-6'
                  )}
                />
              }
              placeholder={
                placeholder ? (
                  <div className="pointer-events-none absolute left-3 top-1.5 text-[#655d67] dark:text-muted-foreground">
                    {placeholder}
                  </div>
                ) : null
              }
              ErrorBoundary={LexicalErrorBoundary}
            />
          </div>
          <OnChangePlugin
            ignoreSelectionChange
            onChange={(editorState) => {
              const next = editorState.read($serialize);
              if (next === lastEmitted.current) return;
              lastEmitted.current = next;
              onChange(next);
            }}
          />
          <ValueSyncPlugin value={value} lastEmitted={lastEmitted} />
          <KeysPlugin multiline={multiline} onEnter={onEnter} onEscape={onEscape} />
          <RecallClipboardPlugin />
          <EditableSync disabled={disabled} />
          <HistoryPlugin />
          {autoFocus && <AutoFocus />}
          {options.length > 0 && (
            <>
              <BeautifulMentionsPlugin
                triggers={TRIGGERS}
                onSearch={handleSearch}
                searchDelay={0}
                // Leaving the input must not insert the highlighted field nobody chose
                insertOnBlur={false}
                // The stored text is exactly what was typed; auto spacing doubled a space typed after a pill
                autoSpace={false}
                showCurrentMentionsAsSuggestions={false}
                // The library shows only 5 matches by default; the menu scrolls instead
                menuItemLimit={false}
                menuComponent={MentionMenu}
                menuItemComponent={RecallMenuItem}
              />
              {insertLabel && (
                <InsertAnswerButton label={insertLabel} compact={compactInsert} disabled={disabled} />
              )}
            </>
          )}
          {options.length === 0 && insertLabel && insertUnavailableHint && (
            <InsertAnswerUnavailable label={insertLabel} hint={insertUnavailableHint} compact={compactInsert} />
          )}
        </LexicalComposer>
      </div>
    </PillContext.Provider>
  );
};

/** Read-only text with each quote as a pill, for builder surfaces that show question text. */
export const RecallTextPreview: React.FC<{
  text: string | null | undefined;
  describe: (fieldId: string) => RecallPillInfo;
}> = ({ text, describe }) => (
  <>
    {parseRecallText(text).map((segment, index) =>
      segment.kind === 'text' ? (
        <React.Fragment key={index}>{segment.text}</React.Fragment>
      ) : (
        <PillContext.Provider key={index} value={describe}>
          <RecallPill value={segment.fieldId} trigger="@" data={undefined} />
        </PillContext.Provider>
      )
    )}
  </>
);
