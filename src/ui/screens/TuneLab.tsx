import { useEffect, useRef, useState } from "react";
import { compareTunes, createAnalysisPanel } from "@fpvdronejs/core/analysis";
import { parseBetaflightCli } from "@fpvdronejs/core/betaflight";
import type { BetaflightTune } from "@fpvdronejs/core";
import { setupModel } from "@fpvdronejs/core/setup";
import { useProfile } from "../../app/store";
import { Screen } from "../common";

/** Tune lab lite: fly the same test manoeuvres with the stock tune and yours, and compare step responses and noise. */
export function TuneLab() {
  const profile = useProfile();
  const [text, setText] = useState("");
  const [tune, setTune] = useState<Partial<BetaflightTune> | null>(profile.setup.tune ?? null);
  const [busy, setBusy] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!tune || !panel.current) return;
    setBusy(true);
    const el = panel.current;
    // Give the "working" state a frame to show: the comparison runs synchronously.
    const t = setTimeout(() => {
      const model = setupModel(profile.setup);
      const [stock, yours] = compareTunes(model, [{}, tune], { rates: profile.settings.rates });
      el.replaceChildren();
      createAnalysisPanel(el, yours!.analysis, {
        compare: [
          { label: "Stock", analysis: stock!.analysis },
          { label: "Yours", analysis: yours!.analysis },
        ],
        width: Math.min(900, el.clientWidth || 720),
      });
      setBusy(false);
    }, 30);
    return () => clearTimeout(t);
  }, [tune, profile.setup, profile.settings.rates]);
  return (
    <Screen title="Tune lab" wide>
      <section className="panel">
        <p>
          Paste a Betaflight <code>diff all</code> to compare it with the stock tune for your class: the same stick
          inputs are flown with both, and the step response and gyro noise are measured, like in PIDtoolbox.
        </p>
        <textarea
          rows={8}
          spellCheck={false}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="# Betaflight / ... diff all"
        />
        <div className="row">
          <button
            className="primary"
            onClick={() => setTune(parseBetaflightCli(text).tune)}
            disabled={!/set\s+\w+\s*=/.test(text)}
          >
            Compare
          </button>
          {profile.setup.tune && <button onClick={() => setTune(profile.setup.tune!)}>Use my current tune</button>}
        </div>
      </section>
      {busy && <p className="muted">Flying the test manoeuvres…</p>}
      <div ref={panel} className="analysis" />
    </Screen>
  );
}
