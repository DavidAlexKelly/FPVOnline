/** Builds the 3D scene for a map layout: clean low-poly, instanced so even busy maps are a handful of draw calls. */
import * as THREE from "three";
import { createGateMesh, mergeStatic } from "@fpvdronejs/core/three";
import { resolveCourse, type Course } from "@fpvdronejs/core/race";
import { createRandom } from "@fpvdronejs/core";
import { isUpright, type MapLayout, type Prop } from "./layout";

const deg = Math.PI / 180;
/** fpvjs (x east, y north, z up) → three.js (x, y up, -z north). */
const T = (x: number, y: number, z: number) => new THREE.Vector3(x, z, -y);

export interface MapScene {
  root: THREE.Group;
  sun: THREE.DirectionalLight;
  gates: THREE.Object3D[];
  /** Highlight the next gate. */
  setActiveGate(index: number): void;
  /** Move the shadow camera to follow a point (fpvjs coordinates). */
  follow(x: number, y: number, z: number): void;
  dispose(): void;
}

function skyDome(top: number, horizon: number, ground: number): THREE.Mesh {
  const geo = new THREE.SphereGeometry(4000, 32, 16);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      top: { value: new THREE.Color(top) },
      horizon: { value: new THREE.Color(horizon) },
      ground: { value: new THREE.Color(ground).multiplyScalar(0.8) },
    },
    vertexShader: `varying vec3 vDir; void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform vec3 top; uniform vec3 horizon; uniform vec3 ground; varying vec3 vDir;
      void main() {
        float h = vDir.y;
        vec3 c = h > 0.0 ? mix(horizon, top, pow(h, 0.6)) : mix(horizon, ground, pow(-h, 0.4));
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = -1;
  mesh.frustumCulled = false;
  return mesh;
}

function groundMesh(layout: MapLayout): THREE.Mesh {
  const size = Math.max(1200, layout.extent * 6);
  const geo = new THREE.PlaneGeometry(size, size, 120, 120);
  geo.rotateX(-Math.PI / 2);
  const random = createRandom(layout.id.length * 97 + 3);
  const base = new THREE.Color(layout.groundColor);
  const colors: number[] = [];
  const c = new THREE.Color();
  const pos = geo.attributes.position!;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const n = Math.sin(x * 0.045) * Math.cos(z * 0.05) * 0.04 + (random() - 0.5) * 0.06;
    c.copy(base).offsetHSL(n * 0.3, 0, n);
    colors.push(c.r, c.g, c.b);
  }
  geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  const mesh = new THREE.Mesh(
    geo,
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, flatShading: true }),
  );
  mesh.receiveShadow = true;
  return mesh;
}

/** One InstancedMesh per prop look, filled from a list of matrices and colours. */
class Instancer {
  private readonly items = new Map<
    string,
    { geo: THREE.BufferGeometry; mat: THREE.Material; list: { m: THREE.Matrix4; c?: THREE.Color }[] }
  >();
  add(key: string, geo: () => THREE.BufferGeometry, mat: () => THREE.Material, m: THREE.Matrix4, color?: number) {
    let entry = this.items.get(key);
    if (!entry) {
      entry = { geo: geo(), mat: mat(), list: [] };
      this.items.set(key, entry);
    }
    entry.list.push({ m, ...(color !== undefined ? { c: new THREE.Color(color) } : {}) });
  }
  build(root: THREE.Object3D) {
    for (const { geo, mat, list } of this.items.values()) {
      const mesh = new THREE.InstancedMesh(geo, mat, list.length);
      list.forEach((it, i) => {
        mesh.setMatrixAt(i, it.m);
        if (it.c) mesh.setColorAt(i, it.c);
      });
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.computeBoundingSphere();
      root.add(mesh);
    }
  }
}

const flat = (color = 0xffffff, extra: THREE.MeshStandardMaterialParameters = {}) =>
  new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 0.9, ...extra });

function compose(pos: THREE.Vector3, yaw: number, scale: THREE.Vector3): THREE.Matrix4 {
  return new THREE.Matrix4().compose(
    pos,
    new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw),
    scale,
  );
}

/** Textures drawn on a canvas: corrugated containers and windowed buildings. */
function stripes(kind: "container" | "building"): THREE.Texture | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const g = canvas.getContext("2d")!;
  g.fillStyle = "#fff";
  g.fillRect(0, 0, 64, 64);
  if (kind === "container") {
    g.fillStyle = "rgba(0,0,0,0.18)";
    for (let x = 0; x < 64; x += 8) g.fillRect(x, 0, 3, 64);
  } else {
    g.fillStyle = "rgba(20,30,40,0.55)";
    for (let y = 8; y < 64; y += 21) for (let x = 6; x < 64; x += 16) g.fillRect(x, y, 9, 9);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function addProp(inst: Instancer, root: THREE.Group, p: Prop, random: () => number) {
  const at = T(p.at[0], p.at[1], p.at[2]);
  switch (p.kind) {
    case "tree": {
      const trunk = p.height * 0.45;
      inst.add(
        "trunk",
        () => new THREE.CylinderGeometry(0.12, 0.2, 1, 6).translate(0, 0.5, 0),
        () => flat(0x6b4a2f),
        compose(at, 0, new THREE.Vector3(1, trunk + p.crown, 1)),
      );
      const crownAt = at.clone().add(new THREE.Vector3(0, p.height - p.crown, 0));
      const tint = new THREE.Color(0x3f7a2e).offsetHSL((random() - 0.5) * 0.04, 0, (random() - 0.5) * 0.08).getHex();
      inst.add(
        "crown",
        () => new THREE.IcosahedronGeometry(1, 1),
        () => flat(0xffffff),
        compose(crownAt, random() * 6, new THREE.Vector3(p.crown, p.crown * 0.9, p.crown)),
        tint,
      );
      break;
    }
    case "pine": {
      inst.add(
        "trunk",
        () => new THREE.CylinderGeometry(0.12, 0.2, 1, 6).translate(0, 0.5, 0),
        () => flat(0x6b4a2f),
        compose(at, 0, new THREE.Vector3(1, p.height * 0.35, 1)),
      );
      const tint = new THREE.Color(0x2f5e33).offsetHSL((random() - 0.5) * 0.03, 0, (random() - 0.5) * 0.06).getHex();
      inst.add(
        "cone",
        () => new THREE.ConeGeometry(1, 1, 7).translate(0, 0.5, 0),
        () => flat(0xffffff),
        compose(
          at.clone().add(new THREE.Vector3(0, p.height * 0.25, 0)),
          random() * 6,
          new THREE.Vector3(p.radius, p.height * 0.78, p.radius),
        ),
        tint,
      );
      break;
    }
    case "bush": {
      const tint = new THREE.Color(0x4d8a35).offsetHSL(0, 0, (random() - 0.5) * 0.1).getHex();
      inst.add(
        "bush",
        () => new THREE.IcosahedronGeometry(1, 0),
        () => flat(0xffffff),
        compose(
          at.clone().add(new THREE.Vector3(0, p.radius * 0.5, 0)),
          random() * 6,
          new THREE.Vector3(p.radius, p.radius * 0.75, p.radius),
        ),
        tint,
      );
      break;
    }
    case "rock":
      inst.add(
        "rock",
        () => new THREE.DodecahedronGeometry(1, 0),
        () => flat(0x8d8c86),
        compose(
          at.clone().add(new THREE.Vector3(0, p.radius * 0.35, 0)),
          random() * 6,
          new THREE.Vector3(p.radius, p.radius * 0.7, p.radius * 1.1),
        ),
      );
      break;
    case "box": {
      const look = p.look ?? "plain";
      const center = at.clone().add(new THREE.Vector3(0, p.size[2] / 2, 0));
      const scale = new THREE.Vector3(p.size[0], p.size[2], p.size[1]);
      if (look === "container" || look === "building") {
        // Textured looks are separate meshes so the texture can repeat at the right scale.
        const tex = stripes(look);
        if (tex)
          tex.repeat.set(
            look === "container" ? Math.max(p.size[0], p.size[1]) / 2 : Math.max(p.size[0], p.size[1]) / 6,
            look === "container" ? 1 : p.size[2] / 6,
          );
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), flat(p.color, tex ? { map: tex } : {}));
        mesh.position.copy(center);
        mesh.scale.copy(scale);
        mesh.rotation.y = (p.yaw ?? 0) * deg;
        mesh.castShadow = mesh.receiveShadow = true;
        root.add(mesh);
      } else {
        inst.add(
          `box:${look}`,
          () => new THREE.BoxGeometry(1, 1, 1),
          () => flat(0xffffff, { roughness: look === "concrete" ? 1 : 0.8 }),
          compose(center, (p.yaw ?? 0) * deg, scale),
          p.color,
        );
      }
      break;
    }
    case "cylinder":
      inst.add(
        "cyl",
        () => new THREE.CylinderGeometry(1, 1, 1, 14).translate(0, 0.5, 0),
        () => flat(0xffffff, { roughness: 0.7 }),
        compose(at, 0, new THREE.Vector3(p.radius, p.height, p.radius)),
        p.color,
      );
      break;
    case "cone":
      inst.add(
        "cone-prop",
        () => new THREE.ConeGeometry(0.16, 0.46, 12).translate(0, 0.23, 0),
        () => flat(0xffffff, { roughness: 0.6 }),
        compose(at, 0, new THREE.Vector3(1, 1, 1)),
        p.color ?? 0xff6a1a,
      );
      break;
    case "pole":
      inst.add(
        "pole",
        () => new THREE.CylinderGeometry(0.05, 0.05, 1, 8).translate(0, 0.5, 0),
        () => flat(0xffffff, { roughness: 0.5 }),
        compose(at, 0, new THREE.Vector3(1, p.height, 1)),
        p.color ?? 0xf2f2f2,
      );
      break;
    case "tyres":
      for (let i = 0; i < p.count; i++) {
        inst.add(
          "tyre",
          () => new THREE.TorusGeometry(0.26, 0.1, 8, 18).rotateX(Math.PI / 2),
          () => flat(0x1d1d1f, { roughness: 0.9 }),
          compose(at.clone().add(new THREE.Vector3(0, 0.11 + i * 0.22, 0)), 0, new THREE.Vector3(1, 1.1, 1)),
        );
      }
      break;
    case "net": {
      const g = new THREE.Group();
      const mesh = new THREE.Mesh(
        new THREE.PlaneGeometry(p.size[0], p.size[1], Math.ceil(p.size[0] * 4), Math.ceil(p.size[1] * 4)),
        new THREE.MeshBasicMaterial({ color: 0x222222, wireframe: true, transparent: true, opacity: 0.55 }),
      );
      mesh.position.y = p.size[1] / 2;
      g.add(mesh);
      for (const side of [-1, 1]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, p.size[1], 6), flat(0x555555));
        post.position.set((side * p.size[0]) / 2, p.size[1] / 2, 0);
        post.castShadow = true;
        g.add(post);
      }
      g.position.copy(at);
      g.rotation.y = (p.yaw ?? 0) * deg;
      root.add(g);
      break;
    }
    case "arch": {
      const g = new THREE.Group();
      const mat = flat(p.color ?? 0xff3b3b, { roughness: 0.4 });
      const tube = 0.35;
      for (const side of [-1, 1]) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(tube, tube, p.height, 14), mat);
        leg.position.set(side * (p.width / 2 + tube), p.height / 2, 0);
        g.add(leg);
      }
      const top = new THREE.Mesh(new THREE.CylinderGeometry(tube, tube, p.width + tube * 4, 14), mat);
      top.rotation.z = Math.PI / 2;
      top.position.y = p.height + tube;
      g.add(top);
      g.traverse((o) => (o.castShadow = true));
      g.position.copy(at);
      g.rotation.y = (p.yaw ?? 0) * deg;
      root.add(g);
      break;
    }
    case "pad": {
      const g = new THREE.Group();
      const disc = new THREE.Mesh(new THREE.CircleGeometry(p.radius, 32), flat(0x303236, { roughness: 0.6 }));
      disc.rotation.x = -Math.PI / 2;
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(p.radius * 0.72, p.radius * 0.86, 32),
        flat(p.color ?? 0xf2f2f2),
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.005;
      const h = new THREE.Mesh(new THREE.PlaneGeometry(p.radius * 0.18, p.radius * 0.9), flat(p.color ?? 0xf2f2f2));
      h.rotation.x = -Math.PI / 2;
      h.position.y = 0.006;
      g.add(disc, ring, h);
      g.position.copy(at).add(new THREE.Vector3(0, 0.02, 0));
      g.traverse((o) => (o.receiveShadow = true));
      root.add(g);
      break;
    }
    case "patch": {
      const mesh = new THREE.Mesh(
        new THREE.PlaneGeometry(p.size[0], p.size[1]),
        flat(p.color, {
          roughness: p.shine ? 0.15 : 1,
          metalness: p.shine ? 0.1 : 0,
          polygonOffset: true,
          polygonOffsetFactor: -1,
          polygonOffsetUnits: -1,
        }),
      );
      mesh.rotation.x = -Math.PI / 2;
      mesh.rotation.z = (p.yaw ?? 0) * deg;
      mesh.position.copy(at).add(new THREE.Vector3(0, 0.01, 0));
      mesh.receiveShadow = true;
      root.add(mesh);
      break;
    }
  }
}

/** Build a map's scene (and the gates of a course, if given). */
export function buildMapScene(layout: MapLayout, course?: Course, scene?: THREE.Scene): MapScene {
  const root = new THREE.Group();
  root.name = `map:${layout.id}`;
  const sky = layout.sky;
  const skyMesh = skyDome(sky.top, sky.horizon, sky.ground);
  root.add(skyMesh);
  if (scene) {
    scene.fog = new THREE.Fog(sky.horizon, sky.fog[0], sky.fog[1]);
    scene.background = new THREE.Color(sky.horizon);
  }
  root.add(new THREE.HemisphereLight(sky.top, layout.groundColor, 1.1));
  const sun = new THREE.DirectionalLight(0xfff3e0, sky.sun.intensity);
  const el = sky.sun.elevation * deg;
  const az = sky.sun.bearing * deg;
  const sunDir = T(Math.sin(az) * Math.cos(el), Math.cos(az) * Math.cos(el), Math.sin(el)).normalize();
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const s = 60;
  Object.assign(sun.shadow.camera, { left: -s, right: s, top: s, bottom: -s, near: 1, far: 400 });
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.04;
  root.add(sun, sun.target);
  const groundMeshRef = groundMesh(layout);
  root.add(groundMeshRef);

  const inst = new Instancer();
  const random = createRandom(layout.id.length * 31 + 1);
  for (const p of layout.props) addProp(inst, root, p, random);
  inst.build(root);

  const gates: THREE.Object3D[] = [];
  if (course) {
    for (const g of resolveCourse(course).gates) {
      const mesh = createGateMesh(g);
      mesh.traverse((o) => (o.castShadow = true));
      // Legs down to the ground, as in the collider world.
      const [w, h] = g.size;
      const bottom = g.position[2] - h / 2 - 0.12;
      if (g.shape !== "flag" && g.shape !== "round" && bottom > 0.05 && isUpright(g)) {
        for (const side of [-1, 1]) {
          const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, bottom, 6), flat(0x333333));
          leg.position.set(side * (w / 2 + 0.06), -h / 2 - 0.12 - bottom / 2, 0);
          leg.castShadow = true;
          mesh.add(leg);
        }
      }
      root.add(mesh);
      // Legs never change when the gate lights up: move them out to be merged with the scenery.
      mesh.updateMatrixWorld(true);
      for (const leg of mesh.children.filter((c) => (c as THREE.Mesh).isMesh && c.name === "")) root.attach(leg);
      gates.push(mesh);
    }
  }
  // Static scenery that looks the same is drawn as one mesh per look (gates, sky and ground stay separate).
  mergeStatic(root, { byLook: true, keep: (o) => o.name.startsWith("gate:") || o === skyMesh || o === groundMeshRef });

  return {
    root,
    sun,
    gates,
    setActiveGate(index) {
      gates.forEach((m, i) => m.userData.setActive?.(i === index));
    },
    follow(x, y, z) {
      const c = T(x, y, z);
      sun.target.position.copy(c);
      sun.position.copy(c).addScaledVector(sunDir, 150);
    },
    dispose() {
      root.traverse((o) => {
        const m = o as THREE.Mesh;
        m.geometry?.dispose();
        const mat = m.material as THREE.Material | THREE.Material[] | undefined;
        if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
        else mat?.dispose();
      });
      root.removeFromParent();
    },
  };
}

/** Just the props (obstacles) of a list, as a group in three.js coordinates: for the editor and real-world tracks. */
export function buildProps(props: Prop[]): THREE.Group {
  const root = new THREE.Group();
  const inst = new Instancer();
  const random = createRandom(props.length * 7 + 1);
  for (const p of props) addProp(inst, root, p, random);
  inst.build(root);
  return root;
}
