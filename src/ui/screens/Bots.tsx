import { useState } from "react";
import { go } from "../../app/route";
import { store } from "../../app/store";
import { findCourse, getMap } from "../../maps";
import { botRace } from "../../game/modes";
import { Session } from "../../game/session";
import { FlightView } from "../FlightView";
import { fmtTime } from "../common";
import { track } from "../../app/analytics";

export function Bots(props: { mapId: string; course: string; count: number; skill: number }) {
  const map = getMap(props.mapId);
  const course = map && findCourse(props.mapId, props.course);
  const [result, setResult] = useState<{
    place: number;
    time: number;
    field: { name: string; time: number | null }[];
  } | null>(null);
  const [attempt, setAttempt] = useState(0);
  if (!map || !course) return <div className="screen">That course doesn't exist.</div>;
  const spread: [number, number] = [Math.max(0.05, props.skill - 0.2), Math.min(1, props.skill + 0.1)];
  return (
    <FlightView
      key={attempt}
      create={(host) => {
        const p = store.get();
        track(`bots:${map.id}`);
        const session = new Session({ host, map, course, settings: p.settings, setup: p.setup });
        const mode = botRace(session, {
          course,
          count: props.count,
          skill: spread,
          onFinish: (place, time, field) => setResult({ place, time, field }),
        });
        return { session, mode };
      }}
      onExit={() => go({ name: "races" })}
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
              <button onClick={() => go({ name: "races" })}>Back to races</button>
            </div>
          </div>
        )
      }
    />
  );
}
