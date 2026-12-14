import { go } from "../../app/route";
import { useProfile } from "../../app/store";
import { nextChallenge } from "../../school/school";
import { maps } from "../../maps";
import { getGamepad } from "../../game/input";
import { useEffect, useState } from "react";
import { classNames } from "../common";

export function Menu() {
  const profile = useProfile();
  const next = nextChallenge(profile.school);
  const [pad, setPad] = useState<string | null>(null);
  useEffect(() => {
    const t = setInterval(() => setPad(getGamepad().connected() ? getGamepad().gamepadId() : null), 500);
    return () => clearInterval(t);
  }, []);
  const quad = profile.setup.preset ? classNames[profile.setup.preset] : (profile.setup.build?.name ?? "Custom quad");
  return (
    <div className="menu">
      <div className="brand">
        <h1>
          FPV<span>Online</span>
        </h1>
        <p>Fly an FPV quad in your browser, with your own radio.</p>
      </div>
      <nav className="tiles">
        <button className="tile t-free" onClick={() => go({ name: "free", map: "field" })}>
          <strong>Free flight</strong>
          <span>The Field and The Yard. No clock, no rules.</span>
        </button>
        <button className="tile t-race" onClick={() => go({ name: "races" })}>
          <strong>Race</strong>
          <span>Time trials, your ghost, bots and leaderboards.</span>
        </button>
        <button className="tile t-school" onClick={() => go({ name: "school" })}>
          <strong>Flight school</strong>
          <span>{next ? `Next: ${next.title}` : "All challenges done. Go race!"}</span>
        </button>
        <button className="tile t-world" onClick={() => go({ name: "world" })}>
          <strong>World</strong>
          <span>Fly anywhere on Earth, over real terrain and buildings.</span>
        </button>
      </nav>
      <nav className="row links">
        <button onClick={() => go({ name: "radio" })}>
          Radio {pad ? <span className="ok">● connected</span> : <span className="muted">● not connected</span>}
        </button>
        <button onClick={() => go({ name: "drone" })}>Quad: {quad}</button>
        <button onClick={() => go({ name: "boards" })}>Leaderboards</button>
        <button onClick={() => go({ name: "tunelab" })}>Tune lab</button>
        <button onClick={() => go({ name: "settings" })}>Settings</button>
      </nav>
      <footer className="muted">
        {maps.length} maps · Physics by <a href="https://www.npmjs.com/package/@fpvdronejs/core">@fpvdronejs/core</a> ·
        Map data © OpenStreetMap contributors
      </footer>
    </div>
  );
}
