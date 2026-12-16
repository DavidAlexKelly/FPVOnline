import { useState } from "react";
import { go } from "../../app/route";
import { store } from "../../app/store";
import { botRace } from "../../game/modes";
import { createTrackSession } from "../../game/trackSession";
import { FlightView } from "../FlightView";
import { fmtTime } from "../common";
import { track as trackEvent } from "../../app/analytics";
import { useTrack } from "../useTrack";

export function Bots(props: { trackId: string; count: number; skill: number }) {
  const loaded = useTrack(props.trackId);
  const [result, setResult] = useState<{
    place: number;
    time: number;
    field: { name: string; time: number | null }[];
  } | null>(null);
  const [attempt, setAttempt] = useState(0);
  if (loaded === undefined) return <div className="loading">Loading track…</div>;
  if (loaded === null) return <div className="screen">That track couldn't be found.</div>;
  const spread: [number, number] = [Math.max(0.05, props.skill - 0.2), Math.min(1, props.skill + 0.1)];
  const back = () => go(loaded.track.id.includes("/") ? { name: "races" } : { name: "track", id: loaded.track.id });
  return (
    <FlightView
      key={attempt}
      create={(host) => {
        const p = store.get();
        trackEvent(`bots:${loaded.track.base.kind}`);
        const session = createTrackSession(host, loaded, p.settings, p.setup);
        const mode = botRace(session, {
          course: loaded.track.course,
          count: props.count,
          skill: spread,
          // "Run physics in a worker" also moves the bots off the page (they then fly through you).
          ...(p.settings.workerPhysics
            ? { worker: { track: loaded.track, ...(loaded.baked ? { baked: loaded.baked } : {}) } }
            : {}),
          onFinish: (place, time, field) => setResult({ place, time, field }),
        });
        return { session, mode };
      }}
      onExit={back}
      help="Arm to start · Esc menu · R restart"
      panel={
        result && (
          <div className="panel center results">
            <h2>
              {result.place === 1
                ? "You won!"
                : `You finished ${result.place}${["st", "nd", "rd"][result.place - 1] ?? "th"}`}
            </h2>
            <div className="big-time">{fmtTime(result.time)}</div>
            <ol className="field">
              {result.field.map((f) => (
                <li key={f.name}>
                  {f.name} <span className="muted">{f.time === null ? "still racing" : fmtTime(f.time)}</span>
                </li>
              ))}
            </ol>
            <div className="row">
              <button
                className="primary"
                autoFocus
                onClick={() => {
                  setResult(null);
                  setAttempt((a) => a + 1);
                }}
              >
                Race again
              </button>
              <button onClick={back}>Back</button>
            </div>
          </div>
        )
      }
    />
  );
}
