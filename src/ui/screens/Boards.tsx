import { useEffect, useState } from "react";
import { go, slug } from "../../app/route";
import { useProfile } from "../../app/store";
import { courseKey, findCourse, maps } from "../../maps";
import { fetchBoard, online, type BoardRow } from "../../online/api";
import { Screen, classNames, fmtTime } from "../common";

export function Boards(props: { map?: string; course?: string; group?: string }) {
  const profile = useProfile();
  const map = maps.find((m) => m.id === props.map) ?? maps[0]!;
  const course = (props.course && findCourse(map.id, props.course)) || map.courses[0]!;
  const [cls, setCls] = useState(profile.setup.preset ?? "fiveInch");
  const [period, setPeriod] = useState<"all" | "week">("all");
  const [group, setGroup] = useState(props.group ?? "");
  const [rows, setRows] = useState<BoardRow[] | null | undefined>(undefined);
  useEffect(() => {
    setRows(undefined);
    void fetchBoard(courseKey(map.id, course.name), { cls, period, ...(group ? { group } : {}) }).then(setRows);
  }, [map.id, course.name, cls, period, group]);
  const best = profile.bests[`${courseKey(map.id, course.name)}|${cls}`];
  return (
    <Screen title="Leaderboards" back={{ name: "races" }}>
      <div className="row filters">
        <select
          value={`${map.id}/${slug(course.name)}`}
          onChange={(e) => {
            const [m, c] = e.target.value.split("/");
            go({ name: "boards", map: m!, course: c!, ...(group ? { group } : {}) });
          }}
          aria-label="Course"
        >
          {maps.flatMap((m) =>
            m.courses.map((c) => (
              <option key={`${m.id}/${slug(c.name)}`} value={`${m.id}/${slug(c.name)}`}>
                {m.name} · {c.name}
              </option>
            )),
          )}
        </select>
        <select value={cls} onChange={(e) => setCls(e.target.value as typeof cls)} aria-label="Drone class">
          {Object.entries(classNames).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        <select value={period} onChange={(e) => setPeriod(e.target.value as "all" | "week")} aria-label="Period">
          <option value="all">All time</option>
          <option value="week">This week</option>
        </select>
        <input
          placeholder="Friends code (optional)"
          value={group}
          onChange={(e) => setGroup(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""))}
          aria-label="Friends code"
        />
      </div>
      {!online() && (
        <p className="muted">Leaderboards aren't connected on this copy of FPVOnline (no API address set).</p>
      )}
      {rows === undefined && online() && <p className="muted">Loading…</p>}
      {rows === null && online() && <p className="error">Couldn't load the leaderboard.</p>}
      {rows && rows.length === 0 && <p className="muted">No times yet. Be the first!</p>}
      {rows && rows.length > 0 && (
        <table className="board">
          <thead>
            <tr>
              <th>#</th>
              <th>Pilot</th>
              <th>Time</th>
              <th>Best lap</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className={r.pilotId === profile.pilotId ? "you" : ""}>
                <td>{r.rank}</td>
                <td>{r.pilot}</td>
                <td className="mono">{fmtTime(r.time)}</td>
                <td className="mono">{fmtTime(r.bestLap)}</td>
                <td className="row">
                  <button onClick={() => go({ name: "replay", source: "online", id: r.id })}>Watch</button>
                  <button onClick={() => go({ name: "race", map: map.id, course: slug(course.name), ghost: r.id })}>
                    Race ghost
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {best && (
        <p>
          Your best here: <b>{fmtTime(best.time)}</b>{" "}
          {best.blob && <button onClick={() => go({ name: "replay", source: "local", id: best.blob! })}>Watch</button>}
        </p>
      )}
      <p className="muted">
        Friends boards: agree a code, enter it here and in <a href="#/settings">Settings</a>, and share{" "}
        <code>{`${location.origin}${location.pathname}#/boards/${map.id}/${slug(course.name)}?group=${group || "your-code"}`}</code>
      </p>
    </Screen>
  );
}
