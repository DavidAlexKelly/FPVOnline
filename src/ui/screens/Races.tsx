import { useState } from "react";
import { go, slug } from "../../app/route";
import { droneClass, useProfile } from "../../app/store";
import { courseKey, maps } from "../../maps";
import { Screen, classNames, fmtTime } from "../common";

export function Races() {
  const profile = useProfile();
  const cls = droneClass(profile.setup);
  const [bots, setBots] = useState(4);
  const [skill, setSkill] = useState(0.6);
  return (
    <Screen title="Race">
      <p className="muted">
        Racing as <b>{cls ? classNames[cls] : "a custom quad"}</b>
        {cls ? "" : " (custom quads can race but don't go on leaderboards)"}. Change it in <a href="#/drone">Quad</a>.
      </p>
      {maps.map((map) => (
        <section key={map.id} className="panel">
          <h2>{map.name}</h2>
          <div className="cards">
            {map.courses.map((course) => {
              const best = cls ? profile.bests[`${courseKey(map.id, course.name)}|${cls}`] : undefined;
              return (
                <article key={course.name} className="card">
                  <h3>{course.name}</h3>
                  <p className="muted">{course.description}</p>
                  <p>
                    {course.gates.length} gates · {course.laps} lap{course.laps > 1 ? "s" : ""}
                    {best && (
                      <>
                        {" "}
                        · your best <b>{fmtTime(best.time)}</b>
                      </>
                    )}
                  </p>
                  <div className="row">
                    <button
                      className="primary"
                      onClick={() => go({ name: "race", map: map.id, course: slug(course.name) })}
                    >
                      Time trial
                    </button>
                    <button
                      onClick={() => go({ name: "bots", map: map.id, course: slug(course.name), count: bots, skill })}
                    >
                      Race bots
                    </button>
                    <button onClick={() => go({ name: "boards", map: map.id, course: slug(course.name) })}>
                      Leaderboard
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      ))}
      <section className="panel">
        <h2>Bot races</h2>
        <label>
          Bots: <b>{bots}</b>
          <input type="range" min={1} max={8} value={bots} onChange={(e) => setBots(Number(e.target.value))} />
        </label>
        <label>
          Skill: <b>{skill < 0.4 ? "beginner" : skill < 0.7 ? "club racer" : skill < 0.9 ? "fast" : "pro"}</b>
          <input
            type="range"
            min={0.1}
            max={1}
            step={0.05}
            value={skill}
            onChange={(e) => setSkill(Number(e.target.value))}
          />
        </label>
      </section>
    </Screen>
  );
}
