import { GoogleGenAI, type Content, type GenerateContentResponse } from '@google/genai';
import { buildSystemInstruction, type ChatContext } from './systemKnowledge.ts';

export const CHAT_MODEL = 'gemini-4-hydrogen';
const MAX_HISTORY_TURNS = 24;
const MAX_MESSAGE_CHARS = 4000;

export interface IncomingChatMessage {
  role: 'user' | 'assistant';
  text: string;
}

export interface ChatRequestPayload {
  message: string;
  history?: IncomingChatMessage[];
  context?: ChatContext;
}

let cachedClient: GoogleGenAI | null = null;
let cachedApiKey: string | undefined;

export function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new GeminiApiError(
      503,
      'MISSING_API_KEY',
      'Gemini API key is not configured on the server. Please check GEMINI_API_KEY in Settings > Secrets.',
    );
  }
  if (!cachedClient || cachedApiKey !== apiKey) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
    cachedApiKey = apiKey;
  }
  return cachedClient;
}

export class GeminiApiError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'GeminiApiError';
    this.status = status;
    this.code = code;
  }
}

/** Validates and normalizes incoming multi-turn history into @google/genai Content objects. */
export function normalizeHistory(rawHistory: unknown): Content[] {
  if (!Array.isArray(rawHistory)) return [];
  const cleaned: Content[] = [];
  for (const item of rawHistory.slice(-MAX_HISTORY_TURNS)) {
    if (!item || typeof item !== 'object') continue;
    const role = (item as { role?: unknown }).role;
    const text = (item as { text?: unknown }).text;
    if ((role !== 'user' && role !== 'assistant') || typeof text !== 'string') continue;
    const trimmed = text.trim();
    if (!trimmed) continue;
    cleaned.push({
      role: role === 'assistant' ? 'model' : 'user',
      parts: [{ text: trimmed.slice(0, MAX_MESSAGE_CHARS) }],
    });
  }
  // Gemini multi-turn chats should start with a user turn when history is non-empty.
  while (cleaned.length > 0 && cleaned[0].role !== 'user') {
    cleaned.shift();
  }
  return cleaned;
}

/** Validates the incoming user prompt text. */
export function validateUserMessage(rawMessage: unknown): string {
  if (typeof rawMessage !== 'string') {
    throw new GeminiApiError(400, 'INVALID_MESSAGE', 'Please enter a message before sending.');
  }
  const trimmed = rawMessage.trim();
  if (!trimmed) {
    throw new GeminiApiError(400, 'EMPTY_MESSAGE', 'Please enter a message before sending.');
  }
  if (trimmed.length > MAX_MESSAGE_CHARS) {
    throw new GeminiApiError(400, 'MESSAGE_TOO_LONG', `Messages must be under ${MAX_MESSAGE_CHARS} characters.`);
  }
  return trimmed;
}

/** Maps upstream @google/genai errors to clear HTTP status codes and user-actionable messages. */
export function classifyGeminiError(err: unknown): GeminiApiError {
  if (err instanceof GeminiApiError) return err;
  const rawMessage = err instanceof Error ? err.message : String(err ?? 'Unknown error');
  const lower = rawMessage.toLowerCase();

  if (lower.includes('api_key_invalid') || lower.includes('permission_denied') || lower.includes('403')) {
    return new GeminiApiError(
      403,
      'API_KEY_INVALID',
      'The Gemini API key was rejected. Please verify or select a valid key in Settings > Secrets.',
    );
  }
  if (lower.includes('resource_exhausted') || lower.includes('429') || lower.includes('quota')) {
    return new GeminiApiError(
      429,
      'RESOURCE_EXHAUSTED',
      'The Gemini API quota is temporarily exhausted. Please try again shortly or select a billing-enabled key in Settings > Secrets.',
    );
  }
  if (lower.includes('not_found') || lower.includes('404')) {
    return new GeminiApiError(
      404,
      'MODEL_NOT_FOUND',
      `The configured Gemini model (${CHAT_MODEL}) was not found or is unavailable.`,
    );
  }
  if (lower.includes('503') || lower.includes('500') || lower.includes('unavailable') || lower.includes('overloaded')) {
    return new GeminiApiError(
      503,
      'UPSTREAM_UNAVAILABLE',
      'The AI service is temporarily busy. Please try sending your question again in a moment.',
    );
  }
  return new GeminiApiError(500, 'GEMINI_ERROR', rawMessage || 'Could not generate a response right now.');
}

function isRetryableStatus(status: number): boolean {
  return status === 429 || status === 500 || status === 502 || status === 503 || status === 504;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Streams a multi-turn Gemini response via ai.chats.create + chat.sendMessageStream,
 * with exponential-backoff retry on transient upstream failures before the first token is sent.
 */
export async function streamProductChat(
  payload: ChatRequestPayload,
  onChunk: (text: string) => void,
): Promise<string> {
  const message = validateUserMessage(payload.message);
  const history = normalizeHistory(payload.history);
  const systemInstruction = buildSystemInstruction(payload.context);
  const ai = getGeminiClient();

  const maxAttempts = 3;
  let lastError: GeminiApiError | null = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    let emittedAny = false;
    try {
      const chat = ai.chats.create({
        model: CHAT_MODEL,
        history,
        config: {
          systemInstruction,
        },
      });
      const stream = await chat.sendMessageStream({ message });
      let fullText = '';
      for await (const chunk of stream) {
        const piece = (chunk as GenerateContentResponse).text;
        if (piece) {
          emittedAny = true;
          fullText += piece;
          onChunk(piece);
        }
      }
      return fullText;
    } catch (err) {
      const classified = classifyGeminiError(err);
      lastError = classified;
      if (emittedAny || !isRetryableStatus(classified.status) || attempt === maxAttempts) {
        throw classified;
      }
      await sleep(300 * 2 ** (attempt - 1));
    }
  }

  throw lastError ?? new GeminiApiError(500, 'GEMINI_ERROR', 'Could not generate a response.');
}
