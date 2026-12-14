import { useEffect, useState } from "react";
import { go } from "../../app/route";
import { droneClass, store, useProfile } from "../../app/store";
import { raceMode, type RaceResult } from "../../game/modes";
import { createTrackSession } from "../../game/trackSession";
import { FlightView } from "../FlightView";
import { classNames, download, fmtTime } from "../common";
import { decodeGhost, type Ghost } from "@fpvdronejs/core/race";
import { getBlob, putBlob } from "../../app/blobs";
import { fetchRun, online, submitRun, trackAction, type SubmitResult } from "../../online/api";
import { ghostFromReplay } from "../../game/replay";
import { track as trackEvent } from "../../app/analytics";
import { slugify, trackBoardKey, type Track } from "../../tracks";
import type { LoadedTrack } from "../../tracks/client";
import { useTrack } from "../useTrack";

/** A time trial on any track: countdown, gates, splits; your best ghost; results with leaderboard submission. */
export function Race(props: { trackId: string; ghostRun?: string; onBack?: () => void }) {
  const loaded = useTrack(props.trackId);
  if (loaded === undefined) return <div className="loading">Loading track…</div>;
  if (loaded === null)
    return (
      <div className="screen">
        <main>
          <p>That track couldn't be found.</p>
          <button onClick={() => go({ name: "races" })}>Back</button>
        </main>
      </div>
    );
  return (
    <RaceOn
      loaded={loaded}
      {...(props.ghostRun ? { ghostRun: props.ghostRun } : {})}
      {...(props.onBack ? { onBack: props.onBack } : {})}
    />
  );
}

/** Best-time key: track and drone class. */
export const bestKey = (track: Track, cls: string | null) => `${trackBoardKey(track)}|${cls ?? "custom"}`;

export function RaceOn({
  loaded,
  ghostRun,
  onBack,
  practice,
}: {
  loaded: LoadedTrack;
  ghostRun?: string;
  onBack?: () => void;
  practice?: boolean;
}) {
  const { track } = loaded;
  const profile = useProfile();
  const cls = droneClass(profile.setup);
  const key = bestKey(track, cls);
  const [ghost, setGhost] = useState<Ghost | null | undefined>(undefined);
  const [result, setResult] = useState<RaceResult | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [previousBest, setPreviousBest] = useState<number | null>(null);
  const exit = onBack ?? (() => go(track.id.includes("/") ? { name: "races" } : { name: "track", id: track.id }));
  // Published tracks (and built-ins) go on boards; drafts are practice.
  const eligible = !!cls && !practice && loaded.source !== "draft";

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (ghostRun) {
        const bytes = await fetchRun(ghostRun);
        if (bytes) return ghostFromReplay(bytes);
      }
      const blob = await getBlob(`ghost:${key}`);
      return blob ? decodeGhost(blob) : null;
    })().then(
      (g) => !cancelled && setGhost(g),
      () => !cancelled && setGhost(null),
    );
    return () => {
      cancelled = true;
    };
  }, [key, ghostRun, attempt]);

  if (ghost === undefined) return <div className="loading">Loading…</div>;

  const onFinish = (r: RaceResult) => {
    const best = store.get().bests[key];
    setPreviousBest(best?.time ?? null);
    trackEvent(`race:finish:${trackBoardKey(track)}`);
    if (loaded.source === "published") void trackAction(track.id, "play", store.get().pilotId);
    if (!best || r.totalTime < best.time) {
      void putBlob(`ghost:${key}`, r.ghost);
      void putBlob(`replay:${key}`, r.replay);
      store.update((p) => {
        p.bests[key] = { time: r.totalTime, date: new Date().toISOString(), blob: key };
      });
    }
    setResult(r);
  };

  return (
    <FlightView
      key={attempt}
      create={(host) => {
        const p = store.get();
        trackEvent(`race:start:${trackBoardKey(track)}`, true);
        const session = createTrackSession(host, loaded, p.settings, p.setup);
        const mode = raceMode(session, {
          course: track.course,
          ghost,
          info: {
            track: track.id,
            class: cls ?? "custom",
            pilot: p.settings.pilotName || "Pilot",
            pilotId: p.pilotId,
            ...(p.settings.group ? { group: p.settings.group } : {}),
          },
          onFinish,
        });
        return { session, mode };
      }}
      onExit={exit}
      help="Arm to start · Esc menu · R restart · V camera"
      panel={
        result && (
          <Results
            result={result}
            previousBest={previousBest}
            eligible={eligible}
            practice={!!practice || loaded.source === "draft"}
            courseName={track.name}
            cls={cls}
            onRetry={() => {
              setResult(null);
              setAttempt((a) => a + 1);
            }}
            onBoard={() => go({ name: "boards", track: trackBoardKey(track).replace(/^track\//, "") })}
            onExit={exit}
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
  practice: boolean;
  courseName: string;
  cls: string | null;
  onRetry(): void;
  onBoard(): void;
  onExit(): void;
}) {
  const { result } = props;
  const [submit, setSubmit] = useState<SubmitResult | "sending" | null>(null);
  const pb = props.previousBest === null || result.totalTime < props.previousBest;
  const profile = useProfile();
  const send = async () => {
    setSubmit("sending");
    setSubmit(await submitRun(result.replay, result.totalTime));
  };
  const file = slugify(props.courseName);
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
        <button onClick={() => download(result.ghost, `${file}-${result.totalTime.toFixed(2)}.ghost`)}>
          Save ghost
        </button>
        <button onClick={() => download(result.replay, `${file}-${result.totalTime.toFixed(2)}.fpvreplay`)}>
          Save replay
        </button>
        {props.eligible && online() && <button onClick={props.onBoard}>Leaderboard</button>}
        <button onClick={props.onExit}>{props.practice ? "Back" : "Done"}</button>
      </div>
      {typeof submit === "object" && submit && !submit.ok && <p className="error">{submit.reason}</p>}
      {typeof submit === "object" && submit?.ok && submit.id && (
        <p className="muted">
          Share: <code>{`${location.origin}${location.pathname}#/run/${submit.id}`}</code>
        </p>
      )}
      {props.practice && <p className="muted">Practice run: publish the track to race it on a leaderboard.</p>}
      {!props.practice && !props.cls && (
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
