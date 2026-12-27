// The few Cloudflare types the API uses, written out so no extra type package is needed. They match
// the D1 client API (https://developers.cloudflare.com/d1/worker-api/) for the calls made here, and
// scripts/tests/d1-shim.ts implements the same shape over node:sqlite for the unit tests.

export type D1Value = string | number | null;

export type D1Result<T = Record<string, unknown>> = {
  results: T[];
  success: boolean;
  meta: { changes: number; last_row_id: number };
};

export interface D1PreparedStatement {
  bind(...values: D1Value[]): D1PreparedStatement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<D1Result<T>>;
  run(): Promise<D1Result>;
}

export interface D1Database {
  prepare(query: string): D1PreparedStatement;
  /** Runs the statements in one transaction: all of them, or none. */
  batch<T = Record<string, unknown>>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]>;
}

/** Bindings and secrets of the Pages project (wrangler.toml, written at deploy time; see README). */
export type Env = {
  /** Missing where the deploy has no database: every /api route then answers 503. */
  DB?: D1Database;
  /** Secret key for hashing IP addresses in the rate limits (Pages secret). See server/rateLimit.ts. */
  IP_HASH_SECRET?: string;
};

/** What a Pages Function receives (only the parts used here). */
export type PagesContext = {
  request: Request;
  env: Env;
  waitUntil?: (promise: Promise<unknown>) => void;
};
