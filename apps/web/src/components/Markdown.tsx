import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

/**
 * 统一的 Markdown 渲染（聊天气泡、私聊、报告共用）。
 * 紧凑排版 + 明暗自适配（dark:prose-invert）。文字颜色继承 --ios26-text，保证两种模式可读。
 */
export function Markdown({ content, className = '' }: { content: string; className?: string }) {
  return (
    <div
      className={[
        'prose prose-sm dark:prose-invert max-w-none break-words',
        'text-[var(--ios26-text)]',
        'prose-p:my-1.5 prose-headings:mt-2 prose-headings:mb-1 prose-headings:font-bold',
        'prose-h1:text-base prose-h2:text-[15px] prose-h3:text-sm',
        'prose-ul:my-1.5 prose-ol:my-1.5 prose-li:my-0.5',
        'prose-strong:font-semibold prose-a:text-blue-600 dark:prose-a:text-blue-400',
        'prose-code:rounded prose-code:bg-black/5 dark:prose-code:bg-white/10 prose-code:px-1 prose-code:py-0.5 prose-code:text-[0.85em] prose-code:before:content-[""] prose-code:after:content-[""]',
        'prose-pre:my-2 prose-pre:bg-black/5 dark:prose-pre:bg-white/10',
        'prose-table:text-xs prose-th:px-2 prose-th:py-1 prose-td:px-2 prose-td:py-1',
        className,
      ].join(' ')}
    >
      <ReactMarkdown remarkPlugins={[remarkGfm]}>{content}</ReactMarkdown>
    </div>
  );
}
