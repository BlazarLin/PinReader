import { mkdirSync } from 'fs';
import { dirname, normalize, resolve } from 'path';
import { DatabaseSync } from 'node:sqlite';

export function normalizeFsPath(rawPath: string): string {
  const resolved = normalize(resolve(rawPath));
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

export function openSqliteDatabase(dbPath: string): DatabaseSync {
  if (dbPath !== ':memory:') {
    mkdirSync(dirname(dbPath), { recursive: true });
  }
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');
  if (dbPath !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL;');
    db.exec('PRAGMA synchronous = NORMAL;');
  }
  return db;
}

let savepointCounter = 0;

export function runInTransaction<T>(db: DatabaseSync, fn: () => T): T {
  const spName = `sp_${++savepointCounter}`;
  db.exec(`SAVEPOINT ${spName}`);
  try {
    const result = fn();
    db.exec(`RELEASE SAVEPOINT ${spName}`);
    return result;
  } catch (error) {
    db.exec(`ROLLBACK TO SAVEPOINT ${spName}`);
    db.exec(`RELEASE SAVEPOINT ${spName}`);
    throw error;
  }
}
