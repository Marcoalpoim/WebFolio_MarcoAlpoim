// =========================================================
// The 3D world: meadow, sky, and the forgotten computer.
// Everything is procedural (no model files) so the page loads fast
// and can be tuned in code.
// =========================================================
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

// ---------------------------------------------------------
// Small helpers
// ---------------------------------------------------------
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = (a, b, v) => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const easeInOutSine = (t) => -(Math.cos(Math.PI * t) - 1) / 2;

// Seeded random so the world looks the same on every visit
let seed = 20261206;
const rand = () => {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
};
const rr = (a, b) => a + (b - a) * rand();

function hash(x, y) {
  const h = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return h - Math.floor(h);
}

function noise(x, y) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const a = hash(xi, yi);
  const b = hash(xi + 1, yi);
  const c = hash(xi, yi + 1);
  const d = hash(xi + 1, yi + 1);
  return (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v) * 2 - 1;
}

function fbm(x, y) {
  let s = 0;
  let a = 0.5;
  let f = 1;
  for (let i = 0; i < 4; i++) {
    s += a * noise(x * f, y * f);
    f *= 2;
    a *= 0.5;
  }
  return s;
}

function rawTerrain(x, z) {
  const r = Math.hypot(x, z);
  let h = 0.9 * Math.exp(-(x * x + z * z) / 45); // the little hill under the computer
  const rolling = 0.35 + 0.65 * smoothstep(6, 26, r);
  h += rolling * 1.5 * fbm(x * 0.035 + 3.1, z * 0.035 - 1.7);
  h += 0.12 * fbm(x * 0.25, z * 0.25);
  // distant hills and mountains, mostly behind the computer
  const behind = smoothstep(10, -30, z) * 0.7 + 0.3;
  h += smoothstep(110, 230, r) * behind * (4 + 22 * (fbm(x * 0.01 + 7, z * 0.01 + 2) * 0.5 + 0.5));
  // a few soft mid-distance hills
  h += smoothstep(25, 60, r) * 3.2 * Math.max(0, fbm(x * 0.018 + 4, z * 0.018 - 3));
  return h;
}

const GROUND_Y = rawTerrain(0, 0);

// Flat pad under the computer so it sits naturally
export function terrain(x, z) {
  const r = Math.hypot(x, z);
  const t = smoothstep(1.5, 2.8, r);
  return lerp(GROUND_Y, rawTerrain(x, z), t);
}

function canvasTexture(w, h, draw) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  draw(c.getContext("2d"), w, h);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// Shared wind (same function in every shader so grass and flowers move together)
const WIND_GLSL = /* glsl */ `
  float windSway(vec3 wp, float t) {
    float ph = wp.x * 0.35 + wp.z * 0.25;
    return sin(t * 1.6 + ph) * 0.6 + sin(t * 2.7 + ph * 1.7) * 0.25 + sin(t * 0.7 + ph * 0.3) * 0.35;
  }
`;

function addWind(material, uniforms, bendExpr) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.uniforms.uWind = uniforms.uWind;
    shader.vertexShader =
      "uniform float uTime;\nuniform float uWind;\n" +
      WIND_GLSL +
      shader.vertexShader.replace(
        "#include <project_vertex>",
        /* glsl */ `
        vec4 mvPosition = vec4( transformed, 1.0 );
        #ifdef USE_INSTANCING
          mvPosition = instanceMatrix * mvPosition;
        #endif
        vec4 wPos = modelMatrix * mvPosition;
        float sw = windSway(wPos.xyz, uTime) * uWind;
        float bend = ${bendExpr};
        wPos.x += sw * bend * 0.13;
        wPos.z += sw * bend * 0.07;
        mvPosition = viewMatrix * wPos;
        gl_Position = projectionMatrix * mvPosition;
        `
      );
  };
}

// ---------------------------------------------------------
// Day / sunset moods
// ---------------------------------------------------------
const MOODS = {
  day: {
    skyTop: new THREE.Color("#4a91cb"),
    skyHorizon: new THREE.Color("#d5e3df"),
    skyBottom: new THREE.Color("#b9d3c4"),
    sunColor: new THREE.Color("#ffe2b6"),
    // late afternoon: low, warm, from the front-right — a key light on the computer, long shadows
    sunDir: new THREE.Vector3(0.74, 0.46, 0.42).normalize(),
    sunIntensity: 3.1,
    hemiSky: new THREE.Color("#d6ecff"),
    hemiGround: new THREE.Color("#55703a"),
    hemiIntensity: 0.95,
    grassBase: new THREE.Color("#2c4a1c"),
    grassTip: new THREE.Color("#a3c96c"),
    tint: new THREE.Color("#ffffff"),
    exposure: 1.0,
  },
  sunset: {
    skyTop: new THREE.Color("#7b93c4"),
    skyHorizon: new THREE.Color("#f7c391"),
    skyBottom: new THREE.Color("#d9a988"),
    sunColor: new THREE.Color("#ffb46e"),
    sunDir: new THREE.Vector3(-0.85, 0.16, -0.55).normalize(),
    sunIntensity: 2.4,
    hemiSky: new THREE.Color("#ffd2b0"),
    hemiGround: new THREE.Color("#4d5a30"),
    hemiIntensity: 1.0,
    grassBase: new THREE.Color("#33441c"),
    grassTip: new THREE.Color("#b5b866"),
    tint: new THREE.Color("#ffeedd"),
    exposure: 1.05,
  },
};

// ---------------------------------------------------------
// The computer screen (a live canvas texture)
// ---------------------------------------------------------
function createScreen() {
  const W = 1280;
  const H = 960;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;

  const roundRect = (x, y, w, h, r) => {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  };

  function draw(mode, blink) {
    const outro = mode === "outro";
    // The powered-on screen is the same dark grey in and out (matches --screen in world.css)
    const ink = "236,232,220";
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, "#101413");
    g.addColorStop(1, "#161d1a");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    // a little static
    for (let i = 0; i < 2600; i++) {
      ctx.fillStyle = `rgba(236,232,220,${Math.random() * 0.08})`;
      ctx.fillRect(Math.random() * W, Math.random() * H, 2, 2);
    }

    // menu bar
    ctx.fillStyle = "rgba(255,255,255,0.06)";
    ctx.fillRect(0, 0, W, 52);
    ctx.fillStyle = `rgb(${ink})`;
    ctx.font = '500 20px "IBM Plex Mono", monospace';
    ctx.textBaseline = "middle";
    ctx.fillText("◐ MARCO_OS", 36, 27);
    ctx.fillStyle = `rgba(${ink},0.62)`;
    ctx.fillText("HOME     WORK     ABOUT     EXPERIENCE     CONTACT", 330, 27);

    // main window
    const wx = 150;
    const wy = 210;
    const ww = W - 300;
    const wh = 520;
    roundRect(wx, wy, ww, wh, 30);
    ctx.fillStyle = "rgba(255,255,255,0.05)";
    ctx.fill();
    roundRect(wx, wy, ww, wh, 30);
    ctx.strokeStyle = "rgba(255,255,255,0.14)";
    ctx.lineWidth = 2;
    ctx.stroke();
    // title bar
    ctx.fillStyle = `rgba(${ink},0.12)`;
    ctx.fillRect(wx + 1, wy + 62, ww - 2, 1);
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.arc(wx + 36 + i * 24, wy + 31, 7, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(${ink},0.4)`;
      ctx.stroke();
    }
    ctx.fillStyle = `rgba(${ink},0.7)`;
    ctx.font = '500 18px "IBM Plex Mono", monospace';
    ctx.fillText(outro ? "GOODBYE.TXT" : "HELLO.TXT", wx + 120, wy + 32);

    ctx.fillStyle = `rgb(${ink})`;
    ctx.font = '700 140px "Formula Condensed", "Arial Narrow", sans-serif';
    ctx.textBaseline = "alphabetic";
    const headline = outro ? "See you outside." : "Digital Designer";
    ctx.fillText(headline, wx + 64, wy + 280);
    const hw = ctx.measureText(headline).width;
    if (blink) ctx.fillRect(wx + 76 + hw, wy + 186, 10, 104);

    ctx.font = '500 32px "Inter", Arial, sans-serif';
    ctx.fillText(outro ? "Let's create something beautiful." : "UX/UI, Web Design & Front-End Development", wx + 68, wy + 360);

    ctx.font = '500 18px "IBM Plex Mono", monospace';
    ctx.fillStyle = `rgba(${ink},0.6)`;
    ctx.fillText(outro ? "> CLOSING SESSION..." : "> CURRENTLY EXPLORING THE DIGITAL WORLD", wx + 70, wy + 450);

    // CRT: very subtle scanlines + vignette
    ctx.fillStyle = "rgba(0,0,0,0.035)";
    for (let y = 0; y < H; y += 4) ctx.fillRect(0, y, W, 1);
    const v = ctx.createRadialGradient(W / 2, H / 2, H * 0.35, W / 2, H / 2, H * 0.85);
    v.addColorStop(0, "rgba(0,0,0,0)");
    v.addColorStop(1, "rgba(10,20,15,0.28)");
    ctx.fillStyle = v;
    ctx.fillRect(0, 0, W, H);

    tex.needsUpdate = true;
  }

  return { tex, draw };
}

// ---------------------------------------------------------
// The computer
// ---------------------------------------------------------
async function buildComputer(maxAniso, pause = async () => {}) {
  const group = new THREE.Group();

  // Weathered beige plastic: sun-yellowed, rain-streaked, dirtier near the ground.
  // Canvas UVs run bottom (y = h) to top (y = 0) on the sides of every box.
  const grime = canvasTexture(1024, 1024, (ctx, w, h) => {
    ctx.fillStyle = "#ddd0af";
    ctx.fillRect(0, 0, w, h);
    // years of sun: a warm yellowing that is stronger at the top
    const sunG = ctx.createLinearGradient(0, 0, 0, h);
    sunG.addColorStop(0, "rgba(214,176,98,0.22)");
    sunG.addColorStop(0.5, "rgba(214,176,98,0.06)");
    sunG.addColorStop(1, "rgba(214,176,98,0)");
    ctx.fillStyle = sunG;
    ctx.fillRect(0, 0, w, h);
    // mottled blotches
    for (let i = 0; i < 70; i++) {
      const x = rand() * w;
      const y = rand() * h;
      const r = rr(40, 180);
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      const warm = rand() < 0.6;
      g.addColorStop(0, warm ? `rgba(190,160,100,${rr(0.04, 0.1)})` : `rgba(255,250,236,${rr(0.05, 0.12)})`);
      g.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = g;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }
    // fine speckle
    for (let i = 0; i < 26000; i++) {
      const d = rand() < 0.55;
      ctx.fillStyle = d ? `rgba(85,70,40,${rand() * 0.09})` : `rgba(255,252,240,${rand() * 0.12})`;
      ctx.fillRect(rand() * w, rand() * h, rr(1, 2.6), rr(1, 2.6));
    }
    // rain streaks running down
    for (let i = 0; i < 90; i++) {
      const x = rand() * w;
      const y = rand() * h * 0.7;
      const len = rr(80, 420);
      const gr = ctx.createLinearGradient(0, y, 0, y + len);
      gr.addColorStop(0, "rgba(105,90,55,0)");
      gr.addColorStop(0.7, `rgba(105,90,55,${rr(0.04, 0.12)})`);
      gr.addColorStop(1, "rgba(105,90,55,0)");
      ctx.fillStyle = gr;
      ctx.fillRect(x, y, rr(1.5, 7), len);
    }
    // a few light scratches
    ctx.lineCap = "round";
    for (let i = 0; i < 45; i++) {
      const x = rand() * w;
      const y = rand() * h;
      const a = rr(-0.6, 0.6) + (rand() < 0.5 ? 0 : Math.PI / 2);
      const l = rr(10, 70);
      ctx.strokeStyle = `rgba(255,252,242,${rr(0.15, 0.4)})`;
      ctx.lineWidth = rr(0.6, 1.6);
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
      ctx.stroke();
    }
    // dirt and green algae collect towards the ground
    const g = ctx.createLinearGradient(0, h * 0.55, 0, h);
    g.addColorStop(0, "rgba(95,85,50,0)");
    g.addColorStop(0.75, "rgba(95,85,50,0.22)");
    g.addColorStop(1, "rgba(70,82,38,0.45)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  });
  grime.anisotropy = maxAniso;
  await pause(); // (the textures are drawn in separate steps so the page never freezes for long)

  // Textured ("orange peel") plastic + roughness that follows the dirt
  const grain = canvasTexture(512, 512, (ctx, w, h) => {
    const img = ctx.createImageData(w, h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const n = noise(x * 0.35, y * 0.35) * 0.5 + noise(x * 0.9 + 7, y * 0.9) * 0.3 + (rand() - 0.5) * 0.35;
        const v = 128 + n * 70;
        const i = (y * w + x) * 4;
        img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
        img.data[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  });
  grain.colorSpace = THREE.NoColorSpace;
  grain.wrapS = grain.wrapT = THREE.RepeatWrapping;
  grain.repeat.set(3, 3);
  await pause();

  const rough = canvasTexture(256, 256, (ctx, w, h) => {
    ctx.fillStyle = "rgb(150,150,150)";
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 40; i++) {
      const x = rand() * w;
      const y = rand() * h;
      const r = rr(10, 50);
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, rand() < 0.5 ? "rgba(110,110,110,0.6)" : "rgba(220,220,220,0.6)");
      g.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = g;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }
    const g = ctx.createLinearGradient(0, h * 0.6, 0, h);
    g.addColorStop(0, "rgba(255,255,255,0)");
    g.addColorStop(1, "rgba(255,255,255,0.7)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  });
  rough.colorSpace = THREE.NoColorSpace;

  const plastic = { bumpMap: grain, bumpScale: 1.2, roughnessMap: rough, metalness: 0 };
  const beige = new THREE.MeshStandardMaterial({ color: "#ffffff", map: grime, roughness: 0.78, ...plastic });
  const beigeDark = new THREE.MeshStandardMaterial({ color: "#cdbf9c", map: grime, roughness: 0.85, ...plastic });
  const keyMat = new THREE.MeshStandardMaterial({ color: "#e8dec4", roughness: 0.6, bumpMap: grain, bumpScale: 0.6 });
  const darkMat = new THREE.MeshStandardMaterial({ color: "#2b2a24", roughness: 0.8 });
  const plasticMats = [beige, beigeDark, keyMat];

  const meshes = [];
  const add = (geo, mat, x, y, z, parent = group) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = true;
    m.receiveShadow = true;
    parent.add(m);
    meshes.push(m);
    return m;
  };

  // Monitor body + rear taper + foot
  add(new RoundedBoxGeometry(1.0, 1.4, 1.1, 4, 0.06), beige, 0, 0.72, 0);
  add(new RoundedBoxGeometry(0.84, 1.18, 0.5, 3, 0.08), beige, 0, 0.68, -0.68);
  add(new RoundedBoxGeometry(0.96, 0.05, 1.0, 2, 0.02), beigeDark, 0, 0.025, 0.02);

  // Screen recess, dark CRT edge, glass
  const front = 0.55;
  add(new THREE.PlaneGeometry(0.8, 0.64), beigeDark, 0, 1.0, front + 0.0015).castShadow = false;
  add(new THREE.PlaneGeometry(0.7, 0.535), new THREE.MeshStandardMaterial({ color: "#1b1f1b", roughness: 0.4 }), 0, 1.0, front + 0.003).castShadow = false;

  const screen = createScreen();
  screen.tex.anisotropy = maxAniso;
  const glassGeo = new THREE.PlaneGeometry(0.66, 0.495, 24, 18);
  const pos = glassGeo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) / 0.33;
    const y = pos.getY(i) / 0.2475;
    pos.setZ(i, 0.016 * (1 - x * x) * (1 - y * y));
  }
  glassGeo.computeVertexNormals();
  const screenMat = new THREE.MeshBasicMaterial({ map: screen.tex, toneMapped: false });
  const glass = new THREE.Mesh(glassGeo, screenMat);
  glass.position.set(0, 1.0, front + 0.0045);
  group.add(glass);

  // Curved CRT glass catching the sky: a soft additive highlight in front of the picture
  const shine = canvasTexture(512, 384, (ctx, w, h) => {
    const band = ctx.createLinearGradient(0, 0, w, h);
    band.addColorStop(0.0, "rgba(255,255,255,0.0)");
    band.addColorStop(0.18, "rgba(255,255,255,0.32)");
    band.addColorStop(0.3, "rgba(255,255,255,0.06)");
    band.addColorStop(0.42, "rgba(255,255,255,0.14)");
    band.addColorStop(0.55, "rgba(255,255,255,0.0)");
    ctx.fillStyle = band;
    ctx.fillRect(0, 0, w, h);
    const spot = ctx.createRadialGradient(w * 0.2, h * 0.15, 0, w * 0.2, h * 0.15, w * 0.35);
    spot.addColorStop(0, "rgba(255,255,255,0.35)");
    spot.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = spot;
    ctx.fillRect(0, 0, w, h);
  });
  const shineGeo = glassGeo.clone();
  const reflection = new THREE.Mesh(
    shineGeo,
    new THREE.MeshBasicMaterial({ map: shine, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })
  );
  reflection.position.set(0, 1.0, front + 0.0075);
  reflection.renderOrder = 2;
  group.add(reflection);

  // Raised bezel frame around the screen (a rounded rectangle with a hole)
  const rrect = (shape, w, h, r) => {
    shape.moveTo(-w / 2 + r, -h / 2);
    shape.lineTo(w / 2 - r, -h / 2);
    shape.quadraticCurveTo(w / 2, -h / 2, w / 2, -h / 2 + r);
    shape.lineTo(w / 2, h / 2 - r);
    shape.quadraticCurveTo(w / 2, h / 2, w / 2 - r, h / 2);
    shape.lineTo(-w / 2 + r, h / 2);
    shape.quadraticCurveTo(-w / 2, h / 2, -w / 2, h / 2 - r);
    shape.lineTo(-w / 2, -h / 2 + r);
    shape.quadraticCurveTo(-w / 2, -h / 2, -w / 2 + r, -h / 2);
    return shape;
  };
  const frameShape = rrect(new THREE.Shape(), 0.88, 0.72, 0.05);
  frameShape.holes.push(rrect(new THREE.Path(), 0.74, 0.58, 0.04));
  const frameGeo = new THREE.ExtrudeGeometry(frameShape, { depth: 0.014, bevelEnabled: true, bevelThickness: 0.008, bevelSize: 0.008, bevelSegments: 3, curveSegments: 6 });
  // ExtrudeGeometry UVs are in shape units; scale them so the grime reads at the same size
  const fuv = frameGeo.attributes.uv;
  for (let i = 0; i < fuv.count; i++) fuv.setXY(i, fuv.getX(i) * 0.9 + 0.5, fuv.getY(i) * 0.9 + 0.5);
  add(frameGeo, beige, 0, 1.0, front - 0.004);

  // Floppy slot + vents
  add(new THREE.BoxGeometry(0.26, 0.022, 0.012), darkMat, 0.17, 0.4, front);
  add(new THREE.BoxGeometry(0.05, 0.012, 0.014), beigeDark, 0.36, 0.4, front + 0.002);
  for (let i = 0; i < 6; i++) {
    add(new THREE.BoxGeometry(0.006, 0.012, 0.32), darkMat, 0.5, 1.22 - i * 0.04, -0.1).castShadow = false;
  }
  // Speaker grille under the screen
  for (let i = 0; i < 6; i++) {
    add(new THREE.BoxGeometry(0.2, 0.007, 0.006), darkMat, -0.25, 0.3 + i * 0.022, front + 0.001).castShadow = false;
  }
  // Little badge plate + power LED
  add(new RoundedBoxGeometry(0.11, 0.035, 0.01, 2, 0.004), beigeDark, -0.36, 0.53, front + 0.004).castShadow = false;
  const led = new THREE.Mesh(new THREE.SphereGeometry(0.008, 10, 8), new THREE.MeshBasicMaterial({ color: "#8dff9a", toneMapped: false }));
  led.position.set(0.39, 0.27, front + 0.004);
  led.material.color.multiplyScalar(1.6);
  group.add(led);
  add(new THREE.BoxGeometry(0.06, 0.03, 0.01), beigeDark, 0.33, 0.27, front + 0.003).castShadow = false;

  await pause();
  // Keyboard
  const kb = new THREE.Group();
  kb.position.set(0.03, 0, 1.08);
  kb.rotation.y = 0.07;
  group.add(kb);
  add(new RoundedBoxGeometry(1.0, 0.055, 0.38, 3, 0.02), beige, 0, 0.032, 0, kb);
  const keyGeo = new RoundedBoxGeometry(0.054, 0.03, 0.054, 2, 0.008);
  const keys = new THREE.InstancedMesh(keyGeo, keyMat, 80);
  keys.castShadow = true;
  keys.receiveShadow = true;
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const v3 = new THREE.Vector3();
  const s3 = new THREE.Vector3(1, 1, 1);
  let k = 0;
  const missing = [];
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 14; col++) {
      const x = -0.435 + col * 0.067 + (row % 2) * 0.012;
      const z = -0.13 + row * 0.067;
      if ((row === 1 && col === 3) || (row === 2 && col === 9) || (row === 0 && col === 11) || (row === 3 && col === 5)) {
        missing.push(new THREE.Vector3(x, 0.07, z));
        continue;
      }
      e.set(rr(-0.08, 0.08), rr(-0.05, 0.05), rr(-0.08, 0.08));
      q.setFromEuler(e);
      m4.compose(v3.set(x, 0.07, z), q, s3);
      keys.setMatrixAt(k++, m4);
    }
  }
  m4.compose(v3.set(0, 0.07, 0.14), q.identity(), new THREE.Vector3(7.5, 1, 1));
  keys.setMatrixAt(k++, m4);
  keys.count = k;
  kb.add(keys);

  // Mouse + cable
  const mouse = add(new RoundedBoxGeometry(0.12, 0.05, 0.19, 3, 0.03), beige, 0.74, 0.028, 1.16);
  mouse.rotation.y = 0.35;
  const cable = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.71, 0.02, 1.06),
    new THREE.Vector3(0.66, 0.012, 0.86),
    new THREE.Vector3(0.6, 0.012, 0.5),
    new THREE.Vector3(0.56, 0.02, 0.0),
    new THREE.Vector3(0.45, 0.1, -0.6),
  ]);
  add(new THREE.TubeGeometry(cable, 40, 0.008, 6), keyMat, 0, 0, 0);

  await pause();
  // Moss
  const mossGeo = new THREE.IcosahedronGeometry(1, 1);
  const mossMat = new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 1 });
  const moss = new THREE.InstancedMesh(mossGeo, mossMat, 900);
  moss.castShadow = false;
  moss.receiveShadow = true;
  const mossColors = ["#4b6a2c", "#67883a", "#3a5824", "#86a34c", "#5a7a30"].map((c) => new THREE.Color(c));
  let mi = 0;
  const patch = (cx, cy, cz, sx, sy, sz, n, smin, smax) => {
    for (let i = 0; i < n && mi < 900; i++) {
      const s = rr(smin, smax);
      e.set(rr(0, 6), rr(0, 6), rr(0, 6));
      q.setFromEuler(e);
      m4.compose(
        v3.set(cx + rr(-sx, sx), cy + rr(-sy, sy), cz + rr(-sz, sz)),
        q,
        new THREE.Vector3(s, s * rr(0.45, 0.8), s)
      );
      moss.setMatrixAt(mi, m4);
      moss.setColorAt(mi, mossColors[Math.floor(rand() * mossColors.length)]);
      mi++;
    }
  };
  patch(0, 0.04, 0.53, 0.48, 0.03, 0.04, 90, 0.012, 0.035); // front base edge
  patch(-0.5, 0.1, 0.38, 0.03, 0.1, 0.16, 50, 0.012, 0.03); // left corner
  patch(0.5, 0.06, -0.15, 0.03, 0.06, 0.45, 70, 0.012, 0.032); // right base
  patch(-0.3, 1.425, 0.05, 0.18, 0.012, 0.36, 90, 0.012, 0.03); // top-left of the monitor
  patch(0.4, 0.16, 0.55, 0.07, 0.12, 0.012, 30, 0.008, 0.02); // around the floppy
  patch(-0.48, 1.36, 0.53, 0.04, 0.05, 0.02, 20, 0.008, 0.018); // top-left front corner
  kb.updateMatrixWorld();
  const kbCorner = new THREE.Vector3(-0.47, 0.06, 0.12).applyMatrix4(kb.matrix);
  patch(kbCorner.x, kbCorner.y, kbCorner.z, 0.05, 0.02, 0.1, 40, 0.01, 0.025); // keyboard corner
  // ring on the ground
  for (let i = 0; i < 160 && mi < 900; i++) {
    const a = rand() * Math.PI * 2;
    const r = rr(0.55, 0.95);
    const s = rr(0.02, 0.07);
    m4.compose(
      v3.set(Math.cos(a) * r * 0.9, 0.0, Math.sin(a) * r * 1.05 - 0.15),
      q.setFromEuler(e.set(0, rand() * 6, 0)),
      new THREE.Vector3(s, s * 0.45, s)
    );
    moss.setMatrixAt(mi, m4);
    moss.setColorAt(mi, mossColors[Math.floor(rand() * mossColors.length)]);
    mi++;
  }
  moss.count = mi;
  group.add(moss);

  await pause();
  // Vines + leaves
  const vineMat = new THREE.MeshStandardMaterial({ color: "#3f5a26", roughness: 0.9 });
  const vines = [
    [
      [-0.6, 0.0, 0.64], [-0.53, 0.14, 0.575], [-0.515, 0.45, 0.46], [-0.515, 0.8, 0.26],
      [-0.515, 1.12, 0.34], [-0.505, 1.37, 0.2], [-0.38, 1.435, 0.05], [-0.12, 1.435, -0.16],
    ],
    [
      [0.64, 0.0, -0.35], [0.53, 0.16, -0.26], [0.515, 0.5, -0.04], [0.515, 0.76, 0.3],
      [0.52, 0.92, 0.5], [0.45, 0.98, 0.562], [0.4, 1.12, 0.562], [0.43, 1.25, 0.562],
    ],
    [
      [-0.12, 0.0, -1.0], [-0.2, 0.3, -0.95], [-0.3, 0.7, -0.94], [-0.36, 1.05, -0.8], [-0.3, 1.3, -0.6],
    ],
  ];
  const leafGeo = new THREE.SphereGeometry(1, 7, 4);
  const leaves = new THREE.InstancedMesh(leafGeo, new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.8 }), 200);
  leaves.castShadow = true;
  const leafColors = ["#5c8a34", "#76a344", "#4a7029"].map((c) => new THREE.Color(c));
  let li = 0;
  vines.forEach((pts) => {
    const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)));
    const tube = add(new THREE.TubeGeometry(curve, 80, 0.009, 5), vineMat, 0, 0, 0);
    tube.castShadow = false;
    for (let i = 0; i < 55 && li < 200; i++) {
      const t = rr(0.05, 1);
      const p = curve.getPointAt(t);
      e.set(rr(0, 6), rr(0, 6), rr(0, 6));
      const s = rr(0.7, 1.2);
      m4.compose(p, q.setFromEuler(e), new THREE.Vector3(0.035 * s, 0.006, 0.022 * s));
      leaves.setMatrixAt(li, m4);
      leaves.setColorAt(li, leafColors[li % 3]);
      li++;
    }
  });
  leaves.count = li;
  group.add(leaves);

  await pause();
  // A few rocks
  const rockMat = new THREE.MeshStandardMaterial({ color: "#9d9b8c", roughness: 0.95, flatShading: true });
  [[-0.85, 0.5, 0.25, 0.12], [-0.95, 0.75, 0.7, 0.07], [0.9, -0.4, 0.2, 0.1], [1.05, 0.9, 0.5, 0.06]].forEach(([x, z, , s]) => {
    const r = add(new THREE.DodecahedronGeometry(1, 0), rockMat, x, s * 0.35, z);
    r.scale.set(s * 1.3, s * 0.8, s);
    r.rotation.set(rand(), rand() * 6, rand());
  });

  await pause();
  group.add(buildPizza());

  return { group, glass, screen, screenMat, reflection, keyboard: kb, missingKeys: missing, meshes, plasticMats };
}

// ---------------------------------------------------------
// A slice of pizza left on top of the monitor; the tip hangs over the front edge and droops
// (all coordinates are in the computer's own space: top at y 1.42, front face at z 0.55)
// ---------------------------------------------------------
function buildPizza() {
  const pizza = new THREE.Group();
  const R = .46; // tip to crust
  const A = .56; // half angle of the slice
  const TOP = 1.422;
  const tip = new THREE.Vector2(0.2, 0.74); // (x, z)
  const yaw = 0.35;
  const cs = Math.cos(yaw);
  const sn = Math.sin(yaw);
  const EDGE = .5; // where the monitor's top starts rounding off

  // slice space (r from the tip, angle a, height h) -> computer space, with the droop over the edge
  const place = (r, a, h, out = new THREE.Vector3()) => {
    const lx = r * Math.sin(a);
    const lz = -r * Math.cos(a);
    const x = tip.x + lx * cs + lz * sn;
    const z = tip.y - lx * sn + lz * cs;
    const over = Math.max(0, z - EDGE);
    return out.set(x, TOP + h - (0.25 * over + 2.0 * over * over), z + h * 0.3 * Math.min(1, over * 12));
  };
  const noise = (r, a) => Math.sin(r * 41 + a * 13) * Math.sin(a * 37 - r * 23) * 0.5 + 0.5;

  // Body: cheese top, dough underside and the two cut sides, in one mesh with vertex colours
  const NR = 16;
  const NA = 10;
  const verts = [];
  const cols = [];
  const idx = [];
  const v = new THREE.Vector3();
  const cheese = new THREE.Color("#f0b23e");
  const browned = new THREE.Color("#c4772c");
  const sauce = new THREE.Color("#b9402a");
  const dough = new THREE.Color("#d9a25e");
  const c = new THREE.Color();
  const grid = (heightAt, colorAt, flip) => {
    const base = verts.length / 3;
    for (let i = 0; i <= NR; i++) {
      for (let j = 0; j <= NA; j++) {
        const r = (i / NR) * R;
        const a = (j / NA - 0.5) * 2 * A;
        place(r, a, heightAt(r, a), v);
        verts.push(v.x, v.y, v.z);
        colorAt(r, a, c);
        cols.push(c.r, c.g, c.b);
      }
    }
    for (let i = 0; i < NR; i++) {
      for (let j = 0; j < NA; j++) {
        const p = base + i * (NA + 1) + j;
        const q = p + NA + 1;
        if (flip) idx.push(p, p + 1, q, p + 1, q + 1, q);
        else idx.push(p, q, p + 1, p + 1, q, q + 1);
      }
    }
  };
  const cheeseH = (r, a) => 0.017 + 0.004 * noise(r, a);
  grid(cheeseH, (r, a, out) => {
    const n = noise(r * 1.7 + 3, a * 1.3);
    out.copy(cheese).lerp(browned, Math.max(0, n - 0.55) * 1.6);
    const side = Math.abs(a) / A; // a little sauce showing at the cut edges
    if (side > 0.86) out.lerp(sauce, (side - 0.86) * 4);
  }, true);
  grid(() => 0, (r, a, out) => out.copy(dough).multiplyScalar(0.9 + 0.1 * noise(r, a)), false);
  // the two cut sides
  [-A, A].forEach((a, k) => {
    const base = verts.length / 3;
    for (let i = 0; i <= NR; i++) {
      const r = (i / NR) * R;
      [0, cheeseH(r, a)].forEach((h, top) => {
        place(r, a, h, v);
        verts.push(v.x, v.y, v.z);
        c.copy(top ? sauce : dough);
        cols.push(c.r, c.g, c.b);
      });
    }
    for (let i = 0; i < NR; i++) {
      const p = base + i * 2;
      if (k === 1) idx.push(p, p + 2, p + 1, p + 1, p + 2, p + 3);
      else idx.push(p, p + 1, p + 2, p + 1, p + 3, p + 2);
    }
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(cols, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const body = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, side: THREE.DoubleSide }));
  body.castShadow = true;
  body.receiveShadow = true;
  pizza.add(body);

  // Crust along the outer arc: a closed roll with rounded ends, flat underneath where it rests on the monitor.
  // It is centred on the slice's back edge and only starts tapering past the cut sides, so it covers both corners.
  const crustPos = [];
  const crustCols = [];
  const crustIdx = [];
  const SEG = 16; // around the roll
  const CAP = 6; // rings in each rounded end
  const CAP_LEN = 0.026;
  const baked = new THREE.Color("#d29a52");
  const toasted = new THREE.Color("#a9662c");
  const crustVertex = (r, a, h, shade) => {
    place(r, a, h, v);
    crustPos.push(v.x, v.y, v.z);
    c.copy(baked).lerp(toasted, shade);
    crustCols.push(c.r, c.g, c.b);
  };
  const rings = []; // [angle along the arc, size]
  for (let k = CAP - 1; k > 0; k--) {
    const f = (k / CAP) * Math.PI * 0.5;
    rings.push([-A - (Math.sin(f) * CAP_LEN) / R, Math.cos(f)]);
  }
  for (let j = 0; j <= 32; j++) rings.push([(j / 32 - 0.5) * 2 * A, 1]);
  for (let k = 1; k < CAP; k++) {
    const f = (k / CAP) * Math.PI * 0.5;
    rings.push([A + (Math.sin(f) * CAP_LEN) / R, Math.cos(f)]);
  }
  rings.forEach(([a, size]) => {
    const puff = size * (1 + 0.06 * Math.sin(a * 17 + 1) + 0.04 * Math.sin(a * 31)); // slightly uneven, like real dough
    for (let s = 0; s < SEG; s++) {
      const t = (s / SEG) * Math.PI * 2;
      const h = Math.max(0, 0.02 + Math.sin(t) * 0.028 * puff);
      crustVertex(R + Math.cos(t) * 0.032 * puff, a, h, 0.15 + 0.6 * Math.max(0, Math.sin(t)) * noise(a * 0.6, a));
    }
  });
  for (let i = 0; i < rings.length - 1; i++) {
    for (let s = 0; s < SEG; s++) {
      const p = i * SEG + s;
      const p2 = i * SEG + ((s + 1) % SEG);
      crustIdx.push(p, p2, p + SEG, p2, p2 + SEG, p + SEG);
    }
  }
  // close both ends
  const endA = A + CAP_LEN / R;
  const first = rings.length * SEG;
  crustVertex(R, -endA, 0.02, 0.15);
  crustVertex(R, endA, 0.02, 0.15);
  const last = (rings.length - 1) * SEG;
  for (let s = 0; s < SEG; s++) {
    const s2 = (s + 1) % SEG;
    crustIdx.push(first, s2, s, first + 1, last + s, last + s2);
  }
  const crustGeo = new THREE.BufferGeometry();
  crustGeo.setAttribute("position", new THREE.Float32BufferAttribute(crustPos, 3));
  crustGeo.setAttribute("color", new THREE.Float32BufferAttribute(crustCols, 3));
  crustGeo.setIndex(crustIdx);
  crustGeo.computeVertexNormals();
  const crust = new THREE.Mesh(crustGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75 }));
  crust.castShadow = true;
  crust.receiveShadow = true;
  pizza.add(crust);

  // Pepperoni, sitting on the cheese (and following the droop)
  const pepMat = new THREE.MeshStandardMaterial({ color: "#a8331f", roughness: 0.5 });
  const pepGeo = new THREE.CylinderGeometry(1, 1, 1, 18);
  const up = new THREE.Vector3();
  [[0.1, 0.02, 0.026], [0.2, -0.18, 0.034], [0.23, 0.17, 0.032], [0.34, 0.0, 0.036], [0.37, -0.25, 0.03], [0.36, 0.26, 0.03]].forEach(([r, a, s]) => {
    const pep = new THREE.Mesh(pepGeo, pepMat);
    place(r, a, cheeseH(r, a) + 0.003, pep.position);
    // tilt with the surface: compare with a point a little closer to the tip
    place(Math.max(0, r - 0.03), a, cheeseH(r, a), up);
    const slope = Math.atan2(pep.position.y - up.y, pep.position.distanceTo(up));
    pep.rotation.set(slope * 0.9, a * 0.2, 0);
    pep.scale.set(s, 0.006, s);
    pep.castShadow = true;
    pizza.add(pep);
  });

  return pizza;
}

// ---------------------------------------------------------
// Flowers (instanced heads + stems with wind)
// ---------------------------------------------------------
function buildFlowers(count, windUniforms, placer) {
  // Five petals + a golden centre, merged into one geometry (vertex colours × instance colour)
  const tint = (geo, hex) => {
    const c = new THREE.Color(hex);
    const n = geo.attributes.position.count;
    const arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      arr[i * 3] = c.r;
      arr[i * 3 + 1] = c.g;
      arr[i * 3 + 2] = c.b;
    }
    geo.setAttribute("color", new THREE.BufferAttribute(arr, 3));
    return geo;
  };
  const parts = [];
  for (let k = 0; k < 5; k++) {
    const petal = new THREE.SphereGeometry(1, 7, 4);
    petal.scale(0.5, 0.1, 0.26);
    petal.translate(0.52, 0.04, 0);
    petal.rotateZ(0.18); // cupped slightly upwards
    petal.rotateY((k / 5) * Math.PI * 2);
    parts.push(tint(petal, "#ffffff"));
  }
  const centre = new THREE.SphereGeometry(0.26, 8, 5);
  centre.scale(1, 0.6, 1);
  centre.translate(0, 0.1, 0);
  parts.push(tint(centre, "#e8b830"));
  const headGeo = mergeGeometries(parts);
  const stemGeo = new THREE.CylinderGeometry(0.003, 0.005, 1, 4);
  stemGeo.translate(0, 0.5, 0);

  const headMat = new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.6, vertexColors: true, side: THREE.DoubleSide });
  const stemMat = new THREE.MeshStandardMaterial({ color: "#4f7a2f", roughness: 0.9 });
  addWind(headMat, windUniforms, "1.0");
  addWind(stemMat, windUniforms, "position.y * position.y");

  const heads = new THREE.InstancedMesh(headGeo, headMat, count);
  const stems = new THREE.InstancedMesh(stemGeo, stemMat, count);
  const palette = ["#fbfaf3", "#fbfaf3", "#f4d35e", "#cdb9e6", "#f3b5c4", "#f19a5a", "#ffffff"].map((c) => new THREE.Color(c));

  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const v = new THREE.Vector3();
  const up = new THREE.Quaternion();
  for (let i = 0; i < count; i++) {
    const { x, y, z, h } = placer(i);
    const s = rr(0.016, 0.032);
    m4.compose(v.set(x, y + h, z), q.setFromEuler(new THREE.Euler(rr(-0.4, 0.4), rand() * 6.28, rr(-0.4, 0.4))), new THREE.Vector3(s, s, s));
    heads.setMatrixAt(i, m4);
    heads.setColorAt(i, palette[Math.floor(rand() * palette.length)]);
    m4.compose(v.set(x, y, z), up, new THREE.Vector3(1, h, 1));
    stems.setMatrixAt(i, m4);
  }
  heads.instanceMatrix.needsUpdate = true;
  return { heads, stems };
}

// ---------------------------------------------------------
// World
// ---------------------------------------------------------
export async function createWorld(canvas, opts = {}) {
  // The world is built in stages with a short pause between them, so the page never freezes for long
  // (the loader keeps animating, and Lighthouse sees short tasks instead of one long one)
  const pause = () => new Promise((r) => (globalThis.scheduler?.yield ? globalThis.scheduler.yield().then(r) : setTimeout(r, 0)));
  let stepStart = performance.now();
  const stage = async (name) => {
    performance.mark(`world:${name}`);
    await pause();
    stepStart = performance.now();
  };
  // inside long loops: pause whenever the current step has run for ~12ms
  const breathe = async () => {
    if (performance.now() - stepStart < 12) return;
    await pause();
    stepStart = performance.now();
  };
  const tier = opts.tier || "high"; // "high" (dedicated GPU) | "mid" (integrated GPU) | "mobile" (phones, tablets) | "low" (software rendering, weak PCs)
  const reducedMotion = !!opts.reducedMotion;
  const mobile = tier === "mobile";
  const low = tier === "low" || mobile; // phones get the light scene (less grass, no shadows)…
  const mid = tier === "mid";
  // Pixels per frame are the main cost: cap them per tier, whatever the monitor size
  // …but more pixels than weak PCs: at 1x a phone's 3x screen made everything look blurred
  const PIXEL_BUDGET = mobile ? 1.2e6 : low ? 1.1e6 : mid ? 1.8e6 : 3.0e6;
  const DPR_CAP = mobile ? 1.75 : low ? 1 : mid ? 1.25 : 1.5;
  let qualityScale = 1; // lowered step by step by adaptQuality()

  const renderer = new THREE.WebGLRenderer({
    canvas,
    // MSAA is costly on integrated GPUs and hardly visible on high-density screens
    antialias: !low && !mid && (window.devicePixelRatio || 1) < 1.5,
    powerPreference: "high-performance",
    alpha: false,
  });
  const pickDpr = () => {
    const px = window.innerWidth * window.innerHeight;
    const byBudget = Math.sqrt(PIXEL_BUDGET / Math.max(px, 1));
    return Math.max(0.5, Math.min(window.devicePixelRatio || 1, DPR_CAP, byBudget) * qualityScale);
  };
  let dpr = pickDpr();
  renderer.setPixelRatio(dpr);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NeutralToneMapping ?? THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1;
  renderer.shadowMap.enabled = !low;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  const maxAniso = renderer.capabilities.getMaxAnisotropy();

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(40, 1, 0.02, 1500);

  // Fog matches the horizon color for a soft, hazy depth
  scene.fog = new THREE.Fog(MOODS.day.skyHorizon.clone(), 22, 300);

  const windUniforms = { uTime: { value: 0 }, uWind: { value: 1 } };

  await stage("sky");
  // ---- Sky ----
  const skyUniforms = {
    uTop: { value: MOODS.day.skyTop.clone() },
    uHorizon: { value: MOODS.day.skyHorizon.clone() },
    uBottom: { value: MOODS.day.skyBottom.clone() },
    uSunColor: { value: MOODS.day.sunColor.clone() },
    uSunDir: { value: MOODS.day.sunDir.clone() },
  };
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(600, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: skyUniforms,
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uTop; uniform vec3 uHorizon; uniform vec3 uBottom;
        uniform vec3 uSunColor; uniform vec3 uSunDir;
        varying vec3 vDir;
        void main() {
          vec3 d = normalize(vDir);
          float h = d.y;
          vec3 col = mix(uHorizon, uTop, pow(max(smoothstep(0.0, 0.65, h), 1e-5), 0.75));
          col = mix(col, uBottom, 1.0 - smoothstep(-0.25, 0.0, h));
          float s = max(dot(d, normalize(uSunDir)), 0.0);
          col += uSunColor * (pow(s, 900.0) * 3.0 + pow(s, 14.0) * 0.28 + pow(s, 3.0) * 0.06);
          gl_FragColor = vec4(col, 1.0);
          #include <colorspace_fragment>
        }`,
    })
  );
  sky.renderOrder = -1;
  scene.add(sky);

  await stage("clouds");
  // ---- Clouds (billboards) ----
  // Computed pixel by pixel rather than with canvas gradients: Safari dithers canvas gradients with
  // coloured noise, which showed on the soft cloud edges on iPhones
  const cloudTex = canvasTexture(256, 128, (ctx, w, h) => {
    const blobs = [];
    for (let i = 0; i < 14; i++) {
      const x = rr(w * 0.2, w * 0.8);
      const y = rr(h * 0.4, h * 0.65);
      const r = rr(22, 48);
      blobs.push([x, y, r]);
    }
    const img = ctx.createImageData(w, h);
    for (let py = 0; py < h; py++) {
      for (let px = 0; px < w; px++) {
        // white blobs layered on top of each other (the same result as drawing them one by one)
        let clear = 1;
        for (const [x, y, r] of blobs) {
          const d = Math.hypot(px + 0.5 - x, py + 0.5 - y);
          if (d < r) clear *= 1 - 0.9 * (1 - d / r);
        }
        const k = (py * w + px) * 4;
        img.data[k] = img.data[k + 1] = img.data[k + 2] = 255;
        img.data[k + 3] = Math.round((1 - clear) * 255);
      }
    }
    ctx.putImageData(img, 0, 0);
  });
  const clouds = [];
  const cloudMat = new THREE.MeshBasicMaterial({ map: cloudTex, transparent: true, depthWrite: false, fog: false, opacity: 0.9 });
  for (let i = 0; i < (low ? 7 : 12); i++) {
    const c = new THREE.Mesh(new THREE.PlaneGeometry(1, 0.5), cloudMat);
    const a = rr(-1.2, 1.2) - Math.PI / 2;
    const d = rr(220, 360);
    c.position.set(Math.cos(a) * d, rr(45, 110), Math.sin(a) * d);
    const s = rr(90, 170);
    c.scale.set(s, s, 1);
    c.userData.speed = rr(0.4, 1.2);
    clouds.push(c);
    scene.add(c);
  }

  await stage("lights");
  // ---- Lights ----
  const hemi = new THREE.HemisphereLight(MOODS.day.hemiSky, MOODS.day.hemiGround, MOODS.day.hemiIntensity);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(MOODS.day.sunColor, MOODS.day.sunIntensity);
  sun.castShadow = !low;
  sun.shadow.mapSize.set(2048, 2048); // the shadow map is static, so a sharper one costs almost nothing
  sun.shadow.camera.left = -5;
  sun.shadow.camera.right = 5;
  sun.shadow.camera.top = 5;
  sun.shadow.camera.bottom = -5;
  sun.shadow.camera.near = 0.5;
  sun.shadow.camera.far = 40;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.02;
  scene.add(sun);
  scene.add(sun.target);

  await stage("ground");
  // ---- Ground (denser grid near the computer) ----
  const SEG = low ? 160 : 240;
  const groundGeo = new THREE.PlaneGeometry(2, 2, SEG, SEG);
  groundGeo.rotateX(-Math.PI / 2);
  const gp = groundGeo.attributes.position;
  const colors = new Float32Array(gp.count * 3);
  const cA = new THREE.Color("#4c7531");
  const cB = new THREE.Color("#86ad55");
  const cC = new THREE.Color("#a9b86a");
  const cM = new THREE.Color("#7c9178");
  const tmp = new THREE.Color();
  for (let i = 0; i < gp.count; i++) {
    if ((i & 511) === 0) await breathe();
    const u = gp.getX(i);
    const w = gp.getZ(i);
    const x = Math.sign(u) * u * u * 420;
    const z = Math.sign(w) * w * w * 420;
    const y = terrain(x, z);
    gp.setXYZ(i, x, y, z);
    const n = fbm(x * 0.08, z * 0.08) * 0.5 + 0.5;
    tmp.copy(cA).lerp(cB, n);
    tmp.lerp(cC, smoothstep(0.55, 0.85, fbm(x * 0.03 + 9, z * 0.03) * 0.5 + 0.5) * 0.5);
    tmp.lerp(cM, smoothstep(6, 20, y));
    colors[i * 3] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;
  }
  groundGeo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  groundGeo.computeVertexNormals();
  // Small-scale soil + fallen grass detail, sampled in world space and faded out with distance
  const soil = canvasTexture(256, 256, (ctx, w, h) => {
    ctx.fillStyle = "rgb(160,160,160)";
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 1800; i++) {
      const dark = rand() < 0.55;
      ctx.fillStyle = dark ? `rgba(60,52,30,${rr(0.15, 0.45)})` : `rgba(235,240,190,${rr(0.15, 0.4)})`;
      const x = rand() * w;
      const y = rand() * h;
      if (rand() < 0.5) {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(rand() * Math.PI);
        ctx.fillRect(-rr(3, 9), -0.6, rr(6, 18), 1.2);
        ctx.restore();
      } else ctx.fillRect(x, y, rr(1, 3), rr(1, 3));
    }
  });
  soil.colorSpace = THREE.NoColorSpace;
  soil.wrapS = soil.wrapT = THREE.RepeatWrapping;
  soil.anisotropy = maxAniso;
  const groundMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 });
  groundMat.onBeforeCompile = (shader) => {
    shader.uniforms.uSoil = { value: soil };
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vGW;")
      .replace("#include <worldpos_vertex>", "#include <worldpos_vertex>\nvGW = (modelMatrix * vec4(transformed, 1.0)).xyz;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform sampler2D uSoil;\nvarying vec3 vGW;")
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        float dCam = distance(cameraPosition, vGW);
        vec3 d1 = texture2D(uSoil, vGW.xz * 0.9).rgb * 1.6;
        vec3 d2 = texture2D(uSoil, vGW.xz * 0.21 + 0.37).rgb * 1.6;
        diffuseColor.rgb *= mix(vec3(1.0), d1 * d2, 1.0 - smoothstep(4.0, 30.0, dCam));`
      );
  };
  const ground = new THREE.Mesh(groundGeo, groundMat);
  ground.receiveShadow = true;
  scene.add(ground);

  await stage("grass");
  // ---- Grass ----
  const bladeGeo = new THREE.PlaneGeometry(0.05, 1, 1, 4);
  bladeGeo.translate(0, 0.5, 0);
  const bp = bladeGeo.attributes.position;
  for (let i = 0; i < bp.count; i++) {
    const y = bp.getY(i);
    bp.setX(i, bp.getX(i) * Math.pow(1 - y, 0.85));
    bp.setZ(i, y * y * 0.18);
  }
  const grassUniforms = {
    uTime: windUniforms.uTime,
    uWind: windUniforms.uWind,
    uBase: { value: MOODS.day.grassBase.clone() },
    uTip: { value: MOODS.day.grassTip.clone() },
    uTint: { value: MOODS.day.tint.clone() },
    uFogColor: { value: scene.fog.color },
    uFogNear: { value: scene.fog.near },
    uFogFar: { value: scene.fog.far },
    uSunDir: { value: skyUniforms.uSunDir.value },
    uSunColor: { value: skyUniforms.uSunColor.value },
  };
  const grassMat = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: grassUniforms,
    vertexShader: /* glsl */ `
      uniform float uTime; uniform float uWind;
      varying float vH; varying float vRand; varying float vFogDepth;
      varying float vClump; varying float vGust; varying float vAcross; varying vec3 vView;
      ${WIND_GLSL}
      float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float vnoise(vec2 p) {
        vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x), f.y);
      }
      void main() {
        vH = uv.y;
        vAcross = uv.x;
        vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
        vec2 root = instanceMatrix[3].xz;
        vRand = h21(root);
        // patches of lighter / darker grass, like a real meadow
        vClump = vnoise(root * 0.45) * 0.65 + vnoise(root * 1.7 + 3.0) * 0.35;
        float sw = windSway(wp.xyz, uTime) * uWind;
        // slow gusts rolling across the field
        float gust = sin(uTime * 0.9 - (root.x * 0.22 + root.y * 0.12)) * 0.5 + 0.5;
        gust = pow(clamp(gust, 0.0, 1.0), 3.0) * uWind;
        vGust = gust;
        float bend = vH * vH;
        wp.x += (sw + gust * 1.1) * bend * 0.13;
        wp.z += (sw + gust * 0.6) * bend * 0.07;
        wp.y -= gust * bend * 0.025;
        vView = normalize(cameraPosition - wp.xyz);
        vec4 mv = viewMatrix * wp;
        vFogDepth = -mv.z;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uBase; uniform vec3 uTip; uniform vec3 uTint;
      uniform vec3 uFogColor; uniform float uFogNear; uniform float uFogFar;
      uniform vec3 uSunDir; uniform vec3 uSunColor;
      varying float vH; varying float vRand; varying float vFogDepth;
      varying float vClump; varying float vGust; varying float vAcross; varying vec3 vView;
      void main() {
        vec3 tip = mix(uTip, uTip * vec3(1.12, 1.06, 0.78), smoothstep(0.55, 0.9, vClump)); // sun-dried patches
        tip = mix(tip, uTip * vec3(0.78, 0.92, 0.85), 1.0 - smoothstep(0.1, 0.35, vClump)); // lush patches
        vec3 col = mix(uBase, tip, smoothstep(0.0, 1.0, vH));
        col *= 0.78 + 0.42 * vRand;
        col = mix(col, col * vec3(1.18, 1.1, 0.72), step(0.94, vRand)); // a few dry blades
        // ambient occlusion at the roots, a soft rounded mid-rib across the blade
        col *= mix(0.42, 1.0, smoothstep(0.0, 0.55, vH));
        col *= 0.86 + 0.14 * (1.0 - abs(vAcross * 2.0 - 1.0));
        // sunlight glowing through the tips when looking towards the sun, and gusts catching the light
        float back = pow(max(dot(-vView, normalize(uSunDir)), 0.0), 3.0);
        col += uSunColor * tip * (back * 0.55 + 0.12) * pow(clamp(vH, 0.0, 1.0), 2.5);
        col *= 1.0 + vGust * 0.16 * vH;
        col *= uTint;
        float f = smoothstep(uFogNear, uFogFar, vFogDepth);
        col = max(col, vec3(0.0)); // never hand NaN or negatives to the bloom
        gl_FragColor = vec4(mix(col, uFogColor, f), 1.0);
        #include <colorspace_fragment>
      }`,
  });

  const GRASS = low ? 14000 : mid ? 20000 : 32000;
  const grass = new THREE.InstancedMesh(bladeGeo, grassMat, GRASS);
  grass.frustumCulled = false;
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const eul = new THREE.Euler();
  const v = new THREE.Vector3();
  const sc = new THREE.Vector3();
  const inFootprint = (x, z) => x > -0.62 && x < 0.62 && z > -1.0 && z < 0.62;
  const onKeyboard = (x, z) => x > -0.52 && x < 0.6 && z > 0.84 && z < 1.32;
  let gi = 0;
  while (gi < GRASS) {
    if ((gi & 511) === 0) await breathe();
    let x;
    let z;
    const r = rand();
    if (r < 0.45) {
      x = rr(-6, 6);
      z = rr(-5, 11);
    } else if (r < 0.8) {
      x = rr(-14, 14);
      z = rr(-16, 14);
    } else {
      x = rr(-40, 40);
      z = rr(-50, 14);
    }
    if (inFootprint(x, z) || onKeyboard(x, z)) continue;
    const y = terrain(x, z);
    const near = Math.hypot(x, z) < 1.4;
    const nearZone = Math.hypot(x, z - 0.6) < 2.0;
    // taller tufts and shorter patches so the meadow isn't a flat carpet
    const tuft = 0.7 + 0.6 * (fbm(x * 0.45 + 11, z * 0.45 - 5) * 0.5 + 0.5);
    let h = (nearZone ? rr(0.05, 0.17) : near ? rr(0.12, 0.32) : rr(0.25, 0.62)) * (nearZone ? 1 : tuft);
    // around the opening camera the blades stay under the lens: they frame the bottom of the shot
    const camD = Math.hypot(x - 1.9, z - 6.2);
    if (camD < 1.6) h = Math.min(h, 0.22 + camD * 0.2);
    eul.set(rr(-0.22, 0.22), rand() * Math.PI * 2, rr(-0.22, 0.22));
    m4.compose(v.set(x, y - 0.02, z), q.setFromEuler(eul), sc.set(rr(0.7, 1.7), h, 1));
    grass.setMatrixAt(gi++, m4);
  }
  scene.add(grass);

  await stage("computer");
  // ---- Computer ----
  const computer = await buildComputer(maxAniso, pause);
  computer.group.position.set(0, GROUND_Y, 0);
  scene.add(computer.group);
  computer.group.updateMatrixWorld(true);

  // Sky + meadow reflections on the plastic (re-baked when the mood changes)
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.add(new THREE.Mesh(sky.geometry, sky.material));
  const envGroundMat = new THREE.MeshBasicMaterial({ color: "#56763a" });
  const envGround = new THREE.Mesh(new THREE.CircleGeometry(500, 24).rotateX(-Math.PI / 2), envGroundMat);
  envGround.position.y = -3;
  envScene.add(envGround);
  let envRT = null;
  function bakeEnv() {
    const next = pmrem.fromScene(envScene, 0.02, 0.1, 1000);
    computer.plasticMats.forEach((m) => {
      if (!m.envMap) m.needsUpdate = true;
      m.envMap = next.texture;
      m.envMapIntensity = 0.5;
    });
    if (envRT) envRT.dispose();
    envRT = next;
  }

  await stage("flowers");
  // ---- Flowers: meadow + a few growing out of the keyboard ----
  const FLOWERS = low ? 1000 : mid ? 1600 : 2400;
  const missing = computer.missingKeys.map((p) => p.clone().applyMatrix4(computer.keyboard.matrixWorld));
  const flowers = buildFlowers(FLOWERS, windUniforms, (i) => {
    if (i < missing.length * 2) {
      const p = missing[i % missing.length];
      return { x: p.x + rr(-0.015, 0.015), y: p.y - 0.02, z: p.z + rr(-0.015, 0.015), h: rr(0.05, 0.16) };
    }
    let x;
    let z;
    do {
      const r = rand();
      x = r < 0.5 ? rr(-4, 4) : rr(-13, 13);
      z = r < 0.5 ? rr(-3, 8) : rr(-14, 13);
    } while (inFootprint(x, z) || onKeyboard(x, z));
    return { x, y: terrain(x, z) - 0.01, z, h: rr(0.18, 0.5) };
  });
  // Show fewer flowers by day; more bloom by sunset
  const dayFlowers = Math.floor(FLOWERS * 0.4);
  flowers.heads.count = dayFlowers;
  flowers.stems.count = dayFlowers;
  scene.add(flowers.heads, flowers.stems);

  await stage("screen");
  // ---- Screen glow ----
  const screenWorld = new THREE.Vector3();
  computer.glass.getWorldPosition(screenWorld);
  screenWorld.z += 0.012;
  const screenLight = new THREE.PointLight("#dff2ff", 0.35, 3.5, 2);
  screenLight.position.copy(screenWorld).add(new THREE.Vector3(0, 0, 0.3));
  scene.add(screenLight);

  await stage("pollen");
  // ---- Pollen ----
  const POLLEN = low ? 100 : mid ? 140 : 200;
  const pollenGeo = new THREE.BufferGeometry();
  const pollenBase = new Float32Array(POLLEN * 3);
  const pollenPos = new Float32Array(POLLEN * 3);
  for (let i = 0; i < POLLEN; i++) {
    pollenBase[i * 3] = rr(-5, 5);
    pollenBase[i * 3 + 1] = GROUND_Y + rr(0.2, 2.6);
    pollenBase[i * 3 + 2] = rr(-3, 11);
  }
  pollenGeo.setAttribute("position", new THREE.BufferAttribute(pollenPos, 3));
  const dotTex = canvasTexture(64, 64, (ctx) => {
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, "rgba(255,255,240,1)");
    g.addColorStop(1, "rgba(255,255,240,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
  });
  const pollen = new THREE.Points(
    pollenGeo,
    new THREE.PointsMaterial({ size: 0.035, map: dotTex, transparent: true, depthWrite: false, opacity: 0.8, color: "#fffbe8" })
  );
  pollen.frustumCulled = false;
  scene.add(pollen);
  await stage("paths");

  // ---------------------------------------------------------
  // Camera paths (relative to the screen's real coordinates)
  // ---------------------------------------------------------
  const gy = GROUND_Y;
  const S = screenWorld.clone();
  const P = (x, y, z) => new THREE.Vector3(x, y, z);
  const keepAbove = (p) => {
    p.y = Math.max(p.y, terrain(p.x, p.z) + 0.55);
    return p;
  };

  const introTimes = [0, 0.3, 0.56, 0.8, 1];
  const introPos = new THREE.CatmullRomCurve3(
    // starts low in the grass, looking slightly up at the computer against the sky
    [P(1.9, gy + 0.6, 6.2), P(1.4, gy + 0.82, 4.3), P(0.7, gy + 1.0, 2.8), P(0, S.y, 1.65), P(0, S.y, S.z + 0.07)].map(keepAbove),
    false,
    "centripetal"
  );
  const introLook = new THREE.CatmullRomCurve3(
    [P(-0.12, gy + 1.02, 0), P(0, gy + 1.0, 0), P(0, S.y, 0.3), S.clone(), P(0, S.y, S.z - 1)],
    false,
    "centripetal"
  );

  const outroTimes = [0, 0.12, 0.36, 1];
  const outroPos = new THREE.CatmullRomCurve3(
    [P(0, S.y, S.z + 0.07), P(0, S.y + 0.02, 1.9), P(-1.1, gy + 1.35, 4.8), P(-2.6, gy + 1.65, 8.6)].map(keepAbove),
    false,
    "centripetal"
  );
  const outroLook = new THREE.CatmullRomCurve3(
    [P(0, S.y, S.z - 1), P(0, S.y, 0), P(0.1, gy + 1.05, 0), P(0.15, gy + 1.3, 0)],
    false,
    "centripetal"
  );

  // Map uneven key times onto the curve's uniform segments
  const remap = (t, times) => {
    const n = times.length - 1;
    for (let i = 0; i < n; i++) {
      if (t <= times[i + 1]) {
        const local = (t - times[i]) / (times[i + 1] - times[i]);
        return (i + local) / n;
      }
    }
    return 1;
  };

  // ---------------------------------------------------------
  // Post-processing
  // ---------------------------------------------------------
  let composer = null;
  let bloom = null;
  let bokeh = null;
  // No post-processing: a direct, antialiased render keeps the scene light

  // ---------------------------------------------------------
  // State
  // ---------------------------------------------------------
  const state = {
    mode: "intro", // "intro" | "outro"
    target: 0,
    current: 0,
    pointer: new THREE.Vector2(),
    pointerSmooth: new THREE.Vector2(),
    active: true,
    sunset: 0,
    dirty: true,
    crane: reducedMotion ? 0 : 1, // opening crane shot: 1 = high and far, eases to 0 when the site opens
    craneFrom: -1,
  };

  let screenMode = "intro";
  const redrawScreen = (blink = true) => computer.screen.draw(screenMode, blink);
  redrawScreen();

  function applyMood(t) {
    const a = MOODS.day;
    const b = MOODS.sunset;
    skyUniforms.uTop.value.copy(a.skyTop).lerp(b.skyTop, t);
    skyUniforms.uHorizon.value.copy(a.skyHorizon).lerp(b.skyHorizon, t);
    skyUniforms.uBottom.value.copy(a.skyBottom).lerp(b.skyBottom, t);
    skyUniforms.uSunColor.value.copy(a.sunColor).lerp(b.sunColor, t);
    skyUniforms.uSunDir.value.copy(a.sunDir).lerp(b.sunDir, t).normalize();
    scene.fog.color.copy(skyUniforms.uHorizon.value);
    sun.color.copy(skyUniforms.uSunColor.value);
    sun.intensity = lerp(a.sunIntensity, b.sunIntensity, t);
    sun.position.copy(skyUniforms.uSunDir.value).multiplyScalar(14).add(computer.group.position);
    sun.target.position.copy(computer.group.position);
    // nothing that casts a shadow moves, so the shadow map is only redrawn when the light changes
    renderer.shadowMap.needsUpdate = true;
    hemi.color.copy(a.hemiSky).lerp(b.hemiSky, t);
    hemi.groundColor.copy(a.hemiGround).lerp(b.hemiGround, t);
    hemi.intensity = lerp(a.hemiIntensity, b.hemiIntensity, t);
    grassUniforms.uBase.value.copy(a.grassBase).lerp(b.grassBase, t);
    grassUniforms.uTip.value.copy(a.grassTip).lerp(b.grassTip, t);
    grassUniforms.uTint.value.copy(a.tint).lerp(b.tint, t);
    renderer.toneMappingExposure = lerp(a.exposure, b.exposure, t);
    const fc = Math.floor(lerp(dayFlowers, FLOWERS, t));
    flowers.heads.count = fc;
    flowers.stems.count = fc;
    cloudMat.color.set("#ffffff").lerp(new THREE.Color("#ffd9c0"), t);
    envGroundMat.color.set("#56763a").lerp(new THREE.Color("#6a5f38"), t);
    bakeEnv();
  }
  await stage("mood");
  applyMood(0);

  // ---------------------------------------------------------
  // Frame
  // ---------------------------------------------------------
  const camPos = new THREE.Vector3();
  let baseFov = 40;
  let restFov = 29;
  let fovMix = 0;
  // Lens: a longer lens at rest, the normal one for the flight. At rest the frame is also
  // shifted down (like a shift lens), so the computer sits high above the title
  // while the camera keeps its low, looking-up angle.
  function applyLens() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    camera.fov = lerp(restFov, baseFov, fovMix);
    const shift = (1 - fovMix) * (w / h < 0.8 ? 0.1 : 0.16) * h;
    if (shift > 0.5) camera.setViewOffset(w, h, 0, shift, w, h);
    else camera.clearViewOffset();
    camera.updateProjectionMatrix();
  }
  const camLook = new THREE.Vector3();
  const clock = new THREE.Clock();
  let elapsed = 0;
  let blinkTimer = 0;
  let blinkOn = true;
  let frameTimes = [];

  function update(dt) {
    if (!reducedMotion) elapsed += dt;
    windUniforms.uTime.value = elapsed;

    // Damped progress for a soft, cinematic follow
    const k = reducedMotion ? 1 : 1 - Math.exp(-dt * 5.5);
    state.current += (state.target - state.current) * k;
    if (Math.abs(state.target - state.current) < 0.0001) state.current = state.target;
    state.pointerSmooth.lerp(state.pointer, reducedMotion ? 1 : 1 - Math.exp(-dt * 3));

    const p = state.current;
    const intro = state.mode === "intro";
    const e = easeInOutSine(p);
    const u = remap(e, intro ? introTimes : outroTimes);
    (intro ? introPos : outroPos).getPoint(u, camPos);
    (intro ? introLook : outroLook).getPoint(u, camLook);

    // Ambient float when the camera is resting in the meadow
    const rest = intro ? 1 - smoothstep(0, 0.25, p) : smoothstep(0.75, 1, p);
    if (!reducedMotion) {
      camPos.x += Math.sin(elapsed * 0.31) * 0.08 * rest;
      camPos.y += Math.sin(elapsed * 0.43) * 0.04 * rest;
    }
    camPos.x += state.pointerSmooth.x * 0.25 * rest;
    camPos.y += state.pointerSmooth.y * 0.12 * rest;
    // opening crane: from high and wide down into the grass
    if (state.craneFrom >= 0 && state.crane > 0) {
      const t = Math.min(1, (performance.now() - state.craneFrom) / 3600);
      state.crane = 1 - (1 - Math.pow(1 - t, 3));
    }
    const cr = intro ? state.crane * rest : 0;
    camPos.x += cr * 1.3;
    camPos.y += cr * 1.25;
    camPos.z += cr * 2.8;
    camLook.y += cr * 0.15;
    // a long lens at rest, the normal one for the flight
    const mix = intro ? smoothstep(0.02, 0.5, p) : 1;
    if (Math.abs(mix - fovMix) > 1e-4) {
      fovMix = mix;
      applyLens();
    }
    camera.position.copy(camPos);
    camera.lookAt(camLook);

    sky.position.copy(camera.position);

    // Clouds drift and face the camera
    clouds.forEach((c) => {
      if (!reducedMotion) c.position.x += c.userData.speed * dt * 0.8;
      if (c.position.x > 420) c.position.x = -420;
      c.quaternion.copy(camera.quaternion);
    });

    // Pollen
    const pp = pollenGeo.attributes.position.array;
    for (let i = 0; i < POLLEN; i++) {
      const ph = i * 1.37;
      pp[i * 3] = pollenBase[i * 3] + Math.sin(elapsed * 0.2 + ph) * 0.6 + elapsed * 0.05 * ((i % 5) - 2) * 0.1;
      pp[i * 3 + 1] = pollenBase[i * 3 + 1] + Math.sin(elapsed * 0.35 + ph * 2.1) * 0.25;
      pp[i * 3 + 2] = pollenBase[i * 3 + 2] + Math.cos(elapsed * 0.17 + ph) * 0.6;
    }
    pollenGeo.attributes.position.needsUpdate = true;

    // Screen glow: brighter as we approach, gentle CRT flicker
    const near = intro ? smoothstep(0.55, 0.95, p) : 1 - smoothstep(0.03, 0.26, p);
    const flicker = reducedMotion ? 1 : 1 + Math.sin(elapsed * 60) * 0.006 + Math.sin(elapsed * 2.3) * 0.015;
    const intensity = (1.05 + near * 0.9) * flicker;
    computer.screenMat.color.setScalar(intensity);
    computer.reflection.material.opacity = 0.55 * (1 - near);
    computer.reflection.visible = near < 0.98;
    screenLight.intensity = 0.3 + near * 0.5;

    if (bloom) bloom.strength = 0.22 + near * (intro ? 0.35 : 0.9);
    if (bokeh) {
      const dof = intro
        ? smoothstep(0.18, 0.4, p) * (1 - smoothstep(0.62, 0.8, p))
        : smoothstep(0.2, 0.38, p) * (1 - smoothstep(0.75, 0.92, p));
      bokeh.enabled = dof > 0.01;
      bokeh.uniforms.focus.value = camera.position.distanceTo(computer.group.position) + 0.2;
      bokeh.uniforms.aperture.value = dof * 0.00045;
    }

  }

  function render() {
    if (composer) composer.render();
    else renderer.render(scene, camera);
  }

  function resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    dpr = pickDpr();
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
    if (composer) {
      composer.setPixelRatio(dpr);
      composer.setSize(w, h);
    }
    camera.aspect = w / h;
    // A slightly wider lens on tall screens keeps the computer framed
    // the flight uses this lens; at rest a longer lens (smaller angle) frames the computer like a film shot
    baseFov = w / h < 0.8 ? 52 : 40;
    restFov = w / h < 0.8 ? 46 : 29;
    applyLens();
    state.dirty = true;
  }

  // Keeps watching while the camera moves: every ~45 moving frames, if the median frame
  // is slower than ~45 fps, step the quality down (resolution, then grass, then shadows).
  let level = 0;
  let fpsNow = 0;
  function adaptQuality(dt) {
    if (reducedMotion) return;
    frameTimes.push(dt);
    if (frameTimes.length < 45) return;
    frameTimes.sort((a, b) => a - b);
    const median = frameTimes[Math.floor(frameTimes.length / 2)];
    frameTimes = [];
    fpsNow = Math.round(1 / median);
    if (median <= 1 / 45 || level >= 4) return;
    level++;
    if (level === 1) qualityScale = 0.85;
    if (level === 2) {
      qualityScale = 0.72;
      grass.count = Math.floor(GRASS * 0.6);
    }
    if (level === 3) {
      sun.castShadow = false;
      renderer.shadowMap.enabled = false;
      qualityScale = 0.62;
    }
    if (level === 4) {
      qualityScale = 0.5;
      grass.count = Math.floor(GRASS * 0.4);
    }
    resize();
  }

  let raf = 0;
  // Full frame rate while the camera is travelling; when everything has settled
  // only the wind moves, so 30 fps is plenty (roughly halves the GPU work at rest)
  let idleAcc = 0;
  function loop() {
    raf = requestAnimationFrame(loop);
    const dt = Math.min(clock.getDelta(), 0.1);
    if (!state.active) return;
    const settling =
      state.dirty ||
      (state.craneFrom >= 0 && state.crane > 0) ||
      Math.abs(state.target - state.current) > 0.0001 ||
      state.pointerSmooth.distanceToSquared(state.pointer) > 1e-6;
    if (reducedMotion && !settling) return;
    idleAcc = Math.min(idleAcc + dt, 0.1);
    if (!settling && idleAcc < 1 / 31) return;
    const step = idleAcc;
    idleAcc = 0;
    update(step);
    render();
    state.dirty = false;
    if (settling) adaptQuality(dt);
  }

  window.addEventListener("resize", resize);
  resize();

  // Make sure the screen uses the web fonts once they are ready
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(() => {
      redrawScreen();
      state.dirty = true;
    });
  }

  await stage("compile");
  // Warm up shaders so the first scroll doesn't stutter
  update(0.016);
  if (renderer.compileAsync) {
    try {
      await renderer.compileAsync(scene, camera);
    } catch (_) {
      /* not critical */
    }
  }
  // Send the textures to the graphics card one per step (otherwise they all upload inside the first frame)
  if (renderer.initTexture) {
    const textures = new Set();
    scene.traverse((o) => {
      [].concat(o.material || []).forEach((m) => {
        Object.values(m).forEach((v) => v && v.isTexture && textures.add(v));
        Object.values(m.uniforms || {}).forEach((u) => u && u.value && u.value.isTexture && textures.add(u.value));
      });
    });
    for (const t of textures) {
      renderer.initTexture(t);
      await breathe();
    }
  }
  await stage("first-render");
  render();
  performance.mark("world:done");

  return {
    // numbers for the ?debug overlay
    getStats() {
      const w = window.innerWidth;
      const h = window.innerHeight;
      return { tier, level, fps: fpsNow, dpr: +dpr.toFixed(2), megapixels: +((w * dpr * h * dpr) / 1e6).toFixed(2), grass: grass.count, shadows: sun.castShadow, antialias: renderer.getContextAttributes().antialias };
    },
    // the opening crane shot: called when the loader lifts
    playIntro() {
      if (state.craneFrom < 0) state.craneFrom = performance.now();
      state.dirty = true;
    },
    start() {
      clock.getDelta();
      if (!raf) loop();
    },
    setProgress(mode, p) {
      if (mode !== state.mode) {
        state.mode = mode;
        state.current = p; // jump: we're switching between scenes behind an opaque veil
        screenMode = mode;
        redrawScreen();
        applyMood(mode === "outro" ? 1 : 0);
        state.sunset = mode === "outro" ? 1 : 0;
      }
      state.target = clamp(p);
      state.dirty = true;
    },
    setPointer(x, y) {
      state.pointer.set(x, y);
      state.dirty = true;
    },
    setActive(on) {
      if (on && !state.active) clock.getDelta();
      state.active = on;
      if (on) state.dirty = true;
    },
  };
}
