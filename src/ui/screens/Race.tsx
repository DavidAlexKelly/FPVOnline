import { useEffect, useState } from "react";
import { go, slug } from "../../app/route";
import { droneClass, store, useProfile } from "../../app/store";
import { courseKey, findCourse, getMap } from "../../maps";
import { raceMode, type RaceResult } from "../../game/modes";
import { Session } from "../../game/session";
import { FlightView } from "../FlightView";
import { classNames, download, fmtTime } from "../common";
import { decodeGhost, type Ghost } from "@fpvdronejs/core/race";
import { getBlob, putBlob } from "../../app/blobs";
import { fetchRun, online, submitRun, type SubmitResult } from "../../online/api";
import { ghostFromReplay } from "../../game/replay";
import { track } from "../../app/analytics";

/** A time trial: countdown, gates, splits; your best ghost; results with leaderboard submission. */
export function Race(props: { mapId: string; course: string; ghostRun?: string }) {
  const map = getMap(props.mapId);
  const course = map && findCourse(props.mapId, props.course);
  const profile = useProfile();
  const cls = droneClass(profile.setup);
  const key = course && map ? courseKey(map.id, course.name) : "";
  const bestKey = `${key}|${cls ?? "custom"}`;
  const [ghost, setGhost] = useState<Ghost | null | undefined>(undefined);
  const [result, setResult] = useState<RaceResult | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [previousBest, setPreviousBest] = useState<number | null>(null);

  // Load the ghost to race: a shared run, else your own best.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (props.ghostRun) {
        const bytes = await fetchRun(props.ghostRun);
        if (bytes && map) return ghostFromReplay(bytes, map);
      }
      const blob = await getBlob(`ghost:${bestKey}`);
      return blob ? decodeGhost(blob) : null;
    })().then(
      (g) => !cancelled && setGhost(g),
      () => !cancelled && setGhost(null),
    );
    return () => {
      cancelled = true;
    };
  }, [bestKey, props.ghostRun, map, attempt]);

  if (!map || !course) {
    return (
      <div className="screen">
        <p>That course doesn't exist.</p>
        <button onClick={() => go({ name: "races" })}>Back</button>
      </div>
    );
  }
  if (ghost === undefined) return <div className="loading">Loading…</div>;

  const onFinish = (r: RaceResult) => {
    const best = store.get().bests[bestKey];
    setPreviousBest(best?.time ?? null);
    track(`race:finish:${key}`);
    if (!best || r.totalTime < best.time) {
      const id = `${bestKey}`;
      void putBlob(`ghost:${id}`, r.ghost);
      void putBlob(`replay:${id}`, r.replay);
      store.update((p) => {
        p.bests[bestKey] = { time: r.totalTime, date: new Date().toISOString(), blob: id };
      });
    }
    setResult(r);
  };

  return (
    <FlightView
      key={attempt}
      create={(host) => {
        const p = store.get();
        track(`race:start:${key}`, true);
        const session = new Session({ host, map, course, settings: p.settings, setup: p.setup });
        const mode = raceMode(session, {
          course,
          ghost,
          info: {
            map: map.id,
            course: course.name,
            class: cls ?? "custom",
            pilot: p.settings.pilotName || "Pilot",
            pilotId: p.pilotId,
            ...(p.settings.group ? { group: p.settings.group } : {}),
          },
          onFinish,
        });
        return { session, mode };
      }}
      onExit={() => go({ name: "races" })}
      help="Arm to start · Esc menu · R restart · V camera"
      panel={
        result && (
          <Results
            result={result}
            previousBest={previousBest}
            eligible={!!cls}
            courseName={course.name}
            cls={cls}
            onRetry={() => {
              setResult(null);
              setAttempt((a) => a + 1);
            }}
            onBoard={() => go({ name: "boards", map: map.id, course: slug(course.name) })}
          />
        )
      }
    />
  );
}

function Results(props: {
  result: RaceResult;
  previousBest: number | null;
  eligible: boolean;
  courseName: string;
  cls: string | null;
  onRetry(): void;
  onBoard(): void;
}) {
  const { result } = props;
  const [submit, setSubmit] = useState<SubmitResult | "sending" | null>(null);
  const pb = props.previousBest === null || result.totalTime < props.previousBest;
  const profile = useProfile();
  const send = async () => {
    setSubmit("sending");
    setSubmit(await submitRun(result.replay, result.totalTime));
  };
  return (
    <div className="panel center results">
      <h2>{props.courseName}</h2>
      <div className="big-time">{fmtTime(result.totalTime)}</div>
      {pb ? (
        <p className="accent">
          {props.previousBest === null ? "First finish!" : `New personal best (was ${fmtTime(props.previousBest)})`}
        </p>
      ) : (
        <p className="muted">
          Personal best {fmtTime(props.previousBest!)} (+{(result.totalTime - props.previousBest!).toFixed(2)})
        </p>
      )}
      <table className="laps">
        <tbody>
          {result.lapTimes.map((t, i) => (
            <tr key={i} className={t === result.bestLap ? "best" : ""}>
              <td>Lap {i + 1}</td>
              <td>{fmtTime(t)}</td>
            </tr>
          ))}
          {result.penalties > 0 && (
            <tr>
              <td>Penalties</td>
              <td>+{result.penalties} s</td>
            </tr>
          )}
        </tbody>
      </table>
      <div className="row">
        <button className="primary" onClick={props.onRetry} autoFocus>
          Retry
        </button>
        {props.eligible && online() && (
          <button onClick={send} disabled={submit === "sending" || (typeof submit === "object" && submit?.ok)}>
            {submit === "sending"
              ? "Checking run…"
              : typeof submit === "object" && submit?.ok
                ? `On the board: #${submit.rank}`
                : "Submit to leaderboard"}
          </button>
        )}
        <button
          onClick={() =>
            download(result.ghost, `${props.courseName.replace(/\s+/g, "-")}-${result.totalTime.toFixed(2)}.ghost`)
          }
        >
          Save ghost
        </button>
        <button
          onClick={() =>
            download(result.replay, `${props.courseName.replace(/\s+/g, "-")}-${result.totalTime.toFixed(2)}.fpvreplay`)
          }
        >
          Save replay
        </button>
        {online() && <button onClick={props.onBoard}>Leaderboard</button>}
      </div>
      {typeof submit === "object" && submit && !submit.ok && <p className="error">{submit.reason}</p>}
      {typeof submit === "object" && submit?.ok && submit.id && (
        <p className="muted">
          Share: <code>{`${location.origin}${location.pathname}#/run/${submit.id}`}</code>
        </p>
      )}
      {!props.eligible && (
        <p className="muted">Custom quads don't go on leaderboards: pick a stock class in Quad to compete.</p>
      )}
      {props.eligible && !profile.settings.pilotName && online() && (
        <p className="muted">
          Set your pilot name in <a href="#/settings">Settings</a> before submitting.
        </p>
      )}
      {props.cls && <p className="muted">{classNames[props.cls]}</p>}
    </div>
  );
}
