/**
 * Hosts a flight: creates the Session (or World flight) on mount, runs it, shows the HUD overlay, the pause menu
 * (Esc) and whatever result panel the mode reports.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Mode, Hud } from "../game/modes";
import type { FlightSession } from "../game/session";
import { onCue } from "../game/cues";
import { sfx } from "../game/sfx";
import { useProfile } from "../app/store";

export interface FlightHandle {
  session: FlightSession;
  mode: Mode;
}

export interface FlightViewProps {
  /** Build the session and mode in the host element. */
  create(host: HTMLElement): FlightHandle;
  /** Shown over the flight when set (results, failures). */
  panel?: ReactNode;
  onExit(): void;
  /** Extra pause-menu buttons. */
  pauseItems?: { label: string; action(handle: FlightHandle): void }[];
  /** Keys handled by the view (in addition to Esc, V, R). */
  onKey?(code: string, handle: FlightHandle): void;
  help?: string;
}

export function FlightView(props: FlightViewProps) {
  const host = useRef<HTMLDivElement>(null);
  const handle = useRef<FlightHandle | null>(null);
  const [hud, setHud] = useState<Hud>({});
  const [paused, setPaused] = useState(false);
  const [captions, setCaptions] = useState<{ text: string; at: number }[]>([]);
  const [error, setError] = useState<string | null>(null);
  const profile = useProfile();
  const propsRef = useRef(props);
  propsRef.current = props;

  useEffect(() => {
    if (!host.current) return;
    let h: FlightHandle;
    try {
      h = props.create(host.current);
    } catch (e) {
      console.error(e);
      setError(e instanceof Error ? e.message : String(e));
      return;
    }
    handle.current = h;
    h.session.start();
    if (new URLSearchParams(location.search).has("debug")) exposeDebug(h);
    sfx.setVolume(profile.settings.sound);
    const timer = setInterval(() => {
      setHud(h.mode.hud());
      const air = h.session.drone.state.airVelocity;
      if (!h.session.paused && profile.settings.sound > 0) sfx.wind(Math.hypot(air[0], air[1], air[2]));
    }, 100);
    const offCrash = h.session.drone.on("crash", (e) => sfx.thump(e.speed));
    const offCue = onCue((text) => {
      if (!profile.settings.captions) return;
      const at = performance.now();
      setCaptions((c) => [...c.slice(-3), { text, at }]);
      setTimeout(() => setCaptions((c) => c.filter((x) => x.at !== at)), 2500);
    });
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.code === "Escape" || e.code === "KeyP") {
        h.session.paused = !h.session.paused;
        setPaused(h.session.paused);
        return;
      }
      if (h.session.paused) return;
      if (e.code === "KeyV") h.session.cycleView();
      propsRef.current.onKey?.(e.code, h);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      clearInterval(timer);
      offCrash();
      offCue();
      window.removeEventListener("keydown", onKey);
      sfx.wind(0);
      h.mode.dispose();
      h.session.dispose();
      handle.current = null;
    };
    // The flight is created once per mount; parents remount with a key to start a different one.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const resume = () => {
    if (!handle.current) return;
    handle.current.session.paused = false;
    setPaused(false);
  };

  const colourSafe = profile.settings.colourSafe ? " colour-safe" : "";
  return (
    <div className={`flight${colourSafe}`}>
      <div className="flight-host" ref={host} />
      {error && (
        <div className="panel center">
          <h2>Couldn't start the 3D view</h2>
          <p>{error}</p>
          <p className="muted">FPVOnline needs WebGL. Try another browser, or turn on hardware acceleration.</p>
          <button onClick={props.onExit}>Back</button>
        </div>
      )}
      <HudLayer hud={hud} />
      {captions.length > 0 && (
        <div className="captions" aria-live="polite">
          {captions.map((c) => (
            <div key={c.at}>{c.text}</div>
          ))}
        </div>
      )}
      {!paused && !props.panel && (
        <button
          className="pause-button"
          onClick={() => {
            if (!handle.current) return;
            handle.current.session.paused = true;
            setPaused(true);
          }}
          aria-label="Pause"
        >
          ❚❚
        </button>
      )}
      {props.help && !paused && !props.panel && <div className="flight-help">{props.help}</div>}
      {paused && (
        <div className="panel center pause">
          <h2>Paused</h2>
          <button className="primary" onClick={resume} autoFocus>
            Resume
          </button>
          <button
            onClick={() => {
              handle.current?.mode.restart();
              resume();
            }}
          >
            Restart
          </button>
          {props.pauseItems?.map((item) => (
            <button
              key={item.label}
              onClick={() => {
                if (handle.current) item.action(handle.current);
                resume();
              }}
            >
              {item.label}
            </button>
          ))}
          <button
            onClick={() => {
              handle.current?.session.cycleView();
            }}
          >
            Camera: {handle.current?.session.view ?? "fpv"}
          </button>
          <button onClick={props.onExit}>Quit to menu</button>
          <p className="muted keys">Esc pause · V camera · R reset · Space arm (keyboard)</p>
        </div>
      )}
      {props.panel && <div className="panel-layer">{props.panel}</div>}
    </div>
  );
}

function HudLayer({ hud }: { hud: Hud }) {
  return (
    <div className="hud" aria-live="polite">
      {hud.big && <div className="hud-big">{hud.big}</div>}
      {hud.lines && hud.lines.filter(Boolean).length > 0 && (
        <div className="hud-lines">
          {hud.lines.filter(Boolean).map((l) => (
            <div key={l}>{l}</div>
          ))}
        </div>
      )}
      {hud.objectives && (
        <ol className="hud-objectives">
          {hud.objectives.map((o, i) => (
            <li key={i} className={o.status}>
              <span className="tick">{o.status === "done" ? "✓" : o.status === "failed" ? "✗" : "•"}</span>
              <span>{o.label}</span>
              {o.status === "active" && o.progress > 0 && o.progress < 1 && (
                <span className="bar">
                  <span style={{ width: `${Math.round(o.progress * 100)}%` }} />
                </span>
              )}
            </li>
          ))}
        </ol>
      )}
      {hud.standings && (
        <ol className="hud-standings">
          {hud.standings.map((s) => (
            <li key={s.name} className={s.you ? "you" : ""}>
              <span>{s.name}</span>
              <span className="muted">{s.detail}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

/**
 * `?debug` in the URL exposes the flight as `window.fpvonline`, with `autopilot()` to let a bot fly the pilot's
 * controls (used by the end-to-end tests).
 */
function exposeDebug(h: FlightHandle) {
  Object.assign(window, {
    fpvonline: {
      ...h,
      async autopilot(speed = 12) {
        const { createAutopilot } = await import("@fpvdronejs/core/autopilot");
        const { resolveCourse } = await import("@fpvdronejs/core/race");
        const pilot = h.session.pilot;
        if (!pilot || !h.session.course) return false;
        const bot = createAutopilot(h.session.drone, { gates: resolveCourse(h.session.course).gates, speed });
        pilot.source.read = (t) => bot.read(t);
        return true;
      },
    },
  });
}
