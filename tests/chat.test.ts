import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSystemInstruction } from '../server/systemKnowledge.ts';
import { CHAT_MODEL, classifyGeminiError, normalizeHistory, validateUserMessage } from '../server/gemini.ts';
import {
  BUYER_STARTER_PROMPTS,
  buildHistoryPayload,
  parseInlineMarkdown,
  parseMarkdownBlocks,
  parseSseChunk,
} from '../src/lib/chat.ts';

test('buildSystemInstruction documents all clinic modules, workflows, and dynamic session context', () => {
  const prompt = buildSystemInstruction({
    currentPage: 'inventory',
    userRole: 'owner',
    storageMode: 'local',
  });

  const lower = prompt.toLowerCase();
  for (const term of [
    'Systech Clinic Management System',
    'Overview Dashboard',
    'Auto-Saving Patient Form',
    'Print Receipt',
    'Appointments',
    'Consultations',
    'Dispensing',
    'Expiring soon',
    'Income & Expenses',
    'Demo Logins',
    'Activity Log',
    'Export to CSV',
    'Ctrl+N',
    'Supabase Cloud Mode',
  ]) {
    assert.ok(lower.includes(term.toLowerCase()), `Expected system instruction to mention "${term}"`);
  }

  // Dynamic session context appended cleanly
  assert.ok(prompt.includes('Screen currently open: Inventory & Stock Alerts'));
  assert.ok(prompt.includes('Signed-in role: owner'));
  assert.ok(prompt.includes('Storage mode: local'));
});

test('server Gemini config uses gemini-4-hydrogen and normalizes multi-turn history safely', () => {
  assert.equal(CHAT_MODEL, 'gemini-4-hydrogen');

  const normalized = normalizeHistory([
    { role: 'assistant', text: 'Leading assistant turn should be stripped' },
    { role: 'user', text: '  How does billing work?  ' },
    { role: 'assistant', text: 'Billing tracks appointments and dispensing.' },
    { role: 'user', text: '   ' },
    { role: 'invalid', text: 'ignored' },
  ]);

  assert.equal(normalized.length, 2);
  assert.equal(normalized[0].role, 'user');
  assert.deepEqual(normalized[0].parts, [{ text: 'How does billing work?' }]);
  assert.equal(normalized[1].role, 'model');
  assert.deepEqual(normalized[1].parts, [{ text: 'Billing tracks appointments and dispensing.' }]);
});

test('validateUserMessage rejects empty or oversized input and trims valid prompts', () => {
  assert.equal(validateUserMessage('  Tell me about demo logins  '), 'Tell me about demo logins');
  assert.throws(() => validateUserMessage('   '), /enter a message/i);
  assert.throws(() => validateUserMessage('a'.repeat(4001)), /4000 characters/i);
});

test('classifyGeminiError maps API key, quota, model, and transient errors cleanly', () => {
  assert.equal(classifyGeminiError(new Error('API_KEY_INVALID 403')).status, 403);
  assert.equal(classifyGeminiError(new Error('RESOURCE_EXHAUSTED 429')).status, 429);
  assert.equal(classifyGeminiError(new Error('NOT_FOUND 404')).status, 404);
  assert.equal(classifyGeminiError(new Error('503 service unavailable')).status, 503);
});

test('parseSseChunk handles fragmented frames and preserves remainder', () => {
  const chunk1 = 'event: delta\ndata: {"text":"Hello "}\n\nevent: delta\ndata: {"text":"world';
  const r1 = parseSseChunk(chunk1);
  assert.equal(r1.events.length, 1);
  assert.equal(r1.events[0].event, 'delta');
  assert.equal(r1.events[0].data, '{"text":"Hello "}');
  assert.equal(r1.remainder, 'event: delta\ndata: {"text":"world');

  const r2 = parseSseChunk(r1.remainder + '"}\n\nevent: done\ndata: {"ok":true}\n\n');
  assert.equal(r2.events.length, 2);
  assert.equal(r2.events[0].data, '{"text":"world"}');
  assert.equal(r2.events[1].event, 'done');
  assert.equal(r2.remainder, '');
});

test('buildHistoryPayload strips streaming and errored turns and starter prompts are populated', () => {
  assert.ok(BUYER_STARTER_PROMPTS.length >= 4);
  const history = buildHistoryPayload([
    { id: '1', role: 'user', text: 'Hi', createdAt: 1 },
    { id: '2', role: 'assistant', text: 'Hello!', createdAt: 2 },
    { id: '3', role: 'assistant', text: 'Error!', createdAt: 3, error: true },
    { id: '4', role: 'assistant', text: 'Partial...', createdAt: 4, streaming: true },
  ]);
  assert.deepEqual(history, [
    { role: 'user', text: 'Hi' },
    { role: 'assistant', text: 'Hello!' },
  ]);
});

test('parseMarkdownBlocks and parseInlineMarkdown render structured responses safely', () => {
  const blocks = parseMarkdownBlocks(
    '### Key Highlights\n\n- **Patients**: full history with `Ctrl+N`\n- **Pharmacy**: stock alerts\n\n1. Open Admin\n2. Create demo login',
  );
  assert.equal(blocks.length, 3);
  assert.deepEqual(blocks[0], { type: 'paragraph', text: '**Key Highlights**' });
  assert.equal(blocks[1].type, 'ul');
  assert.equal(blocks[2].type, 'ol');

  const inline = parseInlineMarkdown('Press `Ctrl+N` for **new patients**.');
  assert.deepEqual(inline, [
    { type: 'text', value: 'Press ' },
    { type: 'code', value: 'Ctrl+N' },
    { type: 'text', value: ' for ' },
    { type: 'bold', value: 'new patients' },
    { type: 'text', value: '.' },
  ]);
});
