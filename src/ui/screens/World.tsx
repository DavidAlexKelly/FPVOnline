import { useEffect, useRef, useState } from "react";
import type maplibregl from "maplibre-gl";
import { go } from "../../app/route";
import { store } from "../../app/store";
import {
  createWorldMap,
  featuredPlaces,
  flyAt,
  mapLooks,
  searchPlaces,
  styleFor,
  type MapLook,
  type Place,
  type WorldFlight,
} from "../../world/world";
import { track } from "../../app/analytics";

/** Pick a place on the real map, then fly there. Esc comes back to the map. */
export function World() {
  const mapEl = useRef<HTMLDivElement>(null);
  const hostEl = useRef<HTMLDivElement>(null);
  const map = useRef<maplibregl.Map | null>(null);
  const flight = useRef<WorldFlight | null>(null);
  const [picked, setPicked] = useState<Place | null>(null);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Place[]>([]);
  const [state, setState] = useState<"pick" | "loading" | "flying">("pick");
  const [error, setError] = useState<string | null>(null);
  const [windText, setWindText] = useState("");
  const [look, setLook] = useState<MapLook>(store.get().settings.mapLook);
  const changeLook = (l: MapLook) => {
    setLook(l);
    store.settings({ mapLook: l });
    map.current?.setStyle(styleFor(l));
  };

  useEffect(() => {
    if (!mapEl.current) return;
    let m: maplibregl.Map;
    try {
      m = createWorldMap(mapEl.current, undefined, {
        lowQuality: store.get().settings.lowQuality,
        look: store.get().settings.mapLook,
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return;
    }
    map.current = m;
    m.on("click", (e) => {
      if (flight.current) return;
      setPicked({
        name: `${e.lngLat.lat.toFixed(4)}, ${e.lngLat.lng.toFixed(4)}`,
        lng: e.lngLat.lng,
        lat: e.lngLat.lat,
      });
    });
    m.on("error", (e) => console.warn("map", e.error?.message));
    return () => {
      flight.current?.dispose();
      m.remove();
    };
  }, []);

  useEffect(() => {
    if (query.trim().length < 3) return setResults([]);
    const ctrl = new AbortController();
    const t = setTimeout(() => void searchPlaces(query, ctrl.signal).then(setResults, () => undefined), 300);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [query]);

  const fly = async (place: Place) => {
    const m = map.current;
    if (!m || !hostEl.current) return;
    setState("loading");
    setError(null);
    track("world:fly");
    m.jumpTo({ center: [place.lng, place.lat], zoom: 16, pitch: 60 });
    try {
      await new Promise<void>((r) => (m.loaded() ? r() : m.once("idle", () => r())));
      const p = store.get();
      const f = await flyAt(m, hostEl.current, place, p.settings, p.setup);
      flight.current = f;
      setWindText(f.wind ? `Live wind ${f.wind.speed.toFixed(1)} m/s from ${Math.round(f.wind.from)}°` : "");
      setState("flying");
      const loop = (now: number) => {
        if (flight.current !== f) return;
        f.frame(now);
        requestAnimationFrame(loop);
      };
      requestAnimationFrame(loop);
    } catch (e) {
      console.error(e);
      setError("Couldn't load the terrain here. Check your connection and try again.");
      setState("pick");
    }
  };

  const land = () => {
    flight.current?.dispose();
    flight.current = null;
    setState("pick");
    map.current?.easeTo({ pitch: 45, zoom: 14 });
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (state !== "flying") return;
      if (e.code === "Escape") land();
      if (e.code === "KeyV") flight.current?.cycleView();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <div className="world">
      <div className="world-map" ref={mapEl} />
      <div className="world-host" ref={hostEl} />
      {state === "pick" && (
        <div className="panel world-picker">
          <div className="row">
            <button className="back" onClick={() => go({ name: "menu" })} aria-label="Back">
              ←
            </button>
            <h2>Fly anywhere</h2>
          </div>
          <div className="segmented" role="radiogroup" aria-label="Map">
            {mapLooks.map((l) => (
              <button
                key={l.id}
                role="radio"
                aria-checked={look === l.id}
                className={look === l.id ? "on" : ""}
                onClick={() => changeLook(l.id)}
              >
                {l.label}
              </button>
            ))}
          </div>
          <input
            placeholder="Search a place…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Search a place"
          />
          <ul className="places">
            {(results.length ? results : featuredPlaces).map((p) => (
              <li key={`${p.lng},${p.lat}`}>
                <button
                  className="link"
                  onClick={() => {
                    setPicked(p);
                    map.current?.flyTo({ center: [p.lng, p.lat], zoom: 14 });
                  }}
                >
                  {p.name}
                </button>
              </li>
            ))}
          </ul>
          <p className="muted">Or click the map to choose a spot.</p>
          {picked && (
            <div className="row">
              <span>{picked.name}</span>
              <button className="primary" onClick={() => void fly(picked)}>
                Fly here
              </button>
            </div>
          )}
          <label>
            3D buildings drawn up to
            <select
              defaultValue={store.get().settings.buildingDistance}
              onChange={(e) => store.settings({ buildingDistance: e.target.value as "near" | "medium" | "far" })}
            >
              <option value="near">350 m (fastest)</option>
              <option value="medium">700 m</option>
              <option value="far">As far as the map loads</option>
            </select>
          </label>
          <label className="check">
            <input
              type="checkbox"
              defaultChecked={store.get().settings.liveWind}
              onChange={(e) => store.settings({ liveWind: e.target.checked })}
            />{" "}
            Live wind (Open-Meteo)
          </label>
          {error && <p className="error">{error}</p>}
        </div>
      )}
      {state === "loading" && <div className="loading">Loading terrain…</div>}
      {state === "flying" && (
        <div className="flight-help">Esc back to the map · V camera · R reset {windText && `· ${windText}`}</div>
      )}
    </div>
  );
}
