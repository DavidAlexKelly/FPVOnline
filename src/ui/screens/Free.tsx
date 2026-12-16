import { go } from "../../app/route";
import { store } from "../../app/store";
import { getMap, maps } from "../../maps";
import { freeFlight } from "../../game/modes";
import { Session } from "../../game/session";
import { FlightView } from "../FlightView";
import { track } from "../../app/analytics";
import { liveWind } from "../../world/weather";

/** Free flight on a hand-built map: no clock, any spawn, live weather if you like. */
export function Free({ mapId }: { mapId: string }) {
  const map = getMap(mapId) ?? maps[0]!;
  return (
    <FlightView
      key={map.id}
      create={(host) => {
        const p = store.get();
        track(`free:${map.id}`);
        // The map's first course is set up for practice.
        const session = new Session({
          host,
          map,
          course: map.courses[0],
          settings: p.settings,
          setup: p.setup,
          crashDisarms: false,
          worker: p.settings.workerPhysics,
        });
        const mode = freeFlight(session, map.spawns);
        if (p.settings.liveWind) {
          // Today's wind where you are (or London, if location isn't shared), applied when it arrives.
          void here().then(([lng, lat]) =>
            liveWind(lng, lat).then((w) => {
              if (!w) return;
              session.setWind(w);
              session.flash(`LIVE WIND ${w.speed.toFixed(0)} M/S`, 3);
            }),
          );
        }
        return { session, mode };
      }}
      onExit={() => go({ name: "menu" })}
      pauseItems={[
        { label: "Next spawn point", action: (h) => (h.mode as ReturnType<typeof freeFlight>).nextSpawn() },
        ...maps
          .filter((m) => m.id !== map.id)
          .map((m) => ({ label: `Go to ${m.name}`, action: () => go({ name: "free", map: m.id }) })),
      ]}
      onKey={(code, h) => {
        if (code === "KeyN") (h.mode as ReturnType<typeof freeFlight>).nextSpawn();
      }}
      help="Esc menu · V camera · N next spawn · R reset · hold X to flip over"
    />
  );
}

function here(): Promise<[number, number]> {
  const london: [number, number] = [-0.1276, 51.5072];
  return new Promise((resolve) => {
    if (!navigator.geolocation) return resolve(london);
    const t = setTimeout(() => resolve(london), 4000);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        clearTimeout(t);
        resolve([p.coords.longitude, p.coords.latitude]);
      },
      () => {
        clearTimeout(t);
        resolve(london);
      },
      { maximumAge: 3600_000, timeout: 4000 },
    );
  });
}
