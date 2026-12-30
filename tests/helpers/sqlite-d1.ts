import fs from "node:fs";
import path from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";

function toSqlValue(value: unknown): SQLInputValue {
  if (value === undefined || value === null) return null;
  if (typeof value === "boolean") return value ? 1 : 0;
  if (typeof value === "number" || typeof value === "string" || typeof value === "bigint") {
    return value;
  }
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  return String(value);
}

class SqliteD1Statement {
  private sqlite: DatabaseSync;
  private sql: string;
  private params: SQLInputValue[] = [];

  constructor(sqlite: DatabaseSync, sql: string) {
    this.sqlite = sqlite;
    this.sql = sql;
  }

  bind(...values: unknown[]): SqliteD1Statement {
    const stmt = new SqliteD1Statement(this.sqlite, this.sql);
    stmt.params = values.map(toSqlValue);
    return stmt;
  }

  async first<T = Record<string, unknown>>(colName?: string): Promise<T | null> {
    const stmt = this.sqlite.prepare(this.sql);
    const row = stmt.get(...this.params) as Record<string, unknown> | undefined;
    if (!row) return null;
    if (colName !== undefined) {
      return (row[colName] ?? null) as T;
    }
    return { ...row } as T;
  }

  async all<T = Record<string, unknown>>(): Promise<{
    results: T[];
    success: boolean;
    meta: { changes: number };
  }> {
    const stmt = this.sqlite.prepare(this.sql);
    const rows = stmt.all(...this.params) as Record<string, unknown>[];
    return {
      results: rows.map((r) => ({ ...r }) as T),
      success: true,
      meta: { changes: 0 },
    };
  }

  async run(): Promise<{
    results: unknown[];
    success: boolean;
    meta: { changes: number; last_row_id: number };
  }> {
    const stmt = this.sqlite.prepare(this.sql);
    const info = stmt.run(...this.params);
    return {
      results: [],
      success: true,
      meta: {
        changes: Number(info.changes ?? 0),
        last_row_id: Number(info.lastInsertRowid ?? 0),
      },
    };
  }
}

export class SqliteD1Database {
  public readonly raw: DatabaseSync;

  constructor() {
    this.raw = new DatabaseSync(":memory:");
  }

  prepare(sql: string): D1PreparedStatement {
    return new SqliteD1Statement(this.raw, sql) as unknown as D1PreparedStatement;
  }

  async batch<T = unknown>(
    statements: D1PreparedStatement[]
  ): Promise<D1Result<T>[]> {
    const results: D1Result<T>[] = [];
    this.raw.exec("BEGIN");
    try {
      for (const stmt of statements) {
        const res = await (stmt as unknown as SqliteD1Statement).run();
        results.push(res as unknown as D1Result<T>);
      }
      this.raw.exec("COMMIT");
    } catch (err) {
      this.raw.exec("ROLLBACK");
      throw err;
    }
    return results;
  }

  async exec(sql: string): Promise<{ count: number; duration: number }> {
    const start = Date.now();
    this.raw.exec(sql);
    return { count: 1, duration: Date.now() - start };
  }

  close(): void {
    this.raw.close();
  }
}

/**
 * Creates a fresh in-memory SQLite database implementing Cloudflare D1's API
 * with ALL real migrations in `migrations/*.sql` applied sequentially.
 */
export function createMigratedTestDb(): {
  db: D1Database;
  sqlite: SqliteD1Database;
} {
  const sqlite = new SqliteD1Database();
  const migrationsDir = path.join(process.cwd(), "migrations");
  const files = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith(".sql"))
    .sort();

  for (const file of files) {
    const sql = fs.readFileSync(path.join(migrationsDir, file), "utf8");
    sqlite.raw.exec(sql);
  }

  return {
    db: sqlite as unknown as D1Database,
    sqlite,
  };
}
