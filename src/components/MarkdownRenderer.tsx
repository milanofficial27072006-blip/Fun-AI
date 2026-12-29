import React, { useMemo, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeHighlight from 'rehype-highlight';
import { Bug, Check, Copy, Download, FileCode, HelpCircle } from 'lucide-react';

interface MarkdownRendererProps {
  content: string;
  onCodeAction?: (action: 'explain' | 'debug' | 'optimize', code: string, language: string) => void;
}

const LANG_TO_EXT: Record<string, string> = {
  javascript: 'js',
  js: 'js',
  typescript: 'ts',
  ts: 'ts',
  tsx: 'tsx',
  jsx: 'jsx',
  python: 'py',
  py: 'py',
  html: 'html',
  css: 'css',
  json: 'json',
  sql: 'sql',
  bash: 'sh',
  sh: 'sh',
  shell: 'sh',
  yaml: 'yml',
  yml: 'yml',
  markdown: 'md',
  md: 'md',
  java: 'java',
  cpp: 'cpp',
  c: 'c',
  go: 'go',
  rust: 'rs',
};

function extractTextFromChildren(node: React.ReactNode): string {
  if (typeof node === 'string') return node;
  if (typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(extractTextFromChildren).join('');
  if (React.isValidElement<{ children?: React.ReactNode }>(node)) {
    return extractTextFromChildren(node.props.children);
  }
  return '';
}

function isSafeHref(href?: string): boolean {
  if (!href) return false;
  try {
    const parsed = new URL(href, window.location.origin);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' || parsed.protocol === 'mailto:';
  } catch {
    return false;
  }
}

interface CodeBlockProps {
  language: string;
  rawCode: string;
  children: React.ReactNode;
  onCodeAction?: MarkdownRendererProps['onCodeAction'];
}

function CodeBlock({ language, rawCode, children, onCodeAction }: CodeBlockProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(rawCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard denied
    }
  };

  const handleDownload = () => {
    const ext = LANG_TO_EXT[language.toLowerCase()] || 'txt';
    const blob = new Blob([rawCode], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `fun-ai-snippet.${ext}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="my-3 overflow-hidden rounded-lg border border-[#E5E5E5] bg-[#FAFAFA] dark:border-[#262626] dark:bg-[#111111]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E5E5E5] bg-[#F5F5F5] px-3 py-1.5 dark:border-[#262626] dark:bg-[#1A1A1A]">
        <div className="flex items-center gap-1.5 text-xs font-medium text-[#525252] dark:text-[#A3A3A3]">
          <FileCode className="h-3.5 w-3.5" />
          <span className="font-mono">{language || 'code'}</span>
        </div>
        <div className="flex items-center gap-1">
          {onCodeAction && (
            <>
              <button
                type="button"
                onClick={() => onCodeAction('explain', rawCode, language || 'text')}
                className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium text-[#525252] transition-colors hover:bg-[#E5E5E5] hover:text-[#171717] dark:text-[#A3A3A3] dark:hover:bg-[#262626] dark:hover:text-[#F5F5F5] whitespace-nowrap shrink-0"
              >
                <HelpCircle className="h-3 w-3" />
                Explain
              </button>
              <button
                type="button"
                onClick={() => onCodeAction('debug', rawCode, language || 'text')}
                className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium text-[#525252] transition-colors hover:bg-[#E5E5E5] hover:text-[#171717] dark:text-[#A3A3A3] dark:hover:bg-[#262626] dark:hover:text-[#F5F5F5] whitespace-nowrap shrink-0"
              >
                <Bug className="h-3 w-3" />
                Bugs
              </button>
            </>
          )}
          <button
            type="button"
            onClick={handleDownload}
            className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium text-[#525252] transition-colors hover:bg-[#E5E5E5] hover:text-[#171717] dark:text-[#A3A3A3] dark:hover:bg-[#262626] dark:hover:text-[#F5F5F5] whitespace-nowrap shrink-0"
          >
            <Download className="h-3 w-3" />
            Save
          </button>
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium text-[#525252] transition-colors hover:bg-[#E5E5E5] hover:text-[#171717] dark:text-[#A3A3A3] dark:hover:bg-[#262626] dark:hover:text-[#F5F5F5] whitespace-nowrap shrink-0"
          >
            {copied ? (
              <>
                <Check className="h-3 w-3" />
                Copied
              </>
            ) : (
              <>
                <Copy className="h-3 w-3" />
                Copy
              </>
            )}
          </button>
        </div>
      </div>
      <div className="overflow-x-auto p-3.5 font-mono text-[13px] leading-relaxed">
        <code className="block min-w-max">{children}</code>
      </div>
    </div>
  );
}

export const MarkdownRenderer: React.FC<MarkdownRendererProps> = React.memo(({ content, onCodeAction }) => {
  const components = useMemo(
    () => ({
      pre: ({ children }: { children?: React.ReactNode }) => {
        if (React.isValidElement<{ className?: string; children?: React.ReactNode }>(children)) {
          const className = children.props.className || '';
          const match = /language-([\w+-]+)/.exec(className);
          const language = match ? match[1] : '';
          const rawCode = extractTextFromChildren(children.props.children).replace(/\n$/, '');
          return (
            <CodeBlock language={language} rawCode={rawCode} onCodeAction={onCodeAction}>
              {children.props.children}
            </CodeBlock>
          );
        }
        return (
          <pre className="my-3 overflow-x-auto rounded-lg border border-[#E5E5E5] bg-[#FAFAFA] p-3 dark:border-[#262626] dark:bg-[#111111]">
            {children}
          </pre>
        );
      },
      code: ({ className, children, ...props }: React.HTMLAttributes<HTMLElement>) => {
        if (className?.includes('hljs') || className?.includes('language-')) {
          return (
            <code className={className} {...props}>
              {children}
            </code>
          );
        }
        return (
          <code
            className="rounded border border-[#E5E5E5] bg-[#F5F5F5] px-1.5 py-0.5 font-mono text-[0.86em] text-[#171717] dark:border-[#262626] dark:bg-[#1A1A1A] dark:text-[#F5F5F5]"
            {...props}
          >
            {children}
          </code>
        );
      },
      a: ({ href, children }: { href?: string; children?: React.ReactNode }) => {
        if (!isSafeHref(href)) {
          return <span>{children}</span>;
        }
        return (
          <a
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="font-medium text-[#171717] underline decoration-[#A3A3A3] underline-offset-2 transition-colors hover:decoration-[#171717] dark:text-[#F5F5F5] dark:hover:decoration-[#F5F5F5]"
          >
            {children}
          </a>
        );
      },
      p: ({ children }: { children?: React.ReactNode }) => (
        <p className="my-2 leading-[1.68] first:mt-0 last:mb-0">{children}</p>
      ),
      ul: ({ children }: { children?: React.ReactNode }) => (
        <ul className="my-2 ml-5 list-disc space-y-1 marker:text-[#737373]">{children}</ul>
      ),
      ol: ({ children }: { children?: React.ReactNode }) => (
        <ol className="my-2 ml-5 list-decimal space-y-1 marker:text-[#737373]">{children}</ol>
      ),
      h1: ({ children }: { children?: React.ReactNode }) => (
        <h1 className="mt-4 mb-2 text-lg font-semibold tracking-tight text-[#171717] dark:text-[#F5F5F5]">
          {children}
        </h1>
      ),
      h2: ({ children }: { children?: React.ReactNode }) => (
        <h2 className="mt-4 mb-2 text-base font-semibold tracking-tight text-[#171717] dark:text-[#F5F5F5]">
          {children}
        </h2>
      ),
      h3: ({ children }: { children?: React.ReactNode }) => (
        <h3 className="mt-3 mb-1.5 text-sm font-semibold text-[#171717] dark:text-[#F5F5F5]">
          {children}
        </h3>
      ),
      blockquote: ({ children }: { children?: React.ReactNode }) => (
        <blockquote className="my-3 rounded-md border border-[#E5E5E5] bg-[#F5F5F5] px-4 py-2.5 text-[#525252] dark:border-[#262626] dark:bg-[#141414] dark:text-[#A3A3A3]">
          {children}
        </blockquote>
      ),
      table: ({ children }: { children?: React.ReactNode }) => (
        <div className="my-3 overflow-x-auto rounded-lg border border-[#E5E5E5] dark:border-[#262626]">
          <table className="w-full border-collapse text-left text-sm">{children}</table>
        </div>
      ),
      th: ({ children }: { children?: React.ReactNode }) => (
        <th className="border-b border-[#E5E5E5] bg-[#F5F5F5] px-3 py-2 font-semibold text-[#171717] dark:border-[#262626] dark:bg-[#1A1A1A] dark:text-[#F5F5F5]">
          {children}
        </th>
      ),
      td: ({ children }: { children?: React.ReactNode }) => (
        <td className="border-b border-[#E5E5E5] px-3 py-2 dark:border-[#262626]">{children}</td>
      ),
      hr: () => <hr className="my-4 border-[#E5E5E5] dark:border-[#262626]" />,
    }),
    [onCodeAction]
  );

  return (
    <div className="text-[15px] text-[#000000] dark:text-[#F5F5F5]">
      <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeHighlight]} components={components}>
        {content}
      </ReactMarkdown>
    </div>
  );
});
