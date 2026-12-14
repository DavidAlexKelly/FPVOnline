/** Cloudflare Worker entry: the leaderboard API backed by D1. */
import type { D1Database, R2Bucket } from "@cloudflare/workers-types";
import { r2 } from "./storage";
import { createApp } from "./app";
import { d1 } from "./db";

export interface Env {
  DB: D1Database;
  /** Baked worlds of real-world tracks. */
  STORAGE: R2Bucket;
  /** Secret for the admin endpoints: `wrangler secret put ADMIN_TOKEN`. */
  ADMIN_TOKEN?: string;
  /** The app's origin for CORS, e.g. https://fpvonline.pages.dev. */
  APP_ORIGIN?: string;
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    return createApp({
      db: d1(env.DB),
      blobs: r2(env.STORAGE),
      ...(env.APP_ORIGIN ? { origin: env.APP_ORIGIN } : {}),
      ...(env.ADMIN_TOKEN ? { adminToken: env.ADMIN_TOKEN } : {}),
    })(req);
  },
};
