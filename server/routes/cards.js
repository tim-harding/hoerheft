import { Router } from "express";
import { db, rowToCard } from "../db.js";
import { schedule } from "../schedule.js";

export const cardsRouter = Router();

function makeCard(fields) {
  return {
    id: "c" + Date.now() + Math.random().toString(36).slice(2, 7),
    german: "",
    meaning: "",
    grammar: "",
    example: "",
    exampleEn: "",
    dialect: null,
    phonetic: null,
    source: "manual",
    ease: 2.5,
    interval: 0,
    reps: 0,
    lapses: 0,
    due: Date.now(),
    created: Date.now(),
    ...fields,
  };
}

const insertStmt = db.prepare(`
  INSERT INTO cards (id, german, meaning, grammar, example, exampleEn, dialect, phonetic, source, ease, interval, reps, lapses, due, created)
  VALUES (@id, @german, @meaning, @grammar, @example, @exampleEn, @dialect, @phonetic, @source, @ease, @interval, @reps, @lapses, @due, @created)
`);

const updateStmt = db.prepare(`
  UPDATE cards SET ease=@ease, interval=@interval, reps=@reps, lapses=@lapses, due=@due WHERE id=@id
`);

// GET /api/cards
cardsRouter.get("/", (req, res) => {
  const rows = db.prepare("SELECT * FROM cards ORDER BY created DESC").all();
  res.json(rows.map(rowToCard));
});

// POST /api/cards  { cards: [...] } or a single card object
cardsRouter.post("/", (req, res) => {
  const incoming = Array.isArray(req.body?.cards) ? req.body.cards : [req.body];
  const existing = new Set(
    db.prepare("SELECT german FROM cards").all().map((r) => r.german.toLowerCase().trim())
  );

  const created = [];
  const insertMany = db.transaction((items) => {
    for (const item of items) {
      if (!item?.german?.trim() || !item?.meaning?.trim()) continue;
      const key = item.german.toLowerCase().trim();
      if (existing.has(key)) continue;
      existing.add(key);
      const card = makeCard({
        german: item.german.trim(),
        meaning: item.meaning.trim(),
        grammar: item.grammar || "",
        example: item.example || "",
        exampleEn: item.exampleEn || "",
        dialect: item.dialect || null,
        phonetic: item.phonetic || null,
        source: item.source || "manual",
      });
      insertStmt.run(card);
      created.push(card);
    }
  });
  insertMany(incoming);

  res.status(201).json(created);
});

// PATCH /api/cards/:id/rate  { rating: "again"|"hard"|"good"|"easy" }
cardsRouter.patch("/:id/rate", (req, res) => {
  const { rating } = req.body || {};
  if (!["again", "hard", "good", "easy"].includes(rating)) {
    return res.status(400).json({ error: "invalid rating" });
  }
  const row = db.prepare("SELECT * FROM cards WHERE id = ?").get(req.params.id);
  if (!row) return res.status(404).json({ error: "not found" });

  const updated = schedule(rowToCard(row), rating);
  updateStmt.run(updated);
  res.json(rowToCard(db.prepare("SELECT * FROM cards WHERE id = ?").get(req.params.id)));
});

// DELETE /api/cards/:id
cardsRouter.delete("/:id", (req, res) => {
  const info = db.prepare("DELETE FROM cards WHERE id = ?").run(req.params.id);
  if (info.changes === 0) return res.status(404).json({ error: "not found" });
  res.status(204).end();
});
