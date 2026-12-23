// One place to call whichever AI provider is in use. Every call returns JSON matching `schema`.
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";

// messages = [{ role: "user" | "assistant", content }]
export async function callModel(provider, apiKey, { system, messages, schema, geminiSchema }) {
  const run = { anthropic: viaAnthropic, gemini: viaGemini, openai: viaOpenAI }[provider];
  if (!run) throw new Error(`Unknown AI_PROVIDER "${provider}"`);
  return schema.parse(await run(apiKey, { system, messages, schema, geminiSchema }));
}

export function errorReason(err) {
  if (err instanceof Anthropic.AuthenticationError) return "Invalid Anthropic API key";
  if (err instanceof Anthropic.RateLimitError) return "Anthropic rate limit - try again shortly";
  if (err instanceof Anthropic.APIError) return `Anthropic API error ${err.status}: ${err.message}`;
  return err.message;
}

async function viaAnthropic(apiKey, { system, messages, schema }) {
  const client = new Anthropic({ apiKey });
  const response = await client.messages.parse({
    model: process.env.ANTHROPIC_MODEL || "claude-opus-5-5",
    max_tokens: 16000,
    system,
    output_config: { effort: "medium", format: zodOutputFormat(schema) },
    messages,
  });
  if (response.stop_reason === "refusal") throw new Error("Model declined the request");
  if (!response.parsed_output) throw new Error("Model returned no parsable answer");
  return response.parsed_output;
}

async function viaGemini(apiKey, { system, messages, geminiSchema }) {
  const model = process.env.GEMINI_MODEL || "gemini-3.8-flash";
  // Try the configured model first, then backups; retry briefly on overload (429/503).
  const models = [...new Set([model, "gemini-flash-latest", "gemini-flash-lite-latest"])];
  const body = JSON.stringify({
    systemInstruction: { parts: [{ text: system }] },
    contents: messages.map((m) => ({ role: m.role === "assistant" ? "model" : "user", parts: [{ text: m.content }] })),
    generationConfig: { responseMimeType: "application/json", responseSchema: geminiSchema },
  });
  let lastError;
  const errors = [];
  const deadline = Date.now() + 45000; // stay inside serverless time limits
  for (const m of models) {
    if (Date.now() > deadline) break;
    for (let attempt = 0; attempt < 2; attempt++) {
      let res;
      try {
        res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
            body,
            signal: AbortSignal.timeout(40000),
          },
        );
      } catch (e) {
        lastError = new Error(`Gemini ${m} timed out or network error (${e.name})`);
        errors.push(`${m}: timeout`);
        break; // try the next model
      }
      if (res.ok) {
        const data = await res.json();
        const raw = JSON.parse(data.candidates?.[0]?.content?.parts?.[0]?.text ?? "{}");
        raw.next_steps?.forEach((s) => (s.priority = String(s.priority).toLowerCase()));
        return raw;
      }
      const msg = (await res.text()).match(/"message":\s*"([^"]+)"/)?.[1] ?? res.statusText;
      lastError = new Error(`Gemini ${m} error ${res.status}: ${msg}`);
      errors.push(`${m}: ${res.status}`);
      if (res.status === 400 || res.status === 401 || res.status === 403) throw lastError; // bad key/request
      if (res.status !== 429 && res.status !== 503) break; // e.g. 404 -> next model
      await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
    }
  }
  throw new Error(`All Gemini models failed (${errors.join(", ")}). ${lastError?.message ?? ""}`);
}

async function viaOpenAI(apiKey, { system, messages }) {
  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      model: process.env.OPENAI_MODEL || "gpt-4o-mini",
      response_format: { type: "json_object" },
      messages: [{ role: "system", content: system }, ...messages],
    }),
  });
  if (!res.ok) throw new Error(`OpenAI API error ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const data = await res.json();
  return JSON.parse(data.choices?.[0]?.message?.content ?? "{}");
}
