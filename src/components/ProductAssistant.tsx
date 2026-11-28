import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import {
  Check,
  Copy,
  MessageSquareText,
  RotateCcw,
  Send,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import { BRAND } from '../config/brand';
import {
  BUYER_STARTER_PROMPTS,
  PAGE_DISPLAY_NAMES,
  buildHistoryPayload,
  parseInlineMarkdown,
  parseMarkdownBlocks,
  sendChatStream,
  type ChatClientContext,
  type ChatMessage,
} from '../lib/chat';

const STORAGE_KEY = 'systech_product_assistant_history_v1';

function makeId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function loadSavedMessages(): ChatMessage[] {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (m): m is ChatMessage =>
          Boolean(m) &&
          typeof m === 'object' &&
          ((m as ChatMessage).role === 'user' || (m as ChatMessage).role === 'assistant') &&
          typeof (m as ChatMessage).text === 'string',
      )
      .map((m) => ({ ...m, streaming: false }));
  } catch {
    return [];
  }
}

function InlineText({ text }: { text: string }) {
  const segments = parseInlineMarkdown(text);
  return (
    <>
      {segments.map((seg, i) => {
        if (seg.type === 'bold') {
          return (
            <strong key={i} className="font-semibold text-cream">
              {seg.value}
            </strong>
          );
        }
        if (seg.type === 'code') {
          return (
            <code
              key={i}
              className="rounded border border-line bg-ink/80 px-1.5 py-0.5 font-mono text-[12px] text-gold-2"
            >
              {seg.value}
            </code>
          );
        }
        return <span key={i}>{seg.value}</span>;
      })}
    </>
  );
}

function MessageBody({ text }: { text: string }) {
  const blocks = parseMarkdownBlocks(text);
  return (
    <div className="space-y-2 text-sm leading-relaxed text-cream/90">
      {blocks.map((block, idx) => {
        if (block.type === 'ul') {
          return (
            <ul key={idx} className="space-y-1 pl-4">
              {block.items.map((item, i) => (
                <li key={i} className="list-disc marker:text-gold">
                  <InlineText text={item} />
                </li>
              ))}
            </ul>
          );
        }
        if (block.type === 'ol') {
          return (
            <ol key={idx} className="space-y-1 pl-5">
              {block.items.map((item, i) => (
                <li key={i} className="list-decimal marker:text-gold">
                  <InlineText text={item} />
                </li>
              ))}
            </ol>
          );
        }
        return (
          <p key={idx}>
            <InlineText text={block.text} />
          </p>
        );
      })}
    </div>
  );
}

export interface ProductAssistantProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  context: ChatClientContext;
}

export function ProductAssistant({ open, onOpenChange, context }: ProductAssistantProps) {
  const [messages, setMessages] = useState<ChatMessage[]>(() => loadSavedMessages());
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [lastFailedPrompt, setLastFailedPrompt] = useState<string | null>(null);

  const threadRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    try {
      const toStore = messages.filter((m) => !m.streaming && !m.error);
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(toStore));
    } catch {
      // Ignore storage quota errors
    }
  }, [messages]);

  useEffect(() => {
    if (!open) return;
    const el = threadRef.current;
    if (el) {
      el.scrollTop = messages.length === 0 ? 0 : el.scrollHeight;
    }
  }, [messages, open]);

  useEffect(() => {
    if (open) {
      const id = window.setTimeout(() => inputRef.current?.focus(), 60);
      return () => window.clearTimeout(id);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onOpenChange(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onOpenChange]);

  const stopGeneration = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setBusy(false);
    setMessages((prev) =>
      prev.map((m) => (m.streaming ? { ...m, streaming: false, text: m.text || 'Response stopped.' } : m)),
    );
  };

  const resetChat = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setBusy(false);
    setLastFailedPrompt(null);
    setMessages([]);
    try {
      sessionStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore
    }
    inputRef.current?.focus();
  };

  const sendMessage = async (rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed || busy) return;

    const history = buildHistoryPayload(messages);
    const userMsg: ChatMessage = {
      id: makeId(),
      role: 'user',
      text: trimmed,
      createdAt: Date.now(),
    };
    const assistantId = makeId();
    const assistantPlaceholder: ChatMessage = {
      id: assistantId,
      role: 'assistant',
      text: '',
      createdAt: Date.now(),
      streaming: true,
    };

    setLastFailedPrompt(null);
    setDraft('');
    setBusy(true);
    setMessages((prev) => [...prev.filter((m) => !m.error), userMsg, assistantPlaceholder]);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const finalReply = await sendChatStream({
        message: trimmed,
        history,
        context,
        signal: controller.signal,
        onDelta: (chunk) => {
          setMessages((prev) =>
            prev.map((m) => (m.id === assistantId ? { ...m, text: m.text + chunk } : m)),
          );
        },
      });

      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantId
            ? {
                ...m,
                streaming: false,
                text: finalReply || m.text || 'No response received. Please try asking again.',
              }
            : m,
        ),
      );
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') return;
      const errMsg = err instanceof Error ? err.message : 'Unable to reach the AI product specialist.';
      setLastFailedPrompt(trimmed);
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantId
            ? { ...m, streaming: false, error: true, text: errMsg }
            : m,
        ),
      );
    } finally {
      abortRef.current = null;
      setBusy(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void sendMessage(draft);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void sendMessage(draft);
    }
  };

  const copyReply = async (msg: ChatMessage) => {
    try {
      await navigator.clipboard.writeText(msg.text);
      setCopiedId(msg.id);
      window.setTimeout(() => setCopiedId((cur) => (cur === msg.id ? null : cur)), 1500);
    } catch {
      // Clipboard unavailable in restricted context
    }
  };

  const pageLabel = context.currentPage
    ? PAGE_DISPLAY_NAMES[context.currentPage] ?? context.currentPage
    : 'Clinic System';

  return (
    <div className="print:hidden">
      {!open && (
        <button
          type="button"
          onClick={() => onOpenChange(true)}
          aria-label="Open Systech Product Specialist chat"
          className="fixed bottom-5 right-5 z-40 inline-flex items-center gap-2.5 rounded-full border border-gold/60 bg-forest px-4 py-3 text-sm font-medium text-cream shadow-2xl shadow-black/60 transition hover:border-gold hover:bg-forest-2 hover:text-gold"
        >
          <span className="grid h-7 w-7 place-items-center rounded-full bg-linear-to-b from-gold-2 to-gold text-ink">
            <MessageSquareText size={15} />
          </span>
          <span>Ask Product Guide</span>
        </button>
      )}

      {open && (
        <section
          role="dialog"
          aria-label="Systech Product Specialist Chat"
          className="fixed bottom-5 right-5 z-50 flex h-[620px] max-h-[calc(100vh-3rem)] w-[430px] max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-2xl border border-gold/45 bg-forest shadow-2xl shadow-black/80"
        >
          {/* Header */}
          <header className="flex items-center justify-between gap-3 border-b border-line bg-ink/85 px-4 py-3">
            <div className="flex min-w-0 items-center gap-3">
              <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-linear-to-b from-gold-2 to-gold text-ink">
                <Sparkles size={18} />
              </div>
              <div className="min-w-0">
                <h2 className="truncate text-sm font-semibold text-cream">
                  {BRAND.company} Product Specialist
                </h2>
                <p className="truncate text-[11px] text-muted">
                  Sales &amp; workflow guide · Viewing {pageLabel}
                </p>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-1">
              {messages.length > 0 && (
                <button
                  type="button"
                  onClick={resetChat}
                  title="New conversation"
                  aria-label="New conversation"
                  className="rounded-lg p-1.5 text-muted transition hover:bg-gold/10 hover:text-gold"
                >
                  <RotateCcw size={15} />
                </button>
              )}
              <button
                type="button"
                onClick={() => onOpenChange(false)}
                title="Close chat"
                aria-label="Close product specialist chat"
                className="rounded-lg p-1.5 text-muted transition hover:bg-gold/10 hover:text-gold"
              >
                <X size={16} />
              </button>
            </div>
          </header>

          {/* Scrollable message thread */}
          <div
            ref={threadRef}
            className="flex-1 space-y-4 overflow-y-auto bg-linear-to-b from-ink/40 to-forest px-4 py-4"
          >
            {messages.length === 0 ? (
              <div className="space-y-3">
                <div className="rounded-xl border border-gold/25 bg-ink/50 p-3.5">
                  <p className="text-[11px] font-medium uppercase tracking-wider text-gold">
                    Complete System Walkthrough
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-cream/90">
                    Ask me anything about how <strong className="text-cream">{BRAND.company} {BRAND.product}</strong>{' '}
                    works—from reception, consultations, pharmacy stock alerts, and accounting to demo logins, CSV exports,
                    and client onboarding.
                  </p>
                </div>

                <div className="space-y-1.5">
                  <p className="text-[11px] font-medium uppercase tracking-wider text-muted">
                    Popular buyer questions
                  </p>
                  <div className="grid gap-1.5">
                    {BUYER_STARTER_PROMPTS.map((item) => (
                      <button
                        key={item.label}
                        type="button"
                        onClick={() => void sendMessage(item.prompt)}
                        className="group rounded-xl border border-line bg-ink/45 px-3 py-2 text-left transition hover:border-gold/60 hover:bg-gold/10"
                      >
                        <span className="block text-xs font-semibold text-gold group-hover:text-gold-2">
                          {item.label}
                        </span>
                        <span className="mt-0.5 block text-[11px] leading-snug text-muted group-hover:text-cream/85">
                          {item.prompt}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              messages.map((msg) => {
                const isUser = msg.role === 'user';
                return (
                  <div key={msg.id} className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}>
                    <div
                      className={`max-w-[90%] rounded-2xl px-3.5 py-2.5 ${
                        isUser
                          ? 'rounded-br-sm border border-gold/40 bg-gold/15 text-cream'
                          : msg.error
                            ? 'rounded-bl-sm border border-danger/50 bg-danger/10 text-danger'
                            : 'rounded-bl-sm border border-line bg-ink/75 text-cream'
                      }`}
                    >
                      {isUser ? (
                        <p className="whitespace-pre-wrap text-sm leading-relaxed">{msg.text}</p>
                      ) : msg.error ? (
                        <div className="space-y-2 text-sm">
                          <p>{msg.text}</p>
                          {lastFailedPrompt && (
                            <button
                              type="button"
                              onClick={() => void sendMessage(lastFailedPrompt)}
                              className="inline-flex items-center gap-1 rounded-md border border-danger/50 px-2.5 py-1 text-xs font-medium text-cream hover:border-gold hover:text-gold"
                            >
                              <RotateCcw size={12} /> Try again
                            </button>
                          )}
                        </div>
                      ) : msg.text ? (
                        <MessageBody text={msg.text} />
                      ) : (
                        <div className="flex items-center gap-2 py-1 text-xs text-muted">
                          <span className="h-2 w-2 animate-pulse rounded-full bg-gold" />
                          <span>Thinking…</span>
                        </div>
                      )}

                      {!isUser && msg.streaming && msg.text && (
                        <span className="mt-1 inline-block h-3.5 w-1.5 animate-pulse bg-gold align-middle" />
                      )}
                    </div>

                    {!isUser && !msg.streaming && !msg.error && msg.text && (
                      <button
                        type="button"
                        onClick={() => void copyReply(msg)}
                        className="mt-1 inline-flex items-center gap-1 px-1 text-[11px] text-muted transition hover:text-gold"
                      >
                        {copiedId === msg.id ? <Check size={12} /> : <Copy size={12} />}
                        {copiedId === msg.id ? 'Copied' : 'Copy answer'}
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>

          {/* Input composer */}
          <form onSubmit={handleSubmit} className="border-t border-line bg-ink/85 p-3">
            <div className="flex items-end gap-2">
              <textarea
                ref={inputRef}
                rows={2}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={handleKeyDown}
                disabled={busy}
                aria-label="Ask about Systech Clinic Management"
                placeholder="Ask about any feature, workflow, role, or pricing pitch…"
                className="max-h-28 flex-1 resize-none rounded-xl border border-line bg-forest px-3 py-2 text-sm text-cream placeholder:text-muted/70 focus:border-gold focus:outline-none disabled:opacity-60"
              />
              {busy ? (
                <button
                  type="button"
                  onClick={stopGeneration}
                  title="Stop generating"
                  aria-label="Stop generating"
                  className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-danger/60 bg-danger/15 text-danger transition hover:bg-danger/25"
                >
                  <Square size={15} />
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={!draft.trim()}
                  title="Send message"
                  aria-label="Send message"
                  className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-linear-to-b from-gold-2 to-gold text-ink transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Send size={16} />
                </button>
              )}
            </div>
            <p className="mt-1.5 text-[11px] text-muted">
              Press <span className="font-mono text-cream/80">Enter</span> to send ·{' '}
              <span className="font-mono text-cream/80">Shift+Enter</span> for new line
            </p>
          </form>
        </section>
      )}
    </div>
  );
}
