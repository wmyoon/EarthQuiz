// A D1-compatible database over Node's built-in node:sqlite, for testing the API handlers in Node
// without wrangler or any download. Implements the calls server/ makes (server/types.ts): prepare,
// bind, first, all, run, batch (one transaction) and exec. Like D1, `?1`-style and plain `?`
// parameters both work, results are plain objects, and a failed batch rolls back entirely.
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import type { D1Database, D1PreparedStatement, D1Result, D1Value } from '../../server/types.ts';

class Statement implements D1PreparedStatement {
  constructor(
    private readonly db: DatabaseSync,
    readonly sql: string,
    private readonly values: D1Value[] = [],
  ) {}

  bind(...values: D1Value[]): D1PreparedStatement {
    for (const value of values) {
      if (value !== null && typeof value !== 'string' && typeof value !== 'number') throw new Error(`D1_TYPE_ERROR: type ${typeof value} not supported`);
    }
    return new Statement(this.db, this.sql, values);
  }

  /** Runs the statement and returns its rows (empty for statements without RETURNING) and changes. */
  execute(): D1Result {
    // D1 limits LIKE/GLOB patterns to 50 characters ("LIKE or GLOB pattern too complex").
    if (/\b(LIKE|GLOB)\b/i.test(this.sql) && this.values.some((v) => typeof v === 'string' && v.length > 50)) {
      throw new Error('D1_ERROR: LIKE or GLOB pattern too complex: SQLITE_ERROR');
    }
    const statement = this.db.prepare(this.sql);
    if (statement.columns().length > 0) {
      const rows = statement.all(...this.values).map((row) => ({ ...row }));
      return { results: rows, success: true, meta: { changes: 0, last_row_id: 0 } };
    }
    const info = statement.run(...this.values);
    return { results: [], success: true, meta: { changes: Number(info.changes), last_row_id: Number(info.lastInsertRowid) } };
  }

  async first<T>(): Promise<T | null> {
    return (this.execute().results[0] as T | undefined) ?? null;
  }

  async all<T>(): Promise<D1Result<T>> {
    return this.execute() as D1Result<T>;
  }

  async run(): Promise<D1Result> {
    return this.execute();
  }
}

export class NodeD1 implements D1Database {
  readonly sqlite: DatabaseSync;
  /** Every SQL statement run, for tests that count queries. */
  readonly log: string[] = [];

  constructor() {
    this.sqlite = new DatabaseSync(':memory:');
  }

  prepare(query: string): D1PreparedStatement {
    this.log.push(query);
    return new Statement(this.sqlite, query);
  }

  async batch<T>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]> {
    this.sqlite.exec('BEGIN');
    try {
      const results = statements.map((s) => (s as Statement).execute() as D1Result<T>);
      this.sqlite.exec('COMMIT');
      return results;
    } catch (error) {
      this.sqlite.exec('ROLLBACK');
      throw error;
    }
  }

  exec(sql: string): void {
    this.sqlite.exec(sql);
  }

  /** A database with every migration in migrations/ applied, in order. */
  static migrated(): NodeD1 {
    const db = new NodeD1();
    const dir = new URL('../../migrations/', import.meta.url);
    for (const file of fs.readdirSync(dir).filter((f) => /^\d{4}_.*\.sql$/.test(f)).sort()) {
      db.exec(fs.readFileSync(new URL(file, dir), 'utf8'));
    }
    return db;
  }
}
