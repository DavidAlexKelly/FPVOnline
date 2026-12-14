/** Start a new track: on a map, on flat ground, anywhere in the real world, or from a template. */
import { useEffect, useRef, useState } from "react";
import type maplibregl from "maplibre-gl";
import { go } from "../../app/route";
import { store } from "../../app/store";
import { maps } from "../../maps";
import { newTrack, type FlatGround, type Track } from "../../tracks";
import { saveDraft } from "../../tracks/client";
import { templates } from "../../editor/templates";
import { Screen } from "../common";
import { track as trackEvent } from "../../app/analytics";
import type * as WorldModuleNs from "../../world/world";

type WorldModule = typeof WorldModuleNs;

const author = () => {
  const p = store.get();
  return { name: p.settings.pilotName || "Pilot", pilotId: p.pilotId };
};

async function start(t: Track) {
  await saveDraft(t);
  trackEvent(`editor:new:${t.base.kind}`);
  go({ name: "editor", id: t.id });
}

export function Create() {
  const [size, setSize] = useState(300);
  const [ground, setGround] = useState<FlatGround>("grass");
  const [real, setReal] = useState(false);
  if (real) return <RealPicker onBack={() => setReal(false)} />;
  return (
    <Screen title="Create a track" back={{ name: "races" }}>
      <section className="panel">
        <h2>On a map</h2>
        <div className="cards">
          {maps.map((m) => (
            <button
              key={m.id}
              className="card"
              onClick={() =>
                void start(newTrack({ kind: "map", mapId: m.id }, author(), `My ${m.name.replace(/^The /, "")} track`))
              }
            >
              <strong>{m.name}</strong>
              <span className="muted">{m.blurb}</span>
            </button>
          ))}
        </div>
      </section>
      <section className="panel">
        <h2>Flat ground</h2>
        <p className="muted">An empty field to fill with gates and obstacles.</p>
        <div className="row">
          <label>
            Size: <b>{size} m</b>
            <input
              type="range"
              min={100}
              max={1000}
              step={50}
              value={size}
              onChange={(e) => setSize(Number(e.target.value))}
            />
          </label>
          <label>
            Ground
            <select value={ground} onChange={(e) => setGround(e.target.value as FlatGround)}>
              <option value="grass">Grass</option>
              <option value="tarmac">Tarmac</option>
              <option value="sand">Sand</option>
              <option value="snow">Snow</option>
            </select>
          </label>
          <button
            className="primary"
            onClick={() => void start(newTrack({ kind: "flat", size, ground }, author(), "My track"))}
          >
            Start
          </button>
        </div>
      </section>
      <section className="panel">
        <h2>Real world</h2>
        <p className="muted">Pick a spot anywhere on Earth and lay out a course over the real terrain and buildings.</p>
        <button className="primary" onClick={() => setReal(true)}>
          Choose a place
        </button>
      </section>
      <section className="panel">
        <h2>Templates</h2>
        <div className="cards">
          {templates.map((t) => (
            <button key={t.id} className="card" onClick={() => void start(t.make(author()))}>
              <strong>{t.name}</strong>
              <span className="muted">{t.blurb}</span>
            </button>
          ))}
        </div>
      </section>
    </Screen>
  );
}

function RealPicker({ onBack }: { onBack(): void }) {
  const el = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const [picked, setPicked] = useState<{ lng: number; lat: number } | null>(null);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<{ name: string; lng: number; lat: number }[]>([]);
  const [look, setLook] = useState(store.get().settings.mapLook);
  const marker = useRef<maplibregl.Marker | null>(null);
  const world = useRef<WorldModule | null>(null);

  useEffect(() => {
    let disposed = false;
    void import("../../world/world").then(async (w) => {
      if (disposed || !el.current) return;
      world.current = w;
      const maplibre = (await import("maplibre-gl")).default;
      const map = w.createWorldMap(el.current, w.featuredPlaces[4], { look });
      mapRef.current = map;
      map.on("click", (e) => {
        setPicked({ lng: e.lngLat.lng, lat: e.lngLat.lat });
        marker.current?.remove();
        marker.current = new maplibre.Marker({ color: "#ff7a3a" }).setLngLat(e.lngLat).addTo(map);
      });
    });
    return () => {
      disposed = true;
      mapRef.current?.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (query.trim().length < 3 || !world.current) return setResults([]);
    const ctrl = new AbortController();
    const t = setTimeout(
      () => void world.current!.searchPlaces(query, ctrl.signal).then(setResults, () => undefined),
      300,
    );
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [query]);

  return (
    <div className="world">
      <div className="world-map" ref={el} />
      <div className="panel world-picker">
        <div className="row">
          <button className="back" onClick={onBack} aria-label="Back">
            ←
          </button>
          <h2>Where's your track?</h2>
        </div>
        <input
          placeholder="Search a place…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="Search a place"
        />
        <ul className="places">
          {results.map((p) => (
            <li key={`${p.lng},${p.lat}`}>
              <button className="link" onClick={() => mapRef.current?.flyTo({ center: [p.lng, p.lat], zoom: 16 })}>
                {p.name}
              </button>
            </li>
          ))}
        </ul>
        <label>
          Map
          <select
            value={look}
            onChange={(e) => {
              const l = e.target.value as typeof look;
              setLook(l);
              if (world.current) mapRef.current?.setStyle(world.current.styleFor(l));
            }}
          >
            <option value="satellite">Satellite</option>
            <option value="streets">Streets</option>
            <option value="light">Light</option>
          </select>
        </label>
        <p className="muted">Click the map where the start line should be. Tracks can span up to 2 × 2 km.</p>
        {picked && (
          <button
            className="primary"
            onClick={() =>
              void start(
                newTrack(
                  { kind: "real", origin: picked, look, world: "", area: { min: [0, 0], max: [0, 0] } },
                  author(),
                  "My real-world track",
                ),
              )
            }
          >
            Build here
          </button>
        )}
      </div>
    </div>
  );
}
