import { useState } from "react";
import { go } from "../../app/route";
import { store } from "../../app/store";
import { allChallenges, nextChallenge } from "../../school/school";
import { field } from "../../maps/field";
import { trainingMode } from "../../game/modes";
import { Session } from "../../game/session";
import { FlightView } from "../FlightView";
import { Stars } from "../common";
import { track } from "../../app/analytics";

export function Training({ id }: { id: string }) {
  const challenge = allChallenges.find((c) => c.id === id);
  const [result, setResult] = useState<{ passed: boolean; stars: number; reason?: string } | null>(null);
  const [attempt, setAttempt] = useState(0);
  if (!challenge) return <div className="screen">Unknown challenge.</div>;
  const retry = () => {
    setResult(null);
    setAttempt((a) => a + 1);
  };
  const next = result?.passed ? nextChallenge(store.get().school) : null;
  return (
    <FlightView
      key={`${id}:${attempt}`}
      create={(host) => {
        const p = store.get();
        track(`school:${id}:start`);
        const session = new Session({
          host,
          map: field,
          ...(challenge.course ? { course: challenge.course } : {}),
          settings: { ...p.settings, mode: "acro" },
          setup: p.setup,
          spawn: challenge.spawn,
          // Beginner stages in still air.
          wind: challenge.flightMode === "acro" ? field.wind : null,
        });
        const mode = trainingMode(session, {
          challenge,
          onResult: (passed, stars, _score, reason) => {
            track(`school:${id}:${passed ? "pass" : "fail"}`);
            if (passed) {
              store.update((pr) => {
                pr.school[id] = Math.max(pr.school[id] ?? 0, stars);
              });
            }
            setResult({ passed, stars, ...(reason ? { reason } : {}) });
          },
        });
        return { session, mode };
      }}
      onExit={() => go({ name: "school" })}
      help="Esc menu · R restart"
      panel={
        result && (
          <div className="panel center results">
            <h2>{result.passed ? "Passed!" : "Not quite"}</h2>
            {result.passed ? <Stars n={result.stars} /> : <p>{result.reason}</p>}
            <div className="row">
              {next && next.id !== id ? (
                <button className="primary" autoFocus onClick={() => go({ name: "training", id: next.id })}>
                  Next: {next.title}
                </button>
              ) : null}
              <button className={next ? "" : "primary"} onClick={retry} autoFocus={!next}>
                {result.passed ? "Go for more stars" : "Try again"}
              </button>
              <button onClick={() => go({ name: "school" })}>Flight school</button>
            </div>
          </div>
        )
      }
    />
  );
}
