'use client';

import * as React from 'react';
import { useEditor, useEditorState, EditorContent, type Editor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Placeholder from '@tiptap/extension-placeholder';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import {
  Bold,
  Italic,
  Strikethrough,
  List,
  ListOrdered,
  CheckSquare,
  Heading2,
  Heading3,
  Quote,
  Code,
  FileCode2,
  Minus,
  RemoveFormatting,
  Undo2,
  Redo2,
} from 'lucide-react';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import { getNoteStats } from '@/lib/notes-utils';

export interface RichTextEditorProps {
  value: string;
  onChange: (html: string) => void;
  placeholder?: string;
  className?: string;
  minHeight?: string;
  maxHeight?: string;
  ariaLabel?: string;
  showFooter?: boolean;
  onSaveShortcut?: () => void;
}

function normalizeInitialContent(raw: string): string {
  if (!raw) return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (/^<[a-z][\s\S]*>/i.test(trimmed)) {
    return raw;
  }
  return trimmed
    .split('\n')
    .map((line) => `<p>${line.replace(/</g, '&lt;').replace(/>/g, '&gt;')}</p>`)
    .join('');
}

interface ToolbarSnapshot {
  bold: boolean;
  italic: boolean;
  strike: boolean;
  inlineCode: boolean;
  h2: boolean;
  h3: boolean;
  bulletList: boolean;
  orderedList: boolean;
  taskList: boolean;
  blockquote: boolean;
  codeBlock: boolean;
  canUndo: boolean;
  canRedo: boolean;
}

function shallowEqualSnapshot(a: ToolbarSnapshot, b: ToolbarSnapshot | null): boolean {
  if (!b) return false;
  return (
    a.bold === b.bold &&
    a.italic === b.italic &&
    a.strike === b.strike &&
    a.inlineCode === b.inlineCode &&
    a.h2 === b.h2 &&
    a.h3 === b.h3 &&
    a.bulletList === b.bulletList &&
    a.orderedList === b.orderedList &&
    a.taskList === b.taskList &&
    a.blockquote === b.blockquote &&
    a.codeBlock === b.codeBlock &&
    a.canUndo === b.canUndo &&
    a.canRedo === b.canRedo
  );
}

interface ToolbarItem {
  id: string;
  label: string;
  shortcut?: string;
  icon: React.ComponentType<{ className?: string }>;
  isToggle?: boolean;
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
}

interface ToolbarGroup {
  id: string;
  label: string;
  items: ToolbarItem[];
}

const EditorToolbar = React.memo(function EditorToolbar({ editor }: { editor: Editor }) {
  const toolbarRef = React.useRef<HTMLDivElement | null>(null);

  const state = useEditorState({
    editor,
    selector: ({ editor: ed }): ToolbarSnapshot => ({
      bold: ed.isActive('bold'),
      italic: ed.isActive('italic'),
      strike: ed.isActive('strike'),
      inlineCode: ed.isActive('code'),
      h2: ed.isActive('heading', { level: 2 }),
      h3: ed.isActive('heading', { level: 3 }),
      bulletList: ed.isActive('bulletList'),
      orderedList: ed.isActive('orderedList'),
      taskList: ed.isActive('taskList'),
      blockquote: ed.isActive('blockquote'),
      codeBlock: ed.isActive('codeBlock'),
      canUndo: ed.can().undo(),
      canRedo: ed.can().redo(),
    }),
    equalityFn: shallowEqualSnapshot,
  });

  // Roving tabindex fallback only when native focusgroup is unsupported
  React.useEffect(() => {
    const bar = toolbarRef.current;
    if (!bar) return;
    if (typeof HTMLElement !== 'undefined' && 'focusGroup' in HTMLElement.prototype) {
      return;
    }

    const getItems = () =>
      Array.from(bar.querySelectorAll<HTMLButtonElement>('button[data-toolbar-item]'));

    const initialItems = getItems();
    initialItems.forEach((btn, i) => {
      btn.tabIndex = i === 0 ? 0 : -1;
    });

    const handleFocusIn = (e: FocusEvent) => {
      const target = e.target as HTMLButtonElement | null;
      if (!target || !target.hasAttribute('data-toolbar-item')) return;
      getItems().forEach((btn) => {
        btn.tabIndex = btn === target ? 0 : -1;
      });
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      const items = getItems();
      if (items.length === 0) return;
      const currentIdx = items.indexOf(document.activeElement as HTMLButtonElement);
      if (currentIdx === -1) return;

      const rtl = getComputedStyle(bar).direction === 'rtl';
      let nextIdx = -1;
      if (e.key === 'ArrowRight') {
        nextIdx = (currentIdx + (rtl ? -1 : 1) + items.length) % items.length;
      } else if (e.key === 'ArrowLeft') {
        nextIdx = (currentIdx + (rtl ? 1 : -1) + items.length) % items.length;
      } else if (e.key === 'Home') {
        nextIdx = 0;
      } else if (e.key === 'End') {
        nextIdx = items.length - 1;
      }

      if (nextIdx !== -1) {
        e.preventDefault();
        items[nextIdx].focus();
      }
    };

    bar.addEventListener('focusin', handleFocusIn);
    bar.addEventListener('keydown', handleKeyDown);
    return () => {
      bar.removeEventListener('focusin', handleFocusIn);
      bar.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const groups: ToolbarGroup[] = [
    {
      id: 'format',
      label: 'Định dạng chữ',
      items: [
        {
          id: 'bold',
          label: 'In đậm',
          shortcut: 'Ctrl+B',
          icon: Bold,
          isToggle: true,
          active: state.bold,
          onClick: () => editor.chain().focus().toggleBold().run(),
        },
        {
          id: 'italic',
          label: 'In nghiêng',
          shortcut: 'Ctrl+I',
          icon: Italic,
          isToggle: true,
          active: state.italic,
          onClick: () => editor.chain().focus().toggleItalic().run(),
        },
        {
          id: 'strike',
          label: 'Gạch ngang',
          shortcut: 'Ctrl+Shift+S',
          icon: Strikethrough,
          isToggle: true,
          active: state.strike,
          onClick: () => editor.chain().focus().toggleStrike().run(),
        },
        {
          id: 'inlineCode',
          label: 'Mã nội tuyến',
          shortcut: '`code`',
          icon: Code,
          isToggle: true,
          active: state.inlineCode,
          onClick: () => editor.chain().focus().toggleCode().run(),
        },
        {
          id: 'h2',
          label: 'Tiêu đề lớn',
          shortcut: '## ',
          icon: Heading2,
          isToggle: true,
          active: state.h2,
          onClick: () => editor.chain().focus().toggleHeading({ level: 2 }).run(),
        },
        {
          id: 'h3',
          label: 'Tiêu đề nhỏ',
          shortcut: '### ',
          icon: Heading3,
          isToggle: true,
          active: state.h3,
          onClick: () => editor.chain().focus().toggleHeading({ level: 3 }).run(),
        },
      ],
    },
    {
      id: 'lists',
      label: 'Danh sách',
      items: [
        {
          id: 'bulletList',
          label: 'Danh sách chấm',
          shortcut: '- ',
          icon: List,
          isToggle: true,
          active: state.bulletList,
          onClick: () => editor.chain().focus().toggleBulletList().run(),
        },
        {
          id: 'orderedList',
          label: 'Danh sách đánh số',
          shortcut: '1. ',
          icon: ListOrdered,
          isToggle: true,
          active: state.orderedList,
          onClick: () => editor.chain().focus().toggleOrderedList().run(),
        },
        {
          id: 'taskList',
          label: 'Danh sách việc cần làm',
          shortcut: '[ ] ',
          icon: CheckSquare,
          isToggle: true,
          active: state.taskList,
          onClick: () => editor.chain().focus().toggleTaskList().run(),
        },
      ],
    },
    {
      id: 'blocks',
      label: 'Khối nội dung',
      items: [
        {
          id: 'blockquote',
          label: 'Trích dẫn',
          shortcut: '> ',
          icon: Quote,
          isToggle: true,
          active: state.blockquote,
          onClick: () => editor.chain().focus().toggleBlockquote().run(),
        },
        {
          id: 'codeBlock',
          label: 'Khối mã nguồn',
          shortcut: '```',
          icon: FileCode2,
          isToggle: true,
          active: state.codeBlock,
          onClick: () => editor.chain().focus().toggleCodeBlock().run(),
        },
        {
          id: 'horizontalRule',
          label: 'Đường kẻ ngang',
          shortcut: '---',
          icon: Minus,
          onClick: () => editor.chain().focus().setHorizontalRule().run(),
        },
        {
          id: 'clearFormatting',
          label: 'Xóa định dạng',
          icon: RemoveFormatting,
          onClick: () => editor.chain().focus().unsetAllMarks().clearNodes().run(),
        },
      ],
    },
    {
      id: 'history',
      label: 'Lịch sử',
      items: [
        {
          id: 'undo',
          label: 'Hoàn tác',
          shortcut: 'Ctrl+Z',
          icon: Undo2,
          disabled: !state.canUndo,
          onClick: () => editor.chain().focus().undo().run(),
        },
        {
          id: 'redo',
          label: 'Làm lại',
          shortcut: 'Ctrl+Y',
          icon: Redo2,
          disabled: !state.canRedo,
          onClick: () => editor.chain().focus().redo().run(),
        },
      ],
    },
  ];

  return (
    <TooltipProvider delayDuration={350}>
      <div
        ref={toolbarRef}
        role="toolbar"
        aria-label="Thanh công cụ định dạng văn bản"
        {...({ focusgroup: 'toolbar wrap' } as Record<string, string>)}
        className="flex flex-wrap items-center gap-0.5 border-b bg-muted/40 px-2 py-1.5"
      >
        {groups.map((group, groupIdx) => (
          <React.Fragment key={group.id}>
            {groupIdx > 0 && (
              <span
                role="separator"
                aria-orientation="vertical"
                className="mx-1 h-4 border-l border-border shrink-0"
              />
            )}
            <div role="group" aria-label={group.label} className="flex items-center gap-0.5">
              {group.items.map((btn) => {
                const Icon = btn.icon;
                const fullTitle = btn.shortcut
                  ? `${btn.label} (${btn.shortcut})`
                  : btn.label;

                return (
                  <Tooltip key={btn.id}>
                    <TooltipTrigger asChild>
                      <button
                        type="button"
                        data-toolbar-item=""
                        aria-label={fullTitle}
                        title={fullTitle}
                        aria-pressed={btn.isToggle ? Boolean(btn.active) : undefined}
                        aria-disabled={btn.disabled ? 'true' : undefined}
                        onMouseDown={(e) => {
                          // Keep editor selection & focus intact on toolbar click
                          e.preventDefault();
                        }}
                        onClick={() => {
                          if (btn.disabled) return;
                          btn.onClick();
                        }}
                        className={cn(
                          'inline-flex min-h-7 min-w-7 items-center justify-center rounded-md text-muted-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1',
                          'hover:bg-accent hover:text-foreground',
                          'aria-[pressed=true]:bg-primary aria-[pressed=true]:text-primary-foreground aria-[pressed=true]:shadow-sm aria-[pressed=true]:hover:bg-primary/90',
                          'aria-[disabled=true]:opacity-35 aria-[disabled=true]:cursor-not-allowed aria-[disabled=true]:hover:bg-transparent aria-[disabled=true]:hover:text-muted-foreground'
                        )}
                      >
                        <Icon aria-hidden="true" className="h-3.5 w-3.5" />
                      </button>
                    </TooltipTrigger>
                    <TooltipContent side="top" className="px-2.5 py-1 text-xs">
                      <span>{btn.label}</span>
                      {btn.shortcut && (
                        <kbd className="ml-1.5 rounded bg-muted px-1 py-0.5 font-mono text-[10px] text-muted-foreground">
                          {btn.shortcut}
                        </kbd>
                      )}
                    </TooltipContent>
                  </Tooltip>
                );
              })}
            </div>
          </React.Fragment>
        ))}

        <span className="ml-auto hidden sm:inline-flex items-center rounded bg-background/70 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground border border-border/60">
          Markdown
        </span>
      </div>
    </TooltipProvider>
  );
});

function RichTextEditorBase({
  value,
  onChange,
  placeholder = 'Nhập nội dung... (hỗ trợ Markdown: ## tiêu đề, - danh sách, **đậm**, *nghiêng*)',
  className,
  minHeight = '120px',
  maxHeight,
  ariaLabel = 'Trình soạn thảo văn bản',
  showFooter = false,
  onSaveShortcut,
}: RichTextEditorProps) {
  const isInternalChangeRef = React.useRef(false);
  const onChangeRef = React.useRef(onChange);
  const onSaveShortcutRef = React.useRef(onSaveShortcut);

  React.useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  React.useEffect(() => {
    onSaveShortcutRef.current = onSaveShortcut;
  }, [onSaveShortcut]);

  const extensions = React.useMemo(
    () => [
      StarterKit.configure({
        heading: { levels: [2, 3] },
      }),
      Placeholder.configure({
        placeholder,
      }),
      TaskList,
      TaskItem.configure({
        nested: true,
      }),
    ],
    [placeholder]
  );

  const editor = useEditor({
    immediatelyRender: false,
    shouldRerenderOnTransaction: false,
    extensions,
    content: normalizeInitialContent(value),
    editorProps: {
      attributes: {
        role: 'textbox',
        'aria-multiline': 'true',
        'aria-label': ariaLabel,
        class: 'tiptap outline-none text-sm leading-relaxed',
        style: `min-height: ${minHeight}`,
      },
      handleKeyDown: (_view, event) => {
        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
          if (onSaveShortcutRef.current) {
            event.preventDefault();
            onSaveShortcutRef.current();
            return true;
          }
        }
        return false;
      },
    },
    onUpdate: ({ editor: ed }) => {
      isInternalChangeRef.current = true;
      const html = ed.isEmpty ? '' : ed.getHTML();
      onChangeRef.current(html);
    },
  });

  React.useEffect(() => {
    if (!editor) return;
    if (isInternalChangeRef.current) {
      isInternalChangeRef.current = false;
      return;
    }
    const currentHtml = editor.isEmpty ? '' : editor.getHTML();
    const normalized = normalizeInitialContent(value);
    if (currentHtml !== normalized) {
      editor.commands.setContent(normalized, false);
    }
  }, [value, editor]);

  const stats = React.useMemo(
    () => (showFooter ? getNoteStats(value) : null),
    [showFooter, value]
  );

  if (!editor) {
    return (
      <div
        className={cn(
          'rounded-lg border border-input bg-background overflow-hidden',
          className
        )}
      >
        <div className="flex items-center gap-1 border-b bg-muted/40 px-2 py-1.5">
          {Array.from({ length: 10 }).map((_, idx) => (
            <div
              key={idx}
              className="h-7 w-7 rounded-md bg-muted animate-pulse"
            />
          ))}
        </div>
        <div
          className="p-3 space-y-2 animate-pulse"
          style={{ minHeight }}
          aria-busy="true"
          aria-label="Đang tải trình soạn thảo"
        >
          <div className="h-3.5 w-2/5 rounded bg-muted/70" />
          <div className="h-3.5 w-3/5 rounded bg-muted/50" />
        </div>
      </div>
    );
  }

  return (
    <div
      className={cn(
        'flex flex-col rounded-lg border border-input bg-background overflow-hidden transition-shadow focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-1',
        className
      )}
    >
      <EditorToolbar editor={editor} />
      <div
        className={cn('flex-1', maxHeight && 'overflow-y-auto overscroll-contain')}
        style={maxHeight ? { maxHeight } : undefined}
      >
        <EditorContent editor={editor} />
      </div>
      {showFooter && stats && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t bg-muted/25 px-3 py-1 text-[11px] text-muted-foreground">
          <div className="flex flex-wrap items-center gap-2 tabular-nums">
            <span>{stats.words} từ</span>
            {stats.tasksTotal > 0 && (
              <span
                className={cn(
                  'inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-medium',
                  stats.tasksDone === stats.tasksTotal
                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                    : 'bg-muted text-foreground/80'
                )}
              >
                ✓ {stats.tasksDone}/{stats.tasksTotal} việc
              </span>
            )}
          </div>
          <span className="hidden sm:inline text-[10px]">
            {onSaveShortcut ? 'Ctrl+S lưu nhanh' : 'Hỗ trợ Markdown'}
          </span>
        </div>
      )}
    </div>
  );
}

export const RichTextEditor = React.memo(RichTextEditorBase);
