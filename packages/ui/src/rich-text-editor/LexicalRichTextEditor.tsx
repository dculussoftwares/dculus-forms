import React, { useCallback, useEffect, useRef, useMemo } from 'react';
import { AutoFocusPlugin } from '@lexical/react/LexicalAutoFocusPlugin';
import { LexicalComposer } from '@lexical/react/LexicalComposer';
import { RichTextPlugin } from '@lexical/react/LexicalRichTextPlugin';
import { ContentEditable } from '@lexical/react/LexicalContentEditable';
import { HistoryPlugin } from '@lexical/react/LexicalHistoryPlugin';
import { OnChangePlugin } from '@lexical/react/LexicalOnChangePlugin';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import { LexicalErrorBoundary } from '@lexical/react/LexicalErrorBoundary';
import { ListPlugin } from '@lexical/react/LexicalListPlugin';
import { LinkPlugin } from '@lexical/react/LexicalLinkPlugin';
import { ToolbarPlugin } from './ToolbarPlugin';
import { $generateHtmlFromNodes } from '@lexical/html';
import { $generateNodesFromDOM } from '@lexical/html';
import {
  $getRoot,
  $insertNodes,
  $setSelection,
  SKIP_DOM_SELECTION_TAG,
  type EditorState,
  type LexicalEditor,
} from 'lexical';
import { HeadingNode, QuoteNode } from '@lexical/rich-text';
import { ListItemNode, ListNode } from '@lexical/list';
import { LinkNode, AutoLinkNode } from '@lexical/link';
import {
  BeautifulMentionsPlugin,
  type BeautifulMentionsItem,
  type BeautifulMentionsItemData,
  type BeautifulMentionsMenuProps,
  type BeautifulMentionsMenuItemProps,
  type BeautifulMentionComponentProps,
  createBeautifulMentionNode,
} from 'lexical-beautiful-mentions';
import { forwardRef } from 'react';
import { cn } from '../utils';

// Must be a stable reference: BeautifulMentionsPlugin re-derives its internal
// trigger-matching callback whenever this array's identity changes, which resets
// in-flight mention state. An inline `['@']` literal in JSX would be a new
// reference on every render (this component re-renders on every keystroke).
const MENTION_TRIGGERS = ['@'];

const theme = {
  ltr: 'ltr',
  rtl: 'rtl',
  placeholder: 'editor-placeholder',
  paragraph: 'editor-paragraph',
  quote: 'editor-quote',
  heading: {
    h1: 'editor-heading-h1',
    h2: 'editor-heading-h2',
    h3: 'editor-heading-h3',
    h4: 'editor-heading-h4',
    h5: 'editor-heading-h5',
    h6: 'editor-heading-h6',
  },
  list: {
    nested: {
      listitem: 'editor-nested-listitem',
    },
    ol: 'editor-list-ol',
    ul: 'editor-list-ul',
    listitem: 'editor-listitem',
  },
  image: 'editor-image',
  link: 'editor-link',
  text: {
    bold: 'editor-text-bold',
    italic: 'editor-text-italic',
    overflowed: 'editor-text-overflowed',
    hashtag: 'editor-text-hashtag',
    underline: 'editor-text-underline',
    strikethrough: 'editor-text-strikethrough',
    underlineStrikethrough: 'editor-text-underlineStrikethrough',
    code: 'editor-text-code',
  },
  code: 'editor-code',
  codeHighlight: {
    atrule: 'editor-tokenAttr',
    attr: 'editor-tokenAttr',
    boolean: 'editor-tokenProperty',
    builtin: 'editor-tokenSelector',
    cdata: 'editor-tokenComment',
    char: 'editor-tokenSelector',
    class: 'editor-tokenFunction',
    'class-name': 'editor-tokenFunction',
    comment: 'editor-tokenComment',
    constant: 'editor-tokenProperty',
    deleted: 'editor-tokenProperty',
    doctype: 'editor-tokenComment',
    entity: 'editor-tokenOperator',
    function: 'editor-tokenFunction',
    important: 'editor-tokenVariable',
    inserted: 'editor-tokenSelector',
    keyword: 'editor-tokenAttr',
    namespace: 'editor-tokenVariable',
    number: 'editor-tokenProperty',
    operator: 'editor-tokenOperator',
    prolog: 'editor-tokenComment',
    property: 'editor-tokenProperty',
    punctuation: 'editor-tokenPunctuation',
    regex: 'editor-tokenVariable',
    selector: 'editor-tokenSelector',
    string: 'editor-tokenSelector',
    symbol: 'editor-tokenProperty',
    tag: 'editor-tokenProperty',
    url: 'editor-tokenOperator',
    variable: 'editor-tokenVariable',
  },
  beautifulMentions: {
    '@': 'editor-mention bg-blue-100 text-blue-800 px-2 py-1 rounded-md border border-blue-200 mx-1 inline-block',
  },
  beautifulMentionsMenu:
    'bg-white border border-gray-200 rounded-lg shadow-lg py-2 max-h-48 overflow-y-auto z-50',
  beautifulMentionsMenuItem:
    'px-4 py-2 text-sm text-gray-700 hover:bg-gray-100 cursor-pointer transition-colors duration-150',
  beautifulMentionsMenuItemFocused: 'bg-blue-50 text-blue-900',
};

// Normalize Lexical's empty-editor HTML to empty string for consistent comparison
function normalizeHtmlContent(html: string): string {
  if (!html) return '';
  // Lexical empty editor outputs: <p class="editor-paragraph"><br></p> or similar
  const stripped = html
    .replace(/<p[^>]{0,300}>\s{0,50}<br[\s/]{0,10}>\s{0,50}<\/p>/gi, '')
    .trim();
  return stripped;
}

function OnChangeHandler({
  onChange,
  lastEmittedValueRef,
}: {
  onChange?: (html: string) => void;
  lastEmittedValueRef: React.MutableRefObject<string>;
}) {
  const [editor] = useLexicalComposerContext();

  return (
    <OnChangePlugin
      // Without this, a pure selection move (e.g. AutoFocusPlugin placing the
      // caret on mount) fires onChange too. Consumers that gate a "Save/Cancel"
      // UI on "did the content change" then compare this re-serialized HTML
      // against the originally-stored string and see a false mismatch (Lexical's
      // export wraps text in `<span style="white-space: pre-wrap;">` that
      // hand-authored/legacy content never had) - showing unsaved changes, and
      // reappearing the same way right after Cancel, before any real edit.
      ignoreSelectionChange
      onChange={(editorState: EditorState) => {
        editorState.read(() => {
          const htmlString = $generateHtmlFromNodes(editor, null);
          // Normalize empty Lexical output to '' so it matches the stored empty value
          const normalized =
            normalizeHtmlContent(htmlString) === '' ? '' : htmlString;
          // Mark this content as already applied so the round-trip through the
          // controlled `value` prop (see InitialContentPlugin) doesn't re-sync it.
          lastEmittedValueRef.current = normalized;
          onChange?.(normalized);
        });
      }}
    />
  );
}

function InitialContentPlugin({
  value,
  lastEmittedValueRef,
}: {
  value: string;
  lastEmittedValueRef: React.MutableRefObject<string>;
}) {
  const [editor] = useLexicalComposerContext();

  useEffect(() => {
    // Skip content we just emitted ourselves. Calling editor.update() here even as a
    // no-op still triggers reconciliation, which can reset the selection/caret and
    // close anything tracking it (e.g. the mention dropdown) on every keystroke.
    if (value === lastEmittedValueRef.current) return;

    const root = editor.getRootElement();
    const focused = root !== null && root === root.ownerDocument.activeElement;

    editor.update(() => {
      const currentHtml = $generateHtmlFromNodes(editor, null);
      const currentNormalized = normalizeHtmlContent(currentHtml);
      const incomingNormalized = normalizeHtmlContent(value);

      // Only update if the incoming value is actually different from current content
      if (currentNormalized !== incomingNormalized) {
        if (!value || incomingNormalized === '') {
          $getRoot().clear();
        } else {
          const parser = new DOMParser();
          const dom = parser.parseFromString(value, 'text/html');
          const nodes = $generateNodesFromDOM(editor, dom);
          $getRoot().clear();
          $insertNodes(nodes);
        }
      }
    // Writing the DOM selection would pull focus here from the editor being typed in
    // (the same rich text is open on the canvas and in the settings panel)
    }, focused ? undefined : { tag: SKIP_DOM_SELECTION_TAG });
    lastEmittedValueRef.current = value;
  }, [editor, value, lastEmittedValueRef]);

  return null;
}

function EditablePlugin({ editable }: { editable: boolean }) {
  const [editor] = useLexicalComposerContext();

  useEffect(() => {
    editor.setEditable(editable);
  }, [editor, editable]);

  return null;
}

/**
 * Read-only content is shown without a role (see ContentEditable below), so the
 * text-box attributes Lexical still puts on its root (aria-readonly,
 * aria-autocomplete) would be invalid ARIA there. Strips them, and again
 * whenever Lexical re-applies them, while the editor is not editable.
 */
function ReadOnlyAriaPlugin() {
  const [editor] = useLexicalComposerContext();

  useEffect(() => {
    let observer: MutationObserver | null = null;
    const unregister = editor.registerRootListener((root) => {
      observer?.disconnect();
      observer = null;
      if (!root) return;
      const strip = () => {
        if (editor.isEditable()) return;
        root.removeAttribute('aria-readonly');
        root.removeAttribute('aria-autocomplete');
      };
      strip();
      if (typeof MutationObserver !== 'undefined') {
        observer = new MutationObserver(strip);
        observer.observe(root, { attributes: true, attributeFilter: ['aria-readonly', 'aria-autocomplete'] });
      }
    });
    return () => {
      unregister();
      observer?.disconnect();
    };
  }, [editor]);

  return null;
}

// Works around a focus-tracking bug in lexical-beautiful-mentions: if the editor's
// root element receives focus before that library's own FOCUS_COMMAND listener has
// registered (e.g. AutoFocusPlugin's mount-time focus racing the listener under React
// StrictMode's effect double-invoke), its internal "is the editor focused" state gets
// stuck false for the rest of the session, and its mention menu closes itself the
// instant it would open. A genuine blur+focus cycle reliably resyncs it, so we force
// one via native DOM events (unaffected by React effect timing) the first time the
// root element is focused.
function FocusResyncPlugin() {
  const [editor] = useLexicalComposerContext();

  useEffect(() => {
    const rootElement = editor.getRootElement();
    if (!rootElement) return;

    let hasResynced = false;
    const handleFocus = () => {
      if (hasResynced) return;
      hasResynced = true;
      rootElement.blur();
      rootElement.focus();
    };

    rootElement.addEventListener('focus', handleFocus);
    // Handle the case where the root is already focused (e.g. by autofocus) before
    // this listener could be attached.
    if (rootElement === document.activeElement) {
      handleFocus();
    }
    return () => rootElement.removeEventListener('focus', handleFocus);
  }, [editor]);

  return null;
}

const onError = (error: Error) => {
  console.error(error);
};

interface MentionField {
  fieldId: string;
  label: string;
}

interface MentionFieldItem {
  [key: string]: BeautifulMentionsItemData;
  value: string;
  fieldId: string;
  label: string;
}

// Custom menu component that fixes the loading prop warning
const CustomMentionMenu = forwardRef<
  HTMLUListElement,
  BeautifulMentionsMenuProps
>(({ loading: _loading, ...props }, ref) => {
  // Don't pass loading as a prop to the ul element, just use it for logic if needed
  return <ul {...props} ref={ref} className="beautiful-mentions-menu" />;
});

CustomMentionMenu.displayName = 'CustomMentionMenu';

// Custom menu item component that shows the label instead of field ID
const CustomMentionMenuItem = forwardRef<
  HTMLLIElement,
  BeautifulMentionsMenuItemProps
>(({ selected, item, ...props }, ref) => {
  // item.value is now the fieldId, so we need to show the label from item data
  const displayText = (item?.data as any)?.label || item?.value || '';

  return (
    <li
      {...props}
      ref={ref}
      className={`mention-menu-item ${selected ? 'selected' : ''}`}
    >
      <span className="mention-prefix">@</span>
      {displayText}
    </li>
  );
});

CustomMentionMenuItem.displayName = 'CustomMentionMenuItem';

// Custom mention component that displays labels in the editor
const CustomMentionComponent = forwardRef<
  HTMLSpanElement,
  BeautifulMentionComponentProps
>(({ value, data, trigger, ...props }, ref) => {
  // value is now the fieldId (for substitution)
  // data contains label for display
  const fieldId = value;
  const displayText = (data as any)?.label || value;

  return (
    <span
      {...props}
      ref={ref}
      className="editor-mention bg-blue-100 text-blue-800 px-2 py-1 rounded-md border border-blue-200 mx-1 inline-block"
      data-field-id={fieldId}
    >
      {trigger}
      {displayText}
    </span>
  );
});

CustomMentionComponent.displayName = 'CustomMentionComponent';

interface LexicalRichTextEditorProps {
  value?: string;
  onChange?: (content: string) => void;
  placeholder?: string;
  className?: string;
  editable?: boolean;
  mentionFields?: MentionField[];
  /** Take focus on mount (editable only). Turn off when the editor is one field of a longer form. */
  autoFocus?: boolean;
}

export const LexicalRichTextEditor: React.FC<LexicalRichTextEditorProps> = ({
  value = '',
  onChange,
  placeholder = 'Enter content...',
  className,
  editable = true,
  mentionFields = [],
  autoFocus = true,
}) => {
  // Capture the initial value at mount time (used by initialConfig.editorState)
  const initialValueRef = useRef(value);
  // Shared between OnChangeHandler and InitialContentPlugin so content we just
  // emitted isn't treated as an external change when it round-trips back via `value`.
  const lastEmittedValueRef = useRef(value);

  const mentionFieldItems = useMemo((): MentionFieldItem[] => {
    return mentionFields.map((field) => ({
      // CRITICAL: value must be fieldId for proper substitution
      // The Beautiful Mentions library stores 'value' in data-lexical-beautiful-mention-value
      // Our substitution logic uses this to lookup user responses by fieldId
      value: field.fieldId, // ✅ Store fieldId as value for substitution lookup
      fieldId: field.fieldId, // Keep fieldId in data for reference
      label: field.label, // Label for display purposes
    }));
  }, [mentionFields]);

  // Beautiful Mentions filters its built-in `items` list by matching the query
  // against `item.value` (the fieldId), not the visible label, and doesn't sort
  // results at all. We drive the search ourselves so typed text is matched and
  // ranked against the field label instead.
  const handleMentionSearch = useCallback(
    async (
      _trigger: string,
      queryString?: string | null
    ): Promise<BeautifulMentionsItem[]> => {
      if (!queryString) return mentionFieldItems;

      const query = queryString.toLowerCase();
      return mentionFieldItems
        .map((item) => ({
          item,
          index: item.label.toLowerCase().indexOf(query),
        }))
        .filter(({ index }) => index !== -1)
        .sort((a, b) => {
          if (a.index !== b.index) return a.index - b.index;
          return a.item.label.localeCompare(b.item.label);
        })
        .map(({ item }) => item);
    },
    [mentionFieldItems]
  );

  const initialConfig = {
    namespace: 'LayoutEditor',
    theme,
    onError,
    editable,
    nodes: [
      HeadingNode,
      ListNode,
      ListItemNode,
      QuoteNode,
      LinkNode,
      AutoLinkNode,
      ...createBeautifulMentionNode(CustomMentionComponent),
    ],
    // Load initial content synchronously so OnChangeHandler fires with correct value on first render
    editorState: (editor: LexicalEditor) => {
      const initialValue = initialValueRef.current;
      if (initialValue && normalizeHtmlContent(initialValue) !== '') {
        try {
          const parser = new DOMParser();
          const dom = parser.parseFromString(initialValue, 'text/html');
          const nodes = $generateNodesFromDOM(editor, dom);
          if (nodes.length > 0) {
            $getRoot().clear();
            $insertNodes(nodes);
            // Inserting leaves a selection behind, and showing it would take focus.
            if (!autoFocus) $setSelection(null);
          }
        } catch {
          // Fall back to empty editor on parse error
        }
      }
    },
  };

  return (
    <div
      className={cn(
        'border border-gray-200 rounded-lg relative mention-editor-container',
        className
      )}
      style={{ overflow: 'visible' }}
    >
      <LexicalComposer initialConfig={initialConfig}>
        {editable && <ToolbarPlugin />}
        <div className="relative" style={{ overflow: 'visible' }}>
          <RichTextPlugin
            contentEditable={
              <ContentEditable
                className="editor-input min-h-32 p-4 outline-none resize-y"
                style={{ minHeight: '128px' }}
                // Read-only content (rich text fields, intro and thank-you messages) is plain
                // text to a screen reader, not an unnamed, read-only text box. Null drops the
                // role; undefined would fall back to Lexical's default 'textbox'.
                role={editable ? undefined : (null as unknown as string)}
              />
            }
            placeholder={
              <div className="editor-placeholder absolute top-4 left-4 text-gray-400 pointer-events-none">
                {placeholder}
              </div>
            }
            ErrorBoundary={LexicalErrorBoundary}
          />
        </div>
        <InitialContentPlugin
          value={value}
          lastEmittedValueRef={lastEmittedValueRef}
        />
        <OnChangeHandler
          onChange={onChange}
          lastEmittedValueRef={lastEmittedValueRef}
        />
        <EditablePlugin editable={editable} />
        {!editable && <ReadOnlyAriaPlugin />}
        {/* Read-only editors (rich text fields, intro and thank-you messages) must never take
            focus on mount: focusing scrolls the page to them, e.g. down to a form preview the
            visitor hasn't reached yet. Autofocus and the mentions focus resync are for editing only. */}
        {editable && <FocusResyncPlugin />}
        <HistoryPlugin />
        {editable && autoFocus && <AutoFocusPlugin />}
        <ListPlugin />
        <LinkPlugin />
        {editable && mentionFields.length > 0 && (
          <>
            <style>{`
              /* Force white opaque background on mention menu */
              .beautiful-mentions-menu,
              ul.beautiful-mentions-menu {
                background: rgb(255, 255, 255) !important;
                background-color: rgb(255, 255, 255) !important;
                border: 1px solid #e5e7eb !important;
                border-radius: 8px !important;
                box-shadow: 0 10px 15px -3px rgba(0, 0, 0, 0.1), 0 4px 6px -2px rgba(0, 0, 0, 0.05) !important;
                padding: 4px 0 !important;
                max-height: 200px !important;
                overflow-y: auto !important;
                overflow-x: hidden !important;
                z-index: 9999 !important;
                min-width: 220px !important;
                animation: fadeInUp 0.15s ease-out !important;
                position: absolute !important;
                opacity: 1 !important;
                list-style: none !important;
                margin: 0 !important;
              }
              
              @keyframes fadeInUp {
                from {
                  opacity: 0;
                  transform: translateY(4px);
                }
                to {
                  opacity: 1;
                  transform: translateY(0);
                }
              }
              
              .beautiful-mentions-menu-item,
              li.beautiful-mentions-menu-item {
                padding: 10px 14px !important;
                font-size: 14px !important;
                color: #374151 !important;
                cursor: pointer !important;
                transition: all 0.12s ease-in-out !important;
                display: flex !important;
                align-items: center !important;
                border: none !important;
                background: rgb(255, 255, 255) !important;
                background-color: rgb(255, 255, 255) !important;
                width: 100% !important;
                text-align: left !important;
                position: relative !important;
                line-height: 1.4 !important;
                list-style: none !important;
              }
              
              .beautiful-mentions-menu-item .mention-prefix,
              .beautiful-mentions-menu-item::before {
                content: '@' !important;
                font-weight: 600 !important;
                color: #6b7280 !important;
                margin-right: 8px !important;
                font-size: 14px !important;
                flex-shrink: 0 !important;
              }
              
              .mention-menu-item,
              li.mention-menu-item {
                padding: 10px 14px !important;
                font-size: 14px !important;
                color: #374151 !important;
                cursor: pointer !important;
                transition: all 0.12s ease-in-out !important;
                display: flex !important;
                align-items: center !important;
                border: none !important;
                background: rgb(255, 255, 255) !important;
                background-color: rgb(255, 255, 255) !important;
                width: 100% !important;
                text-align: left !important;
                position: relative !important;
                line-height: 1.4 !important;
                list-style: none !important;
              }
              
              .mention-menu-item .mention-prefix {
                font-weight: 600 !important;
                color: #6b7280 !important;
                margin-right: 8px !important;
                font-size: 14px !important;
                flex-shrink: 0 !important;
              }
              
              .beautiful-mentions-menu-item:hover,
              .mention-menu-item:hover {
                background-color: #f8fafc !important;
                color: #1e293b !important;
                transform: translateX(2px) !important;
              }
              
              .beautiful-mentions-menu-item:hover::before,
              .mention-menu-item:hover .mention-prefix {
                color: #475569 !important;
              }
              
              .beautiful-mentions-menu-item[data-focused="true"],
              .beautiful-mentions-menu-item[aria-selected="true"],
              .mention-menu-item.selected {
                background-color: #eff6ff !important;
                color: #1e40af !important;
                border-left: 3px solid #3b82f6 !important;
                padding-left: 11px !important;
              }
              
              .beautiful-mentions-menu-item[data-focused="true"]::before,
              .beautiful-mentions-menu-item[aria-selected="true"]::before,
              .mention-menu-item.selected .mention-prefix {
                color: #2563eb !important;
              }
              
              .beautiful-mentions-menu-item:active {
                background-color: #dbeafe !important;
                transform: scale(0.98) !important;
              }
              
              /* Scrollbar styling */
              .beautiful-mentions-menu::-webkit-scrollbar {
                width: 4px !important;
              }
              
              .beautiful-mentions-menu::-webkit-scrollbar-track {
                background: transparent !important;
              }
              
              .beautiful-mentions-menu::-webkit-scrollbar-thumb {
                background: #d1d5db !important;
                border-radius: 2px !important;
              }
              
              .beautiful-mentions-menu::-webkit-scrollbar-thumb:hover {
                background: #9ca3af !important;
              }
              
              /* Empty state or loading state */
              .beautiful-mentions-menu-empty {
                padding: 16px 14px !important;
                color: #6b7280 !important;
                font-size: 13px !important;
                text-align: center !important;
                font-style: italic !important;
              }
              
              /* Ensure proper positioning */
              .beautiful-mentions-menu-container {
                position: relative !important;
                z-index: 9999 !important;
              }

              /* Ensure parent containers don't clip the menu */
              .mention-editor-container {
                position: relative !important;
              }
            `}</style>
            <BeautifulMentionsPlugin
              triggers={MENTION_TRIGGERS}
              onSearch={handleMentionSearch}
              searchDelay={0}
              // Leaving the editor must not insert the highlighted field nobody chose
              insertOnBlur={false}
              menuComponent={CustomMentionMenu}
              menuItemComponent={CustomMentionMenuItem}
              // The library defaults to showing only the first 5 matches. handleMentionSearch
              // already does the filtering/ranking, and the menu itself scrolls (max-height
              // below), so cap-less here means every match is reachable — otherwise fields
              // appended later (e.g. digest mentions) silently vanish off forms with 5+ fields.
              menuItemLimit={false}
            />
          </>
        )}
      </LexicalComposer>
    </div>
  );
};
