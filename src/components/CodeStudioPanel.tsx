import React, { useEffect, useState } from 'react';
import {
  Bug,
  Check,
  Code2,
  Copy,
  Download,
  HelpCircle,
  Loader2,
  ShieldCheck,
  X,
  Zap,
} from 'lucide-react';
import { MarkdownRenderer } from './MarkdownRenderer';
import { apiFetchWithAuthRetry, parseApiError } from '../lib/apiClient';
import type { LanguagePreference, PersonalityMode } from '../shared/config';

interface CodeStudioPanelProps {
  open: boolean;
  onClose: () => void;
  initialCode?: string;
  initialLanguage?: string;
  initialAction?: 'explain' | 'debug' | 'optimize' | 'review' | null;
  personality: PersonalityMode;
  userLanguage: LanguagePreference;
  getIdToken: (forceRefresh?: boolean) => Promise<string | null>;
}

const CODE_LANGUAGES = [
  { id: 'typescript', label: 'TypeScript', ext: 'ts' },
  { id: 'tsx', label: 'React (TSX)', ext: 'tsx' },
  { id: 'javascript', label: 'JavaScript', ext: 'js' },
  { id: 'python', label: 'Python', ext: 'py' },
  { id: 'html', label: 'HTML', ext: 'html' },
  { id: 'css', label: 'CSS', ext: 'css' },
  { id: 'nodejs', label: 'Node.js', ext: 'js' },
];

export const CodeStudioPanel: React.FC<CodeStudioPanelProps> = ({
  open,
  onClose,
  initialCode = '',
  initialLanguage = 'typescript',
  initialAction = null,
  personality,
  userLanguage,
  getIdToken,
}) => {
  const [code, setCode] = useState(initialCode);
  const [language, setLanguage] = useState(initialLanguage);
  const [output, setOutput] = useState('');
  const [responseMs, setResponseMs] = useState<number | null>(null);
  const [loadingAction, setLoadingAction] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const runActionRef = React.useRef<
    ((action: 'explain' | 'debug' | 'optimize' | 'review', targetCode?: string, targetLang?: string) => Promise<void>) | null
  >(null);

  useEffect(() => {
    if (open) {
      if (initialCode) setCode(initialCode);
      if (initialLanguage) setLanguage(initialLanguage);
      setError(null);
      if (initialAction && initialCode.trim()) {
        runActionRef.current?.(initialAction, initialCode, initialLanguage || 'typescript');
      }
    }
  }, [open, initialCode, initialLanguage, initialAction]);

  if (!open) return null;

  const runAction = async (
    action: 'explain' | 'debug' | 'optimize' | 'review',
    targetCode?: string,
    targetLang?: string
  ) => {
    const activeCode = (targetCode ?? code).trim();
    const activeLang = targetLang ?? language;
    if (!activeCode || loadingAction) return;
    setLoadingAction(action);
    setError(null);
    setOutput('');
    setResponseMs(null);

    try {
      const res = await apiFetchWithAuthRetry({
        path: '/api/code/action',
        getIdToken,
        init: {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action,
            language: activeLang,
            code: activeCode,
            personality,
            userLanguage,
          }),
        },
      });
      if (!res.ok) {
        const parsedErr = await parseApiError(res);
        setError(parsedErr.message);
      } else {
        const data = (await res.json().catch(() => ({}))) as { result?: string; totalMs?: number };
        setOutput(data.result || '');
        if (typeof data.totalMs === 'number') {
          setResponseMs(data.totalMs);
        }
      }
    } catch {
      setError('Network error while analyzing code. Please check your connection and retry.');
    } finally {
      setLoadingAction(null);
    }
  };
  runActionRef.current = runAction;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore
    }
  };

  const handleDownload = () => {
    const ext = CODE_LANGUAGES.find((l) => l.id === language)?.ext || 'txt';
    const blob = new Blob([code], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `fun-ai-code.${ext}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-3 sm:p-5">
      <div className="fixed inset-0" onClick={onClose} aria-hidden="true" />
      <div className="relative z-10 flex h-[88vh] w-full max-w-6xl flex-col overflow-hidden rounded-lg border border-[#E5E5E5] bg-[#FFFFFF] dark:border-[#262626] dark:bg-[#141414]">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E5E5E5] px-5 py-3 dark:border-[#262626]">
          <div className="flex items-center gap-2.5">
            <Code2 className="h-4 w-4 text-[#171717] dark:text-[#F5F5F5]" />
            <div>
              <h2 className="text-sm font-semibold text-[#171717] dark:text-[#F5F5F5]">
                Coding Assistant
              </h2>
              <p className="text-xs text-[#737373]">
                Explain, debug, optimize, and review code (never auto-executed)
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <select
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              className="rounded-md border border-[#E5E5E5] bg-[#FFFFFF] px-2.5 py-1.5 text-xs font-medium text-[#171717] focus:border-[#171717] focus:outline-none dark:border-[#262626] dark:bg-[#0A0A0A] dark:text-[#F5F5F5]"
            >
              {CODE_LANGUAGES.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={handleCopy}
              disabled={!code}
              className="inline-flex items-center gap-1 rounded-md border border-[#E5E5E5] px-2.5 py-1.5 text-xs font-medium text-[#171717] hover:bg-[#F5F5F5] disabled:opacity-40 dark:border-[#262626] dark:text-[#F5F5F5] dark:hover:bg-[#262626] whitespace-nowrap"
            >
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              Copy
            </button>
            <button
              type="button"
              onClick={handleDownload}
              disabled={!code}
              className="inline-flex items-center gap-1 rounded-md border border-[#E5E5E5] px-2.5 py-1.5 text-xs font-medium text-[#171717] hover:bg-[#F5F5F5] disabled:opacity-40 dark:border-[#262626] dark:text-[#F5F5F5] dark:hover:bg-[#262626] whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              Save
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Coding Assistant"
              className="rounded-md p-1.5 text-[#737373] hover:bg-[#F5F5F5] hover:text-[#171717] dark:hover:bg-[#262626] dark:hover:text-[#F5F5F5]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Split Editor & Analysis */}
        <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-2">
          {/* Code Input */}
          <div className="flex min-h-0 flex-col border-b border-[#E5E5E5] lg:border-r lg:border-b-0 dark:border-[#262626]">
            <textarea
              value={code}
              onChange={(e) => setCode(e.target.value)}
              spellCheck={false}
              placeholder="Paste HTML, CSS, JavaScript, TypeScript, React, Python, or Node.js code..."
              className="min-h-[200px] flex-1 resize-none bg-[#FFFFFF] p-4 font-mono text-[13px] leading-relaxed text-[#000000] placeholder:text-[#737373] focus:outline-none dark:bg-[#0A0A0A] dark:text-[#F5F5F5] dark:placeholder:text-[#737373]"
            />
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E5E5E5] bg-[#FFFFFF] px-4 py-3 dark:border-[#262626] dark:bg-[#141414]">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={!code.trim() || Boolean(loadingAction)}
                  onClick={() => runAction('explain')}
                  className="inline-flex items-center gap-1.5 rounded-md bg-[#171717] px-3 py-1.5 text-xs font-medium text-[#FFFFFF] hover:bg-[#262626] disabled:opacity-40 dark:bg-[#F5F5F5] dark:text-[#171717] dark:hover:bg-[#E5E5E5] whitespace-nowrap"
                >
                  {loadingAction === 'explain' ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <HelpCircle className="h-3.5 w-3.5" />
                  )}
                  Explain
                </button>
                <button
                  type="button"
                  disabled={!code.trim() || Boolean(loadingAction)}
                  onClick={() => runAction('debug')}
                  className="inline-flex items-center gap-1.5 rounded-md border border-[#E5E5E5] bg-[#FFFFFF] px-3 py-1.5 text-xs font-medium text-[#171717] hover:bg-[#F5F5F5] disabled:opacity-40 dark:border-[#262626] dark:bg-[#0A0A0A] dark:text-[#F5F5F5] dark:hover:bg-[#262626] whitespace-nowrap"
                >
                  {loadingAction === 'debug' ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Bug className="h-3.5 w-3.5" />
                  )}
                  Find Bugs
                </button>
                <button
                  type="button"
                  disabled={!code.trim() || Boolean(loadingAction)}
                  onClick={() => runAction('optimize')}
                  className="inline-flex items-center gap-1.5 rounded-md border border-[#E5E5E5] bg-[#FFFFFF] px-3 py-1.5 text-xs font-medium text-[#171717] hover:bg-[#F5F5F5] disabled:opacity-40 dark:border-[#262626] dark:bg-[#0A0A0A] dark:text-[#F5F5F5] dark:hover:bg-[#262626] whitespace-nowrap"
                >
                  {loadingAction === 'optimize' ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Zap className="h-3.5 w-3.5" />
                  )}
                  Optimize
                </button>
                <button
                  type="button"
                  disabled={!code.trim() || Boolean(loadingAction)}
                  onClick={() => runAction('review')}
                  className="inline-flex items-center gap-1.5 rounded-md border border-[#E5E5E5] bg-[#FFFFFF] px-3 py-1.5 text-xs font-medium text-[#171717] hover:bg-[#F5F5F5] disabled:opacity-40 dark:border-[#262626] dark:bg-[#0A0A0A] dark:text-[#F5F5F5] dark:hover:bg-[#262626] whitespace-nowrap"
                >
                  {loadingAction === 'review' ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <ShieldCheck className="h-3.5 w-3.5" />
                  )}
                  Review
                </button>
              </div>
              {responseMs !== null && (
                <span className="font-mono text-[11px] tabular-nums text-[#737373]">
                  {(responseMs / 1000).toFixed(1)}s
                </span>
              )}
            </div>
          </div>

          {/* Output Pane */}
          <div className="min-h-0 flex-1 overflow-y-auto p-5">
            {error ? (
              <div className="rounded-md border border-[#E5E5E5] bg-[#F5F5F5] p-4 text-xs text-[#171717] dark:border-[#262626] dark:bg-[#1F1F1F] dark:text-[#F5F5F5]">
                {error}
              </div>
            ) : loadingAction ? (
              <div className="flex h-full flex-col items-center justify-center gap-2 text-xs text-[#737373]">
                <Loader2 className="h-4 w-4 animate-spin text-[#171717] dark:text-[#F5F5F5]" />
                Running {loadingAction}...
              </div>
            ) : output ? (
              <MarkdownRenderer content={output} />
            ) : (
              <div className="flex h-full flex-col items-center justify-center text-center text-xs text-[#737373]">
                <Code2 className="mb-3 h-7 w-7 opacity-40" />
                <p>Paste code on the left and select Explain, Find Bugs, Optimize, or Review.</p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
