import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  CHAT_MODEL,
  classifyGeminiError,
  getGeminiClient,
  streamProductChat,
  validateUserMessage,
  type ChatRequestPayload,
} from '../server/gemini.ts';

interface VercelRequest extends IncomingMessage {
  body?: unknown;
}

interface VercelResponse extends ServerResponse {
  flushHeaders?: () => void;
}

async function readJsonBody(req: VercelRequest): Promise<ChatRequestPayload> {
  if (req.body && typeof req.body === 'object') {
    return req.body as ChatRequestPayload;
  }
  if (typeof req.body === 'string' && req.body.trim()) {
    return JSON.parse(req.body) as ChatRequestPayload;
  }
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return { message: '' };
  return JSON.parse(raw) as ChatRequestPayload;
}

function sendJson(res: VercelResponse, status: number, body: unknown) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(body));
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed' });
    return;
  }

  let body: ChatRequestPayload;
  try {
    body = await readJsonBody(req);
  } catch {
    sendJson(res, 400, { error: 'Invalid JSON request body.', code: 'INVALID_JSON' });
    return;
  }

  const acceptHeader = typeof req.headers.accept === 'string' ? req.headers.accept : '';
  const wantsStream = acceptHeader ? acceptHeader.includes('text/event-stream') : true;

  try {
    validateUserMessage(body.message);
    getGeminiClient();
  } catch (err) {
    const classified = classifyGeminiError(err);
    sendJson(res, classified.status, { error: classified.message, code: classified.code });
    return;
  }

  if (!wantsStream) {
    try {
      let reply = '';
      await streamProductChat(body, (chunk) => {
        reply += chunk;
      });
      sendJson(res, 200, { text: reply, model: CHAT_MODEL });
    } catch (err) {
      const classified = classifyGeminiError(err);
      sendJson(res, classified.status, { error: classified.message, code: classified.code });
    }
    return;
  }

  res.statusCode = 200;
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  let closed = false;
  res.on('close', () => {
    if (!res.writableEnded) {
      closed = true;
    }
  });

  const writeEvent = (event: string, data: unknown) => {
    if (closed || res.writableEnded) return;
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  try {
    await streamProductChat(body, (chunk) => {
      writeEvent('delta', { text: chunk });
    });
    writeEvent('done', { ok: true });
  } catch (err) {
    const classified = classifyGeminiError(err);
    writeEvent('error', {
      status: classified.status,
      code: classified.code,
      message: classified.message,
    });
  } finally {
    if (!res.writableEnded) {
      res.end();
    }
  }
}
