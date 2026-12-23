import { useEffect, useState } from "react";
import { parseGitHubName } from "./parseGitHub.js";
import { Bars3D, Orbit3D } from "./three/index.jsx";
import Chat, { Linked } from "./Chat.jsx";

const PROGRAMS = {
  gsoc: "Google Summer of Code",
  lfx: "LFX Mentorship",
  outreachy: "Outreachy",
  general: "General open source",
};

const CHECKLIST = {
  gsoc: [
    "Pick 1-2 target organisations",
    "Join the org's chat / mailing list and introduce yourself",
    "Build the project locally and run the tests",
    "First PR merged in target org",
    "3+ PRs merged in target org",
    "Discuss a project idea with a mentor",
    "Proposal draft shared for feedback",
    "Final proposal submitted",
  ],
  lfx: [
    "Shortlist CNCF / LF projects you like",
    "Join the project's Slack channel",
    "First PR merged in the project",
    "Attend a community meeting",
    "Complete the mentorship pre-task / test",
    "Cover letter + resume ready on LFX profile",
    "Application submitted",
  ],
  outreachy: [
    "Initial application submitted",
    "Choose a project from the list",
    "First contribution recorded",
    "3+ contributions recorded",
    "Final application with timeline submitted",
  ],
  general: [
    "First external PR merged",
    "5 external PRs merged",
    "Reviewed someone else's PR",
    "Opened a well-documented issue",
    "Owned a feature end-to-end",
    "Became a regular in one community",
  ],
};

const KEYS_STORE = "oss-tracker-keys";

const AI_PROVIDERS = {
  gemini: { name: "Google Gemini", placeholder: "AIza...", url: "https://aistudio.google.com/apikey" },
  openai: { name: "OpenAI", placeholder: "sk-...", url: "https://platform.openai.com/api-keys" },
  anthropic: { name: "Anthropic", placeholder: "sk-ant-...", url: "https://console.anthropic.com/settings/keys" },
};

// The key saved for the selected provider.
const aiKeyOf = (keys) => (keys.aiKeys[keys.provider] || "").trim();

const fmtDate = (d) => (d ? new Date(d).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "-");

export default function App() {
  const saved = JSON.parse(localStorage.getItem("oss-tracker-form") || "{}");
  const [form, setForm] = useState({ username: saved.username || "", program: saved.program || "gsoc", orgs: saved.orgs || "" });
  const [data, setData] = useState(null);
  const [ai, setAi] = useState(null);
  const [loading, setLoading] = useState(false);
  const [aiLoading, setAiLoading] = useState(false);
  const [error, setError] = useState("");
  const [health, setHealth] = useState(null);
  const [keys, setKeys] = useState(() => ({ provider: "gemini", aiKeys: {}, ...JSON.parse(localStorage.getItem(KEYS_STORE) || "{}") }));

  const updateKeys = (next) => {
    setKeys(next);
    localStorage.setItem(KEYS_STORE, JSON.stringify(next));
  };

  useEffect(() => {
    fetch("/api/health").then((r) => r.json()).then(setHealth).catch(() => setHealth({ ok: false }));
    if (saved.username) load(saved);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The request the report on screen was built from; the chat uses the same one.
  const [asked, setAsked] = useState(null);

  async function load(f = form) {
    if (!f.username.trim()) return;
    const username = parseGitHubName(f.username);
    const orgEntries = f.orgs.split(/[,\s]+/).filter(Boolean);
    const orgs = orgEntries.map(parseGitHubName);
    const badOrg = orgEntries.find((_, i) => !orgs[i]);
    if (!username || badOrg) {
      setError(!username
        ? "Enter a GitHub username or profile link, e.g. https://github.com/torvalds"
        : `"${badOrg}" is not a GitHub organisation name or link, e.g. https://github.com/kubernetes`);
      setData(null);
      return;
    }
    localStorage.setItem("oss-tracker-form", JSON.stringify({ ...f, username }));
    setError("");
    setLoading(true);
    setAi(null);
    const qs = `program=${f.program}&orgs=${encodeURIComponent(orgs.join(","))}`;
    const headers = {};
    if (aiKeyOf(keys)) {
      headers["X-AI-Provider"] = keys.provider;
      headers["X-AI-Key"] = aiKeyOf(keys);
    }
    try {
      // 1) fast: GitHub data + rule-based plan
      const res = await fetch(`/api/report/${username}?${qs}&ai=0`, { headers });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Request failed");
      setData(json);
      setAsked({ username, program: f.program, orgs: orgs.join(",") });
      setLoading(false);
      // 2) slower: AI plan
      setAiLoading(true);
      try {
        const res2 = await fetch(`/api/report/${username}?${qs}`, { headers });
        const json2 = await res2.json();
        if (!res2.ok) throw new Error(json2.error);
        setAi(json2.suggestions);
      } catch {
        // Keep the report on screen if only the AI step fails (e.g. it timed out).
        setError("The AI plan could not be generated - showing the rule-based plan. Try again.");
        return;
      }
    } catch (e) {
      setError(e.message === "Failed to fetch" ? "Can't reach the backend - is the server running on port 5050?" : e.message);
      setData(null);
    } finally {
      setLoading(false);
      setAiLoading(false);
    }
  }

  // Cards lean toward the pointer.
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce), (hover: none)").matches) return;
    let last = null;
    const move = (e) => {
      const card = e.target.closest?.(".tile, .profile") || null;
      if (last && last !== card) last.style.transform = "";
      last = card;
      if (!card) return;
      const r = card.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width - 0.5;
      const y = (e.clientY - r.top) / r.height - 0.5;
      const max = card.classList.contains("profile") ? 3 : 12;
      card.style.transform = `perspective(700px) rotateX(${-y * max}deg) rotateY(${x * max}deg) translateZ(6px)`;
    };
    document.addEventListener("pointermove", move);
    return () => document.removeEventListener("pointermove", move);
  }, []);

  const score = (ai || data?.suggestions)?.plan.readiness_score;

  return (
    <div className="app">
      <header className="top">
        <div>
          <h1>OSS Progress Tracker</h1>
          <p className="muted">Track your GSoC / LFX / open-source journey and get your next move.</p>
        </div>
        {health && (
          <div className="pills">
            <span className={`pill ${health.ok ? "ok" : "bad"}`}>{health.ok ? "API online" : "API offline"}</span>
            {health.ok && <span className="pill">AI: {aiKeyOf(keys) ? `${keys.provider} (your key)` : health.aiProvider === "rules" ? "rules (no key yet)" : health.aiProvider}</span>}
            {health.ok && !health.githubToken && <span className="pill warn" title="Add GITHUB_TOKEN to the server's environment">no GitHub token</span>}
          </div>
        )}
      </header>

      <Orbit3D orgs={data?.progress.orgs || []} score={score} busy={loading || aiLoading} />

      <form className="card search" onSubmit={(e) => { e.preventDefault(); load(); }}>
        <label>
          GitHub username or profile link
          <input value={form.username} placeholder="e.g. torvalds or github.com/torvalds" onChange={(e) => setForm({ ...form, username: e.target.value })} required />
        </label>
        <label>
          Program
          <select value={form.program} onChange={(e) => setForm({ ...form, program: e.target.value })}>
            {Object.entries(PROGRAMS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        <label className="grow">
          Target orgs <span className="muted">(optional, names or links, comma separated)</span>
          <input value={form.orgs} placeholder="e.g. kubernetes, github.com/cncf" onChange={(e) => setForm({ ...form, orgs: e.target.value })} />
        </label>
        <button disabled={loading}>{loading ? "Loading..." : "Check progress"}</button>
      </form>

      <ApiKeys keys={keys} onChange={updateKeys} onRun={() => load()} busy={loading || aiLoading} canRun={Boolean(form.username.trim())} />

      {error && <div className="card error">{error}</div>}
      {loading && !data && <div className="card muted">Fetching your GitHub activity...</div>}

      {data && asked && (
        <Dashboard data={data} ai={ai} aiLoading={aiLoading} program={form.program}
          chat={<Chat key={`${asked.username} ${asked.orgs} ${asked.program}`} asked={asked}
            orgs={data.progress.targetOrgs} aiKey={aiKeyOf(keys)} provider={keys.provider} serverAI={health?.aiProvider && health.aiProvider !== "rules"} />} />
      )}
    </div>
  );
}

function ApiKeys({ keys, onChange, onRun, busy, canRun }) {
  const set = (field) => (e) => onChange({ ...keys, [field]: e.target.value });
  const provider = AI_PROVIDERS[keys.provider];
  return (
    <details className="card apiKeys" open>
      <summary>Your API keys <span className="muted">(optional)</span></summary>
      <div className="search">
        <label>
          AI provider
          <select value={keys.provider} onChange={set("provider")}>
            {Object.entries(AI_PROVIDERS).map(([k, v]) => <option key={k} value={k}>{v.name}</option>)}
          </select>
        </label>
        <label className="grow">
          {provider.name} API key
          <input type="password" autoComplete="off" placeholder={provider.placeholder} value={keys.aiKeys[keys.provider] || ""}
            onChange={(e) => onChange({ ...keys, aiKeys: { ...keys.aiKeys, [keys.provider]: e.target.value } })} />
        </label>
        <button type="button" disabled={busy || !canRun} onClick={onRun}>Run with these keys</button>
        <button type="button" onClick={() => onChange({ provider: keys.provider, aiKeys: {} })}>Clear keys</button>
      </div>
      <p className="muted small"><a href={provider.url} target="_blank" rel="noreferrer">Get your {provider.name} key</a></p>
      <p className="muted small">Keys are saved in this browser and sent to this app's server only to build your report. The server does not store them.</p>
    </details>
  );
}

function Dashboard({ data, ai, aiLoading, program, chat }) {
  const { progress: p, timeline } = data;
  const s = p.stats;
  const plan = ai || data.suggestions; // rule-based plan shows instantly, AI plan replaces it

  return (
    <>
      <section className="card profile">
        <img src={p.profile.avatar} alt="" />
        <div>
          <h2><a href={p.profile.url} target="_blank" rel="noreferrer">{p.profile.name || p.profile.login}</a> <span className="muted">@{p.profile.login}</span></h2>
          {p.profile.bio && <p>{p.profile.bio}</p>}
          <p className="muted small">On GitHub since {fmtDate(p.profile.createdAt)} · {p.profile.followers} followers · last public activity {fmtDate(s.lastActivity)}</p>
        </div>
      </section>

      <section className="tiles">
        <Tile label="Merged PRs (external)" value={s.externalMerged} sub={`${s.mergedPRs} incl. own repos`} />
        <Tile label="Open PRs" value={s.openPRs} sub={p.staleOpen.length ? `${p.staleOpen.length} waiting 14+ days` : "none stale"} warn={p.staleOpen.length > 0} />
        <Tile label="Merge rate" value={`${s.mergeRate}%`} sub="of decided external PRs" />
        <Tile label="Orgs contributed" value={s.orgsContributed} />
        <Tile label="Reviews given" value={s.reviewsGiven} />
        <Tile label="Issues opened" value={s.issuesOpened} />
        <Tile label="Active days (90d)" value={s.activeDaysLast90} sub={`streak: ${s.currentStreak}d`} />
        <Tile label="Total PRs" value={s.totalPRs} sub={s.totalPRs > s.sampledPRs ? `stats from latest ${s.sampledPRs}` : ""} />
      </section>

      <div className="grid">
        <section className="card span2">
          <div className="row">
            <h3>What to do next</h3>
            <span className="pill">{aiLoading ? "AI is thinking..." : ai ? `by ${ai.provider === "rules" ? "rule engine" : ai.provider}` : ""}</span>
          </div>
          {ai?.fallbackReason && <p className="warnText small">AI unavailable ({ai.fallbackReason}) - showing rule-based plan.</p>}
          {plan ? <Plan plan={plan.plan} /> : <p className="muted">Generating your plan...</p>}
        </section>

        <section className="card">
          <h3>{timeline.program}</h3>
          <p className="muted small">Typical yearly cycle - confirm dates on the <a href={timeline.site} target="_blank" rel="noreferrer">official site</a>.</p>
          <div className="phase now">
            <b>Now: {timeline.phase.name}</b>
            <p>{timeline.phase.goal}</p>
          </div>
          {timeline.next && (
            <div className="phase">
              <b>Next: {timeline.next.name}</b>
              <p>{timeline.next.goal}</p>
            </div>
          )}
          <Checklist program={program} login={p.profile.login} />
        </section>

        {chat}

        <section className="card span2">
          <h3>PR activity - last 12 months</h3>
          <Bars3D monthly={p.monthly} fallback={<Bars monthly={p.monthly} />} />
        </section>

        <section className="card">
          <h3>Organisations</h3>
          {p.targetProgress.length > 0 && (
            <>
              <p className="small muted">Your targets</p>
              <OrgList orgs={p.targetProgress} highlight />
            </>
          )}
          <p className="small muted">Where you contribute</p>
          {p.orgs.length ? <OrgList orgs={p.orgs.slice(0, 8)} /> : <p className="muted">No external PRs yet.</p>}
        </section>

        {p.staleOpen.length > 0 && (
          <section className="card span3">
            <h3>PRs that need a follow-up</h3>
            <ItemList items={p.staleOpen} render={(x) => <><span className="badge open">{x.ageDays}d</span> {x.repo}</>} />
          </section>
        )}

        <section className="card span2">
          <h3>Recent pull requests</h3>
          {p.recentPRs.length ? (
            <ItemList items={p.recentPRs} render={(x) => <><span className={`badge ${x.state}`}>{x.state}</span> {x.repo} · {fmtDate(x.createdAt)}</>} />
          ) : <p className="muted">No PRs yet.</p>}
        </section>

        <section className="card">
          <h3>Issues to pick up {p.focusOrgs.length > 0 && <span className="muted small">in {p.focusOrgs.join(", ")}</span>}</h3>
          {p.goodFirstIssues.length ? (
            <ItemList items={p.goodFirstIssues} render={(x) => <>{x.repo} · {x.comments} comments</>} />
          ) : <p className="muted small">None found. Add target orgs above to search them for unassigned issues.</p>}
        </section>
      </div>
    </>
  );
}

function Tile({ label, value, sub, warn }) {
  return (
    <div className={`card tile ${warn ? "warn" : ""}`}>
      <div className="muted small">{label}</div>
      <div className="big">{value}</div>
      {sub && <div className="muted small">{sub}</div>}
    </div>
  );
}

function Plan({ plan }) {
  const score = Math.max(0, Math.min(100, Math.round(plan.readiness_score)));
  return (
    <div className="plan">
      <div className="scoreRow">
        <div className="score" style={{ "--p": score }}><span>{score}</span></div>
        <div>
          <div className="small muted">Readiness score</div>
          <p>{plan.summary}</p>
        </div>
      </div>
      {plan.this_week?.length > 0 && (
        <div className="week">
          <b>This week</b>
          <ul>{plan.this_week.map((t, i) => <li key={i}>{t}</li>)}</ul>
        </div>
      )}
      <ol className="steps">
        {plan.next_steps.map((st, i) => (
          <li key={i}>
            <div className="row"><b>{st.title}</b><span className={`badge ${st.priority}`}>{st.priority}</span></div>
            <p className="small"><i>Why:</i> {st.why}</p>
            <p className="small"><i>How:</i> <Linked text={st.how} /></p>
          </li>
        ))}
      </ol>
      <div className="two">
        <div><b>Strengths</b><ul>{plan.strengths.map((x, i) => <li key={i}>{x}</li>)}</ul></div>
        <div><b>Gaps</b><ul>{plan.gaps.length ? plan.gaps.map((x, i) => <li key={i}>{x}</li>) : <li>None obvious - keep going!</li>}</ul></div>
      </div>
    </div>
  );
}

function Bars({ monthly }) {
  const max = Math.max(1, ...monthly.map((m) => m.opened));
  return (
    <div>
      <div className="bars">
        {monthly.map((m) => (
          <div key={m.month} className="barCol" title={`${m.month}: ${m.opened} opened, ${m.merged} merged`}>
            <div className="barStack">
              <div className="bar opened" style={{ height: `${(m.opened / max) * 100}%` }} />
              <div className="bar merged" style={{ height: `${(m.merged / max) * 100}%` }} />
            </div>
            <span className="small muted">{m.label}</span>
          </div>
        ))}
      </div>
      <div className="legend small muted"><span className="dot opened" /> opened <span className="dot merged" /> merged</div>
    </div>
  );
}

function OrgList({ orgs, highlight }) {
  return (
    <ul className="orgs">
      {orgs.map((o) => (
        <li key={o.org} className={highlight ? "target" : ""}>
          <a href={`https://github.com/${o.org}`} target="_blank" rel="noreferrer">{o.org}</a>
          <span className="small">
            {o.asked && <span className="muted">you typed "{o.asked}" </span>}
            <span className="badge merged">{o.merged} merged</span>
            {o.open > 0 && <span className="badge open">{o.open} open</span>}
            {o.approx && <span className="muted" title="GitHub rate limit hit - counted from your latest 100 PRs only. Add GITHUB_TOKEN for exact numbers."> ~est.</span>}
          </span>
        </li>
      ))}
    </ul>
  );
}

function ItemList({ items, render }) {
  return (
    <ul className="items">
      {items.map((x) => (
        <li key={x.url}>
          <a href={x.url} target="_blank" rel="noreferrer">{x.title}</a>
          <div className="small muted">{render(x)}</div>
        </li>
      ))}
    </ul>
  );
}

function Checklist({ program, login }) {
  const key = `oss-tracker-check-${login}-${program}`;
  const [done, setDone] = useState(() => JSON.parse(localStorage.getItem(key) || "[]"));
  useEffect(() => setDone(JSON.parse(localStorage.getItem(key) || "[]")), [key]);
  const toggle = (i) => {
    const next = done.includes(i) ? done.filter((x) => x !== i) : [...done, i];
    setDone(next);
    localStorage.setItem(key, JSON.stringify(next));
  };
  const items = CHECKLIST[program];
  return (
    <div className="checklist">
      <div className="row"><b>Milestones</b><span className="small muted">{done.length}/{items.length}</span></div>
      <div className="progress"><div style={{ width: `${(done.length / items.length) * 100}%` }} /></div>
      {items.map((t, i) => (
        <label key={i} className={done.includes(i) ? "done" : ""}>
          <input type="checkbox" checked={done.includes(i)} onChange={() => toggle(i)} /> {t}
        </label>
      ))}
    </div>
  );
}
