import { defaultRates, type Rates } from "@fpvdronejs/core";
import { store, useProfile, type Settings as S } from "../../app/store";
import { Screen } from "../common";
import { sfx } from "../../game/sfx";

const ratePresets: { name: string; rates: Rates }[] = [
  { name: "Betaflight default", rates: defaultRates },
  {
    name: "Gentle (beginner)",
    rates: {
      roll: { type: "actual", center: 120, max: 400, expo: 0.3 },
      pitch: { type: "actual", center: 120, max: 400, expo: 0.3 },
      yaw: { type: "actual", center: 100, max: 300, expo: 0.2 },
    },
  },
  {
    name: "Freestyle",
    rates: {
      roll: { type: "actual", center: 200, max: 720, expo: 0.45 },
      pitch: { type: "actual", center: 200, max: 720, expo: 0.45 },
      yaw: { type: "actual", center: 180, max: 600, expo: 0.3 },
    },
  },
  {
    name: "Racing",
    rates: {
      roll: { type: "actual", center: 250, max: 850, expo: 0.25 },
      pitch: { type: "actual", center: 250, max: 850, expo: 0.25 },
      yaw: { type: "actual", center: 220, max: 600, expo: 0.2 },
    },
  },
];

function Toggle({ k, label, hint }: { k: keyof S; label: string; hint?: string }) {
  const s = useProfile().settings;
  return (
    <label className="check">
      <input
        type="checkbox"
        checked={Boolean(s[k])}
        onChange={(e) => store.settings({ [k]: e.target.checked } as Partial<S>)}
      />
      <span>
        {label}
        {hint && <small className="muted"> · {hint}</small>}
      </span>
    </label>
  );
}

export function Settings() {
  const { settings: s } = useProfile();
  const currentRates =
    ratePresets.find((r) => JSON.stringify(r.rates) === JSON.stringify(s.rates))?.name ?? "Custom (from Betaflight)";
  return (
    <Screen title="Settings">
      <section className="panel">
        <h2>Pilot</h2>
        <label>
          Pilot name (shown on leaderboards)
          <input value={s.pilotName} maxLength={24} onChange={(e) => store.settings({ pilotName: e.target.value })} />
        </label>
        <label>
          Friends board code
          <input
            value={s.group}
            maxLength={32}
            placeholder="e.g. tuesday-club"
            onChange={(e) => store.settings({ group: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "") })}
          />
        </label>
      </section>
      <section className="panel">
        <h2>Flying</h2>
        <label>
          Flight mode
          <select value={s.mode} onChange={(e) => store.settings({ mode: e.target.value as S["mode"] })}>
            <option value="acro">Acro (rate)</option>
            <option value="horizon">Horizon</option>
            <option value="angle">Angle (self-levelling)</option>
          </select>
        </label>
        <label>
          Rates
          <select
            value={currentRates}
            onChange={(e) => {
              const r = ratePresets.find((p) => p.name === e.target.value);
              if (r) store.settings({ rates: r.rates });
            }}
          >
            {ratePresets.map((r) => (
              <option key={r.name}>{r.name}</option>
            ))}
            {!ratePresets.some((r) => r.name === currentRates) && <option>{currentRates}</option>}
          </select>
        </label>
        <p className="muted">Import your own rates with your Betaflight tune in Quad.</p>
        <label>
          Stick mode (for diagrams)
          <select value={s.stickMode} onChange={(e) => store.settings({ stickMode: Number(e.target.value) as 1 | 2 })}>
            <option value={2}>Mode 2 (throttle left)</option>
            <option value={1}>Mode 1 (throttle right)</option>
          </select>
        </label>
        <label>
          Starting camera
          <select value={s.view} onChange={(e) => store.settings({ view: e.target.value as S["view"] })}>
            <option value="fpv">FPV</option>
            <option value="chase">Chase</option>
            <option value="los">Line of sight</option>
          </select>
        </label>
      </section>
      <section className="panel">
        <h2>Picture and sound</h2>
        <label>
          Video look
          <select value={s.video} onChange={(e) => store.settings({ video: e.target.value as S["video"] })}>
            <option value="clean">Clean</option>
            <option value="analog">Analog (breakup with range and walls)</option>
            <option value="digital">Digital (latency, blocky breakup)</option>
          </select>
        </label>
        <Toggle k="lens" label="FPV lens" hint="fisheye, rolling shutter, jello" />
        <Toggle k="osd" label="OSD" />
        <label>
          Volume
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={s.sound}
            onChange={(e) => {
              store.settings({ sound: Number(e.target.value) });
              sfx.setVolume(Number(e.target.value));
            }}
          />
        </label>
        <label>
          World mode: 3D buildings drawn up to
          <select
            value={s.buildingDistance}
            onChange={(e) => store.settings({ buildingDistance: e.target.value as S["buildingDistance"] })}
          >
            <option value="near">350 m (fastest)</option>
            <option value="medium">700 m</option>
            <option value="far">As far as the map loads</option>
          </select>
        </label>
        <Toggle k="lowQuality" label="Low quality" hint="no shadows, lower resolution: for older laptops" />
        <Toggle k="showPerf" label="Show performance" hint="frame time, draw calls and more while flying (F3)" />
        <Toggle
          k="workerPhysics"
          label="Physics in a background thread"
          hint="free flight, and race bots (which then fly through you); smoother on busy machines"
        />
      </section>
      <section className="panel">
        <h2>Controls</h2>
        <Toggle k="keyboard" label="Keyboard" hint="W/S throttle, A/D yaw, arrows pitch and roll, Space arm" />
        <label>
          Touch sticks
          <select value={s.touch} onChange={(e) => store.settings({ touch: e.target.value as S["touch"] })}>
            <option value="auto">On touch screens</option>
            <option value="on">Always</option>
            <option value="off">Never</option>
          </select>
        </label>
      </section>
      <section className="panel">
        <h2>Accessibility and privacy</h2>
        <Toggle k="captions" label="Captions for sound cues" />
        <Toggle k="colourSafe" label="Colour-blind-safe colours" />
        <Toggle k="liveWind" label="Live wind" hint="today's weather in free flight and World mode" />
        <Toggle k="analytics" label="Anonymous usage counts" hint="which modes get used; nothing about you" />
        <button
          className="danger"
          onClick={() => confirm("Reset all settings, best times and progress?") && store.reset()}
        >
          Reset everything
        </button>
      </section>
    </Screen>
  );
}
