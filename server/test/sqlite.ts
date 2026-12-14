import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import type * as NodeSqlite from "node:sqlite";
import type { Db } from "../src/db";

/** An in-memory SQLite database with the production schema, behind the same interface as D1. */
// Loaded with require: Vite doesn't know node:sqlite is a built-in yet.
const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite") as typeof NodeSqlite;

export function sqliteDb(): Db {
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync(new URL("../schema.sql", import.meta.url), "utf8"));
  const norm = (params: unknown[]) => params.map((p) => (p === undefined ? null : p)) as never[];
  return {
    async run(sql, ...params) {
      db.prepare(sql).run(...norm(params));
    },
    async all<T>(sql: string, ...params: unknown[]) {
      return db.prepare(sql).all(...norm(params)) as T[];
    },
    async first<T>(sql: string, ...params: unknown[]) {
      return (db.prepare(sql).get(...norm(params)) as T | undefined) ?? null;
    },
  };
}
