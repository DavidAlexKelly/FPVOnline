/** Captions for sound cues (arming, crashes, gates, countdowns), shown when captions are on. */
type Listener = (text: string) => void;
const listeners = new Set<Listener>();

export function cue(text: string) {
  listeners.forEach((l) => l(text));
}

export function onCue(l: Listener): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}
