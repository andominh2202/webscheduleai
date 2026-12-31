export interface NoteTemplate {
  id: string;
  label: string;
  description: string;
  html: string;
}

export const NOTE_TEMPLATES: readonly NoteTemplate[] = [
  {
    id: 'lecture',
    label: 'Ghi chép bài giảng',
    description: 'Mục tiêu, nội dung chính, ví dụ & việc cần làm',
    html: '<h2>Mục tiêu buổi học</h2><ul><li><p></p></li></ul><h2>Nội dung chính</h2><p></p><h2>Ví dụ &amp; Công thức quan trọng</h2><blockquote><p></p></blockquote><h2>Việc cần làm sau buổi học</h2><ul data-type="taskList"><li data-type="taskItem" data-checked="false"><p>Xem lại slide và tổng hợp ý chính</p></li></ul>',
  },
  {
    id: 'cornell',
    label: 'Ghi chú Cornell',
    description: 'Từ khóa gợi nhớ, chi tiết & tóm tắt cuối buổi',
    html: '<h2>Từ khóa &amp; Câu hỏi gợi nhớ</h2><ul><li><p></p></li></ul><h2>Chi tiết bài giảng</h2><p></p><h2>Tóm tắt cuối buổi (3–5 câu)</h2><blockquote><p></p></blockquote>',
  },
  {
    id: 'lab',
    label: 'Thực hành / Lab',
    description: 'Yêu cầu, các bước, mã nguồn & lỗi cần nhớ',
    html: '<h2>Mục tiêu &amp; Yêu cầu bài tập</h2><p></p><h2>Các bước thực hiện</h2><ol><li><p></p></li></ol><h2>Lệnh / Mã nguồn lưu ý</h2><pre><code></code></pre><h2>Lỗi gặp phải &amp; Cách xử lý</h2><ul><li><p></p></li></ul>',
  },
  {
    id: 'review',
    label: 'Tổng kết ôn thi',
    description: 'Kiến thức trọng tâm, dạng bài & đề mẫu',
    html: '<h2>Kiến thức trọng tâm</h2><ul><li><p></p></li></ul><h2>Dạng bài thường gặp</h2><ol><li><p></p></li></ol><h2>Lưu ý từ giảng viên</h2><blockquote><p></p></blockquote><ul data-type="taskList"><li data-type="taskItem" data-checked="false"><p>Làm lại đề mẫu / bài tập chương</p></li></ul>',
  },
];

export function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&amp;/gi, '&');
}

export function htmlToPlainText(raw?: string | null): string {
  if (!raw) return '';
  const text = raw
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<hr\s*\/?>/gi, '\n---\n')
    .replace(/<\/(p|li|h2|h3|blockquote|pre)>/gi, '\n')
    .replace(/<[^>]*>/g, '');

  return decodeHtmlEntities(text)
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function stripInlineTags(html: string): string {
  return decodeHtmlEntities(html.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, ''));
}

function convertInlineHtmlToMarkdown(html: string): string {
  let s = html;
  s = s.replace(/<code[^>]*>([\s\S]*?)<\/code>/gi, (_m, inner: string) => {
    const clean = decodeHtmlEntities(inner.replace(/<[^>]*>/g, ''));
    return clean ? `\`${clean}\`` : '';
  });
  s = s.replace(/<(strong|b)[^>]*>([\s\S]*?)<\/\1>/gi, (_m, _t, inner: string) => {
    const clean = inner.trim();
    return clean ? `**${clean}**` : '';
  });
  s = s.replace(/<(em|i)[^>]*>([\s\S]*?)<\/\1>/gi, (_m, _t, inner: string) => {
    const clean = inner.trim();
    return clean ? `*${clean}*` : '';
  });
  s = s.replace(/<(s|del|strike)[^>]*>([\s\S]*?)<\/\1>/gi, (_m, _t, inner: string) => {
    const clean = inner.trim();
    return clean ? `~~${clean}~~` : '';
  });
  return stripInlineTags(s);
}

export function htmlToMarkdown(raw?: string | null): string {
  if (!raw || !raw.trim()) return '';

  const codeBlocks: string[] = [];
  let s = raw.replace(/\r\n/g, '\n');

  // Preserve fenced code blocks before processing other tags
  s = s.replace(/<pre[^>]*><code[^>]*>([\s\S]*?)<\/code><\/pre>/gi, (_m, code: string) => {
    const decoded = decodeHtmlEntities(code).replace(/\n$/, '');
    const token = `@@CODE_BLOCK_${codeBlocks.length}@@`;
    codeBlocks.push(`\`\`\`\n${decoded}\n\`\`\``);
    return `\n\n${token}\n\n`;
  });

  s = s.replace(/<pre[^>]*>([\s\S]*?)<\/pre>/gi, (_m, code: string) => {
    const decoded = decodeHtmlEntities(code.replace(/<[^>]*>/g, '')).replace(/\n$/, '');
    const token = `@@CODE_BLOCK_${codeBlocks.length}@@`;
    codeBlocks.push(`\`\`\`\n${decoded}\n\`\`\``);
    return `\n\n${token}\n\n`;
  });

  // Task lists (Tiptap format)
  s = s.replace(
    /<ul[^>]*data-type=["']taskList["'][^>]*>([\s\S]*?)<\/ul>/gi,
    (_m, listInner: string) => {
      const items: string[] = [];
      const liRe = /<li([^>]*)>([\s\S]*?)<\/li>/gi;
      let match: RegExpExecArray | null;
      while ((match = liRe.exec(listInner)) !== null) {
        const attrs = match[1] || '';
        const checked = /data-checked=["']true["']/i.test(attrs);
        const body = convertInlineHtmlToMarkdown(
          match[2].replace(/<\/?p[^>]*>/gi, '').replace(/<\/?div[^>]*>/gi, '')
        )
          .replace(/\n+/g, ' ')
          .trim();
        items.push(`- [${checked ? 'x' : ' '}] ${body}`);
      }
      return items.length > 0 ? `\n\n${items.join('\n')}\n\n` : '\n\n';
    }
  );

  // Ordered lists
  s = s.replace(/<ol[^>]*>([\s\S]*?)<\/ol>/gi, (_m, listInner: string) => {
    const items: string[] = [];
    const liRe = /<li[^>]*>([\s\S]*?)<\/li>/gi;
    let match: RegExpExecArray | null;
    let idx = 1;
    while ((match = liRe.exec(listInner)) !== null) {
      const body = convertInlineHtmlToMarkdown(match[1].replace(/<\/?p[^>]*>/gi, ''))
        .replace(/\n+/g, ' ')
        .trim();
      items.push(`${idx}. ${body}`);
      idx += 1;
    }
    return items.length > 0 ? `\n\n${items.join('\n')}\n\n` : '\n\n';
  });

  // Unordered lists
  s = s.replace(/<ul[^>]*>([\s\S]*?)<\/ul>/gi, (_m, listInner: string) => {
    const items: string[] = [];
    const liRe = /<li[^>]*>([\s\S]*?)<\/li>/gi;
    let match: RegExpExecArray | null;
    while ((match = liRe.exec(listInner)) !== null) {
      const body = convertInlineHtmlToMarkdown(match[1].replace(/<\/?p[^>]*>/gi, ''))
        .replace(/\n+/g, ' ')
        .trim();
      items.push(`- ${body}`);
    }
    return items.length > 0 ? `\n\n${items.join('\n')}\n\n` : '\n\n';
  });

  // Blockquotes
  s = s.replace(/<blockquote[^>]*>([\s\S]*?)<\/blockquote>/gi, (_m, inner: string) => {
    const body = convertInlineHtmlToMarkdown(
      inner.replace(/<\/p>/gi, '\n').replace(/<p[^>]*>/gi, '')
    )
      .split('\n')
      .map((line) => line.trim())
      .filter((line, idx, arr) => line || (idx > 0 && idx < arr.length - 1))
      .map((line) => (line ? `> ${line}` : '>'))
      .join('\n');
    return body ? `\n\n${body}\n\n` : '\n\n';
  });

  // Headings
  s = s.replace(/<h2[^>]*>([\s\S]*?)<\/h2>/gi, (_m, inner: string) => {
    const text = convertInlineHtmlToMarkdown(inner).trim();
    return text ? `\n\n## ${text}\n\n` : '\n\n';
  });
  s = s.replace(/<h3[^>]*>([\s\S]*?)<\/h3>/gi, (_m, inner: string) => {
    const text = convertInlineHtmlToMarkdown(inner).trim();
    return text ? `\n\n### ${text}\n\n` : '\n\n';
  });

  // Horizontal rules
  s = s.replace(/<hr\s*\/?>/gi, '\n\n---\n\n');

  // Paragraphs
  s = s.replace(/<p[^>]*>([\s\S]*?)<\/p>/gi, (_m, inner: string) => {
    const text = convertInlineHtmlToMarkdown(inner).trim();
    return text ? `${text}\n\n` : '\n';
  });

  // Any remaining tags/inline markdown
  s = convertInlineHtmlToMarkdown(s);

  // Restore code blocks
  codeBlocks.forEach((block, i) => {
    s = s.replace(`@@CODE_BLOCK_${i}@@`, block);
  });

  return s
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/g, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export interface NoteStats {
  words: number;
  chars: number;
  tasksTotal: number;
  tasksDone: number;
}

export function getNoteStats(raw?: string | null): NoteStats {
  if (!raw || !raw.trim()) {
    return { words: 0, chars: 0, tasksTotal: 0, tasksDone: 0 };
  }
  const plain = htmlToPlainText(raw);
  const words = plain ? plain.split(/\s+/).filter(Boolean).length : 0;
  const chars = plain.length;

  const taskItemMatches = raw.match(/<li[^>]*data-type=["']taskItem["'][^>]*>/gi) ?? [];
  const tasksTotal = taskItemMatches.length;
  const tasksDone = taskItemMatches.filter((tag) =>
    /data-checked=["']true["']/i.test(tag)
  ).length;

  return { words, chars, tasksTotal, tasksDone };
}

export function buildSessionMarkdownExport(opts: {
  courseName?: string;
  courseCode?: string;
  dateLabel: string;
  startTime: string;
  endTime: string;
  room?: string | null;
  contentHtml?: string | null;
  personalNoteHtml?: string | null;
}): string {
  const heading = opts.courseName
    ? `# ${opts.courseName}${opts.courseCode ? ` (${opts.courseCode})` : ''}`
    : '# Ghi chép buổi học';

  const metaParts = [
    `**Ngày học:** ${opts.dateLabel}`,
    `**Thời gian:** ${opts.startTime} – ${opts.endTime}`,
    opts.room ? `**Phòng:** ${opts.room}` : null,
  ].filter(Boolean);

  const sections: string[] = [heading, metaParts.join(' • ')];

  const lectureMd = htmlToMarkdown(opts.contentHtml);
  const personalMd = htmlToMarkdown(opts.personalNoteHtml);

  if (lectureMd) {
    sections.push(`## Nội dung bài giảng\n\n${lectureMd}`);
  }
  if (personalMd) {
    sections.push(`## Ghi chú cá nhân\n\n${personalMd}`);
  }
  if (!lectureMd && !personalMd) {
    sections.push('*Chưa có nội dung ghi chép.*');
  }

  return `${sections.join('\n\n')}\n`;
}

export function sanitizeMarkdownFilename(raw: string): string {
  const cleaned = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  return `${cleaned || 'ghi-chep-buoi-hoc'}.md`;
}
