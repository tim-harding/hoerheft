import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataDir = process.env.DATA_DIR || path.join(__dirname, "..", "data");
fs.mkdirSync(dataDir, { recursive: true });

const dbPath = path.join(dataDir, "hoerheft.db");
export const db = new Database(dbPath);

db.pragma("journal_mode = WAL");

db.exec(`
  CREATE TABLE IF NOT EXISTS cards (
    id TEXT PRIMARY KEY,
    german TEXT NOT NULL,
    meaning TEXT NOT NULL,
    grammar TEXT DEFAULT '',
    example TEXT DEFAULT '',
    exampleEn TEXT DEFAULT '',
    dialect TEXT,
    phonetic TEXT,
    source TEXT DEFAULT 'manual',
    ease REAL DEFAULT 2.5,
    interval REAL DEFAULT 0,
    reps INTEGER DEFAULT 0,
    lapses INTEGER DEFAULT 0,
    due INTEGER NOT NULL,
    created INTEGER NOT NULL
  );
`);

export function rowToCard(row) {
  if (!row) return row;
  return { ...row, dialect: row.dialect ?? null, phonetic: row.phonetic ?? null };
}
