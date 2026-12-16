/**
 * The track editor: click to place gates and obstacles, drag to move, keys for the rest; live checks, bot test,
 * test fly, autosave. Works on hand-built maps, flat ground and real-world spots.
 */
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { checkCourse, type CourseIssue } from "@fpvdronejs/core/race";
import { go } from "../../app/route";
import { buildTrackWorld, LIMITS, trackLayout } from "../../tracks";
import { loadTrack, saveDraft, saveWorld, type LoadedTrack } from "../../tracks/client";
import { prepareTrackSession } from "../../game/trackSession";
import {
  TrackEditor,
  obstaclePalette,
  gateSizes,
  type GatePreset,
  type GateTool,
  type Selection,
} from "../../editor/model";
import { createEditorView3D, type EditorView, type PickTarget } from "../../editor/view3d";
import { createEditorViewMap, type MapEditorView } from "../../editor/viewMap";
import { runBotTest, type BotTestResult } from "../../editor/botTest";
import { bakeIsStale, bakeTrack } from "../../editor/bake";
import { RaceOn } from "../screens/Race";
import { fmtTime } from "../common";
import { track as trackEvent } from "../../app/analytics";

type Tool =
  | { kind: "select" }
  | { kind: "gate"; gate: GateTool; size: GatePreset }
  | { kind: "obstacle"; id: string }
  | { kind: "start" };

const TUTORIAL_KEY = "fpvonline.editorTutorial";

export function Editor({ id }: { id: string }) {
  const [loaded, setLoaded] = useState<LoadedTrack | null | undefined>(undefined);
  useEffect(() => {
    void loadTrack(id).then(
      async (t) => {
        await prepareTrackSession(t);
        setLoaded(t);
      },
      () => setLoaded(null),
    );
  }, [id]);
  if (loaded === undefined) return <div className="loading">Loading track…</div>;
  if (!loaded || loaded.source !== "draft")
    return (
      <div className="screen">
        <main>
          <p>That track isn't one of your drafts. Open it from its page to edit a copy.</p>
          <button onClick={() => go({ name: "tracks", tab: "mine" })}>My tracks</button>
        </main>
      </div>
    );
  return <EditorOn initial={loaded} />;
}

function EditorOn({ initial }: { initial: LoadedTrack }) {
  const editor = useMemo(() => new TrackEditor(initial.track), [initial]);
  const state = useSyncExternalStore(
    (l) => editor.subscribe(l),
    () => editor.state,
  );
  const track = state.track;
  const [baked, setBaked] = useState(initial.baked);
  const [tool, setTool] = useState<Tool>({ kind: "gate", gate: "square", size: "standard" });
  const [camera, setCamera] = useState<"orbit" | "top">("top");
  const [testing, setTesting] = useState<LoadedTrack | null>(null);
  const [bot, setBot] = useState<BotTestResult | "running" | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(true);
  const [help, setHelp] = useState(false);
  const [tutorial, setTutorial] = useState(() => {
    try {
      return !localStorage.getItem(TUTORIAL_KEY);
    } catch {
      return false;
    }
  });
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const toolRef = useRef(tool);
  toolRef.current = tool;
  const real = track.base.kind === "real";

  // ---- live checks ----
  const issues: CourseIssue[] = useMemo(() => {
    try {
      const world = real ? (baked ? buildTrackWorld(track, baked).world : undefined) : buildTrackWorld(track).world;
      const bounds =
        track.base.kind === "flat"
          ? {
              min: [-track.base.size / 2, -track.base.size / 2] as [number, number],
              max: [track.base.size / 2, track.base.size / 2] as [number, number],
            }
          : track.base.kind === "map"
            ? (() => {
                const e = trackLayout(track).extent;
                return { min: [-e, -e] as [number, number], max: [e, e] as [number, number] };
              })()
            : undefined;
      return checkCourse(track.course, world, bounds ? { bounds } : {});
    } catch (e) {
      return [{ kind: "no-start", level: "error", message: (e as Error).message }];
    }
  }, [track, baked, real]);
  const issueGates = useMemo(() => new Set(issues.filter((i) => i.index !== undefined).map((i) => i.index!)), [issues]);

  // ---- the view ----
  const onClick = useCallback(
    (target: PickTarget | null, point: [number, number, number] | null, surface: number) => {
      const t = toolRef.current;
      if (target) return editor.select(target as Selection);
      if (!point) return editor.select(null);
      const [x, y] = point;
      if (t.kind === "gate") {
        const above = surface - editor.ground(x, y);
        // On top of something (a container, a roof): stand the gate on it.
        editor.addGate(x, y, t.gate, t.size, above > 0.5 ? { height: above + (t.gate === "flag" ? 0 : 1.8) } : {});
      } else if (t.kind === "obstacle") {
        const item = obstaclePalette.find((o) => o.id === t.id);
        if (item) editor.addProp(item.make(x, y));
      } else if (t.kind === "start") editor.moveStart(x, y);
      else editor.select(null);
    },
    [editor],
  );
  const onMoved = useCallback(
    (target: PickTarget, p: [number, number, number]) => {
      if (target.kind === "gate") editor.placeGate(target.index, p[0], p[1], p[2]);
      else if (target.kind === "prop") editor.moveProp(target.index, p[0], p[1]);
      else editor.moveStart(p[0], p[1]);
    },
    [editor],
  );

  useEffect(() => {
    if (testing || !host.current) return;
    const v = real
      ? createEditorViewMap(host.current, editor.state.track, { click: onClick, moved: onMoved })
      : createEditorView3D(host.current, editor.state.track, { click: onClick, moved: onMoved });
    if (real) editor.ground = (x, y) => (v as MapEditorView).ground(x, y);
    view.current = v;
    v.setCameraMode(camera);
    const first = editor.state.track.course.gates[0];
    if (first) v.focus(first.position);
    return () => {
      v.dispose();
      view.current = null;
    };
    // The view is created once per editing session (and again after test flying).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [testing, real]);

  useEffect(() => {
    view.current?.update(track, state.selection, issueGates);
  }, [track, state.selection, issueGates, testing]);

  // ---- autosave ----
  useEffect(() => {
    setSaved(false);
    const t = setTimeout(() => {
      void saveDraft(editor.state.track).then(() => setSaved(true));
    }, 600);
    return () => clearTimeout(t);
  }, [track, editor]);

  const saveWithThumbnail = useCallback(async () => {
    const thumb = view.current?.thumbnail();
    const t = { ...editor.state.track, ...(thumb ? { thumbnail: thumb } : {}) };
    await saveDraft(t);
    setSaved(true);
    return t;
  }, [editor]);

  // ---- baking (real world) ----
  const ensureBaked = useCallback(async (): Promise<boolean> => {
    if (!real) return true;
    if (!bakeIsStale(editor.state.track) && baked) return true;
    const v = view.current as MapEditorView | null;
    if (!v) return false;
    setBusy("Saving the terrain and buildings around your track…");
    try {
      const b = await bakeTrack(editor.state.track, v.map, v.frame, v.dem);
      await saveWorld(b.id, b.data);
      editor.change((t) => {
        if (t.base.kind === "real") {
          t.base.world = b.id;
          t.base.area = b.area;
        }
      });
      setBaked(b.data);
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(null);
    }
  }, [real, baked, editor]);

  // ---- bot test / test fly ----
  const botTest = useCallback(async () => {
    if (track.course.gates.length < 2) return setError("Place at least two gates first.");
    if (!(await ensureBaked())) return;
    setBot("running");
    trackEvent("editor:bot-test");
    try {
      const result = await runBotTest({ track: editor.state.track, ...(real && baked ? { baked } : {}) });
      setBot(result);
      view.current?.playGhost(result.fast.ghost);
    } catch (e) {
      setBot(null);
      setError((e as Error).message);
    }
  }, [track, ensureBaked, editor, real, baked]);

  const testFly = useCallback(async () => {
    if (track.course.gates.length < 2) return setError("Place at least two gates first.");
    if (!(await ensureBaked())) return;
    const t = await saveWithThumbnail();
    trackEvent("editor:test-fly");
    setTesting({ track: t, source: "draft", ...(baked ? { baked } : {}) });
  }, [track, ensureBaked, saveWithThumbnail, baked]);

  // ---- keys ----
  useEffect(() => {
    if (testing) return;
    const onKey = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      )
        return;
      const s = editor.state.selection;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.code === "KeyZ") {
        e.preventDefault();
        if (e.shiftKey) editor.redo();
        else editor.undo();
      } else if (mod && e.code === "KeyY") editor.redo();
      else if (mod && e.code === "KeyD" && s?.kind === "gate") {
        e.preventDefault();
        editor.duplicateGate(s.index);
      } else if (e.code === "Delete" || e.code === "Backspace") editor.deleteSelection();
      else if (e.code === "KeyQ" || e.code === "KeyE") {
        const by = (e.code === "KeyQ" ? -1 : 1) * (e.shiftKey ? 1 : 15);
        if (s?.kind === "gate") editor.rotateGate(s.index, by);
        else if (s?.kind === "prop") editor.rotateProp(s.index, by);
        else if (s?.kind === "start") editor.rotateStart(by);
      } else if (
        (e.code === "PageUp" || e.code === "PageDown" || e.code === "KeyR" || e.code === "KeyF") &&
        s?.kind === "gate"
      ) {
        const g = editor.gates[s.index]!;
        const by = e.code === "PageUp" || e.code === "KeyR" ? 0.5 : -0.5;
        editor.setGateHeight(s.index, editor.heightAboveGround(g) + by);
      } else if (e.code === "KeyT") {
        const next = camera === "top" ? "orbit" : "top";
        setCamera(next);
        view.current?.setCameraMode(next);
      } else if (e.code === "KeyG" && !mod) editor.setOption({ snap: !editor.state.snap });
      else if (e.code === "KeyL" && s?.kind === "gate") view.current?.lookThrough(s.index);
      else if (e.code === "Escape") {
        editor.select(null);
        setTool({ kind: "select" });
      } else if (e.code === "Digit1") setTool({ kind: "select" });
      else if (e.code === "Digit2") setTool({ kind: "gate", gate: "square", size: "standard" });
      else if (e.code === "Digit3") setTool({ kind: "obstacle", id: "cone" });
      else if (e.code === "Digit4") setTool({ kind: "start" });
      else if (e.code === "F5") {
        e.preventDefault();
        void testFly();
      } else if (e.key === "?") setHelp((h) => !h);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [editor, testing, camera, testFly]);

  if (testing) {
    return <RaceOn loaded={testing} practice onBack={() => setTesting(null)} />;
  }

  const sel = state.selection;
  const gate = sel?.kind === "gate" ? track.course.gates[sel.index] : undefined;
  const prop = sel?.kind === "prop" ? track.props[sel.index] : undefined;
  const errors = issues.filter((i) => i.level === "error");

  return (
    <div className="editor">
      <header className="editor-top">
        <button
          className="back"
          onClick={() => void saveWithThumbnail().then(() => go({ name: "track", id: track.id }))}
          aria-label="Back to the track"
        >
          ←
        </button>
        <input
          className="name"
          value={track.name}
          maxLength={LIMITS.nameLength}
          onChange={(e) => editor.updateTrack({ name: e.target.value })}
          aria-label="Track name"
        />
        <button onClick={() => editor.undo()} disabled={!editor.canUndo} title="Undo (Ctrl+Z)">
          ↶
        </button>
        <button onClick={() => editor.redo()} disabled={!editor.canRedo} title="Redo (Ctrl+Shift+Z)">
          ↷
        </button>
        <span className="muted save-state">{saved ? "Saved" : "Saving…"}</span>
        <span className="spacer" />
        <button onClick={() => void botTest()} disabled={bot === "running"}>
          {bot === "running" ? "Bot flying…" : "Bot test"}
        </button>
        <button className="primary" onClick={() => void testFly()} title="Test fly (F5)">
          Test fly
        </button>
        <button onClick={() => void saveWithThumbnail().then(() => go({ name: "track", id: track.id }))}>
          Share / publish
        </button>
        <button onClick={() => setHelp((h) => !h)} title="Keyboard shortcuts (?)">
          ?
        </button>
      </header>

      <aside className="editor-tools" aria-label="Tools">
        <button
          className={tool.kind === "select" ? "on" : ""}
          onClick={() => setTool({ kind: "select" })}
          title="Select and move (1)"
        >
          Select
        </button>
        <span className="group">Gates</span>
        {(["square", "round", "flag", "dive", "ladder"] as GateTool[]).map((g) => (
          <button
            key={g}
            className={tool.kind === "gate" && tool.gate === g ? "on" : ""}
            onClick={() => setTool({ kind: "gate", gate: g, size: tool.kind === "gate" ? tool.size : "standard" })}
          >
            {{ square: "Square", round: "Round", flag: "Flag", dive: "Dive", ladder: "Ladder" }[g]}
          </button>
        ))}
        {tool.kind === "gate" && tool.gate !== "flag" && (
          <select
            value={tool.size}
            onChange={(e) => setTool({ ...tool, size: e.target.value as GatePreset })}
            aria-label="Gate size"
          >
            {(Object.keys(gateSizes) as GatePreset[]).map((s) => (
              <option key={s} value={s}>
                {s} ({gateSizes[s][0]} m)
              </option>
            ))}
          </select>
        )}
        <span className="group">Obstacles</span>
        <select
          value={tool.kind === "obstacle" ? tool.id : ""}
          onChange={(e) => setTool({ kind: "obstacle", id: e.target.value })}
          className={tool.kind === "obstacle" ? "on" : ""}
          aria-label="Obstacle"
        >
          <option value="" disabled>
            Place…
          </option>
          {obstaclePalette.map((o) => (
            <option key={o.id} value={o.id}>
              {o.label}
            </option>
          ))}
        </select>
        <span className="group">Start</span>
        <button
          className={tool.kind === "start" ? "on" : ""}
          onClick={() => setTool({ kind: "start" })}
          title="Move the start pad (4)"
        >
          Start pad
        </button>
        <span className="group">View</span>
        <button
          onClick={() => {
            const next = camera === "top" ? "orbit" : "top";
            setCamera(next);
            view.current?.setCameraMode(next);
          }}
          title="Top-down / 3D (T)"
        >
          {camera === "top" ? "3D view" : "Top-down"}
        </button>
        <label className="check small">
          <input type="checkbox" checked={state.snap} onChange={(e) => editor.setOption({ snap: e.target.checked })} />{" "}
          Snap
        </label>
        <label className="check small">
          <input
            type="checkbox"
            checked={state.autoAim}
            onChange={(e) => editor.setOption({ autoAim: e.target.checked })}
          />{" "}
          Auto-aim
        </label>
      </aside>

      <div className="editor-view" ref={host} />

      <aside className="editor-panel">
        {gate && sel?.kind === "gate" && (
          <section>
            <h3>Gate {sel.index === 0 ? "S (start/finish)" : sel.index}</h3>
            {sel.index > 0 && (
              <label>
                Shape
                <select
                  value={gate.shape ?? "square"}
                  onChange={(e) => editor.updateGate(sel.index, { shape: e.target.value as "square" })}
                >
                  <option value="square">Square</option>
                  <option value="round">Round</option>
                  <option value="flag">Flag</option>
                </select>
              </label>
            )}
            <label>
              Height above ground: <b>{editor.heightAboveGround(gate).toFixed(1)} m</b>
              <input
                type="range"
                min={0}
                max={30}
                step={0.1}
                value={editor.heightAboveGround(gate)}
                onChange={(e) => editor.setGateHeight(sel.index, Number(e.target.value))}
              />
            </label>
            <label>
              Heading: <b>{Math.round(gate.heading ?? 0)}°</b>
              <input
                type="range"
                min={0}
                max={359}
                value={gate.heading ?? 0}
                onChange={(e) => editor.updateGate(sel.index, { heading: Number(e.target.value) })}
              />
            </label>
            {gate.shape !== "flag" && (
              <>
                <label>
                  Tilt: <b>{Math.round(gate.tilt ?? 0)}°</b> <span className="muted">(−90 = dive)</span>
                  <input
                    type="range"
                    min={-90}
                    max={90}
                    step={5}
                    value={gate.tilt ?? 0}
                    onChange={(e) => editor.updateGate(sel.index, { tilt: Number(e.target.value) })}
                  />
                </label>
                <label>
                  Size: <b>{(gate.size ?? [2, 2])[0].toFixed(1)} m</b>
                  <input
                    type="range"
                    min={1.2}
                    max={6}
                    step={0.1}
                    value={(gate.size ?? [2, 2])[0]}
                    onChange={(e) => {
                      const w = Number(e.target.value);
                      const [ow, oh] = gate.size ?? [2, 2];
                      editor.updateGate(sel.index, { size: [w, Math.round(oh * (w / ow) * 10) / 10] });
                    }}
                  />
                </label>
              </>
            )}
            <div className="row">
              <button
                onClick={() => editor.aimGate(sel.index)}
                title="Point along the line from the previous gate to the next"
              >
                Aim
              </button>
              <button onClick={() => view.current?.lookThrough(sel.index)} title="Look through it (L)">
                Look through
              </button>
              <button onClick={() => editor.duplicateGate(sel.index)}>Duplicate</button>
              <button className="danger" onClick={() => editor.deleteGate(sel.index)}>
                Delete
              </button>
            </div>
            <div className="row touch-only">
              <button onClick={() => editor.rotateGate(sel.index, -15)}>⟲ 15°</button>
              <button onClick={() => editor.rotateGate(sel.index, 15)}>⟳ 15°</button>
              <button onClick={() => editor.setGateHeight(sel.index, editor.heightAboveGround(gate) + 0.5)}>Up</button>
              <button onClick={() => editor.setGateHeight(sel.index, editor.heightAboveGround(gate) - 0.5)}>
                Down
              </button>
            </div>
          </section>
        )}
        {prop && sel?.kind === "prop" && (
          <section>
            <h3>{obstaclePalette.find((o) => o.make(0, 0).kind === prop.kind)?.label ?? prop.kind}</h3>
            {"yaw" in prop || prop.kind === "box" || prop.kind === "net" || prop.kind === "arch" ? (
              <label>
                Rotation: <b>{Math.round((prop as { yaw?: number }).yaw ?? 0)}°</b>
                <input
                  type="range"
                  min={0}
                  max={359}
                  value={(prop as { yaw?: number }).yaw ?? 0}
                  onChange={(e) => editor.updateProp(sel.index, { yaw: Number(e.target.value) } as never)}
                />
              </label>
            ) : null}
            {prop.kind === "box" && (
              <>
                {(["Length", "Width", "Height"] as const).map((l, k) => (
                  <label key={l}>
                    {l}: <b>{prop.size[k]!.toFixed(1)} m</b>
                    <input
                      type="range"
                      min={0.3}
                      max={k === 2 ? 20 : 30}
                      step={0.1}
                      value={prop.size[k]}
                      onChange={(e) => {
                        const size = [...prop.size] as [number, number, number];
                        size[k] = Number(e.target.value);
                        editor.updateProp(sel.index, { size } as never);
                      }}
                    />
                  </label>
                ))}
              </>
            )}
            {prop.kind === "pole" && (
              <label>
                Height: <b>{prop.height.toFixed(1)} m</b>
                <input
                  type="range"
                  min={1}
                  max={10}
                  step={0.5}
                  value={prop.height}
                  onChange={(e) => editor.updateProp(sel.index, { height: Number(e.target.value) } as never)}
                />
              </label>
            )}
            <div className="row">
              <button className="danger" onClick={() => editor.deleteProp(sel.index)}>
                Delete
              </button>
            </div>
          </section>
        )}
        {sel?.kind === "start" && (
          <section>
            <h3>Start pad</h3>
            <p className="muted">Where the race starts. Q/E to turn it.</p>
            <label>
              Facing: <b>{Math.round(track.course.start.heading ?? 0)}°</b>
              <input
                type="range"
                min={0}
                max={359}
                value={track.course.start.heading ?? 0}
                onChange={(e) => editor.rotateStart(Number(e.target.value) - (track.course.start.heading ?? 0))}
              />
            </label>
          </section>
        )}
        {!sel && (
          <section>
            <h3>Track</h3>
            <label>
              Laps
              <input
                type="number"
                min={1}
                max={10}
                value={track.course.laps}
                onChange={(e) => editor.updateTrack({ laps: Number(e.target.value) })}
              />
            </label>
            <label>
              Wind
              <select
                value={track.wind ? String(Math.round(track.wind.speed)) : "0"}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  editor.updateTrack({
                    wind: v
                      ? {
                          speed: v,
                          from: track.wind?.from ?? 240,
                          gust: v / 2,
                          turbulence: v > 5 ? "moderate" : "light",
                          seed: 7,
                        }
                      : null,
                  });
                }}
              >
                <option value="0">Still air</option>
                <option value="2">Light breeze (2 m/s)</option>
                <option value="4">Breezy (4 m/s)</option>
                <option value="7">Windy (7 m/s)</option>
              </select>
            </label>
            <label>
              Description
              <textarea
                rows={3}
                maxLength={LIMITS.descriptionLength}
                value={track.description ?? ""}
                onChange={(e) => editor.updateTrack({ description: e.target.value })}
              />
            </label>
            <p className="muted">
              {track.course.gates.length} gates · {track.props.length} obstacles
            </p>
          </section>
        )}

        <section>
          <h3>Checks</h3>
          {issues.length === 0 ? (
            <p className="ok">No problems found.</p>
          ) : (
            <ul className="issues">
              {issues.map((i, k) => (
                <li key={k} className={i.level}>
                  <button
                    className="link"
                    onClick={() => i.index !== undefined && editor.select({ kind: "gate", index: i.index })}
                  >
                    {i.message}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {real && !baked && (
            <p className="muted">Terrain and buildings are saved with the track the first time you test it.</p>
          )}
        </section>

        {bot && bot !== "running" && (
          <section>
            <h3>Bot test</h3>
            <BotReport label="Fast bot" r={bot.fast} />
            <BotReport label="Club bot" r={bot.club} />
            <p className="muted">The fast bot's line plays as a ghost in the view.</p>
          </section>
        )}
        {busy && <p className="muted">{busy}</p>}
        {error && (
          <p className="error" onClick={() => setError(null)}>
            {error}
          </p>
        )}
        {errors.length > 0 && <p className="muted">Fix the red items before publishing.</p>}
      </aside>

      <footer className="editor-gates" aria-label="Gates in race order">
        {track.course.gates.map((g, i) => (
          <button
            key={g.id}
            draggable
            className={`chip${sel?.kind === "gate" && sel.index === i ? " on" : ""}${issueGates.has(i) ? " bad" : ""}`}
            onClick={() => {
              editor.select({ kind: "gate", index: i });
              view.current?.focus(g.position);
            }}
            onDragStart={(e) => e.dataTransfer.setData("text/plain", String(i))}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => editor.reorder(Number(e.dataTransfer.getData("text/plain")), i)}
          >
            {i === 0 ? "S" : i}{" "}
            <small>
              {g.shape === "flag" ? "flag" : Math.abs(g.tilt ?? 0) > 60 ? "dive" : g.shape === "round" ? "round" : ""}
            </small>
          </button>
        ))}
        {track.course.gates.length === 0 && (
          <span className="muted">Click the ground to place the start/finish gate, then the rest in race order.</span>
        )}
      </footer>

      {help && <Shortcuts onClose={() => setHelp(false)} />}
      {tutorial && (
        <Tutorial
          real={real}
          onDone={() => {
            setTutorial(false);
            try {
              localStorage.setItem(TUTORIAL_KEY, "1");
            } catch {
              // ignore
            }
          }}
        />
      )}
    </div>
  );
}

function BotReport({ label, r }: { label: string; r: BotTestResult["fast"] }) {
  return (
    <p>
      <b>{label}:</b>{" "}
      {r.finished ? (
        <>
          finished a lap in <b>{fmtTime(r.totalTime!)}</b>
          {r.missed.length > 0 && <span className="error"> · missed {r.missed.join(", ")}</span>}
        </>
      ) : (
        <span className="error">got stuck at gate {r.stuckAt}</span>
      )}
      {r.collisions.some((c) => c.crash) && (
        <span className="error">
          {" "}
          · crashed into {String(r.collisions.find((c) => c.crash)?.colliderId ?? "something")}
        </span>
      )}
    </p>
  );
}

function Shortcuts({ onClose }: { onClose(): void }) {
  const rows: [string, string][] = [
    ["Click ground", "Place (gate, obstacle or start pad, by tool)"],
    ["Click object", "Select it; drag its arrows to move"],
    ["1 / 2 / 3 / 4", "Select · Gate · Obstacle · Start pad tools"],
    ["Q / E", "Turn 15° (Shift: 1°)"],
    ["R / F, Page Up / Down", "Gate up / down 0.5 m"],
    ["Ctrl+D", "Duplicate gate"],
    ["Delete", "Delete selection"],
    ["Ctrl+Z / Ctrl+Shift+Z", "Undo / redo"],
    ["T", "Top-down / 3D view"],
    ["W A S D, right-drag, scroll", "Move, orbit and zoom the camera"],
    ["L", "Look through the selected gate"],
    ["G", "Snap to grid on / off"],
    ["F5", "Test fly"],
    ["Esc", "Deselect"],
  ];
  return (
    <div className="panel center shortcuts" role="dialog" aria-label="Keyboard shortcuts">
      <h2>Editor shortcuts</h2>
      <table>
        <tbody>
          {rows.map(([k, v]) => (
            <tr key={k}>
              <td>
                <kbd>{k}</kbd>
              </td>
              <td>{v}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <button className="primary" onClick={onClose} autoFocus>
        Close
      </button>
    </div>
  );
}

function Tutorial({ real, onDone }: { real: boolean; onDone(): void }) {
  const steps = [
    "Click the ground to drop the start/finish gate. Then click where each next gate goes, in race order: they turn to face each other as you go.",
    "Click a gate to select it. Drag its arrows to move it (the up arrow sets its height), Q/E turns it, and the panel on the right has the rest.",
    "The yellow dashed line is the line a racer flies. Red numbers mean a problem: the Checks list says what.",
    real
      ? "Bot test flies your track with a robot pilot. Test fly puts you on the start line. The terrain and buildings get saved with the track the first time."
      : "Bot test flies your track with a robot pilot. Test fly puts you on the start line; Esc brings you back here.",
  ];
  const [i, setI] = useState(0);
  return (
    <div className="panel tutorial" role="dialog" aria-label="Editor tips">
      <p>
        <b>
          Tip {i + 1} of {steps.length}
        </b>
      </p>
      <p>{steps[i]}</p>
      <div className="row">
        {i < steps.length - 1 ? (
          <button className="primary" onClick={() => setI(i + 1)}>
            Next
          </button>
        ) : (
          <button className="primary" onClick={onDone}>
            Start building
          </button>
        )}
        <button onClick={onDone}>Skip</button>
      </div>
    </div>
  );
}
