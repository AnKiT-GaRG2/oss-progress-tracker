import { useEffect, useRef, useState } from "react";

// Plain text with clickable GitHub links. Nothing is rendered as HTML.
export function Linked({ text }) {
  return String(text).split(/(https:\/\/github\.com\/[^\s)\]]*[^\s)\].,;:])/g).map((part, i) =>
    i % 2 ? <a key={i} href={part} target="_blank" rel="noreferrer">{part.replace("https://github.com/", "")}</a> : part);
}

export default function Chat({ asked, orgs, aiKey, provider, serverAI }) {
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const log = useRef(null);
  const ready = Boolean(aiKey || serverAI);
  const org = orgs[0] || "my top organisation";
  const ideas = [`How do I progress in ${org}?`, "Which of my PRs should I follow up first?", `What should a proposal for ${org} cover?`];

  useEffect(() => { log.current?.scrollTo({ top: log.current.scrollHeight }); }, [messages, busy]);

  async function send(text) {
    const question = text.trim();
    if (!question || busy || !ready) return;
    const next = [...messages, { role: "user", content: question }];
    setMessages(next);
    setInput("");
    setError("");
    setBusy(true);
    const headers = { "Content-Type": "application/json" };
    if (aiKey) {
      headers["X-AI-Provider"] = provider;
      headers["X-AI-Key"] = aiKey;
    }
    try {
      const res = await fetch("/api/chat", { method: "POST", headers, body: JSON.stringify({ ...asked, messages: next }) });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Request failed");
      setMessages([...next, { role: "assistant", content: json.answer }]);
    } catch (e) {
      // Take the question back so it can be sent again.
      setMessages(messages);
      setInput(question);
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card span3">
      <h3>Ask about your progress</h3>
      <p className="muted small">Answers cover your contributions, {orgs.length ? orgs.join(", ") : "your target orgs"} and GSoC / LFX / Outreachy. Other topics are declined.</p>
      {!ready && <p className="warnText small">Add an AI key under "Your API keys" above to chat.</p>}
      {(messages.length > 0 || busy) && (
        <div className="chatLog" ref={log} aria-live="polite">
          {messages.map((m, i) => <div key={i} className={`msg ${m.role}`}><Linked text={m.content} /></div>)}
          {busy && <div className="msg assistant muted">Thinking...</div>}
        </div>
      )}
      <div className="chips">
        {ideas.map((q) => <button key={q} type="button" disabled={busy || !ready} onClick={() => send(q)}>{q}</button>)}
      </div>
      {error && <p className="warnText small">{error}</p>}
      <form className="chatForm" onSubmit={(e) => { e.preventDefault(); send(input); }}>
        <input value={input} maxLength={1000} placeholder="Ask a follow-up question..." aria-label="Your question" onChange={(e) => setInput(e.target.value)} />
        <button disabled={busy || !ready || !input.trim()}>Send</button>
      </form>
    </section>
  );
}
