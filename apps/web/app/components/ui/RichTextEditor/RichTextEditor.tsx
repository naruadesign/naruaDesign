import { TableKit } from '@tiptap/extension-table';
import { Placeholder } from '@tiptap/extensions';
import { EditorContent, useEditor, useEditorState, type Editor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import contentStyles from '~/components/ui/RichContent/RichContent.module.css';
import styles from './RichTextEditor.module.css';

interface RichTextEditorProps {
  /** Initial HTML. The editor manages its own state after mounting. */
  initialHtml: string;
  onChange: (html: string) => void;
  label: string;
}

interface ToolButton {
  label: string;
  text: string;
  run: (e: Editor) => void;
  isActive?: (e: Editor) => boolean;
}

const TOOLS: (ToolButton | 'divider')[] = [
  {
    label: 'Heading',
    text: 'H2',
    run: (e) => e.chain().focus().toggleHeading({ level: 2 }).run(),
    isActive: (e) => e.isActive('heading', { level: 2 }),
  },
  {
    label: 'Subheading',
    text: 'H3',
    run: (e) => e.chain().focus().toggleHeading({ level: 3 }).run(),
    isActive: (e) => e.isActive('heading', { level: 3 }),
  },
  'divider',
  {
    label: 'Bold',
    text: 'B',
    run: (e) => e.chain().focus().toggleBold().run(),
    isActive: (e) => e.isActive('bold'),
  },
  {
    label: 'Italic',
    text: 'I',
    run: (e) => e.chain().focus().toggleItalic().run(),
    isActive: (e) => e.isActive('italic'),
  },
  {
    label: 'Underline',
    text: 'U',
    run: (e) => e.chain().focus().toggleUnderline().run(),
    isActive: (e) => e.isActive('underline'),
  },
  {
    label: 'Strikethrough',
    text: 'S',
    run: (e) => e.chain().focus().toggleStrike().run(),
    isActive: (e) => e.isActive('strike'),
  },
  'divider',
  {
    label: 'Bullet list',
    text: '• List',
    run: (e) => e.chain().focus().toggleBulletList().run(),
    isActive: (e) => e.isActive('bulletList'),
  },
  {
    label: 'Numbered list',
    text: '1. List',
    run: (e) => e.chain().focus().toggleOrderedList().run(),
    isActive: (e) => e.isActive('orderedList'),
  },
  {
    label: 'Quote',
    text: '❝',
    run: (e) => e.chain().focus().toggleBlockquote().run(),
    isActive: (e) => e.isActive('blockquote'),
  },
  {
    label: 'Code block',
    text: '</>',
    run: (e) => e.chain().focus().toggleCodeBlock().run(),
    isActive: (e) => e.isActive('codeBlock'),
  },
  'divider',
  {
    label: 'Link',
    text: 'Link',
    isActive: (e) => e.isActive('link'),
    run: (e) => {
      const previous = e.getAttributes('link').href as string | undefined;
      const url = window.prompt('Link address (https://…)', previous ?? 'https://');
      if (url === null) return;
      if (url === '' || url === 'https://') return void e.chain().focus().unsetLink().run();
      e.chain().focus().extendMarkRange('link').setLink({ href: url }).run();
    },
  },
  {
    label: 'Insert table',
    text: 'Table',
    run: (e) => e.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
  },
  { label: 'Divider line', text: '―', run: (e) => e.chain().focus().setHorizontalRule().run() },
  'divider',
  { label: 'Undo', text: '↶', run: (e) => e.chain().focus().undo().run() },
  { label: 'Redo', text: '↷', run: (e) => e.chain().focus().redo().run() },
];

const TABLE_TOOLS: ToolButton[] = [
  { label: 'Add row', text: '+ Row', run: (e) => e.chain().focus().addRowAfter().run() },
  { label: 'Add column', text: '+ Column', run: (e) => e.chain().focus().addColumnAfter().run() },
  { label: 'Delete row', text: '− Row', run: (e) => e.chain().focus().deleteRow().run() },
  { label: 'Delete column', text: '− Column', run: (e) => e.chain().focus().deleteColumn().run() },
  {
    label: 'Delete table',
    text: 'Delete table',
    run: (e) => e.chain().focus().deleteTable().run(),
  },
];

/** Formatting toolbar + editable area (TipTap). Output is HTML; the API sanitizes it. */
export function RichTextEditor({ initialHtml, onChange, label }: RichTextEditorProps) {
  const editor = useEditor({
    immediatelyRender: false,
    extensions: [
      StarterKit.configure({
        heading: { levels: [2, 3, 4] },
        link: { openOnClick: false, protocols: ['http', 'https', 'mailto'] },
      }),
      TableKit.configure({ table: { resizable: false } }),
      Placeholder.configure({ placeholder: 'Write the brief, notes, specs…' }),
    ],
    content: initialHtml,
    editorProps: {
      attributes: { class: `${contentStyles.content} ${styles.editable}`, 'aria-label': label },
    },
    onUpdate: ({ editor: e }) => onChange(e.isEmpty ? '' : e.getHTML()),
  });

  // Re-render the toolbar when the selection's formatting changes.
  const active = useEditorState({
    editor,
    selector: ({ editor: e }) =>
      e
        ? {
            states: TOOLS.map((t) => (t === 'divider' ? false : (t.isActive?.(e) ?? false))),
            inTable: e.isActive('table'),
          }
        : null,
  });

  return (
    <div className={styles.wrap}>
      <div className={styles.toolbar} role="toolbar" aria-label={`${label} formatting`}>
        {TOOLS.map((tool, i) =>
          tool === 'divider' ? (
            <span key={`d${i}`} className={styles.divider} aria-hidden="true" />
          ) : (
            <button
              key={tool.label}
              type="button"
              title={tool.label}
              aria-label={tool.label}
              aria-pressed={tool.isActive ? Boolean(active?.states[i]) : undefined}
              className={`${styles.tool} ${active?.states[i] ? styles.active : ''}`}
              onMouseDown={(e) => e.preventDefault()} // keep the text selection
              onClick={() => editor && tool.run(editor)}
              disabled={!editor}
            >
              {tool.text}
            </button>
          ),
        )}
      </div>
      {active?.inTable && (
        <div className={styles.toolbar} role="toolbar" aria-label="Table">
          {TABLE_TOOLS.map((tool) => (
            <button
              key={tool.label}
              type="button"
              className={styles.tool}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => editor && tool.run(editor)}
            >
              {tool.text}
            </button>
          ))}
        </div>
      )}
      <EditorContent editor={editor} />
    </div>
  );
}
