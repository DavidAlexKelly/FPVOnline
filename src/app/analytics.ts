/**
 * Privacy-friendly usage counts: an event name only (no ids, no cookies, nothing personal), sent to the
 * leaderboard server, which keeps daily totals. Off when the pilot turns it off in settings.
 */
import { API_URL } from "../online/api";
import { store } from "./store";

const sent = new Set<string>();

export function track(event: string, once = false) {
  if (!API_URL || !store.get().settings.analytics) return;
  if (!/^[a-z0-9:/_-]{1,64}$/.test(event)) return;
  if (once && sent.has(event)) return;
  sent.add(event);
  try {
    navigator.sendBeacon?.(`${API_URL}/api/events`, event);
  } catch {
    // ignore
  }
}
