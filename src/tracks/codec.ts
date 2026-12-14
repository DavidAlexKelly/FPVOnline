/** Tracks as files, links and ids. */
import { gunzip, gzip } from "../online/compress";
import type { Track } from "./track";

/** Stable JSON: keys sorted, numbers rounded to the millimetre (so the same track always hashes the same). */
export function canonicalJson(value: unknown): string {
  const norm = (v: unknown): unknown => {
    if (typeof v === "number") return Number.isInteger(v) ? v : Math.round(v * 1000) / 1000;
    if (Array.isArray(v)) return v.map(norm);
    if (v && typeof v === "object") {
      return Object.fromEntries(
        Object.keys(v as object)
          .sort()
          .filter((k) => (v as Record<string, unknown>)[k] !== undefined)
          .map((k) => [k, norm((v as Record<string, unknown>)[k])]),
      );
    }
    return v;
  };
  return JSON.stringify(norm(value));
}

/** Content id of a track (what it is, not who saved it when): 16 hex digits. */
export function trackHash(track: Track, worldHash = ""): string {
  const { id: _id, created: _c, thumbnail: _t, author: _a, ...content } = track;
  void _id;
  void _c;
  void _t;
  void _a;
  const bytes = new TextEncoder().encode(canonicalJson(content) + worldHash);
  let a = 0x811c9dc5;
  let b = 0x9e3779b9 ^ 0x01000193;
  for (const x of bytes) {
    a = Math.imul(a ^ x, 0x01000193);
    b = Math.imul(b ^ x, 0x01000193) ^ (b >>> 15);
  }
  return (a >>> 0).toString(16).padStart(8, "0") + (b >>> 0).toString(16).padStart(8, "0");
}

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

export function toBase64url(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i]! << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    out += B64[(n >> 18) & 63]! + B64[(n >> 12) & 63]!;
    if (i + 1 < bytes.length) out += B64[(n >> 6) & 63]!;
    if (i + 2 < bytes.length) out += B64[n & 63]!;
  }
  return out;
}

export function fromBase64url(s: string): Uint8Array {
  const out = new Uint8Array(Math.floor((s.length * 3) / 4));
  let o = 0;
  for (let i = 0; i < s.length; i += 4) {
    const v = [0, 1, 2, 3].map((k) => (i + k < s.length ? B64.indexOf(s[i + k]!) : 0));
    if (v.some((x) => x < 0)) throw new Error("bad link");
    const n = (v[0]! << 18) | (v[1]! << 12) | (v[2]! << 6) | v[3]!;
    if (o < out.length) out[o++] = (n >> 16) & 255;
    if (o < out.length) out[o++] = (n >> 8) & 255;
    if (o < out.length) out[o++] = n & 255;
  }
  return out;
}

/** A track as a URL-safe string (gzipped JSON): small tracks fit in a link. Real-world tracks need the server. */
export async function encodeTrack(track: Track): Promise<string> {
  const { thumbnail: _t, ...rest } = track;
  void _t;
  return toBase64url(await gzip(new TextEncoder().encode(JSON.stringify(rest))));
}

export async function decodeTrack(code: string): Promise<Track> {
  return JSON.parse(new TextDecoder().decode(await gunzip(fromBase64url(code)))) as Track;
}

/** `.fpvtrack` files: the same JSON, pretty-printed (with the thumbnail). */
export const trackFile = (track: Track) => new Blob([JSON.stringify(track, null, 2)], { type: "application/json" });

/** Plain base64 (for files), in chunks so big arrays don't overflow the call stack. */
export function bytesToBase64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export function base64ToBytes(b64: string): Uint8Array {
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}
