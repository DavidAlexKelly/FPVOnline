import { useEffect, useMemo, useState } from "react";
import { builds, buildDroneReport, presets, type DroneBuild } from "@fpvdronejs/core";
import { decodeSetup, encodeSetup, setupModel, type DroneSetup, type PresetName } from "@fpvdronejs/core/setup";
import { parseBetaflightCli } from "@fpvdronejs/core/betaflight";
import { store, useProfile } from "../../app/store";
import { Screen, classNames } from "../common";

/** Pick a class, build your own from parts, import a Betaflight tune, and share the setup as a link. */
export function Drone({ shared }: { shared?: string }) {
  const profile = useProfile();
  const setup = profile.setup;
  const [incoming, setIncoming] = useState<DroneSetup | null>(null);
  const [tab, setTab] = useState<"class" | "build" | "tune" | "share">("class");
  useEffect(() => {
    if (!shared) return;
    try {
      setIncoming(decodeSetup(shared));
    } catch {
      setIncoming(null);
    }
  }, [shared]);
  const model = setupModel(setup);
  const set = (s: DroneSetup) => store.update((p) => void (p.setup = s));
  return (
    <Screen title="Your quad" wide>
      {incoming && (
        <section className="panel highlight">
          <h2>Shared setup{incoming.info?.pilot ? ` from ${String(incoming.info.pilot)}` : ""}</h2>
          <p>
            {setupModel(incoming).name}
            {incoming.tune ? " with a custom tune" : ""}
          </p>
          <div className="row">
            <button
              className="primary"
              onClick={() => {
                set({ ...incoming, info: {} });
                if (incoming.rates) store.settings({ rates: incoming.rates });
                setIncoming(null);
                history.replaceState(null, "", "#/drone");
              }}
            >
              Fly this setup
            </button>
            <button onClick={() => setIncoming(null)}>Ignore</button>
          </div>
        </section>
      )}
      <div className="tabs" role="tablist">
        {(["class", "build", "tune", "share"] as const).map((t) => (
          <button
            key={t}
            role="tab"
            aria-selected={tab === t}
            className={tab === t ? "on" : ""}
            onClick={() => setTab(t)}
          >
            {{ class: "Class", build: "Build from parts", tune: "Betaflight tune", share: "Share" }[t]}
          </button>
        ))}
      </div>
      {tab === "class" && (
        <section className="cards">
          {(Object.keys(presets) as PresetName[]).map((k) => {
            const r = buildDroneReport(builds[k]);
            const on = setup.preset === k && !setup.build;
            return (
              <button
                key={k}
                className={`card quad${on ? " on" : ""}`}
                onClick={() => set({ preset: k, ...(setup.camera ? { camera: setup.camera } : {}) })}
              >
                <strong>{classNames[k]}</strong>
                <span className="muted">
                  {(builds[k].mass * 1000).toFixed(0)} g · {builds[k].propInches}" props · {builds[k].cells}S ·{" "}
                  {r.thrustToWeight.toFixed(1)}:1
                </span>
              </button>
            );
          })}
        </section>
      )}
      {tab === "build" && (
        <Builder
          initial={setup.build ?? { ...builds[setup.preset ?? "fiveInch"], name: "My quad" }}
          onUse={(b) => set({ build: b, ...(setup.camera ? { camera: setup.camera } : {}) })}
        />
      )}
      {tab === "tune" && <TuneImport setup={setup} onUse={set} />}
      {tab === "share" && <Share setup={setup} />}
      <section className="panel">
        <h2>Camera</h2>
        <label>
          Camera angle: <b>{model.cameraTilt}°</b>
          <input
            type="range"
            min={0}
            max={60}
            value={model.cameraTilt}
            onChange={(e) => set({ ...setup, camera: { ...setup.camera, tilt: Number(e.target.value) } })}
          />
        </label>
        <label>
          Field of view: <b>{model.cameraFov}°</b>
          <input
            type="range"
            min={70}
            max={150}
            value={model.cameraFov}
            onChange={(e) => set({ ...setup, camera: { ...setup.camera, fov: Number(e.target.value) } })}
          />
        </label>
        <p className="muted">
          Racing on a leaderboard needs a stock class; camera angle, FOV, rates and tune are yours to choose.
        </p>
      </section>
    </Screen>
  );
}

function Builder({ initial, onUse }: { initial: DroneBuild; onUse(b: DroneBuild): void }) {
  const [b, setB] = useState<DroneBuild>(initial);
  const report = useMemo(() => {
    try {
      return buildDroneReport(b);
    } catch {
      return null;
    }
  }, [b]);
  const num = (k: keyof DroneBuild, label: string, step: number, unit: string, scale = 1) => (
    <label>
      {label}
      <input
        type="number"
        step={step}
        value={((b[k] as number) ?? 0) * scale}
        onChange={(e) => setB({ ...b, [k]: Number(e.target.value) / scale })}
      />
      <span className="muted">{unit}</span>
    </label>
  );
  return (
    <section className="panel builder">
      <label>
        Name <input value={b.name} onChange={(e) => setB({ ...b, name: e.target.value })} />
      </label>
      {num("mass", "All-up weight", 5, "g", 1000)}
      {num("propInches", "Prop size", 0.1, "in")}
      {num("propPitch", "Prop pitch", 0.1, "in")}
      {num("blades", "Blades", 1, "")}
      {num("motorKv", "Motor KV", 50, "rpm/V")}
      {num("cells", "Battery cells", 1, "S")}
      {num("capacityMah", "Capacity", 50, "mAh")}
      <label className="check">
        <input type="checkbox" checked={!!b.ducted} onChange={(e) => setB({ ...b, ducted: e.target.checked })} /> Ducted
        props
      </label>
      {report ? (
        <p>
          Thrust-to-weight <b>{report.thrustToWeight.toFixed(1)}:1</b> · hover at{" "}
          <b>{Math.round(report.hoverThrottle * 100)}%</b> throttle · {report.maxCurrent.toFixed(0)} A flat out
          {report.thrustToWeight < 1.6 && <span className="error"> · too heavy to fly well</span>}
        </p>
      ) : (
        <p className="error">These parts don't make a flyable quad.</p>
      )}
      <button className="primary" disabled={!report || report.thrustToWeight < 1.1} onClick={() => onUse(b)}>
        Fly this build
      </button>
    </section>
  );
}

function TuneImport({ setup, onUse }: { setup: DroneSetup; onUse(s: DroneSetup): void }) {
  const [text, setText] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <section className="panel">
      <p>
        In Betaflight Configurator open the <b>CLI</b> tab, type <code>diff all</code>, press Enter and paste everything
        here. Your PIDs, filters and rates are used on the class you've picked.
      </p>
      <textarea
        rows={10}
        spellCheck={false}
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="# Betaflight / STM32F7X2 (S7X2) 4.5.1 ..."
      />
      <div className="row">
        <button
          className="primary"
          onClick={() => {
            if (!/set\s+\w+\s*=/.test(text)) return setMsg("That doesn't look like Betaflight CLI output.");
            const cfg = parseBetaflightCli(text);
            onUse({ ...setup, tune: cfg.tune });
            store.settings({ rates: cfg.rates });
            setMsg(
              `Using ${cfg.craftName ?? "your"} tune${cfg.version ? ` (Betaflight ${cfg.version})` : ""}. ${cfg.warnings.length ? `Not simulated: ${cfg.warnings.slice(0, 3).join("; ")}` : ""}`,
            );
          }}
        >
          Use this tune
        </button>
        {setup.tune && (
          <button onClick={() => onUse({ ...setup, tune: undefined } as DroneSetup)}>Back to the stock tune</button>
        )}
      </div>
      {msg && <p>{msg}</p>}
      <p className="muted">
        Compare it with the stock tune in the <a href="#/tunelab">Tune lab</a>.
      </p>
    </section>
  );
}

function Share({ setup }: { setup: DroneSetup }) {
  const pilot = useProfile().settings.pilotName;
  const code = encodeSetup({ ...setup, rates: store.get().settings.rates, info: pilot ? { pilot } : {} });
  const link = `${location.origin}${location.pathname}#/drone?setup=${code}`;
  const [copied, setCopied] = useState(false);
  return (
    <section className="panel">
      <p>Send this link to share your quad, rates and tune:</p>
      <code className="share">{link}</code>
      <div className="row">
        <button
          className="primary"
          onClick={() => void navigator.clipboard?.writeText(link).then(() => setCopied(true))}
        >
          {copied ? "Copied" : "Copy link"}
        </button>
      </div>
    </section>
  );
}
