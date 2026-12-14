import { useEffect, useState } from "react";
import { go } from "../../app/route";
import { useProfile } from "../../app/store";
import { fetchBoard, online, type BoardRow } from "../../online/api";
import { builtinTracks, trackBoardKey } from "../../tracks";
import { useTrack } from "../useTrack";
import { Screen, classNames, fmtTime } from "../common";
import { bestKey } from "./Race";

export function Boards(props: { track?: string; group?: string }) {
  const profile = useProfile();
  const id = props.track ?? builtinTracks[0]!.id;
  const loaded = useTrack(id);
  const [cls, setCls] = useState(profile.setup.preset ?? "fiveInch");
  const [period, setPeriod] = useState<"all" | "week">("all");
  const [group, setGroup] = useState(props.group ?? "");
  const [rows, setRows] = useState<BoardRow[] | null | undefined>(undefined);
  const key = loaded ? trackBoardKey(loaded.track) : null;
  useEffect(() => {
    if (!key) return;
    setRows(undefined);
    void fetchBoard(key, { cls, period, ...(group ? { group } : {}) }).then(setRows);
  }, [key, cls, period, group]);
  const best = loaded ? profile.bests[bestKey(loaded.track, cls)] : undefined;
  const isBuiltin = builtinTracks.some((t) => t.id === id);
  return (
    <Screen title="Leaderboards" back={isBuiltin ? { name: "races" } : { name: "track", id }}>
      <div className="row filters">
        <select
          value={isBuiltin ? id : ""}
          onChange={(e) => go({ name: "boards", track: e.target.value, ...(group ? { group } : {}) })}
          aria-label="Track"
        >
          {!isBuiltin && <option value="">{loaded?.track.name ?? "This track"}</option>}
          {builtinTracks.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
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
      {loaded === null && <p className="error">That track couldn't be found.</p>}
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
                  <button onClick={() => go({ name: "race", track: id, ghost: r.id })}>Race ghost</button>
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
        <code>{`${location.origin}${location.pathname}#/boards/${id}?group=${group || "your-code"}`}</code>
      </p>
    </Screen>
  );
}
