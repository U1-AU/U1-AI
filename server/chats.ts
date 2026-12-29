import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { isSealedChat, type ChatCipher } from './chatCipher.js';
import type { Conversation } from '../shared/types.js';

export type ChatRecord = Pick<Conversation, 'id' | 'updatedAt'>;

const SCHEMA = `
  PRAGMA journal_mode = WAL;
  PRAGMA synchronous = FULL;
  PRAGMA secure_delete = ON;
  CREATE TABLE IF NOT EXISTS conversations (
    id TEXT PRIMARY KEY,
    updated_at INTEGER NOT NULL,
    body TEXT NOT NULL
  ) STRICT;
  CREATE TABLE IF NOT EXISTS chat_migrations (name TEXT PRIMARY KEY) STRICT;
`;

/** The saved chats, one row each, so that saving one never rewrites the others. */
export class ChatDatabase {
  /** Set when a damaged database was moved aside and an empty one took its place. */
  damagedCopy?: string;
  private db: DatabaseSync;

  constructor(file: string, private cipher?: ChatCipher, recoverCorruption = !cipher) {
    try {
      this.db = this.open(file);
    } catch (error) {
      const code = (error as { errcode?: number }).errcode;
      // 11 is SQLITE_CORRUPT and 26 is SQLITE_NOTADB. Anything else, such as a
      // locked file or a full disk, may pass, so the file must stay in place.
      if (!recoverCorruption || (code !== 11 && code !== 26)) throw error;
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
      this.migrate(db);
      for (const suffix of ['', '-wal', '-shm']) if (fs.existsSync(file + suffix)) fs.chmodSync(file + suffix, 0o600);
      return db;
    } catch (error) {
      db.close();
      throw error;
    }
  }

  private openBody(id: string, body: string): string {
    if (!isSealedChat(body)) return body;
    if (!this.cipher) throw new Error('The chat database requires its original Keychain.');
    return this.cipher.open(id, body);
  }

  private migrate(db: DatabaseSync): void {
    const rows = db.prepare('SELECT id, body FROM conversations').all();
    const legacy = [];
    for (const row of rows) {
      const id = String(row.id);
      const body = String(row.body);
      if (isSealedChat(body)) this.openBody(id, body);
      else if (this.cipher) legacy.push({ id, body });
    }
    const pending = 'encrypted-chat-cleanup';
    if (legacy.length && this.cipher) {
      const update = db.prepare('UPDATE conversations SET body = ? WHERE id = ?');
      db.exec('BEGIN IMMEDIATE');
      try {
        for (const { id, body } of legacy) update.run(this.cipher.seal(id, body), id);
        db.prepare('INSERT OR IGNORE INTO chat_migrations VALUES (?)').run(pending);
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    }
    if (db.prepare('SELECT name FROM chat_migrations WHERE name = ?').get(pending)) {
      db.exec('VACUUM');
      const result = db.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get();
      if (result?.busy !== 0) throw new Error('U1 AI could not finish cleaning the previous chat data. Close other U1 windows and restart.');
      db.prepare('DELETE FROM chat_migrations WHERE name = ?').run(pending);
    }
  }

  portableRows(): Conversation[] {
    return this.db.prepare('SELECT id, body FROM conversations').all()
      .map((row) => JSON.parse(this.openBody(String(row.id), String(row.body))) as Conversation);
  }

  checkpoint(): void {
    if (this.db.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get()?.busy !== 0) {
      throw new Error('The chat database is busy. Close other U1 windows and try again.');
    }
  }

  close(): void {
    this.db.close();
  }

  private body(chat: ChatRecord): string {
    const body = JSON.stringify(chat);
    return this.cipher ? this.cipher.seal(chat.id, body) : body;
  }

  /** Every readable chat, newest first. A row that can't be read stays in the file. */
  all(): Conversation[] {
    const rows = this.db.prepare('SELECT id, body FROM conversations ORDER BY updated_at DESC').all();
    return rows.flatMap((row) => {
      try {
        return [JSON.parse(this.openBody(String(row.id), String(row.body))) as Conversation];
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
      .run(conversation.id, Math.trunc(conversation.updatedAt) || 0, this.body(conversation));
  }

  /** Adds chats from an older file in one step. A newer copy of a chat wins. */
  import(conversations: ChatRecord[]): void {
    const insert = this.db.prepare(
      `INSERT INTO conversations (id, updated_at, body) VALUES (?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET updated_at = excluded.updated_at, body = excluded.body
       WHERE excluded.updated_at > conversations.updated_at`,
    );
    this.db.exec('BEGIN IMMEDIATE');
    try {
      for (const chat of conversations) insert.run(chat.id, Math.trunc(chat.updatedAt) || 0, this.body(chat));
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
