import "dotenv/config";
import express from "express";
import cors from "cors";
import { getProgress, GitHubError } from "./github.js";
import { currentPhase, PROGRAMS } from "./programs.js";
import { suggest, activeProvider, ruleBasedPlan, resolveAI, PROVIDERS } from "./suggest.js";
import { chat } from "./chat.js";
import { errorReason } from "./llm.js";

const app = express();
app.use(cors());
app.use(express.json());

const USERNAME_RE = /^[a-z\d](?:[a-z\d-]{0,38})$/i;
const ORG_RE = /^[a-z\d][a-z\d-]{0,38}$/i;

function parseOrgs(raw) {
  return String(raw || "")
    .split(/[,\s]+/)
    .map((s) => s.trim())
    .filter((s) => ORG_RE.test(s))
    .slice(0, 5);
}

const KEY_RE = /^[\x21-\x7e]{1,300}$/;

// Visitors can send their own keys as headers. They are used for this request only and never stored.
function userKeys(req) {
  const apiKey = req.get("x-ai-key");
  const provider = req.get("x-ai-provider");
  if (apiKey && (!KEY_RE.test(apiKey) || !PROVIDERS.includes(provider))) return null;
  return { ai: apiKey ? { provider, apiKey } : undefined };
}

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, aiProvider: activeProvider(), githubToken: Boolean(process.env.GITHUB_TOKEN) });
});

app.get("/api/programs", (_req, res) => {
  res.json(Object.fromEntries(Object.entries(PROGRAMS).map(([k, v]) => [k, v.name])));
});

// One call: GitHub progress + program phase + suggestions
app.get("/api/report/:username", async (req, res) => {
  const { username } = req.params;
  if (!USERNAME_RE.test(username)) return res.status(400).json({ error: "Invalid GitHub username" });
  const program = PROGRAMS[req.query.program] ? req.query.program : "gsoc";
  const targetOrgs = parseOrgs(req.query.orgs);
  const withAI = req.query.ai !== "0";
  const keys = userKeys(req);
  if (!keys) return res.status(400).json({ error: "Invalid API key format" });

  try {
    const progress = await getProgress(username, targetOrgs);
    const timeline = currentPhase(program);
    const suggestions = withAI
      ? await suggest(progress, timeline, keys.ai)
      : { provider: "rules", plan: ruleBasedPlan(progress, timeline) };
    res.json({ program, timeline, progress, suggestions });
  } catch (err) {
    if (err instanceof GitHubError) return res.status(err.status).json({ error: err.message });
    console.error(err);
    res.status(500).json({ error: "Something went wrong while building the report" });
  }
});

// Only user and assistant turns, bounded in size, ending with the user's question.
function cleanMessages(list) {
  if (!Array.isArray(list)) return null;
  const messages = list.slice(-11).map((m) => ({ role: m?.role, content: typeof m?.content === "string" ? m.content.trim() : "" }));
  while (messages[0]?.role === "assistant") messages.shift();
  const ok = messages.every((m, i) =>
    m.role === (i % 2 ? "assistant" : "user") && m.content && m.content.length <= (m.role === "user" ? 1000 : 4000));
  return ok && messages.length % 2 === 1 ? messages : null;
}

app.post("/api/chat", async (req, res) => {
  const { username, program: asked, orgs, messages: raw } = req.body || {};
  if (typeof username !== "string" || !USERNAME_RE.test(username)) return res.status(400).json({ error: "Invalid GitHub username" });
  const messages = cleanMessages(raw);
  if (!messages) return res.status(400).json({ error: "Send a question of up to 1000 characters" });
  const keys = userKeys(req);
  if (!keys) return res.status(400).json({ error: "Invalid API key format" });
  const ai = resolveAI(keys.ai);
  if (ai.provider === "rules") return res.status(400).json({ error: "Add an AI key under Your API keys to chat" });

  try {
    const progress = await getProgress(username, parseOrgs(orgs));
    const program = PROGRAMS[asked] ? asked : "gsoc";
    res.json(await chat(progress, currentPhase(program), messages, ai));
  } catch (err) {
    if (err instanceof GitHubError) return res.status(err.status).json({ error: err.message });
    console.error("[chat] failed", keys.ai ? "" : err.message);
    res.status(502).json({ error: errorReason(err).slice(0, 200) });
  }
});

export default app;

// Locally we start a server; on Vercel the app is used as a serverless function instead.
if (!process.env.VERCEL) {
  const port = process.env.PORT || 5050;
  app.listen(port, () => {
    console.log(`API on http://localhost:${port}  (AI provider: ${activeProvider()}, GitHub token: ${process.env.GITHUB_TOKEN ? "yes" : "no"})`);
  });
}
