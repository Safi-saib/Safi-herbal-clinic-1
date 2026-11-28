import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CHAT_MODEL,
  classifyGeminiError,
  getGeminiClient,
  streamProductChat,
  validateUserMessage,
  type ChatRequestPayload,
} from './server/gemini.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      model: CHAT_MODEL,
      configured: Boolean(process.env.GEMINI_API_KEY?.trim()),
    });
  });

  app.post('/api/chat', async (req, res) => {
    const body = (req.body ?? {}) as ChatRequestPayload;
    const wantsStream = req.headers.accept?.includes('text/event-stream') ?? true;

    // Validate request payload and API key configuration before switching to SSE headers.
    try {
      validateUserMessage(body.message);
      getGeminiClient();
    } catch (err) {
      const classified = classifyGeminiError(err);
      res.status(classified.status).json({ error: classified.message, code: classified.code });
      return;
    }

    if (!wantsStream) {
      try {
        let reply = '';
        await streamProductChat(body, (chunk) => {
          reply += chunk;
        });
        res.json({ text: reply, model: CHAT_MODEL });
      } catch (err) {
        const classified = classifyGeminiError(err);
        res.status(classified.status).json({ error: classified.message, code: classified.code });
      }
      return;
    }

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
  });

  if (isProduction) {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.use((req, res, next) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        next();
        return;
      }
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ error: 'Not found' });
        return;
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Systech server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
