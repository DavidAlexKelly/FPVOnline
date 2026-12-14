import { go } from "../../app/route";
import { useProfile } from "../../app/store";
import { allChallenges, nextChallenge, school, stageUnlocked } from "../../school/school";
import { Screen, Stars } from "../common";

export function School() {
  const profile = useProfile();
  const next = nextChallenge(profile.school);
  const stars = Object.values(profile.school).reduce((a, b) => a + b, 0);
  return (
    <Screen title="Flight school">
      <p>
        {stars} of {allChallenges.length * 3} stars.{" "}
        {next ? (
          <>
            Next step:{" "}
            <button className="link" onClick={() => go({ name: "training", id: next.id })}>
              {next.title}
            </button>
          </>
        ) : (
          <>
            You've done it all. Time to <a href="#/races">race</a>.
          </>
        )}
      </p>
      {school.map((stage, i) => {
        const open = stageUnlocked(i, profile.school);
        return (
          <section key={stage.id} className={`panel stage${open ? "" : " locked"}`}>
            <h2>{stage.title}</h2>
            <p className="muted">{stage.blurb}</p>
            <div className="cards">
              {stage.challenges.map((c) => (
                <button
                  key={c.id}
                  className="card challenge"
                  disabled={!open}
                  onClick={() => go({ name: "training", id: c.id })}
                >
                  <strong>{c.title}</strong>
                  <Stars n={profile.school[c.id] ?? 0} />
                  <span className="muted">{c.hint}</span>
                </button>
              ))}
            </div>
            {!open && <p className="muted">Get a star in every challenge above to unlock.</p>}
          </section>
        );
      })}
    </Screen>
  );
}
