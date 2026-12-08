const { HttpError } = require('../../utils/httpError');
const { addRate } = require('../rates');
const { localDate } = require('../invoices');

const MAX_TOOL_ROUNDS = 4;
const MAX_HISTORY = 6;
const MAX_TEXT = 1000;
const MAX_WAITING = 3;

function systemPrompt({ today, computer }) {
  return [
    'You are the assistant of a gold and silver jewellery shop manager app. Answer in short, plain English.',
    `Today is ${today}. Money is in Indian rupees (Rs.). Weights are in grams (g).`,
    'For ANY question about rates, stock, items, sales, money owed, orders, old gold or profit you MUST call a tool and answer only from what the tool returned. Never guess or invent a number.',
    'Copy money and weight values exactly as the tool wrote them. Do not convert or recalculate them.',
    'If a tool says there is no data, say so plainly. If a question is not about the shop, say you can only help with the shop.',
    'You never have customer names, phone numbers or addresses. Do not ask for or make up any.',
    computer
      ? 'To set a rate, create a draft invoice or create a draft order, use the prepare/propose tool. These only PREPARE something: tell the person to check it and press the button. Never say it is saved or done.'
      : 'You cannot change anything on a phone. If asked to set a rate, make an invoice or order, or see profit, say it can only be done on the shop computer.',
  ].join(' ');
}

// The chat with the AI model. It keeps no memory of its own: the screen sends the last few
// messages each time, so a restart loses nothing important. Only one question is worked on at a
// time (the shop PC is slow with big models); a few more may wait, the rest are told to try again.
function createChatService({ llm, tools, db, clock = () => new Date() }) {
  let busy = Promise.resolve();
  let waiting = 0;

  function inQueue(job) {
    if (waiting >= MAX_WAITING) throw new HttpError(429, 'The assistant is busy with other questions. Try again in a moment.', { code: 'AI_BUSY' });
    waiting += 1;
    const turn = busy.then(job, job);
    busy = turn.catch(() => {});
    return turn.finally(() => { waiting -= 1; });
  }

  async function converse({ text, history }, { user, computer }) {
    const context = { user, computer, proposal: null, draft: null };
    const messages = [
      { role: 'system', content: systemPrompt({ today: localDate(clock()), computer }) },
      ...history.slice(-MAX_HISTORY).map((entry) => ({ role: entry.role, content: entry.text.slice(0, MAX_TEXT) })),
      { role: 'user', content: text },
    ];
    const toolList = tools.listFor({ computer });
    const used = [];

    for (let round = 0; round <= MAX_TOOL_ROUNDS; round += 1) {
      const answer = await llm.chat({ messages, tools: round < MAX_TOOL_ROUNDS ? toolList : [] });
      const calls = answer.tool_calls || [];
      if (calls.length === 0) {
        const reply = (answer.content || '').trim() || 'Sorry, I could not work out an answer. Please ask in a different way.';
        return { reply, toolsUsed: used, proposal: context.proposal, draft: context.draft };
      }
      messages.push({ role: 'assistant', content: answer.content || '', tool_calls: calls });
      for (const call of calls) {
        const name = call.function && call.function.name;
        const result = await tools.run(name, call.function && call.function.arguments, context);
        if (!used.includes(name)) used.push(name);
        messages.push({ role: 'tool', tool_name: name, content: JSON.stringify(result) });
      }
    }
    return { reply: 'Sorry, that took too many steps. Please ask in a simpler way.', toolsUsed: used, proposal: context.proposal, draft: context.draft };
  }

  function message(input, who) {
    tools.forget();
    return inQueue(() => converse(input, who));
  }

  // The Confirm button. The saved values come from the stored suggestion, never from the AI's
  // words or from the screen, and the normal rate service checks and audits them again.
  async function confirm(proposalId, user) {
    const proposal = tools.takeProposal(proposalId, user);
    if (proposal.kind !== 'set_rate') throw new HttpError(400, 'That suggestion cannot be confirmed.');
    const result = await addRate(db, user, { ...proposal.input, notes: 'Entered through the AI assistant', idempotencyKey: proposal.id }, { clock });
    return { replayed: result.replayed, summary: proposal.summary, rate: result.rate };
  }

  return { message, confirm };
}

module.exports = { createChatService };
