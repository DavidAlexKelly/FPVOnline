import { useEffect, useState } from "react";
import { loadTrack, type LoadedTrack } from "../tracks/client";

/** Load a track by id: undefined while loading, null if not found. */
export function useTrack(id: string): LoadedTrack | null | undefined {
  const [loaded, setLoaded] = useState<LoadedTrack | null | undefined>(undefined);
  useEffect(() => {
    let cancelled = false;
    setLoaded(undefined);
    loadTrack(id).then(
      (t) => !cancelled && setLoaded(t),
      () => !cancelled && setLoaded(null),
    );
    return () => {
      cancelled = true;
    };
  }, [id]);
  return loaded;
}
