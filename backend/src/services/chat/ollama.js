const { HttpError } = require('../../utils/httpError');

// How long Ollama keeps the model in memory after a question. Loading it takes about 30 seconds.
const KEEP_LOADED = '30m';

// Talks to Ollama, the program that runs the AI model on this PC. It only ever connects to the
// address in OLLAMA_URL (normally http://127.0.0.1:11434, this same PC), so nothing about the
// shop leaves the computer. "chat" sends the conversation and the list of tools the model may
// use, and returns the model's next message (plain text, or a request to use a tool).
function createOllamaClient({ url = 'http://127.0.0.1:11434', model = 'qwen2.5:3b', timeoutMs = 120000, fetchFn = fetch } = {}) {
  const base = url.replace(/\/+$/, '');

  async function call(path, body, limitMs) {
    let response;
    try {
      response = await fetchFn(`${base}${path}`, {
        method: body ? 'POST' : 'GET',
        headers: body ? { 'Content-Type': 'application/json' } : undefined,
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(limitMs),
      });
    } catch (error) {
      if (error.name === 'TimeoutError') {
        throw new HttpError(504, 'The AI assistant took too long to answer. Try a shorter question.', { code: 'AI_TIMEOUT' });
      }
      throw new HttpError(503, 'The AI assistant is not running on the shop computer. Start Ollama and try again.', { code: 'AI_UNAVAILABLE' });
    }
    if (!response.ok) {
      const text = await response.text().catch(() => '');
      if (response.status === 404 && /not found/i.test(text)) {
        throw new HttpError(503, `The AI model "${model}" is not installed. Run: ollama pull ${model}`, { code: 'AI_MODEL_MISSING' });
      }
      console.error('Ollama answered with an error:', response.status, text.slice(0, 200));
      throw new HttpError(502, 'The AI assistant could not answer right now.', { code: 'AI_FAILED' });
    }
    return response.json();
  }

  async function chat({ messages, tools }) {
    const answer = await call('/api/chat', { model, messages, tools, stream: false, keep_alive: KEEP_LOADED, options: { temperature: 0.1 } }, timeoutMs);
    if (!answer || !answer.message) throw new HttpError(502, 'The AI assistant could not answer right now.', { code: 'AI_FAILED' });
    return answer.message;
  }

  // Loads the model into memory now (without asking anything), so the first question is not slow.
  async function warmUp() {
    try {
      await call('/api/generate', { model, keep_alive: KEEP_LOADED }, timeoutMs);
      return true;
    } catch {
      return false;
    }
  }

  // True when Ollama is running and the model is installed.
  async function status() {
    try {
      const answer = await call('/api/tags', null, 3000);
      const names = (answer.models || []).map((entry) => entry.name);
      const ready = names.some((name) => name === model || name === `${model}:latest`);
      return { running: true, modelReady: ready, model };
    } catch {
      return { running: false, modelReady: false, model };
    }
  }

  return { chat, status, warmUp, model };
}

module.exports = { createOllamaClient };
