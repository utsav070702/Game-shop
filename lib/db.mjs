// Storage: games, current offers, every recorded price change, watches and alerts.
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS games (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, names TEXT NOT NULL, info TEXT NOT NULL,
  popularity REAL NOT NULL DEFAULT 0, added INTEGER NOT NULL
);
-- price and original are in the store's own currency. checked = last time the store confirmed it.
CREATE TABLE IF NOT EXISTS offers (
  game TEXT NOT NULL, store TEXT NOT NULL, refs TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'new',
  price REAL, original REAL, currency TEXT, url TEXT, ends TEXT, checked INTEGER,
  previous REAL, changed INTEGER, sale_since INTEGER, fingerprint TEXT,
  PRIMARY KEY (game, store)
);
CREATE TABLE IF NOT EXISTS history (
  game TEXT NOT NULL, store TEXT NOT NULL, at INTEGER NOT NULL, price REAL NOT NULL, original REAL NOT NULL, currency TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS history_game ON history (game, at);
CREATE TABLE IF NOT EXISTS watches (
  client TEXT NOT NULL, game TEXT NOT NULL, target REAL, seen REAL, at INTEGER NOT NULL, PRIMARY KEY (client, game)
);
CREATE TABLE IF NOT EXISTS alerts (
  id INTEGER PRIMARY KEY, client TEXT NOT NULL, game TEXT NOT NULL, kind TEXT NOT NULL,
  store TEXT NOT NULL, price REAL NOT NULL, before REAL, at INTEGER NOT NULL, read INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS alerts_client ON alerts (client, at);
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
`;

export function openDb(file) {
  if (file !== ':memory:') mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA busy_timeout = 3000;');
  db.exec(SCHEMA);
  const cache = new Map();
  const q = (sql) => { if (!cache.has(sql)) cache.set(sql, db.prepare(sql)); return cache.get(sql); };

  return {
    all: (sql, ...args) => q(sql).all(...args),
    get: (sql, ...args) => q(sql).get(...args),
    run: (sql, ...args) => q(sql).run(...args),
    transaction(fn) {
      db.exec('BEGIN');
      try { const r = fn(); db.exec('COMMIT'); return r; } catch (err) { db.exec('ROLLBACK'); throw err; }
    },
    getMeta(key) { const r = q('SELECT value FROM meta WHERE key = ?').get(key); return r ? JSON.parse(r.value) : undefined; },
    setMeta(key, value) { q('INSERT INTO meta VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value').run(key, JSON.stringify(value)); },
    close: () => db.close(),
  };
}
