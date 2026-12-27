import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import type { Conversation } from '../shared/types.js';

const SCHEMA = `
  PRAGMA journal_mode = WAL;
  PRAGMA synchronous = FULL;
  PRAGMA secure_delete = ON;
  CREATE TABLE IF NOT EXISTS conversations (
    id TEXT PRIMARY KEY,
    updated_at INTEGER NOT NULL,
    body TEXT NOT NULL
  ) STRICT;
`;

/** The saved chats, one row each, so that saving one never rewrites the others. */
export class ChatDatabase {
  /** Set when a damaged database was moved aside and an empty one took its place. */
  damagedCopy?: string;
  private db: DatabaseSync;

  constructor(file: string) {
    try {
      this.db = this.open(file);
    } catch (error) {
      const code = (error as { errcode?: number }).errcode;
      // 11 is SQLITE_CORRUPT and 26 is SQLITE_NOTADB. Anything else, such as a
      // locked file or a full disk, may pass, so the file must stay in place.
      if (code !== 11 && code !== 26) throw error;
      this.damagedCopy = `${file}.damaged-${Date.now()}`;
      for (const suffix of ['', '-wal', '-shm']) {
        if (fs.existsSync(file + suffix)) fs.renameSync(file + suffix, this.damagedCopy + suffix);
      }
      this.db = this.open(file);
    }
  }

  private open(file: string): DatabaseSync {
    const db = new DatabaseSync(file);
    try {
      db.exec(SCHEMA);
      // Reads every row, so that damage shows up here and not in the middle of a chat.
      db.prepare('SELECT sum(length(body)) FROM conversations').get();
      for (const suffix of ['', '-wal', '-shm']) if (fs.existsSync(file + suffix)) fs.chmodSync(file + suffix, 0o600);
      return db;
    } catch (error) {
      db.close();
      throw error;
    }
  }

  /** Every readable chat, newest first. A row that can't be read stays in the file. */
  all(): Conversation[] {
    const rows = this.db.prepare('SELECT id, body FROM conversations ORDER BY updated_at DESC').all();
    return rows.flatMap((row) => {
      try {
        return [JSON.parse(String(row.body)) as Conversation];
      } catch {
        console.error(`Chat ${row.id} could not be read. It was left in the database.`);
        return [];
      }
    });
  }

  save(conversation: Conversation): void {
    this.db
      .prepare(
        `INSERT INTO conversations (id, updated_at, body) VALUES (?, ?, ?)
         ON CONFLICT (id) DO UPDATE SET updated_at = excluded.updated_at, body = excluded.body`,
      )
      .run(conversation.id, Math.trunc(conversation.updatedAt) || 0, JSON.stringify(conversation));
  }

  /** Adds chats from an older file in one step. A newer copy of a chat wins. */
  import(conversations: Conversation[]): void {
    const insert = this.db.prepare(
      `INSERT INTO conversations (id, updated_at, body) VALUES (?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET updated_at = excluded.updated_at, body = excluded.body
       WHERE excluded.updated_at > conversations.updated_at`,
    );
    this.db.exec('BEGIN IMMEDIATE');
    try {
      for (const chat of conversations) insert.run(chat.id, Math.trunc(chat.updatedAt) || 0, JSON.stringify(chat));
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  delete(id: string): void {
    this.db.prepare('DELETE FROM conversations WHERE id = ?').run(id);
    // The log beside the database still holds the text. Emptying it makes the chat really gone.
    this.db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  }
}
