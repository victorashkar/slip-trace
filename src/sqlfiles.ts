// Node-only: read the .sql files from disk and open sql.js.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import initSqlJs, { type Database } from 'sql.js';

const SQL_DIR = fileURLToPath(new URL('../sql/', import.meta.url));

export function readSql(file: string): string {
  return readFileSync(SQL_DIR + file, 'utf8');
}

export async function openDatabase(bytes?: Uint8Array): Promise<Database> {
  const SQL = await initSqlJs();
  const db = new SQL.Database(bytes);
  if (!bytes) db.run(readSql('schema.sql'));
  return db;
}
