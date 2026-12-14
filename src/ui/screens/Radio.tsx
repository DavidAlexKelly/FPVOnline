import { useEffect, useRef, useState } from "react";
import {
  createCalibrationPanel,
  createControllerDiagram,
  createInputMonitor,
  profileFor,
  type InputMonitor,
} from "@fpvdronejs/core/input";
import { getGamepad } from "../../game/input";
import { useProfile } from "../../app/store";
import { Screen } from "../common";

/** Live stick diagram, detected radio, calibration and a raw monitor. Also used in onboarding. */
export function RadioSetupPanel() {
  const profile = useProfile();
  const diagramEl = useRef<HTMLDivElement>(null);
  const dialogEl = useRef<HTMLDivElement>(null);
  const monitorEl = useRef<HTMLDivElement>(null);
  const [name, setName] = useState<string | null>(null);
  const [notes, setNotes] = useState<string | null>(null);
  const [calibrating, setCalibrating] = useState(false);
  const [monitor, setMonitor] = useState<InputMonitor | null>(null);

  useEffect(() => {
    if (!diagramEl.current) return;
    const pad = getGamepad();
    const diagram = createControllerDiagram({ mode: profile.settings.stickMode, switches: ["arm", "mode", "turtle"] });
    diagramEl.current.replaceChildren(diagram.element);
    let raf = 0;
    const tick = () => {
      const f = pad.read(performance.now() / 1000);
      diagram.update(f);
      const id = pad.gamepadId();
      setName(id);
      const gp = id ? Array.from(navigator.getGamepads?.() ?? []).find((g) => g?.id === id) : null;
      const prof = gp ? profileFor(gp) : undefined;
      setNotes(
        prof
          ? `${prof.name}${prof.verified ? "" : " (layout not verified yet)"}${prof.notes ? `: ${prof.notes}` : ""}`
          : null,
      );
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [profile.settings.stickMode]);

  useEffect(() => () => monitor?.dispose(), [monitor]);

  return (
    <div className="radio-setup">
      <p>
        {name ? (
          <>
            Connected: <b>{name}</b>
            {notes && <span className="muted"> · {notes}</span>}
          </>
        ) : (
          <>
            No radio yet. Plug it in (EdgeTX: choose <b>USB Joystick</b>), then move a stick so the browser shows it.
          </>
        )}
      </p>
      <div className="diagram" ref={diagramEl} />
      <p className="muted">
        Move your sticks: the dots should follow. Throttle is the stick that doesn't spring back to the middle.
      </p>
      <div className="row">
        <button
          className="primary"
          disabled={calibrating}
          onClick={() => {
            if (!dialogEl.current) return;
            setCalibrating(true);
            createCalibrationPanel(dialogEl.current, {
              mode: profile.settings.stickMode,
              onDone: (c) => {
                getGamepad().setCalibration(c);
                setCalibrating(false);
              },
              onCancel: () => setCalibrating(false),
            });
          }}
        >
          Calibrate
        </button>
        <button
          onClick={() => {
            if (monitor) {
              monitor.dispose();
              setMonitor(null);
            } else if (monitorEl.current) setMonitor(createInputMonitor(monitorEl.current, getGamepad()));
          }}
        >
          {monitor ? "Hide raw axes" : "Show raw axes"}
        </button>
      </div>
      <div ref={dialogEl} className="dialog-host" />
      <div ref={monitorEl} className="monitor-host" />
    </div>
  );
}

export function Radio() {
  return (
    <Screen title="Radio setup">
      <section className="panel">
        <RadioSetupPanel />
      </section>
      <section className="panel">
        <h2>Tips</h2>
        <ul>
          <li>Set an arm switch on your radio and assign it to a channel. Arming needs throttle all the way down.</li>
          <li>A reset switch (or R on the keyboard) puts you back at the start.</li>
          <li>A turtle switch (or hold X) flips the quad back over after a crash, like Betaflight's turtle mode.</li>
          <li>On macOS with Safari, radios sometimes don't show up: Chrome or Firefox work best.</li>
        </ul>
      </section>
    </Screen>
  );
}
