const sqlite3 = require('sqlite3').verbose();
const path    = require('path');
const fs      = require('fs');

const dbDir = path.join(__dirname, '../db');
if (!fs.existsSync(dbDir)) fs.mkdirSync(dbDir);

const raw = new sqlite3.Database(path.join(dbDir, 'qcu_events.db'));

const run = (sql, p = []) => new Promise((res, rej) =>
  raw.run(sql, p, function(e) { e ? rej(e) : res(this); }));

async function setup() {
  await run('PRAGMA journal_mode = WAL');
  await run('PRAGMA foreign_keys = ON');

  await run(`CREATE TABLE IF NOT EXISTS users (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    student_id   TEXT UNIQUE NOT NULL,
    full_name    TEXT NOT NULL,
    email        TEXT UNIQUE NOT NULL,
    password     TEXT NOT NULL,
    role         TEXT NOT NULL DEFAULT 'student',
    title        TEXT NOT NULL DEFAULT 'student',
    is_verified  INTEGER NOT NULL DEFAULT 0,
    id_image     TEXT,
    created_at   TEXT NOT NULL DEFAULT (datetime('now'))
  )`);

  await run(`CREATE TABLE IF NOT EXISTS events (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    title        TEXT NOT NULL,
    description  TEXT,
    category     TEXT NOT NULL DEFAULT 'Academic',
    venue        TEXT NOT NULL,
    event_date   TEXT NOT NULL,
    start_time   TEXT NOT NULL,
    end_time     TEXT,
    is_ticketed  INTEGER NOT NULL DEFAULT 0,
    ticket_price REAL NOT NULL DEFAULT 0,
    capacity     INTEGER NOT NULL DEFAULT 100,
    status       TEXT NOT NULL DEFAULT 'pending',
    submitted_by INTEGER REFERENCES users(id),
    created_at   TEXT NOT NULL DEFAULT (datetime('now'))
  )`);

  await run(`CREATE TABLE IF NOT EXISTS event_organizers (
    id       INTEGER PRIMARY KEY AUTOINCREMENT,
    event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    user_id  INTEGER NOT NULL REFERENCES users(id)  ON DELETE CASCADE,
    added_by INTEGER REFERENCES users(id),
    added_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(event_id, user_id)
  )`);

  await run(`CREATE TABLE IF NOT EXISTS registrations (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    event_id       INTEGER NOT NULL REFERENCES events(id),
    user_id        INTEGER NOT NULL REFERENCES users(id),
    ticket_code    TEXT UNIQUE NOT NULL,
    payment_status TEXT NOT NULL DEFAULT 'unpaid',
    amount_paid    REAL NOT NULL DEFAULT 0,
    attended       INTEGER NOT NULL DEFAULT 0,
    registered_at  TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(event_id, user_id)
  )`);

  await run(`CREATE TABLE IF NOT EXISTS payments (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    registration_id INTEGER NOT NULL REFERENCES registrations(id),
    amount          REAL NOT NULL,
    method          TEXT NOT NULL DEFAULT 'cash',
    reference_no    TEXT,
    screenshot      TEXT,
    status          TEXT NOT NULL DEFAULT 'pending',
    reviewed_by     INTEGER REFERENCES users(id),
    reviewed_at     TEXT,
    reject_reason   TEXT,
    paid_at         TEXT NOT NULL DEFAULT (datetime('now'))
  )`);

  await run(`CREATE TABLE IF NOT EXISTS notifications (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id    INTEGER NOT NULL REFERENCES users(id),
    type       TEXT NOT NULL,
    message    TEXT NOT NULL,
    link       TEXT,
    is_read    INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`);

  await run(`CREATE TABLE IF NOT EXISTS organizer_applications (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id     INTEGER NOT NULL REFERENCES users(id),
    reason      TEXT NOT NULL,
    experience  TEXT,
    status      TEXT NOT NULL DEFAULT 'pending',
    reviewed_by INTEGER REFERENCES users(id),
    reviewed_at TEXT,
    reject_note TEXT,
    created_at  TEXT NOT NULL DEFAULT (datetime('now'))
  )`);

  await run(`CREATE TABLE IF NOT EXISTS messages (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    from_user  INTEGER NOT NULL REFERENCES users(id),
    subject    TEXT NOT NULL,
    body       TEXT NOT NULL,
    type       TEXT NOT NULL DEFAULT 'general',
    status     TEXT NOT NULL DEFAULT 'open',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`);

  await run(`CREATE TABLE IF NOT EXISTS message_replies (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    message_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
    from_user  INTEGER NOT NULL REFERENCES users(id),
    body       TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`);

  // Safe column migrations
  const safeAdd = async (table, col, def) => {
    const cols = await new Promise((res, rej) =>
      raw.all(`PRAGMA table_info(${table})`, (e, r) => e ? rej(e) : res(r)));
    if (!cols.find(c => c.name === col))
      await run(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`).catch(() => {});
  };
  await safeAdd('users',    'id_image',      'TEXT');
  await safeAdd('users',    'title',         "TEXT NOT NULL DEFAULT 'student'");
  await safeAdd('payments', 'screenshot',    'TEXT');
  await safeAdd('payments', 'status',        "TEXT NOT NULL DEFAULT 'pending'");
  await safeAdd('payments', 'reviewed_by',   'INTEGER');
  await safeAdd('payments', 'reviewed_at',   'TEXT');
  await safeAdd('payments', 'reject_reason', 'TEXT');
}

const ready = setup();
ready.catch(console.error);

const db = {
  ready,
  get:  (sql, p = []) => new Promise((res, rej) => raw.get(sql, p, (e, r) => e ? rej(e) : res(r))),
  all:  (sql, p = []) => new Promise((res, rej) => raw.all(sql, p, (e, r) => e ? rej(e) : res(r))),
  run:  (sql, p = []) => new Promise((res, rej) => raw.run(sql, p, function(e) { e ? rej(e) : res(this); })),
};

module.exports = db;
