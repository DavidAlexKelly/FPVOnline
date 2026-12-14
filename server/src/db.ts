import type { D1Database } from "@cloudflare/workers-types";
/** The few queries the API needs, against a minimal database interface that D1 (and SQLite in tests) satisfy. */
export interface Db {
  run(sql: string, ...params: unknown[]): Promise<void>;
  all<T>(sql: string, ...params: unknown[]): Promise<T[]>;
  first<T>(sql: string, ...params: unknown[]): Promise<T | null>;
}

/** Adapter for a Cloudflare D1 binding. */
export function d1(db: D1Database): Db {
  return {
    async run(sql, ...params) {
      await db
        .prepare(sql)
        .bind(...params)
        .run();
    },
    async all<T>(sql: string, ...params: unknown[]) {
      return (
        await db
          .prepare(sql)
          .bind(...params)
          .all<T>()
      ).results;
    },
    async first<T>(sql: string, ...params: unknown[]) {
      return (
        (await db
          .prepare(sql)
          .bind(...params)
          .first<T>()) ?? null
      );
    },
  };
}

export interface RunRow {
  id: string;
  board: string;
  class: string;
  physics: number;
  pilot: string;
  pilot_id: string;
  grp: string | null;
  total_time: number;
  best_lap: number;
  laps: string;
  created_at: number;
}
