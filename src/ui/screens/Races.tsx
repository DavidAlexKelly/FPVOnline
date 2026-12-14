import { useState } from "react";
import { go } from "../../app/route";
import { droneClass, useProfile } from "../../app/store";
import { maps } from "../../maps";
import { builtinTracks } from "../../tracks";
import { Screen, classNames, fmtTime } from "../common";
import { bestKey } from "./Race";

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
      <section className="panel">
        <h2>Tracks by everyone</h2>
        <p className="muted">
          Build your own on the maps, on flat ground or anywhere in the real world, or race what others have made.
        </p>
        <div className="row">
          <button className="primary" onClick={() => go({ name: "create" })}>
            Create a track
          </button>
          <button onClick={() => go({ name: "tracks", tab: "mine" })}>My tracks</button>
          <button onClick={() => go({ name: "tracks", tab: "community" })}>Community tracks</button>
        </div>
      </section>
      {maps.map((map) => (
        <section key={map.id} className="panel">
          <h2>{map.name}</h2>
          <div className="cards">
            {builtinTracks
              .filter((t) => t.base.kind === "map" && t.base.mapId === map.id)
              .map((t) => {
                const best = cls ? profile.bests[bestKey(t, cls)] : undefined;
                return (
                  <article key={t.id} className="card">
                    <h3>{t.name}</h3>
                    <p className="muted">{t.description}</p>
                    <p>
                      {t.course.gates.length} gates · {t.course.laps} lap{t.course.laps > 1 ? "s" : ""}
                      {best && (
                        <>
                          {" "}
                          · your best <b>{fmtTime(best.time)}</b>
                        </>
                      )}
                    </p>
                    <div className="row">
                      <button className="primary" onClick={() => go({ name: "race", track: t.id })}>
                        Time trial
                      </button>
                      <button onClick={() => go({ name: "bots", track: t.id, count: bots, skill })}>Race bots</button>
                      <button onClick={() => go({ name: "boards", track: t.id })}>Leaderboard</button>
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
