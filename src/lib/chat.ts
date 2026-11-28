export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  createdAt: number;
  streaming?: boolean;
  error?: boolean;
}

export interface ChatClientContext {
  currentPage?: string;
  userRole?: string;
  storageMode?: string;
}

export interface SseEvent {
  event: string;
  data: string;
}

export interface StarterPrompt {
  label: string;
  prompt: string;
}

export const BUYER_STARTER_PROMPTS: StarterPrompt[] = [
  {
    label: '2-minute clinic pitch',
    prompt: 'Give me a concise 2-minute overview of how Systech Clinic Management works and why a clinic owner should buy it.',
  },
  {
    label: 'Patient & billing flow',
    prompt: 'Walk me through the full patient journey from registration and appointments to auto-saved notes, consultations, and printing a receipt.',
  },
  {
    label: 'Pharmacy & stock alerts',
    prompt: 'How do dispensing, inventory tracking, low-stock thresholds, and expiry alerts work together?',
  },
  {
    label: 'Demos, security & audit trail',
    prompt: 'How do time-limited client demo logins, staff permissions, CSV exports, and the compliance activity log work?',
  },
];

export const PAGE_DISPLAY_NAMES: Record<string, string> = {
  login: 'Sign-in & Demo',
  overview: 'Overview',
  patients: 'Patients',
  patient: 'Patient Profile',
  appointments: 'Appointments',
  consultations: 'Consultations',
  dispensing: 'Dispensing',
  inventory: 'Inventory',
  accounting: 'Income & Expenses',
  'admin:account': 'My Account',
  'admin:staff': 'Staff Directory',
  'admin:staff-logins': 'Staff Logins',
  'admin:demo': 'Demo Logins',
  'admin:settings': 'Clinic Settings',
  'admin:backups': 'Database Backups',
  'admin:activity': 'Activity Log',
};

/** Parses complete SSE event frames from a streaming text buffer and returns the unparsed remainder. */
export function parseSseChunk(buffer: string): { events: SseEvent[]; remainder: string } {
  const normalized = buffer.replace(/\r\n/g, '\n');
  const parts = normalized.split('\n\n');
  const remainder = parts.pop() ?? '';
  const events: SseEvent[] = [];

  for (const frame of parts) {
    if (!frame.trim()) continue;
    let event = 'message';
    const dataLines: string[] = [];
    for (const line of frame.split('\n')) {
      if (line.startsWith('event:')) {
        event = line.slice(6).trim();
      } else if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trimStart());
      }
    }
    if (dataLines.length > 0) {
      events.push({ event, data: dataLines.join('\n') });
    }
  }

  return { events, remainder };
}

/** Converts UI chat messages into clean completed turns for the backend multi-turn API. */
export function buildHistoryPayload(messages: ChatMessage[]): Array<{ role: 'user' | 'assistant'; text: string }> {
  return messages
    .filter((m) => !m.streaming && !m.error && m.text.trim().length > 0)
    .map((m) => ({ role: m.role, text: m.text.trim() }));
}

export type MarkdownBlock =
  | { type: 'paragraph'; text: string }
  | { type: 'ul'; items: string[] }
  | { type: 'ol'; items: string[] };

export type InlineSegment =
  | { type: 'text'; value: string }
  | { type: 'bold'; value: string }
  | { type: 'code'; value: string };

/** Splits plain markdown text into safe structured blocks (paragraphs, unordered lists, ordered lists). */
export function parseMarkdownBlocks(text: string): MarkdownBlock[] {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const blocks: MarkdownBlock[] = [];
  let paragraph: string[] = [];
  let ulItems: string[] = [];
  let olItems: string[] = [];

  const flushParagraph = () => {
    if (paragraph.length > 0) {
      blocks.push({ type: 'paragraph', text: paragraph.join(' ') });
      paragraph = [];
    }
  };
  const flushUl = () => {
    if (ulItems.length > 0) {
      blocks.push({ type: 'ul', items: ulItems });
      ulItems = [];
    }
  };
  const flushOl = () => {
    if (olItems.length > 0) {
      blocks.push({ type: 'ol', items: olItems });
      olItems = [];
    }
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      flushParagraph();
      flushUl();
      flushOl();
      continue;
    }

    const ulMatch = line.match(/^[-*•]\s+(.+)$/);
    if (ulMatch) {
      flushParagraph();
      flushOl();
      ulItems.push(ulMatch[1]);
      continue;
    }

    const olMatch = line.match(/^\d+[.)]\s+(.+)$/);
    if (olMatch) {
      flushParagraph();
      flushUl();
      olItems.push(olMatch[1]);
      continue;
    }

    // Strip leading markdown heading hashes gracefully so headings render cleanly as bold text.
    const headingMatch = line.match(/^#{1,4}\s+(.+)$/);
    if (headingMatch) {
      flushParagraph();
      flushUl();
      flushOl();
      blocks.push({ type: 'paragraph', text: `**${headingMatch[1]}**` });
      continue;
    }

    flushUl();
    flushOl();
    paragraph.push(line);
  }

  flushParagraph();
  flushUl();
  flushOl();
  return blocks;
}

/** Parses inline **bold** and `code` spans safely without raw HTML injection. */
export function parseInlineMarkdown(text: string): InlineSegment[] {
  const segments: InlineSegment[] = [];
  const pattern = /(\*\*[^*]+\*\*|`[^`]+`)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      segments.push({ type: 'text', value: text.slice(lastIndex, match.index) });
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      segments.push({ type: 'bold', value: token.slice(2, -2) });
    } else if (token.startsWith('`') && token.endsWith('`')) {
      segments.push({ type: 'code', value: token.slice(1, -1) });
    }
    lastIndex = pattern.lastIndex;
  }

  if (lastIndex < text.length) {
    segments.push({ type: 'text', value: text.slice(lastIndex) });
  }
  return segments;
}

/** Sends a multi-turn chat prompt to /api/chat and streams response chunks over SSE. */
export async function sendChatStream(params: {
  message: string;
  history: Array<{ role: 'user' | 'assistant'; text: string }>;
  context?: ChatClientContext;
  signal?: AbortSignal;
  onDelta: (chunk: string) => void;
}): Promise<string> {
  const response = await fetch('/api/chat', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'text/event-stream',
    },
    body: JSON.stringify({
      message: params.message,
      history: params.history,
      context: params.context,
    }),
    signal: params.signal,
  });

  if (!response.ok) {
    let errorMessage = `Request failed (${response.status}).`;
    try {
      const json = (await response.json()) as { error?: string; message?: string };
      errorMessage = json.error || json.message || errorMessage;
    } catch {
      // Ignore non-JSON error body
    }
    throw new Error(errorMessage);
  }

  const contentType = response.headers.get('content-type') ?? '';
  if (!contentType.includes('text/event-stream') || !response.body) {
    const json = (await response.json()) as { text?: string; error?: string };
    if (json.error) throw new Error(json.error);
    const text = json.text ?? '';
    if (text) params.onDelta(text);
    return text;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let fullText = '';

  const processEvents = (events: SseEvent[]) => {
    for (const evt of events) {
      let parsed: Record<string, unknown> = {};
      try {
        parsed = JSON.parse(evt.data) as Record<string, unknown>;
      } catch {
        continue;
      }

      if (evt.event === 'delta' && typeof parsed.text === 'string') {
        fullText += parsed.text;
        params.onDelta(parsed.text);
      } else if (evt.event === 'error') {
        const msg = typeof parsed.message === 'string' ? parsed.message : 'The AI assistant encountered an error.';
        throw new Error(msg);
      }
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const { events, remainder } = parseSseChunk(buffer);
    buffer = remainder;
    processEvents(events);
  }

  buffer += decoder.decode();
  if (buffer.trim()) {
    const { events } = parseSseChunk(buffer + '\n\n');
    processEvents(events);
  }

  return fullText;
}
