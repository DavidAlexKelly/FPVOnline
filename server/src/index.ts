/** Cloudflare Worker entry: the leaderboard API backed by D1. */
import type { D1Database } from "@cloudflare/workers-types";
import { createApp } from "./app";
import { d1 } from "./db";

export interface Env {
  DB: D1Database;
  /** The app's origin for CORS, e.g. https://fpvonline.pages.dev. */
  APP_ORIGIN?: string;
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    return createApp({ db: d1(env.DB), ...(env.APP_ORIGIN ? { origin: env.APP_ORIGIN } : {}) })(req);
  },
};
