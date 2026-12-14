import { lazy, Suspense, useEffect } from "react";
import { go, useRoute } from "./route";
import { store } from "./store";
import { track } from "./analytics";
import { Menu } from "../ui/screens/Menu";

// Each screen loads on demand, so the menu appears quickly; World mode's map library only loads when used.
const Welcome = lazy(() => import("../ui/screens/Welcome").then((m) => ({ default: m.Welcome })));
const Free = lazy(() => import("../ui/screens/Free").then((m) => ({ default: m.Free })));
const Races = lazy(() => import("../ui/screens/Races").then((m) => ({ default: m.Races })));
const Race = lazy(() => import("../ui/screens/Race").then((m) => ({ default: m.Race })));
const Bots = lazy(() => import("../ui/screens/Bots").then((m) => ({ default: m.Bots })));
const School = lazy(() => import("../ui/screens/School").then((m) => ({ default: m.School })));
const Training = lazy(() => import("../ui/screens/Training").then((m) => ({ default: m.Training })));
const World = lazy(() => import("../ui/screens/World").then((m) => ({ default: m.World })));
const Settings = lazy(() => import("../ui/screens/Settings").then((m) => ({ default: m.Settings })));
const Radio = lazy(() => import("../ui/screens/Radio").then((m) => ({ default: m.Radio })));
const Drone = lazy(() => import("../ui/screens/Drone").then((m) => ({ default: m.Drone })));
const Boards = lazy(() => import("../ui/screens/Boards").then((m) => ({ default: m.Boards })));
const Replay = lazy(() => import("../ui/screens/Replay").then((m) => ({ default: m.Replay })));
const Tracks = lazy(() => import("../ui/screens/Tracks").then((m) => ({ default: m.Tracks })));
const TrackPage = lazy(() => import("../ui/screens/Tracks").then((m) => ({ default: m.TrackPage })));
const SharedTrack = lazy(() => import("../ui/screens/Tracks").then((m) => ({ default: m.SharedTrack })));
const Create = lazy(() => import("../ui/editor/Create").then((m) => ({ default: m.Create })));
const Editor = lazy(() => import("../ui/editor/Editor").then((m) => ({ default: m.Editor })));
const TuneLab = lazy(() => import("../ui/screens/TuneLab").then((m) => ({ default: m.TuneLab })));

export function App() {
  const route = useRoute();
  useEffect(() => {
    track("load", true);
    // First visit: onboarding, unless arriving on a shared link.
    if (!store.get().onboarded && route.name === "menu") go({ name: "welcome" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => track(`screen:${route.name}`), [route.name]);
  return (
    <Suspense fallback={<div className="loading">Loading…</div>}>
      {(() => {
        switch (route.name) {
          case "menu":
            return <Menu />;
          case "welcome":
            return <Welcome />;
          case "free":
            return <Free key={route.map} mapId={route.map} />;
          case "races":
            return <Races />;
          case "race":
            return (
              <Race
                key={`${route.track}/${route.ghost ?? ""}`}
                trackId={route.track}
                {...(route.ghost ? { ghostRun: route.ghost } : {})}
              />
            );
          case "bots":
            return <Bots key={route.track} trackId={route.track} count={route.count} skill={route.skill} />;
          case "tracks":
            return <Tracks tab={route.tab ?? "mine"} />;
          case "track":
            return <TrackPage key={route.id} id={route.id} />;
          case "shared":
            return <SharedTrack code={route.code} />;
          case "create":
            return <Create />;
          case "editor":
            return <Editor key={route.id} id={route.id} />;
          case "school":
            return <School />;
          case "training":
            return <Training key={route.id} id={route.id} />;
          case "world":
            return <World />;
          case "settings":
            return <Settings />;
          case "radio":
            return <Radio />;
          case "drone":
            return <Drone {...(route.setup ? { shared: route.setup } : {})} />;
          case "boards":
            return <Boards {...route} />;
          case "replay":
            return <Replay key={route.id} source={route.source} id={route.id} />;
          case "tunelab":
            return <TuneLab />;
        }
      })()}
    </Suspense>
  );
}
