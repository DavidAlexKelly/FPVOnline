/** My tracks, community tracks, a track's page, and opening shared track links. */
import { useEffect, useRef, useState } from "react";
import { go } from "../../app/route";
import { droneClass, store, useProfile } from "../../app/store";
import { getBlob } from "../../app/blobs";
import { decodeColliders, encodeColliders } from "@fpvdronejs/core/collide";
import {
  fetchBoard,
  listTracks,
  online,
  publishTrack,
  trackAction,
  type BoardRow,
  type TrackSummary,
} from "../../online/api";
import {
  base64ToBytes,
  bytesToBase64,
  decodeTrack,
  encodeTrack,
  trackBoardKey,
  trackFile,
  validateTrack,
  type Track,
} from "../../tracks";
import { deleteDraft, listDrafts, saveDraft, saveWorld, type LoadedTrack } from "../../tracks/client";
import { useTrack } from "../useTrack";
import { Screen, download, fmtTime } from "../common";
import { bestKey } from "./Race";
import { courseBounds } from "../../editor/bake";

const baseLabel = (t: Pick<Track, "base">) =>
  t.base.kind === "map"
    ? t.base.mapId === "field"
      ? "The Field"
      : t.base.mapId === "yard"
        ? "The Yard"
        : t.base.mapId
    : t.base.kind === "flat"
      ? "Flat ground"
      : "Real world";

const newId = () => `draft-${Math.random().toString(36).slice(2, 10)}`;

/** A copy of a track you can edit. */
async function copyToDrafts(loaded: LoadedTrack): Promise<string> {
  const p = store.get();
  const t: Track = {
    ...structuredClone(loaded.track),
    id: newId(),
    created: new Date().toISOString(),
    author: { name: p.settings.pilotName || "Pilot", pilotId: p.pilotId },
    ...(loaded.source === "published" ? { parent: loaded.track.id } : {}),
  };
  if (!loaded.track.id.includes("/")) t.name = loaded.source === "draft" ? `${t.name} (copy)` : t.name;
  if (loaded.baked && t.base.kind === "real") await saveWorld(t.base.world, loaded.baked);
  await saveDraft(t);
  return t.id;
}

export function Tracks({ tab }: { tab: "mine" | "community" }) {
  return (
    <Screen title="Tracks" back={{ name: "races" }} wide>
      <div className="tabs" role="tablist">
        <button
          role="tab"
          aria-selected={tab === "mine"}
          className={tab === "mine" ? "on" : ""}
          onClick={() => go({ name: "tracks", tab: "mine" })}
        >
          My tracks
        </button>
        <button
          role="tab"
          aria-selected={tab === "community"}
          className={tab === "community" ? "on" : ""}
          onClick={() => go({ name: "tracks", tab: "community" })}
        >
          Community
        </button>
        <span className="spacer" />
        <button className="primary" onClick={() => go({ name: "create" })}>
          Create a track
        </button>
      </div>
      {tab === "mine" ? <Mine /> : <Community />}
    </Screen>
  );
}

function Mine() {
  const [drafts, setDrafts] = useState<Track[] | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const reload = () => void listDrafts().then(setDrafts);
  useEffect(reload, []);
  const importFile = async (f: File) => {
    try {
      const data = JSON.parse(await f.text()) as Track & { world?: string };
      const problems = validateTrack({
        ...data,
        base: data.base.kind === "real" ? { ...data.base, world: data.base.world || "x" } : data.base,
      });
      if (problems.length) return setMsg(`That file isn't a valid track: ${problems[0]!.message}`);
      const p = store.get();
      const t: Track = {
        ...data,
        id: newId(),
        author: data.author ?? { name: p.settings.pilotName || "Pilot", pilotId: p.pilotId },
      };
      if (data.world && t.base.kind === "real") {
        const bytes = base64ToBytes(data.world);
        await saveWorld(t.base.world, decodeColliders(bytes));
      }
      delete (t as { world?: string }).world;
      await saveDraft(t);
      setMsg(`Imported "${t.name}".`);
      reload();
    } catch {
      setMsg("Couldn't read that file.");
    }
  };
  return (
    <>
      <div className="row">
        <button onClick={() => file.current?.click()}>Import a .fpvtrack file</button>
        <input
          ref={file}
          type="file"
          accept=".fpvtrack,application/json"
          hidden
          onChange={(e) => e.target.files?.[0] && void importFile(e.target.files[0])}
        />
        {msg && <span className="muted">{msg}</span>}
      </div>
      {drafts === null && <p className="muted">Loading…</p>}
      {drafts?.length === 0 && <p className="muted">No tracks yet. Create one, or start from a template.</p>}
      <div className="cards">
        {drafts?.map((t) => (
          <TrackCard
            key={t.id}
            name={t.name}
            thumbnail={t.thumbnail}
            detail={`${baseLabel(t)} · ${t.course.gates.length} gates · ${t.course.laps} lap${t.course.laps > 1 ? "s" : ""}`}
            onOpen={() => go({ name: "track", id: t.id })}
          />
        ))}
      </div>
    </>
  );
}

function Community() {
  const [sort, setSort] = useState<"new" | "popular" | "top">("popular");
  const [base, setBase] = useState<"" | "map" | "flat" | "real">("");
  const [near, setNear] = useState<{ lng: number; lat: number } | null>(null);
  const [tracks, setTracks] = useState<TrackSummary[] | null | undefined>(undefined);
  useEffect(() => {
    setTracks(undefined);
    void listTracks({ sort, ...(base ? { base } : {}), ...(near ? { near } : {}) }).then(setTracks);
  }, [sort, base, near]);
  if (!online())
    return <p className="muted">Community tracks need the FPVOnline server, which isn't connected on this copy.</p>;
  return (
    <>
      <div className="row filters">
        <select value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} aria-label="Sort">
          <option value="popular">Most played</option>
          <option value="top">Most liked</option>
          <option value="new">Newest</option>
        </select>
        <select value={base} onChange={(e) => setBase(e.target.value as typeof base)} aria-label="Kind">
          <option value="">All kinds</option>
          <option value="map">On maps</option>
          <option value="flat">Flat ground</option>
          <option value="real">Real world</option>
        </select>
        <button
          className={near ? "on" : ""}
          onClick={() => {
            if (near) return setNear(null);
            navigator.geolocation?.getCurrentPosition(
              (p) => setNear({ lng: p.coords.longitude, lat: p.coords.latitude }),
              () => undefined,
            );
          }}
        >
          {near ? "Near me ✓" : "Near me"}
        </button>
      </div>
      {tracks === undefined && <p className="muted">Loading…</p>}
      {tracks === null && <p className="error">Couldn't load tracks.</p>}
      {tracks?.length === 0 && <p className="muted">No tracks here yet.</p>}
      <div className="cards">
        {tracks?.map((t) => (
          <TrackCard
            key={t.id}
            name={t.name}
            thumbnail={t.thumbnail}
            detail={`by ${t.author} · ${t.base === "real" ? "Real world" : t.base === "flat" ? "Flat ground" : "Map"} · ${t.gates} gates · ${Math.round(t.length)} m`}
            extra={`${t.plays} plays · ♥ ${t.likes}${t.best ? ` · best ${fmtTime(t.best)}` : ""}`}
            onOpen={() => go({ name: "track", id: t.id })}
          />
        ))}
      </div>
    </>
  );
}

function TrackCard(props: {
  name: string;
  thumbnail?: string | undefined;
  detail: string;
  extra?: string;
  onOpen(): void;
}) {
  return (
    <button className="card track-card" onClick={props.onOpen}>
      {props.thumbnail ? <img src={props.thumbnail} alt="" /> : <div className="thumb-empty" />}
      <strong>{props.name}</strong>
      <span className="muted">{props.detail}</span>
      {props.extra && <span className="muted">{props.extra}</span>}
    </button>
  );
}

export function TrackPage({ id }: { id: string }) {
  const loaded = useTrack(id);
  const profile = useProfile();
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [liked, setLiked] = useState(false);
  const [rows, setRows] = useState<BoardRow[] | null>(null);
  const cls = droneClass(profile.setup);
  useEffect(() => {
    if (!loaded || loaded.source === "draft") return;
    void fetchBoard(trackBoardKey(loaded.track), { cls: cls ?? "fiveInch", period: "all" }).then((r) =>
      setRows(r?.slice(0, 5) ?? null),
    );
  }, [loaded, cls]);
  if (loaded === undefined) return <div className="loading">Loading track…</div>;
  if (loaded === null)
    return (
      <Screen title="Track" back={{ name: "tracks" }}>
        <p>That track couldn't be found.</p>
      </Screen>
    );
  const t = loaded.track;
  const draft = loaded.source === "draft";
  const best = profile.bests[bestKey(t, cls)];
  const length = (() => {
    const g = t.course.gates;
    let d = 0;
    for (let i = 0; i < g.length; i++) {
      const a = g[i]!.position;
      const b = g[(i + 1) % g.length]!.position;
      d += Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    }
    return d;
  })();

  const share = async () => {
    if (t.base.kind === "real" && draft)
      return setMsg("Real-world tracks are shared by publishing them (their terrain is too big for a link).");
    const code = await encodeTrack(t);
    const link = `${location.origin}${location.pathname}#/track?t=${code}`;
    await navigator.clipboard?.writeText(link).catch(() => undefined);
    setMsg(`Link copied (${link.length} characters).`);
  };
  const publish = async () => {
    const problems = validateTrack(t);
    if (problems.length) return setMsg(`Can't publish yet: ${problems[0]!.message}.`);
    if (!profile.settings.pilotName)
      return setMsg("Set your pilot name in Settings first: it's shown as the track's author.");
    setBusy(true);
    setMsg("Checking your track (the server flies it with a bot)…");
    const world = t.base.kind === "real" ? await getBlob(`world:${t.base.world}`) : null;
    const res = await publishTrack(
      { ...t, author: { name: profile.settings.pilotName, pilotId: profile.pilotId } },
      world,
    );
    setBusy(false);
    if (!res.ok || !res.id) return setMsg(res.reason ?? "Publishing failed.");
    setMsg("Published! It has its own leaderboard now.");
    go({ name: "track", id: res.id });
  };
  const exportFile = async () => {
    const world = t.base.kind === "real" ? await getBlob(`world:${t.base.world}`) : null;
    const withWorld = world ? { ...t, world: bytesToBase64(encodeColliders(decodeColliders(world))) } : t;
    download(
      world ? new Blob([JSON.stringify(withWorld, null, 2)]) : trackFile(t),
      `${t.name.replace(/[^\w -]+/g, "").trim() || "track"}.fpvtrack`,
    );
  };

  return (
    <Screen title={t.name} back={{ name: "tracks", tab: draft ? "mine" : "community" }} wide>
      <div className="track-page">
        <div>
          {t.thumbnail ? (
            <img className="track-thumb" src={t.thumbnail} alt="" />
          ) : (
            <div className="track-thumb thumb-empty" />
          )}
        </div>
        <section className="panel">
          <p>
            {baseLabel(t)} · {t.course.gates.length} gates · {t.course.laps} lap{t.course.laps > 1 ? "s" : ""} · about{" "}
            {Math.round(length)} m a lap
            {t.wind ? ` · wind ${t.wind.speed} m/s` : " · still air"}
          </p>
          <p className="muted">
            {draft ? "Your draft" : `By ${t.author.name}`}
            {t.parent ? " · remix" : ""}
          </p>
          {t.description && <p>{t.description}</p>}
          {best && (
            <p>
              Your best: <b>{fmtTime(best.time)}</b>
            </p>
          )}
          <div className="row">
            <button
              className="primary"
              disabled={t.course.gates.length < 2}
              onClick={() => go({ name: "race", track: t.id })}
            >
              {draft ? "Practise" : "Race"}
            </button>
            <button
              disabled={t.course.gates.length < 2}
              onClick={() => go({ name: "bots", track: t.id, count: 4, skill: 0.6 })}
            >
              Race bots
            </button>
            {draft ? (
              <button onClick={() => go({ name: "editor", id: t.id })}>Edit</button>
            ) : (
              <button onClick={() => void copyToDrafts(loaded).then((nid) => go({ name: "editor", id: nid }))}>
                Edit a copy
              </button>
            )}
            {draft && (
              <button onClick={() => void copyToDrafts(loaded).then((nid) => go({ name: "track", id: nid }))}>
                Duplicate
              </button>
            )}
          </div>
          <div className="row">
            {draft && online() && (
              <button disabled={busy} onClick={() => void publish()}>
                Publish
              </button>
            )}
            <button onClick={() => void share()}>Copy link</button>
            <button onClick={() => void exportFile()}>Export file</button>
            {!draft && online() && (
              <>
                <button
                  className={liked ? "on" : ""}
                  onClick={() =>
                    void trackAction(t.id, liked ? "unlike" : "like", profile.pilotId).then((r) => {
                      if (r) setLiked(!liked);
                    })
                  }
                >
                  {liked ? "♥ Liked" : "♡ Like"}
                </button>
                <button
                  onClick={() => {
                    const reason = prompt("What's wrong with this track? (rude name, spam, broken…)");
                    if (reason)
                      void trackAction(t.id, "report", profile.pilotId, reason.slice(0, 200)).then(() =>
                        setMsg("Thanks, we'll take a look."),
                      );
                  }}
                >
                  Report
                </button>
              </>
            )}
            {draft && (
              <button
                className="danger"
                onClick={() => {
                  if (confirm(`Delete "${t.name}"?`))
                    void deleteDraft(t.id).then(() => go({ name: "tracks", tab: "mine" }));
                }}
              >
                Delete
              </button>
            )}
          </div>
          {msg && <p className="muted">{msg}</p>}
          {t.base.kind === "real" && (
            <p className="muted">
              Area {Math.round(courseBounds(t).max[0] - courseBounds(t).min[0])} ×{" "}
              {Math.round(courseBounds(t).max[1] - courseBounds(t).min[1])} m · map data © OpenStreetMap contributors
            </p>
          )}
        </section>
        {!draft && (
          <section className="panel">
            <h2>Leaderboard</h2>
            {rows === null && (
              <p className="muted">{online() ? "No times yet." : "Leaderboards aren't connected here."}</p>
            )}
            {rows && rows.length === 0 && <p className="muted">No times yet. Be the first!</p>}
            {rows && rows.length > 0 && (
              <ol>
                {rows.map((r) => (
                  <li key={r.id}>
                    {r.pilot} <span className="mono">{fmtTime(r.time)}</span>
                  </li>
                ))}
              </ol>
            )}
            <button onClick={() => go({ name: "boards", track: t.id })}>Full leaderboard</button>
          </section>
        )}
      </div>
    </Screen>
  );
}

/** A `#/track?t=…` link: save the track to My tracks and open it. */
export function SharedTrack({ code }: { code: string }) {
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    void (async () => {
      try {
        const t = await decodeTrack(code);
        const problems = validateTrack(t);
        if (problems.length) throw new Error(problems[0]!.message);
        const p = store.get();
        const copy: Track = {
          ...t,
          id: newId(),
          created: new Date().toISOString(),
          author: t.author ?? { name: "Someone", pilotId: p.pilotId },
        };
        await saveDraft(copy);
        go({ name: "track", id: copy.id });
      } catch (e) {
        setError((e as Error).message);
      }
    })();
  }, [code]);
  return (
    <Screen title="Shared track" back={{ name: "tracks" }}>
      {error ? (
        <p className="error">This link doesn't contain a valid track ({error}).</p>
      ) : (
        <p className="muted">Opening…</p>
      )}
    </Screen>
  );
}
