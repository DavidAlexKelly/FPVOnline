import { useState } from "react";
import { go } from "../../app/route";
import { store } from "../../app/store";
import { RadioSetupPanel } from "./Radio";
import { track } from "../../app/analytics";

/** First run: plug in your radio → calibrate → flight school stage 1. */
export function Welcome() {
  const [step, setStep] = useState<"hello" | "radio" | "ready">("hello");
  const finish = (to: "school" | "menu") => {
    store.update((p) => {
      p.onboarded = true;
    });
    track(`onboarding:${to}`);
    if (to === "school") go({ name: "training", id: "v1" });
    else go({ name: "menu" });
  };
  return (
    <div className="screen welcome">
      <main>
        {step === "hello" && (
          <section className="panel">
            <h1>
              Welcome to FPV<span className="accent">Online</span>
            </h1>
            <p>
              A real FPV quad, simulated properly, in your browser. You'll fly it with the same sticks you'd use on the
              real thing.
            </p>
            <ol>
              <li>
                Plug in your radio (EdgeTX/OpenTX radios: choose <b>USB Joystick</b> when you connect), or use a
                gamepad.
              </li>
              <li>Check the sticks move the right way.</li>
              <li>Learn to fly, one step at a time.</li>
            </ol>
            <div className="row">
              <button className="primary" onClick={() => setStep("radio")}>
                Set up my radio
              </button>
              <button onClick={() => finish("menu")}>Skip, I know what I'm doing</button>
            </div>
          </section>
        )}
        {step === "radio" && (
          <section className="panel">
            <h2>Your radio</h2>
            <RadioSetupPanel />
            <div className="row">
              <button className="primary" onClick={() => setStep("ready")}>
                Sticks look right
              </button>
            </div>
          </section>
        )}
        {step === "ready" && (
          <section className="panel">
            <h2>Ready for your first flight</h2>
            <p>
              Flight school starts in velocity mode: the quad holds its height and stops when you let go. Arm with your
              arm switch (or Space on the keyboard), then push the throttle up.
            </p>
            <div className="row">
              <button className="primary" onClick={() => finish("school")}>
                Start flight school
              </button>
              <button onClick={() => finish("menu")}>Main menu</button>
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
