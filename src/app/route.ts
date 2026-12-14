/** Screens addressed by the URL hash, so races, runs and setups can be shared as links. */
import { useEffect, useState } from "react";

export type Route =
  | { name: "menu" }
  | { name: "welcome" }
  | { name: "free"; map: string }
  | { name: "races" }
  /** `track`: a built-in id ("field/meadow-loop") or a track's id. */
  | { name: "race"; track: string; ghost?: string }
  | { name: "bots"; track: string; count: number; skill: number }
  | { name: "school" }
  | { name: "training"; id: string }
  | { name: "world" }
  | { name: "settings" }
  | { name: "radio" }
  | { name: "drone"; setup?: string }
  | { name: "boards"; track?: string; group?: string }
  | { name: "tracks"; tab?: "mine" | "community" }
  | { name: "track"; id: string }
  | { name: "create" }
  | { name: "editor"; id: string }
  | { name: "shared"; code: string }
  | { name: "replay"; source: "local" | "online"; id: string }
  | { name: "tunelab" };

export function parseRoute(hash: string): Route {
  const [path = "", query = ""] = hash.replace(/^#\/?/, "").split("?");
  const q = new URLSearchParams(query);
  const parts = path.split("/").filter(Boolean).map(decodeURIComponent);
  const [head, a, b] = parts;
  switch (head) {
    case "welcome":
      return { name: "welcome" };
    case "free":
      return { name: "free", map: a ?? "field" };
    case "races":
      return { name: "races" };
    case "race":
      if (a) return { name: "race", track: b ? `${a}/${b}` : a, ...(q.get("ghost") ? { ghost: q.get("ghost")! } : {}) };
      return { name: "races" };
    case "bots":
      if (a)
        return {
          name: "bots",
          track: b ? `${a}/${b}` : a,
          count: Number(q.get("count") ?? 4),
          skill: Number(q.get("skill") ?? 0.6),
        };
      return { name: "races" };
    case "tracks":
      return { name: "tracks", tab: a === "community" ? "community" : "mine" };
    case "track":
      if (q.get("t")) return { name: "shared", code: q.get("t")! };
      if (a) return { name: "track", id: b ? `${a}/${b}` : a };
      return { name: "tracks" };
    case "create":
      return { name: "create" };
    case "editor":
      if (a) return { name: "editor", id: a };
      return { name: "create" };
    case "school":
      return a ? { name: "training", id: a } : { name: "school" };
    case "world":
      return { name: "world" };
    case "settings":
      return { name: "settings" };
    case "radio":
      return { name: "radio" };
    case "drone":
      return { name: "drone", ...(q.get("setup") ? { setup: q.get("setup")! } : {}) };
    case "boards":
      return {
        name: "boards",
        ...(a ? { track: b ? `${a}/${b}` : a } : {}),
        ...(q.get("group") ? { group: q.get("group")! } : {}),
      };
    case "run":
      if (a) return { name: "replay", source: "online", id: a };
      return { name: "menu" };
    case "replay":
      if (a) return { name: "replay", source: "local", id: a };
      return { name: "menu" };
    case "tunelab":
      return { name: "tunelab" };
    default:
      return { name: "menu" };
  }
}

export function routeHash(r: Route): string {
  const e = encodeURIComponent;
  const path = (id: string) => id.split("/").map(e).join("/");
  switch (r.name) {
    case "menu":
      return "#/";
    case "welcome":
      return "#/welcome";
    case "free":
      return `#/free/${e(r.map)}`;
    case "races":
      return "#/races";
    case "race":
      return `#/race/${path(r.track)}${r.ghost ? `?ghost=${e(r.ghost)}` : ""}`;
    case "bots":
      return `#/bots/${path(r.track)}?count=${r.count}&skill=${r.skill}`;
    case "tracks":
      return `#/tracks${r.tab === "community" ? "/community" : ""}`;
    case "track":
      return `#/track/${path(r.id)}`;
    case "create":
      return "#/create";
    case "editor":
      return `#/editor/${e(r.id)}`;
    case "shared":
      return `#/track?t=${r.code}`;
    case "school":
      return "#/school";
    case "training":
      return `#/school/${e(r.id)}`;
    case "world":
      return "#/world";
    case "settings":
      return "#/settings";
    case "radio":
      return "#/radio";
    case "drone":
      return `#/drone${r.setup ? `?setup=${e(r.setup)}` : ""}`;
    case "boards":
      return `#/boards${r.track ? `/${path(r.track)}` : ""}${r.group ? `?group=${e(r.group)}` : ""}`;
    case "replay":
      return r.source === "online" ? `#/run/${e(r.id)}` : `#/replay/${e(r.id)}`;
    case "tunelab":
      return "#/tunelab";
  }
}

export function go(r: Route) {
  location.hash = routeHash(r);
}

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parseRoute(location.hash));
  useEffect(() => {
    const on = () => setRoute(parseRoute(location.hash));
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  return route;
}

/** Course names in URLs: "Meadow Loop" ↔ "meadow-loop". */
export const slug = (name: string) => name.toLowerCase().replace(/\s+/g, "-");
