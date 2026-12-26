/* One SQLite file on this computer holds everything. */
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, chmodSync } from 'node:fs';
import { dirname } from 'node:path';
import { TABLES } from './more.js';
import { PLUS_TABLES, migrate } from './plus.js';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS settings (k TEXT PRIMARY KEY, v TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS jobs (id INTEGER PRIMARY KEY, brief TEXT NOT NULL, state TEXT NOT NULL, stage TEXT, error TEXT, practice INTEGER NOT NULL, idea INTEGER, created TEXT NOT NULL, ended TEXT);
CREATE TABLE IF NOT EXISTS steps (id INTEGER PRIMARY KEY, job INTEGER REFERENCES jobs(id), key TEXT NOT NULL, agent TEXT NOT NULL, state TEXT NOT NULL, task TEXT, out TEXT, error TEXT, trail TEXT NOT NULL DEFAULT '[]', usd REAL NOT NULL DEFAULT 0, tokens INTEGER NOT NULL DEFAULT 0, started TEXT, ended TEXT, UNIQUE(job, key));
CREATE TABLE IF NOT EXISTS posts (id INTEGER PRIMARY KEY, job INTEGER, practice INTEGER NOT NULL, title TEXT NOT NULL, data TEXT NOT NULL, state TEXT NOT NULL, created TEXT NOT NULL, planned TEXT);
CREATE TABLE IF NOT EXISTS sends (post INTEGER NOT NULL REFERENCES posts(id), account TEXT NOT NULL, platform TEXT NOT NULL, state TEXT NOT NULL, remote TEXT, url TEXT, error TEXT, updated TEXT NOT NULL, PRIMARY KEY(post, account));
CREATE TABLE IF NOT EXISTS ideas (id INTEGER PRIMARY KEY, title TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', day TEXT, source TEXT NOT NULL, score INTEGER, urls TEXT NOT NULL DEFAULT '[]', state TEXT NOT NULL DEFAULT 'bank', created TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS accounts (id TEXT PRIMARY KEY, platform TEXT NOT NULL, name TEXT NOT NULL, state TEXT NOT NULL, use_it INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS days (account TEXT NOT NULL, date TEXT NOT NULL, followers INTEGER, views INTEGER, reach INTEGER, engagement INTEGER, source TEXT NOT NULL, at TEXT NOT NULL, PRIMARY KEY(account, date));
CREATE TABLE IF NOT EXISTS results (id TEXT PRIMARY KEY, account TEXT NOT NULL, title TEXT, url TEXT, published TEXT, views INTEGER, reach INTEGER, likes INTEGER, comments INTEGER, shares INTEGER, saves INTEGER, source TEXT NOT NULL, at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS audience (account TEXT NOT NULL, kind TEXT NOT NULL, label TEXT NOT NULL, value REAL NOT NULL, unit TEXT, at TEXT NOT NULL, PRIMARY KEY(account, kind, label));
CREATE TABLE IF NOT EXISTS spend (id INTEGER PRIMARY KEY, day TEXT NOT NULL, agent TEXT NOT NULL, usd REAL NOT NULL, at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS files (id TEXT PRIMARY KEY, name TEXT NOT NULL, type TEXT NOT NULL, size INTEGER NOT NULL, at TEXT NOT NULL);
`;

export const now = () => new Date().toISOString();
/** The day in this computer's own time zone. */
export const today = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function openDb(file) {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(file);
  if (file !== ':memory:') chmodSync(file, 0o600);
  db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;');
  db.exec(SCHEMA + TABLES + PLUS_TABLES); migrate(db);
  const cache = new Map();
  const q = sql => cache.get(sql) ?? cache.set(sql, db.prepare(sql)).get(sql);
  const api = {
    raw: db,
    all: (sql, ...a) => q(sql).all(...a),
    get: (sql, ...a) => q(sql).get(...a),
    run: (sql, ...a) => q(sql).run(...a),
    insert(table, row) {
      const k = Object.keys(row);
      return Number(q(`INSERT INTO ${table} (${k.join()}) VALUES (${k.map(() => '?').join()})`).run(...Object.values(row)).lastInsertRowid);
    },
    update(table, id, row) {
      const k = Object.keys(row);
      q(`UPDATE ${table} SET ${k.map(x => x + '=?').join()} WHERE id=?`).run(...Object.values(row), id);
    },
    setting(k, fallback) { const r = q('SELECT v FROM settings WHERE k=?').get(k); return r ? JSON.parse(r.v) : fallback; },
    save(k, v) { q('INSERT INTO settings (k,v) VALUES (?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v').run(k, JSON.stringify(v)); },
    close: () => db.close(),
  };
  return api;
}
