import { Router } from "express";
import Anthropic from "@anthropic-ai/sdk";

export const claudeRouter = Router();

const client = new Anthropic(); // reads ANTHROPIC_API_KEY from env
const MODEL = process.env.ANTHROPIC_MODEL || "claude-opus-4-8";

const DECODE_SCHEMA = {
  type: "object",
  properties: {
    candidates: {
      type: "array",
      minItems: 1,
      items: {
        type: "object",
        properties: {
          german: { type: "string" },
          meaning: { type: "string" },
          grammar: { type: "string" },
          example: { type: "string" },
          exampleEn: { type: "string" },
          dialect: { type: ["string", "null"] },
        },
        required: ["german", "meaning", "grammar", "example", "exampleEn", "dialect"],
        additionalProperties: false,
      },
    },
  },
  required: ["candidates"],
  additionalProperties: false,
};

const CHAT_SCHEMA = {
  type: "object",
  properties: {
    summary: { type: "string" },
    items: {
      type: "array",
      minItems: 1,
      items: {
        type: "object",
        properties: {
          german: { type: "string" },
          meaning: { type: "string" },
          grammar: { type: "string" },
          quote: { type: "string" },
          note: { type: ["string", "null"] },
        },
        required: ["german", "meaning", "grammar", "quote", "note"],
        additionalProperties: false,
      },
    },
  },
  required: ["summary", "items"],
  additionalProperties: false,
};

// POST /api/claude/decode  { phonetic, context }
claudeRouter.post("/decode", async (req, res) => {
  const phonetic = String(req.body?.phonetic || "").trim();
  const context = String(req.body?.context || "").trim();
  if (!phonetic) return res.status(400).json({ error: "phonetic is required" });

  const prompt = `An English speaker is visiting family in Schwäbisch Gmünd (Swabia, Baden-Württemberg). They heard a word or short phrase in conversation and typed it the way it sounded to them, in rough English-ish spelling. It may be Standard German OR Swabian dialect — consider both.

What they typed: "${phonetic}"
${context ? `Situation / context: "${context}"` : ""}

Give the 1–3 most likely words/phrases they heard, best guess first.
- german: the word in Standard German spelling (or dialect spelling if it is purely dialect)
- meaning: short English meaning
- grammar: for nouns: article + plural (e.g. 'die Küche, -n'); for verbs: 3rd sg present, past participle w/ aux; for others: part of speech + any case it governs. One short line.
- example: one natural short example sentence a family member might actually say
- exampleEn: English translation of the example
- dialect: if Swabian or colloquial: short note like 'Swabian; Standard German: Mädchen' — otherwise null`;

  try {
    const response = await client.messages.create({
      model: MODEL,
      max_tokens: 1200,
      output_config: { format: { type: "json_schema", schema: DECODE_SCHEMA }, effort: "low" },
      messages: [{ role: "user", content: prompt }],
    });
    const text = response.content.find((b) => b.type === "text")?.text;
    if (!text) throw new Error("empty response");
    const data = JSON.parse(text);
    res.json(data);
  } catch (err) {
    console.error("decode failed:", err);
    res.status(502).json({ error: "decode failed" });
  }
});

// POST /api/claude/analyze-chat  { chatText }
claudeRouter.post("/analyze-chat", async (req, res) => {
  const chatText = String(req.body?.chatText || "");
  if (chatText.trim().length < 20) {
    return res.status(400).json({ error: "chat text too short" });
  }

  const prompt = `Below is an excerpt from a German family WhatsApp group chat. The family lives around Schwäbisch Gmünd (Swabia), so expect colloquial and Swabian usage. The reader understands some German but can't speak it, and already knows tourist basics.

1. In English, summarize in 2–3 sentences what is going on in the chat (plans, news, who wants what).
2. Extract the 6 most useful words or expressions ACTUALLY USED in the chat for this learner. Skip beginner basics (hallo, danke, gut). Favor: colloquial glue words, dialect, verbs with separable prefixes, family-specific phrasing, anything grammatically instructive.

For each item:
- german: word or short expression, nouns with article
- meaning: short English meaning
- grammar: one short line: article+plural / verb forms / word-order or case note — whatever is most instructive
- quote: the (shortened) line from the chat where it appeared
- note: optional short usage/register/dialect note or null

CHAT:
${chatText}`;

  try {
    const response = await client.messages.create({
      model: MODEL,
      max_tokens: 2000,
      output_config: { format: { type: "json_schema", schema: CHAT_SCHEMA }, effort: "low" },
      messages: [{ role: "user", content: prompt }],
    });
    const text = response.content.find((b) => b.type === "text")?.text;
    if (!text) throw new Error("empty response");
    const data = JSON.parse(text);
    res.json(data);
  } catch (err) {
    console.error("analyze-chat failed:", err);
    res.status(502).json({ error: "analysis failed" });
  }
});
