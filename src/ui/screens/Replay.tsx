import { useEffect, useRef, useState } from "react";
import { go } from "../../app/route";
import { store } from "../../app/store";
import { getBlob } from "../../app/blobs";
import { fetchRun } from "../../online/api";
import { blackboxFromReplay, replayContext, replayDrone, type ReplayContext } from "../../game/replay";
import { replayMode, type ReplayViewer } from "../../game/modes";
import { createTrackSession } from "../../game/trackSession";
import type { FlightSession, ViewName } from "../../game/session";
import { FlightView } from "../FlightView";
import { download, fmtTime } from "../common";
import { slugify, trackBoardKey } from "../../tracks";

/** Watch a run: scrub, change speed and camera, export a blackbox log. */
export function Replay({ source, id }: { source: "local" | "online"; id: string }) {
  const [ctx, setCtx] = useState<ReplayContext | null | undefined>(undefined);
  useEffect(() => {
    void (source === "online" ? fetchRun(id) : getBlob(`replay:${id}`)).then(async (bytes) => {
      try {
        setCtx(bytes ? await replayContext(bytes) : null);
      } catch {
        setCtx(null);
      }
    });
  }, [source, id]);
  if (ctx === undefined) return <div className="loading">Loading run…</div>;
  if (ctx === null)
    return (
      <div className="screen">
        <main>
          <p>That run couldn't be found.</p>
          <button onClick={() => go({ name: "menu" })}>Menu</button>
        </main>
      </div>
    );
  return <Viewer ctx={ctx} id={id} source={source} />;
}

function Viewer({ ctx, id, source }: { ctx: ReplayContext; id: string; source: "local" | "online" }) {
  const viewer = useRef<ReplayViewer | null>(null);
  const session = useRef<FlightSession | null>(null);
  const [time, setTime] = useState(0);
  const [speed, setSpeed] = useState(1);
  const [view, setView] = useState<ViewName>("chase");
  const [dragging, setDragging] = useState<number | null>(null);
  const [playing, setPlaying] = useState(true);
  const track = ctx.loaded.track;
  useEffect(() => {
    const t = setInterval(() => {
      if (viewer.current) setTime(viewer.current.time);
      if (session.current) setPlaying(!session.current.paused);
    }, 100);
    return () => clearInterval(t);
  }, []);
  const info = ctx.replay.meta.info ?? {};
  const views: ViewName[] =
    track.base.kind === "real"
      ? ["fpv", "chase", "los"]
      : ["fpv", "chase", "follow", "orbit", "trackside", "cinematic", "los"];
  const boardId = trackBoardKey(track).replace(/^track\//, "");
  return (
    <div className="replay">
      <FlightView
        create={(host) => {
          const p = store.get();
          const s = createTrackSession(host, ctx.loaded, { ...p.settings, view: "chase" }, p.setup, {
            drone: replayDrone(ctx),
          });
          s.setView("chase");
          const mode = replayMode(s, { replay: ctx.replay, course: track.course });
          viewer.current = mode;
          session.current = s;
          return { session: s, mode };
        }}
        onExit={() => go({ name: "boards", track: boardId })}
      />
      <div className="replay-bar panel">
        <div className="row">
          <button
            onClick={() => {
              if (!session.current) return;
              session.current.paused = !session.current.paused;
              setPlaying(!session.current.paused);
            }}
          >
            {playing ? "Pause" : "Play"}
          </button>
          <input
            type="range"
            min={0}
            max={viewer.current?.duration ?? 1}
            step={0.05}
            value={dragging ?? time}
            onChange={(e) => setDragging(Number(e.target.value))}
            onPointerUp={() => {
              if (dragging !== null) viewer.current?.seek(dragging);
              setDragging(null);
            }}
            onKeyUp={() => {
              if (dragging !== null) viewer.current?.seek(dragging);
              setDragging(null);
            }}
            aria-label="Position in the run"
          />
          <span className="mono">{fmtTime(dragging ?? time)}</span>
          <select
            value={speed}
            onChange={(e) => {
              const v = Number(e.target.value);
              setSpeed(v);
              if (session.current) session.current.timeScale = v;
            }}
            aria-label="Speed"
          >
            {[0.25, 0.5, 1, 2, 4].map((v) => (
              <option key={v} value={v}>
                {v}×
              </option>
            ))}
          </select>
          <select
            value={view}
            onChange={(e) => {
              const v = e.target.value as ViewName;
              setView(v);
              session.current?.setView(v);
            }}
            aria-label="Camera"
          >
            {views.map((v) => (
              <option key={v} value={v}>
                {v}
              </option>
            ))}
          </select>
          <button onClick={() => download(blackboxFromReplay(ctx), `${slugify(track.name)}-${id.slice(0, 8)}.bbl`)}>
            Blackbox log
          </button>
          {source === "online" && (
            <button onClick={() => go({ name: "race", track: track.id, ghost: id })}>Race this ghost</button>
          )}
        </div>
        <p className="muted">
          {String(info.pilot ?? "")} · {track.name} · {String(info.class ?? "")}
        </p>
      </div>
    </div>
  );
}
