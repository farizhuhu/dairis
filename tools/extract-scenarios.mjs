// Re-extracts packages/scenarios/data/*.yaml from the canvas screens in docs/reference/.
// Run after re-exporting the canvas: node tools/extract-scenarios.mjs (metrics.yaml is hand-written and left alone).
import fs from 'node:fs'; import vm from 'node:vm'; import { createRequire } from 'node:module';
const ROOT = new URL('..', import.meta.url).pathname;
const require = createRequire(ROOT + 'packages/scenarios/package.json');
const YAML = require('yaml');
const P = ROOT + 'docs/reference/';
const OUT = ROOT + 'packages/scenarios/data/';
const grab = (file, names) => { const s = fs.readFileSync(P + file, 'utf8'); const js = s.match(/data-dc-script[^>]*>([\s\S]*?)<\/script>/)[1]; const code = js.split(/\nclass Component/)[0] + '\n;({' + names.join(',') + '})'; return vm.runInNewContext(code, {}); };
const { SCRIPT } = grab('Workspace.dc.html', ['SCRIPT']);
const { SURVEYS, ASK } = grab('Survey.dc.html', ['SURVEYS', 'ASK']);
const { LINES, CRIT, QUEUE } = grab('Quality.dc.html', ['LINES', 'CRIT', 'QUEUE']);
const slug = { 'C-1001': 'nadia-roaming', 'C-1002': 'mei-ling-wifi', 'C-1003': 'jason-sim-abuse' };
const kind = { c: 'customer', tok: 'customer_token', a: 'agent', ai: 'airis' };
const parseJourney = (s) => s.split('\n').map((l) => { const [date, channel, ...rest] = l.split(' · '); return { date, channel, summary: rest.join(' · ') }; });
for (const c of SCRIPT) {
  const doc = {
    id: slug[c.id], chatId: c.id,
    customer: { fullName: c.full, maskedName: c.name, initials: c.av, phoneMasked: c.phone, phoneFull: c.phoneFull, nricMasked: c.nric, nricFull: c.nricFull,
      account: Object.fromEntries(c.acct.map(([k, v]) => [k, v])) },
    needsVerify: c.needsVerify, arrivesAt: c.time, closeLabel: c.closeLabel,
    handoverSummary: c.summary,
    journey: { headline: c.journey[0], contacts: parseJourney(c.journey[1]) },
    caseCheck: { verdict: c.caseCheck[0], tone: c.caseCheck[1], explanation: c.caseCheck[2] },
    surveyOnClose: { status: c.survey[0], tone: c.survey[1], explanation: c.survey[2] },
    steps: c.steps.map((st, i) => {
      const o = { step: i };
      if (st.auto) o.trigger = 'airis_auto'; else o.trigger = i === 0 ? 'chat_assigned' : 'agent_action';
      if (st.cta) o.nextAgentAction = st.cta;
      if (st.draft) o.agentDraft = st.draft;
      if (st.add?.length) o.messages = st.add.map(([k, text, tag]) => ({ from: kind[k], text, ...(tag ? { tag } : {}) }));
      if (st.reply?.length) o.customerReplies = st.reply.map(([k, text]) => ({ from: kind[k], text }));
      if (st.set && Object.keys(st.set).length) o.airis = st.set;
      o.api = st.api;
      return o;
    }),
  };
  const header = `# Scenario ${doc.chatId}: ${doc.customer.fullName}. Fictional customer, simulated data only.\n# Extracted from the canvas mock-up (docs/reference/Workspace.dc.html). Edit here, not in code.\n`;
  fs.writeFileSync(OUT + `chat-${doc.id}.yaml`, header + YAML.stringify(doc, { lineWidth: 0 }));
}
const surveys = { askTemplate: ASK, surveys: SURVEYS.map((s) => ({ id: s.id, customer: s.name, firstName: s.first, date: s.date, topic: s.topic, caseRef: s.caseRef,
  ...(s.held ? { status: 'held', heldReason: s.held } : { status: 'sent', sent: s.sent, arrivesLate: !!s.late, reply: s.reply, replied: s.replied, score: s.score, sentiment: s.sentiment, themes: s.themes, effort: s.effort, link: s.link, action: s.action, ...(s.ev ? { evaluation: s.ev } : {}) }) })) };
fs.writeFileSync(OUT + 'surveys.yaml', '# Caira survey emails and replies. Fictional customers, simulated data only.\n' + YAML.stringify(surveys, { lineWidth: 0 }));
const quality = {
  voiceEvaluation: { id: 'EV-88067', customer: 'Kumar R.', agent: 'Hafiz', ticket: 'DEMO-103154', rubric: 'QA-Voice v2.7', model: 'airis-distilled v1.4', confidence: 0.88, score: 83,
    transcript: LINES.map(([t, who, text]) => ({ t, who, text })), criteria: CRIT.map(([name, result, why, lines]) => ({ name, result, why, evidenceLines: lines })) },
  reviewQueue: QUEUE,
};
fs.writeFileSync(OUT + 'quality.yaml', '# Post-call voice evaluation and human review queue. Simulated data only.\n' + YAML.stringify(quality, { lineWidth: 0 }));
console.log(fs.readdirSync(OUT));
