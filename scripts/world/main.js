// =========================================================
// Main controller: scroll, camera progress, navigation, gallery,
// project windows and all UI motion.
// =========================================================
import { projects, categoryLabels, categoryOrder } from "../projects-data.js";

const gsap = window.gsap;
const ScrollTrigger = window.ScrollTrigger;
const hasGsap = !!(gsap && ScrollTrigger);

const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const isTouch = window.matchMedia("(pointer: coarse)").matches;
const isSmall = window.innerWidth < 720;

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const smoothstep = (a, b, v) => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

document.getElementById("year").textContent = new Date().getFullYear();

// ---------------------------------------------------------
// Loader
// ---------------------------------------------------------
const loaderBar = $("#loaderBar");
const setLoad = (v) => loaderBar && (loaderBar.style.width = `${Math.round(v * 100)}%`);
setLoad(0.15);
let loaded = false;
function finishLoading() {
  if (loaded) return;
  loaded = true;
  setLoad(1);
  setTimeout(() => {
    document.body.classList.remove("is-loading");
    if (world) world.playIntro();
    // the boot animation is hidden now: stop decoding it
    const bootVideo = document.querySelector(".loader__gif");
    if (bootVideo) setTimeout(() => bootVideo.pause(), 1200);
    introIn();
  }, 250);
}
// Never keep anyone waiting forever
setTimeout(finishLoading, 7000);

// ---------------------------------------------------------
// Smooth scroll (Lenis) + GSAP
// ---------------------------------------------------------
let lenis = null;
if (hasGsap) gsap.registerPlugin(ScrollTrigger);
if (!reducedMotion && window.Lenis) {
  lenis = new window.Lenis({ lerp: 0.085, smoothWheel: true, wheelMultiplier: 0.9 });
  if (hasGsap) {
    lenis.on("scroll", ScrollTrigger.update);
    gsap.ticker.add((t) => lenis.raf(t * 1000));
    gsap.ticker.lagSmoothing(0);
  } else {
    const raf = (t) => {
      lenis.raf(t);
      requestAnimationFrame(raf);
    };
    requestAnimationFrame(raf);
  }
}

// Space between the floating nav and the first thing in a section after following a menu link
const NAV_GAP = 16;

// Position in the page layout, ignoring transforms (so entrance animations don't skew it)
function layoutTop(el) {
  let y = 0;
  for (let n = el; n; n = n.offsetParent) y += n.offsetTop;
  return y;
}

// How far below the top of the screen a section should land so its first visible content
// (not its empty top space) sits right under the nav. Negative when that space is larger.
function navOffset(section) {
  const nav = $("#topnav");
  const content = $$(".section-head, .welcome__headline, .welcome__intro", section);
  const space = content.length ? Math.min(...content.map(layoutTop)) - layoutTop(section) : 0;
  return nav.offsetTop + nav.offsetHeight + NAV_GAP - space;
}

// target: a section, or an exact scroll position in pixels
function scrollToTarget(target, immediate = false) {
  const y = typeof target === "number" ? target : target.getBoundingClientRect().top + window.scrollY - navOffset(target);
  if (lenis) lenis.scrollTo(y, { immediate, duration: 1.8, easing: (t) => 1 - Math.pow(1 - t, 4) });
  else window.scrollTo({ top: y, behavior: reducedMotion || immediate ? "auto" : "smooth" });
}

// ---------------------------------------------------------
// Scroll geometry
//  hero:    the camera flies until the inside's top reaches the bottom of the screen,
//           then the inside rises over the (same-coloured) veil.
//  contact: the inside scrolls away over the pinned contact scene, then the camera flies out.
// ---------------------------------------------------------
const hero = $("#top");
const inside = $("#inside");
const contact = $("#contact");
const CONTACT_START = 0.95; // in viewports: how much of the inside leaves before the camera moves

function heroProgress(hr, ir, vh) {
  const span = ir.top - hr.top - vh;
  return span > 0 ? clamp(-hr.top / span) : 0;
}
function contactProgress(cr, vh) {
  const start = vh * CONTACT_START;
  const span = cr.height - vh - start;
  return span > 0 ? clamp((-cr.top - start) / span) : 1;
}
function contactLandingY() {
  const cr = contact.getBoundingClientRect();
  const top = cr.top + window.scrollY;
  if (reducedMotion) return top;
  const vh = window.innerHeight;
  const start = vh * CONTACT_START;
  return top + start + (cr.height - vh - start) * 0.98;
}

// In-page links (nav, skip link, scroll cue)
document.addEventListener("click", (e) => {
  const a = e.target.closest('a[href^="#"]');
  if (!a) return;
  const id = a.getAttribute("href").slice(1);
  if (!id) return;
  const el = id === "top" ? 0 : document.getElementById(id);
  if (el === null) return;
  e.preventDefault();
  closeMenu();
  if (id === "contact") scrollToTarget(contactLandingY());
  else scrollToTarget(el);
  if (el && el !== 0) {
    el.setAttribute("tabindex", "-1");
    el.focus({ preventScroll: true });
  }
  history.replaceState(null, "", `#${id}`);
});

// ---------------------------------------------------------
// The 3D world
// ---------------------------------------------------------
let world = null;
const heroCopy = $("#heroCopy");
const heroMeta = $("#heroMeta");
const heroScroll = $("#heroScroll");
const toTop = $("#toTop");
const heroProgressBar = $("#heroProgress");
const veilIn = $("#veilIn");
const veilOut = $("#veilOut");
const contactCopy = $("#contactCopy");
const contactPanel = $("#contactPanel");
const footer = $(".footer");

function webglAvailable() {
  try {
    const c = document.createElement("canvas");
    return !!(window.WebGL2RenderingContext && c.getContext("webgl2"));
  } catch (_) {
    return false;
  }
}

// Which graphics chip? Integrated GPUs (Intel UHD/Iris, AMD "Radeon Graphics" APUs) get a
// lighter scene; software rendering (hardware acceleration off) gets the lightest.
function detectGpu() {
  const info = { name: "unknown", software: false, integrated: false };
  try {
    const c = document.createElement("canvas");
    const strict = c.getContext("webgl2", { failIfMajorPerformanceCaveat: true });
    if (!strict) info.software = true;
    const gl = strict || document.createElement("canvas").getContext("webgl2");
    if (gl) {
      const ext = gl.getExtension("WEBGL_debug_renderer_info");
      info.name = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    }
  } catch (_) {
    /* keep defaults */
  }
  const n = info.name.toLowerCase();
  if (/swiftshader|llvmpipe|softpipe|software|basic render/.test(n)) info.software = true;
  if (/intel|uhd|iris|hd graphics|radeon\(tm\) graphics|radeon graphics|vega \d+ graphics|mali|adreno|powervr/.test(n)) info.integrated = true;
  return info;
}

// Add ?debug to the URL to see what the 3D scene is doing on this machine
function showDebug(gpu) {
  const box = document.createElement("pre");
  box.style.cssText =
    "position:fixed;left:12px;bottom:12px;z-index:999;margin:0;padding:10px 12px;border-radius:10px;background:rgba(0,0,0,.78);color:#9f9;font:11px/1.5 monospace;pointer-events:none;max-width:420px;white-space:pre-wrap";
  document.body.appendChild(box);
  let frames = 0;
  let last = performance.now();
  const tick = (now) => {
    frames++;
    if (now - last > 500) {
      const s = world.getStats();
      box.textContent =
        `page fps   ${Math.round((frames * 1000) / (now - last))}\n` +
        `3D fps     ${s.fps || "—"} (moving frames)\n` +
        `gpu        ${gpu.name}${gpu.software ? "  [SOFTWARE]" : ""}\n` +
        `tier       ${s.tier}   quality level ${s.level}/4\n` +
        `pixels     ${s.megapixels} MP  (dpr ${s.dpr})\n` +
        `grass      ${s.grass}   shadows ${s.shadows}   msaa ${s.antialias}`;
      frames = 0;
      last = now;
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

async function bootWorld() {
  if (!webglAvailable()) throw new Error("no webgl2");
  setLoad(0.35);
  const { createWorld } = await import("./scene.js");
  setLoad(0.6);
  const gpu = detectGpu();
  const cores = navigator.hardwareConcurrency || 4;
  // CPU cores say little about graphics: pick the level from the GPU itself
  let tier = "high";
  if (gpu.software) tier = "low";
  else if (isSmall || isTouch) tier = "mobile"; // phones and tablets: a light scene, but sharp on their dense screens
  else if (cores <= 4) tier = "low";
  else if (gpu.integrated) tier = "mid";
  world = await createWorld($("#world"), { tier, reducedMotion });
  if (new URLSearchParams(location.search).has("debug")) showDebug(gpu);
  setLoad(0.95);
  world.start();
  // if the loader already lifted (slow device fallback), start the opening shot now
  if (loaded) world.playIntro();
}

bootWorld()
  .catch((err) => {
    console.warn("[world] falling back to the illustrated landscape:", err);
    document.body.classList.add("no-webgl");
  })
  .finally(() => {
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(finishLoading);
    else finishLoading();
  });

let lastMode = "intro";
let worldMode = null;
let worldProg = -1;
let frameKey = "";
function onFrame() {
  // Nothing scrolled or resized since the last frame: skip all reads and style writes
  const key = `${window.scrollY}|${window.innerWidth}|${window.innerHeight}|${document.documentElement.scrollHeight}`;
  if (key === frameKey) return;
  frameKey = key;
  const vh = window.innerHeight;
  const hr = hero.getBoundingClientRect();
  const ir = inside.getBoundingClientRect();
  const cr = contact.getBoundingClientRect();
  const p = reducedMotion ? 0 : heroProgress(hr, ir, vh);
  const q = reducedMotion ? 1 : contactProgress(cr, vh);

  // Which scene is the camera in? (switches while the inside covers the whole screen)
  const mode = ir.bottom < vh * 1.5 ? "outro" : "intro";
  const heroVisible = ir.top > 0;
  const contactVisible = ir.bottom < vh;

  if (world) {
    world.setActive(heroVisible || contactVisible);
    const prog = mode === "intro" ? p : q;
    if (mode !== worldMode || Math.abs(prog - worldProg) > 1e-5) {
      world.setProgress(mode, prog);
      worldMode = mode;
      worldProg = prog;
    }
  }
  if (mode !== lastMode) {
    document.body.classList.toggle("is-sunset", mode === "outro");
    lastMode = mode;
  }

  // The scroll cue only lives on the first screen
  heroScroll.classList.toggle("is-gone", !reducedMotion && (p > 0.012 || !heroVisible));
  // Back-to-top button: once past the first screen, but not at sunset (the footer has its own link there)
  toTop.classList.toggle("is-on", window.scrollY > vh * 1.2 && !contactVisible);

  if (!reducedMotion) {
    // Scrolling during the entrance: finish it at once, so letters never sit half-risen in their masks
    if (p > 0.004 && introTl && introTl.progress() < 1) introTl.progress(1);
    // Hero typography: letters drift up at different speeds, but only while the copy fades out,
    // so the title is never seen half-scattered (e.g. when scrolling back to the top)
    const fade = 1 - smoothstep(0.03, 0.13, p);
    const exit = smoothstep(0.05, 0.13, p);
    heroCopy.style.setProperty("--exit", exit.toFixed(4));
    heroCopy.style.opacity = fade;
    hero.style.setProperty("--hero-fade", fade.toFixed(3));
    heroCopy.style.transform = `translate3d(0, ${-p * 120}px, 0)`;
    heroCopy.style.visibility = fade <= 0.001 ? "hidden" : "visible";
    heroMeta.style.opacity = fade * 0.7;
    heroProgressBar.style.transform = `scaleY(${p})`;
    // Bloom of light as we pass through the glass
    veilIn.style.opacity = smoothstep(0.84, 0.98, p);
    veilIn.style.setProperty("--glow", (smoothstep(0.8, 0.9, p) * (1 - smoothstep(0.93, 0.99, p))).toFixed(3));

    // Leaving the screen: the veil opens, then the words appear
    veilOut.style.opacity = 1 - smoothstep(0.02, 0.16, q);
    veilOut.style.setProperty("--glow", (smoothstep(0.0, 0.03, q) * (1 - smoothstep(0.08, 0.16, q))).toFixed(3));
    const show = smoothstep(0.32, 0.56, q);
    contactCopy.style.opacity = show;
    contactCopy.style.transform = `translate3d(0, ${(1 - show) * 40}px, 0)`;
    contactCopy.style.visibility = show <= 0.001 ? "hidden" : "visible";
    const panel = smoothstep(0.42, 0.66, q);
    contactPanel.style.opacity = panel;
    contactPanel.style.transform = `translate3d(0, ${(1 - panel) * 50}px, 0) scale(${0.96 + panel * 0.04})`;
    contactPanel.style.visibility = panel <= 0.001 ? "hidden" : "visible";
    footer.style.opacity = panel;
  }

  updateNav(ir, vh, p, q);
  updateNavProgress(vh);
}

if (hasGsap) gsap.ticker.add(onFrame);
else {
  const tick = () => {
    onFrame();
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

// Pointer → subtle camera parallax
const pointer = { x: 0, y: 0 };
window.addEventListener(
  "pointermove",
  (e) => {
    const x = (e.clientX / window.innerWidth) * 2 - 1;
    const y = -((e.clientY / window.innerHeight) * 2 - 1);
    if (world) world.setPointer(x, y);
    pointer.x = x;
    pointer.y = y;
  },
  { passive: true }
);

// ---------------------------------------------------------
// Hero: letter-by-letter title with a staggered entrance
// ---------------------------------------------------------
function splitHero() {
  const name = $(".hero__name");
  const text = name.textContent.trim();
  let n = 0;
  name.innerHTML =
    `<span class="sr-only">${text}</span>` +
    text
      .split(" ")
      .map(
        (word) =>
          `<span class="hero__word" aria-hidden="true">${[...word]
            .map((ch) => {
              const d = (0.55 + ((Math.sin(++n * 12.9898) * 43758.5453) % 1 + 1) % 1 * 0.9).toFixed(2);
              return `<span class="hero__mask"><span class="hero__char" style="--d:${d}">${ch}</span></span>`;
            })
            .join("")}</span>`
      )
      .join(" ");

  // Tagline: each line rises from behind its own mask
  // (each piece is optional: removing it from the HTML must not stop the page)
  const tag = $(".hero__tagline");
  if (tag) {
    const parts = tag.innerHTML.split(/<br\s*\/?>/i);
    tag.innerHTML = parts.map((h) => `<span class="hero__line"><span>${h.trim()}</span></span>`).join("");
  }

  // Eyebrow: one piece per role
  const eb = $(".hero__eyebrow");
  if (eb) eb.innerHTML = eb.textContent
    .split("/")
    .map((t) => `<span class="eb">${t.trim()}</span>`)
    .join(" / ");
}
if (hasGsap && !reducedMotion) splitHero();

let introTl = null;
function introIn() {
  if (!hasGsap || reducedMotion) return;
  const tl = gsap.timeline({ delay: 0.15 });
  introTl = tl;
  tl.from(".topnav", { y: -40, opacity: 0, duration: 1.4, ease: "expo.out", clearProps: "transform,opacity" }, 0)
    .from(".hero__eyebrow .eb", { y: 16, opacity: 0, filter: "blur(8px)", duration: 1.1, ease: "power3.out", stagger: 0.1, clearProps: "filter" }, 0.15)
    .from(".hero__char", { yPercent: 115, rotate: 7, duration: 1.6, ease: "expo.out", stagger: 0.045, clearProps: "transform" }, 0.25)
    .from(".hero__meta > span", { x: 18, opacity: 0, duration: 1.1, ease: "power3.out", stagger: 0.12 }, 1.0)
    .from(".hero__scroll", { y: 18, opacity: 0, duration: 1.1, ease: "power3.out", clearProps: "transform,opacity" }, 1.25)
    .from(".hero__progress", { scaleY: 0, transformOrigin: "top", duration: 1.2, ease: "expo.out", clearProps: "transform" }, 1.3)
    // masks are only needed for the entrance; opening them lets the soft glow breathe
    .call(() => heroCopy.classList.add("is-in"), null, 2.8);
  // the tagline is optional (it can be removed from the HTML)
  if (document.querySelector(".hero__line")) {
    tl.from(".hero__line > span", { yPercent: 110, duration: 1.4, ease: "expo.out", stagger: 0.14, clearProps: "transform" }, 0.85);
  }
}

// ---------------------------------------------------------
// Top navigation: active section, path label, mobile menu
// ---------------------------------------------------------
const topnav = $("#topnav");
const navLinks = $$(".topnav__link", topnav);
const indicator = $(".topnav__indicator", topnav);
const navPath = $("#navPath");
const menuBtn = $("#navMenu");
const NAV_LABELS = {
  top: "SINTRA, PT",
  home: "HOME",
  work: "SELECTED_WORK",
  about: "ABOUT_ME.EXE",
  experience: "CREATIVE_PROFILE",
  logoff: "LOGGING_OFF...",
  contact: "SEE_YOU_OUTSIDE",
};
const innerIds = ["logoff", "experience", "about", "work", "home"];
let activeId = null;
let navInside = null;

let navDark = null;
function updateNav(ir, vh, p = 0, q = 1) {
  const mid = vh * 0.45;
  let current = "home";
  if (ir.top > mid) current = "top";
  else if (ir.bottom < mid) current = "contact";
  else {
    for (const id of innerIds) {
      if (document.getElementById(id).getBoundingClientRect().top <= mid) {
        current = id;
        break;
      }
    }
  }
  const nowInside = ir.top < 40 && ir.bottom > 40;
  if (nowInside !== navInside) {
    navInside = nowInside;
    document.body.classList.toggle("nav-inside", nowInside);
  }
  // Dark glass over the whole computer (and while the dark veils cover the flight in and out)
  const nowDark = nowInside || (ir.top > 40 && p > 0.75) || (ir.bottom <= 40 && q < 0.1);
  if (nowDark !== navDark) {
    navDark = nowDark;
    document.body.classList.toggle("nav-dark", nowDark);
  }
  if (current === activeId) return;
  activeId = current;
  navLinks.forEach((a) => {
    const on = a.dataset.section === current;
    a.classList.toggle("is-active", on);
    if (on) a.setAttribute("aria-current", "true");
    else a.removeAttribute("aria-current");
  });
  moveIndicator();
  const label = NAV_LABELS[current] || "";
  if (hasGsap && !reducedMotion && navPath.textContent) {
    gsap.to(navPath, {
      yPercent: -100,
      opacity: 0,
      duration: 0.25,
      ease: "power2.in",
      overwrite: true,
      onComplete: () => {
        navPath.textContent = label;
        gsap.fromTo(navPath, { yPercent: 100, opacity: 0 }, { yPercent: 0, opacity: 1, duration: 0.5, ease: "expo.out" });
      },
    });
  } else navPath.textContent = label;
}

function moveIndicator() {
  const a = navLinks.find((d) => d.classList.contains("is-active"));
  if (!a) {
    indicator.style.opacity = 0;
    return;
  }
  indicator.style.opacity = 1;
  indicator.style.width = `${a.offsetWidth}px`;
  indicator.style.transform = `translateX(${a.offsetLeft}px)`;
}
window.addEventListener("resize", moveIndicator);

// Scroll progress around the nav's border: clockwise, starting after the top-left corner.
// The path follows the bar's real size, so it also fits while the mobile menu opens.
const navProgress = $("#navProgress");
function drawNavProgress() {
  const w = topnav.offsetWidth;
  const h = topnav.offsetHeight;
  const i = 0.5; // half the stroke, keeps the line inside the bar's edge
  const r = Math.min(parseFloat(getComputedStyle(topnav).borderTopLeftRadius) || 0, h / 2, w / 2) - i;
  const arc = (x, y) => `A${r} ${r} 0 0 1 ${x} ${y}`;
  navProgress.setAttribute(
    "d",
    `M${i + r} ${i}H${w - i - r}${arc(w - i, i + r)}V${h - i - r}${arc(w - i - r, h - i)}` +
      `H${i + r}${arc(i, h - i - r)}V${i + r}${arc(i + r, i)}`
  );
}
new ResizeObserver(drawNavProgress).observe(topnav);

function updateNavProgress(vh) {
  const max = document.documentElement.scrollHeight - vh;
  const done = max > 0 ? clamp(window.scrollY / max) : 0;
  navProgress.style.strokeDashoffset = 1 - done;
  navProgress.style.opacity = done > 0.001 ? 1 : 0; // no stray dot at the very top
}

function closeMenu() {
  if (!topnav.classList.contains("is-open")) return;
  topnav.classList.remove("is-open");
  menuBtn.setAttribute("aria-expanded", "false");
}
menuBtn.addEventListener("click", () => {
  const open = !topnav.classList.contains("is-open");
  topnav.classList.toggle("is-open", open);
  menuBtn.setAttribute("aria-expanded", String(open));
});
document.addEventListener("click", (e) => {
  if (!topnav.contains(e.target)) closeMenu();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") closeMenu();
});


// ---------------------------------------------------------
// Springy tilt for floating windows
// (measures once per hover, so the tilt never feeds back into itself)
// ---------------------------------------------------------
function attachTilt(el, target = el, { max = 6, lift = -6 } = {}) {
  if (reducedMotion || isTouch) return;
  const s = { x: 0, y: 0, tx: 0, ty: 0, g: 0, tg: 0, raf: 0, rect: null, sx: 0, sy: 0 };
  const step = () => {
    s.x += (s.tx - s.x) * 0.12;
    s.y += (s.ty - s.y) * 0.12;
    s.g += (s.tg - s.g) * 0.1;
    target.style.setProperty("--tilt-x", `${(-s.y * max).toFixed(3)}deg`);
    target.style.setProperty("--tilt-y", `${(s.x * max).toFixed(3)}deg`);
    target.style.setProperty("--lift", `${(s.g * lift).toFixed(2)}px`);
    target.style.setProperty("--glare", s.g.toFixed(3));
    const moving = Math.abs(s.tx - s.x) + Math.abs(s.ty - s.y) + Math.abs(s.tg - s.g) > 0.002;
    s.raf = moving ? requestAnimationFrame(step) : 0;
  };
  const kick = () => {
    if (!s.raf) s.raf = requestAnimationFrame(step);
  };
  const measure = () => {
    s.rect = el.getBoundingClientRect();
    s.sx = window.scrollX;
    s.sy = window.scrollY;
  };
  el.addEventListener("pointerenter", () => {
    measure();
    s.tg = 1;
    kick();
  });
  el.addEventListener("pointermove", (e) => {
    if (!s.rect) measure();
    const left = s.rect.left - (window.scrollX - s.sx);
    const top = s.rect.top - (window.scrollY - s.sy);
    const px = clamp((e.clientX - left) / s.rect.width);
    const py = clamp((e.clientY - top) / s.rect.height);
    s.tx = (px - 0.5) * 2;
    s.ty = (py - 0.5) * 2;
    target.style.setProperty("--rx", `${(px * 100).toFixed(1)}%`);
    target.style.setProperty("--ry", `${(py * 100).toFixed(1)}%`);
    kick();
  });
  el.addEventListener("pointerleave", () => {
    s.tx = 0;
    s.ty = 0;
    s.tg = 0;
    s.rect = null;
    kick();
  });
}

// ---------------------------------------------------------
// Typography + window reveals
// ---------------------------------------------------------
function splitWords(el) {
  const text = el.textContent.trim();
  el.setAttribute("aria-label", text);
  el.innerHTML = text
    .split(/\s+/)
    .map((w) => `<span class="word" aria-hidden="true"><span>${w}</span></span>`)
    .join(" ");
}

if (hasGsap && !reducedMotion) {
  $$(".reveal-words").forEach((el) => {
    splitWords(el);
    gsap.from($$(".word > span", el), {
      yPercent: 110,
      duration: 1.2,
      ease: "expo.out",
      stagger: 0.07,
      scrollTrigger: { trigger: el, start: "top 88%" },
    });
  });

  $$(".reveal").forEach((el) => {
    gsap.from(el, { y: 24, opacity: 0, duration: 1.1, ease: "power3.out", scrollTrigger: { trigger: el, start: "top 90%" } });
  });

  // Home: the role rises letter by letter, in a staggered wave.
  // It plays each time you arrive inside the computer, and resets when you go back to the meadow.
  const role = $(".welcome__role");
  if (role) {
    $$(".role__line", role).forEach((line) => {
      const bar = line.querySelector(".role__bar");
      const text = line.textContent.replace("|", "").trim();
      line.innerHTML =
        (bar ? `<span class="role__mask"><span class="role__ch role__bar">|</span></span> ` : "") +
        text
          .split(" ")
          .map((w) => `<span class="role__word">${[...w].map((c) => `<span class="role__mask"><span class="role__ch">${c}</span></span>`).join("")}</span>`)
          .join(" ");
    });
    const chars = $$(".role__ch", role);
    gsap.set(chars, { yPercent: 115, rotate: 6 });
    gsap
      .timeline({
        paused: true,
        scrollTrigger: { trigger: role, start: "top 85%", toggleActions: "play none none reset" },
      })
      .to($$(".role__line--big .role__ch", role), { yPercent: 0, rotate: 0, duration: 1.3, ease: "expo.out", stagger: 0.04 }, 0)
      .to($$(".role__line--small .role__ch", role), { yPercent: 0, rotate: 0, duration: 1.1, ease: "expo.out", stagger: 0.012 }, 0.45);
  }

  // Windows simply fade in
  $$(".inside .window:not([data-speed]):not([data-tilt]):not(.gcard__inner)").forEach((el) => {
    gsap.from(el, {
      opacity: 0,
      duration: 1.2,
      ease: "power2.out",
      scrollTrigger: { trigger: el, start: "top 92%" },
    });
  });

  // Tilting windows rise through a CSS variable, so the hover tilt can join in at any time
  $$("[data-tilt]").forEach((el, i) => {
    gsap.from(el, {
      "--rise": 90,
      opacity: 0,
      duration: 1.5,
      ease: "expo.out",
      delay: i * 0.08,
      scrollTrigger: { trigger: el, start: "top 95%" },
    });
  });

  // About: panels drift at different speeds (large screens only, so small screens stay tidy)
  gsap.matchMedia().add("(min-width: 1025px)", () => {
    $$(".about [data-speed]").forEach((el) => {
      const s = parseFloat(el.dataset.speed) || 0;
      gsap.fromTo(
        el,
        { y: () => -s * window.innerHeight },
        {
          y: () => s * window.innerHeight,
          ease: "none",
          scrollTrigger: { trigger: ".about", start: "top bottom", end: "bottom top", scrub: true, invalidateOnRefresh: true },
        }
      );
    });
  });
  // …and simply float in elsewhere
  gsap.matchMedia().add("(max-width: 1024px)", () => {
    $$(".about [data-speed]").forEach((el) => {
      gsap.from(el, { y: 60, opacity: 0, duration: 1.2, ease: "expo.out", scrollTrigger: { trigger: el, start: "top 92%" } });
    });
  });

  // Toolkit: chips float in from scattered depths, then settle into a clean layout
  const tools = $$(".tool");
  const spread = isSmall ? 90 : 240;
  tools.forEach((t, i) => {
    const r = (n) => (Math.sin(i * 91.7 + n * 13.3) * 43758.5453) % 1;
    gsap.fromTo(
      t,
      { x: r(1) * spread, y: 100 + r(2) * 120, rotate: r(3) * 20, scale: 0.75 + Math.abs(r(4)) * 0.3, opacity: 0 },
      {
        x: 0,
        y: 0,
        rotate: 0,
        scale: 1,
        opacity: 1,
        ease: "power2.out",
        scrollTrigger: { trigger: "#toolkit", start: "top 95%", end: "top 45%", scrub: 1 },
      }
    );
  });
}

// ---------------------------------------------------------
// Welcome: depth parallax + springy tilt
// ---------------------------------------------------------
const depthEls = $$("[data-depth]");
const homeSection = document.getElementById("home");
if (!reducedMotion && !isTouch && depthEls.length) {
  // Runs only while Home is on screen, and sleeps once the windows have settled
  const ps = { x: 0, y: 0 };
  let visible = false;
  let raf = 0;
  const step = () => {
    raf = 0;
    const dx = pointer.x - ps.x;
    const dy = pointer.y - ps.y;
    ps.x += dx * 0.06;
    ps.y += dy * 0.06;
    depthEls.forEach((el) => {
      const d = parseFloat(el.dataset.depth) || 0;
      el.style.translate = `${(ps.x * d * 7).toFixed(2)}px ${(-ps.y * d * 5).toFixed(2)}px`;
    });
    if (visible && (Math.abs(dx) > 0.001 || Math.abs(dy) > 0.001)) raf = requestAnimationFrame(step);
  };
  const wake = () => {
    if (visible && !raf) raf = requestAnimationFrame(step);
  };
  window.addEventListener("pointermove", wake, { passive: true });
  new IntersectionObserver(([e]) => {
    visible = e.isIntersecting;
    wake();
  }).observe(homeSection);
}
$$("[data-tilt]").forEach((el) => attachTilt(el));

// ---------------------------------------------------------
// The floating gallery (bento grid)
// ---------------------------------------------------------
const details = window.PROJECT_DETAILS || {};
const gallery = $("#gallery");
const filtersEl = $("#filters");

const detailKey = (p) => {
  try {
    return new URL(p.href, location.href).searchParams.get("id");
  } catch (_) {
    return null;
  }
};
const isExternal = (p) => /^https?:\/\//.test(p.href);
const pad = (n) => String(n).padStart(2, "0");

let list = [];
let batchTriggers = [];

// Three card sizes, chosen from each artwork's real shape so the image can fill the card:
//   large  — featured work (full width when landscape, 2×2 when portrait)
//   medium — landscape work, a wide 2×1 window
//   small  — portrait / square work, a 1×1 window
function cardSize(p) {
  if (p.size) return p.size; // explicit override from projects-data.js (s | m | l | xl)
  const ar = p.ar || 1;
  const featured = p.type === "featured";
  if (featured) return ar >= 1.2 ? "xl" : "l";
  return ar >= 1.2 ? "m" : "s";
}

// Light versions for the grid (the originals still open in the project window)
const cardSrc = (src) => (/\.(png|webp|jpe?g)$/i.test(src) ? src.replace(/\.(png|webp|jpe?g)$/i, "-card.webp") : src);
const posterSrc = (src) => src.replace(/\.mp4$/i, "-card.webp");

function cardHTML(p, i) {
  const size = cardSize(p);
  const media =
    p.media === "video"
      ? `<video src="${p.src}" poster="${posterSrc(p.src)}" muted loop playsinline preload="none" aria-hidden="true"></video>`
      : `<img src="${p.card || cardSrc(p.src)}" alt="${p.alt}" loading="lazy" decoding="async" width="${p.w}" height="${p.h}" draggable="false" />`;
  const badge = p.label ? `<span class="gcard__badge mono">${p.label}</span>` : "";
  const ext = isExternal(p);
  return `
    <li class="gitem gitem--${size}" style="--ar:${Math.min(1.8, Math.max(0.8, p.ar || 1))}">
      <a class="gcard" href="${ext ? p.href : `./?project=${detailKey(p)}#work`}" ${ext ? 'target="_blank" rel="noopener noreferrer"' : ""} data-index="${i}">
        <div class="gcard__inner">
          <div class="gcard__media">${media}</div>
          <span class="gcard__num mono">${pad(i + 1)}</span>${badge}
          <div class="gcard__info">
            <span class="gcard__cat mono">${categoryLabels[p.category] || ""}</span>
            <h3 class="gcard__title">${p.title.toLowerCase()}</h3>
            <span class="gcard__go mono">${p.year}${ext ? " ↗︎" : ""} <span aria-hidden="true">→</span></span>
          </div>
        </div>
      </a>
    </li>`;
}

// Play videos only while they are on screen
const videoIO =
  "IntersectionObserver" in window
    ? new IntersectionObserver(
        (entries) =>
          entries.forEach((e) => {
            const v = e.target;
            if (e.isIntersecting && !reducedMotion) v.play().catch(() => {});
            else v.pause();
          }),
        { rootMargin: "120px 0px" }
      )
    : null;

// Other looping videos (the monogram on Home) also play only while on screen
if (videoIO) document.querySelectorAll("video[data-inview]").forEach((v) => videoIO.observe(v));

function buildFilters() {
  const counts = { all: projects.length };
  categoryOrder.forEach((c) => (counts[c] = projects.filter((p) => p.category === c).length));
  const pills = [{ key: "all", label: "All" }, ...categoryOrder.filter((c) => counts[c]).map((c) => ({ key: c, label: categoryLabels[c] }))];
  filtersEl.innerHTML = pills
    .map(
      (p, i) => `<button type="button" class="filter-btn ${i === 0 ? "is-active" : ""}" data-filter="${p.key}" aria-pressed="${i === 0}">
        <span>${p.label}</span><span class="count">${counts[p.key]}</span></button>`
    )
    .join("");
  filtersEl.addEventListener("click", (e) => {
    const b = e.target.closest(".filter-btn");
    if (!b || b.classList.contains("is-active")) return;
    $$(".filter-btn", filtersEl).forEach((x) => {
      const on = x === b;
      x.classList.toggle("is-active", on);
      x.setAttribute("aria-pressed", String(on));
    });
    const old = $$(".gitem", gallery);
    if (hasGsap && !reducedMotion && old.length) {
      gsap.to(old, {
        opacity: 0,
        y: -24,
        scale: 0.97,
        duration: 0.35,
        ease: "power2.in",
        stagger: 0.015,
        overwrite: true,
        onComplete: () => renderGallery(b.dataset.filter, true),
      });
    } else renderGallery(b.dataset.filter, true);
    // bring the chosen filter fully into view when the row is scrolled
    b.scrollIntoView({ behavior: reducedMotion ? "auto" : "smooth", block: "nearest", inline: "nearest" });
  });
  makeRowScrollable(filtersEl);
}

// A sideways row that scrolls with touch, mouse wheel / trackpad and mouse drag,
// and fades at an edge while there is more to see in that direction
function makeRowScrollable(row) {
  const overflows = () => row.scrollWidth - row.clientWidth > 1;
  const updateEdges = () => {
    const max = row.scrollWidth - row.clientWidth;
    row.classList.toggle("is-scrollable", overflows());
    row.classList.toggle("has-more-left", row.scrollLeft > 2);
    row.classList.toggle("has-more-right", row.scrollLeft < max - 2);
  };
  row.addEventListener("scroll", updateEdges, { passive: true });
  window.addEventListener("resize", updateEdges);
  updateEdges();

  // vertical wheel scrolls the row sideways while it still can; at either end the page scrolls on
  row.addEventListener(
    "wheel",
    (e) => {
      if (!overflows() || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return; // trackpads already scroll sideways
      const max = row.scrollWidth - row.clientWidth;
      const next = row.scrollLeft + e.deltaY;
      if ((e.deltaY < 0 && row.scrollLeft <= 0) || (e.deltaY > 0 && row.scrollLeft >= max - 1)) return;
      e.preventDefault();
      e.stopPropagation(); // keep the smooth page scroll from also moving
      row.scrollLeft = Math.max(0, Math.min(max, next));
    },
    { passive: false }
  );

  // drag with the mouse (touch already scrolls natively)
  let startX = 0;
  let startLeft = 0;
  let dragging = false;
  let moved = false;
  row.addEventListener("pointerdown", (e) => {
    if (e.pointerType !== "mouse" || e.button !== 0 || !overflows()) return;
    dragging = true;
    moved = false;
    startX = e.clientX;
    startLeft = row.scrollLeft;
  });
  window.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    const dx = e.clientX - startX;
    if (Math.abs(dx) > 5) {
      moved = true;
      row.classList.add("is-dragging");
    }
    if (moved) row.scrollLeft = startLeft - dx;
  });
  window.addEventListener("pointerup", () => {
    dragging = false;
    row.classList.remove("is-dragging");
  });
  // a drag shouldn't also count as clicking the filter it ended on
  row.addEventListener(
    "click",
    (e) => {
      if (moved) {
        e.stopPropagation();
        e.preventDefault();
        moved = false;
      }
    },
    true
  );
}

function renderGallery(filter = "all", fromFilter = false) {
  const cats = filter === "all" ? categoryOrder : [filter];
  list = cats.flatMap((c) => projects.filter((p) => p.category === c));
  batchTriggers.forEach((t) => t.kill());
  batchTriggers = [];
  if (videoIO) $$("video", gallery).forEach((v) => videoIO.unobserve(v));
  gallery.innerHTML = list.map((p, i) => cardHTML(p, i)).join("");

  $$(".gcard", gallery).forEach((a) => attachTilt(a, a.querySelector(".gcard__inner"), { max: 5, lift: -8 }));
  if (videoIO) $$("video", gallery).forEach((v) => videoIO.observe(v));

  const items = $$(".gitem", gallery);
  if (hasGsap && !reducedMotion) {
    gsap.set(items, { opacity: 0, y: 70, scale: 0.98 });
    ScrollTrigger.refresh();
    batchTriggers = ScrollTrigger.batch(items, {
      start: "top 94%",
      once: true,
      onEnter: (batch) =>
        gsap.to(batch, { opacity: 1, y: 0, scale: 1, duration: 1.3, ease: "expo.out", stagger: 0.08, overwrite: true, clearProps: "transform" }),
    });
    if (fromFilter) ScrollTrigger.refresh();
  }
}

// Click: open the project window (external projects open in a new tab)
gallery.addEventListener("click", (e) => {
  const card = e.target.closest(".gcard");
  if (!card) return;
  const p = list[Number(card.dataset.index)];
  if (!p || isExternal(p)) return;
  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return; // let people open it in a new tab
  e.preventDefault();
  openProject(p, card);
});

buildFilters();
renderGallery("all");

// ---------------------------------------------------------
// Project window (expands from the card)
// ---------------------------------------------------------
const modal = $("#projectModal");
const pmWindow = $("#pmWindow");
const pmScroll = $("#pmScroll");
const pmBackdrop = $(".project-modal__backdrop", modal);
let lastFocus = null;
let openCard = null;

const fixPath = (src) => (src && src.startsWith("./") ? `./projects/${src.slice(2)}` : src);

function mediaEl(item, eager = false) {
  if (item.type === "video" || /\.mp4$/i.test(item.src)) {
    const v = document.createElement("video");
    v.src = fixPath(item.src);
    v.muted = true;
    v.loop = true;
    v.playsInline = true;
    v.autoplay = !reducedMotion;
    v.preload = "metadata";
    return v;
  }
  const img = document.createElement("img");
  img.src = fixPath(item.src);
  img.alt = item.alt || "";
  img.loading = eager ? "eager" : "lazy";
  img.decoding = "async";
  return img;
}

// A strip of images scrolling sideways forever. The set is rendered twice and the
// track slides by exactly half its width, so the loop has no visible jump.
function marqueeEl(item) {
  const wrap = document.createElement("div");
  wrap.className = "pm-marquee";
  wrap.dataset.size = "l";
  const track = document.createElement("div");
  track.className = "pm-marquee__track";
  const images = item.images || [];
  [0, 1].forEach((copy) => {
    images.forEach((src) => {
      const img = mediaEl({ src, alt: "" });
      if (copy) img.setAttribute("aria-hidden", "true");
      track.appendChild(img);
    });
  });
  track.style.setProperty("--marquee-duration", `${Math.max(images.length, 1) * 10}s`);
  wrap.appendChild(track);
  return wrap;
}

// Fullscreen view of a single image/video, opened from the expand icon on it.
// A native <dialog> handles the focus: it moves in on open and back to the icon on close.
const lightbox = $("#pmLightbox");
const lightboxStage = $("#pmLightboxStage");

function openLightbox(el) {
  const copy = mediaEl({ type: el.tagName === "VIDEO" ? "video" : "image", src: el.src, alt: el.alt }, true);
  if (copy.tagName === "VIDEO") copy.controls = reducedMotion; // no autoplay then, so offer a play button
  lightboxStage.replaceChildren(copy);
  // Tall images would end up smaller than in the case if fitted to the screen height:
  // those fill the width and scroll instead
  const fittedWidth = (window.innerHeight * el.naturalWidth) / el.naturalHeight;
  lightbox.classList.toggle("is-tall", fittedWidth < el.clientWidth);
  lightbox.showModal();
  lightbox.scrollTop = 0;
}

lightbox.addEventListener("close", () => lightboxStage.replaceChildren());
lightbox.addEventListener("click", (e) => {
  if (!e.target.closest("video[controls]")) lightbox.close();
});

function expandBtn(el) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "pm-icon-btn pm-expand";
  b.title = "Expand";
  b.setAttribute("aria-label", `View ${el.tagName === "VIDEO" ? "video" : "image"} fullscreen`);
  b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7" /></svg>';
  b.addEventListener("click", () => openLightbox(el));
  return b;
}

const sourceOf = (card) => card && card.querySelector(".gcard__inner");

function openProject(p, card) {
  if (hasGsap) gsap.killTweensOf([pmWindow, pmBackdrop]);
  // If a previous window is still closing, finish that first
  if (openCard && openCard !== card) sourceOf(openCard)?.classList.remove("is-source");

  const key = detailKey(p);
  const d = details[key] || {};
  lastFocus = card;
  openCard = card;

  $("#pmFile").textContent = `${(p.id || "project").toUpperCase()}.CASE`;
  $("#pmCategory").textContent = categoryLabels[p.category] || "";
  $("#pmYear").textContent = p.year;
  $("#pmTitle").textContent = (d.title || p.title).toLowerCase();
  $("#pmDesc").innerHTML = d.description || "";
  $("#pmTools").textContent = "";
  const site = $("#pmSite");
  if (d.website) {
    site.href = d.website;
    site.hidden = false;
  } else site.hidden = true;

  const media = $("#pmMedia");
  media.innerHTML = "";
  if (d.hero) media.appendChild(mediaEl({ src: d.hero, alt: p.alt }, true));
  else media.appendChild(mediaEl({ type: p.media, src: p.src.replace("./projects/", "./"), alt: p.alt }, true));

  // The whole project lives in this window (there is no separate case study page):
  // every image loads lazily as you scroll, and videos only play while on screen
  const gal = $("#pmGallery");
  if (videoIO) $$("video", gal).forEach((v) => videoIO.unobserve(v));
  gal.innerHTML = "";
  (d.gallery || []).forEach((g) => {
    if (g.type === "marquee") {
      gal.appendChild(marqueeEl(g));
      return;
    }
    const el = mediaEl(g);
    const shot = document.createElement("div");
    shot.className = "pm-shot";
    shot.dataset.size = g.size || "s";
    if (el.tagName === "VIDEO") {
      el.autoplay = false;
      el.preload = "none";
      if (videoIO) videoIO.observe(el);
      else if (!reducedMotion) el.autoplay = true;
    }
    shot.append(el, expandBtn(el));
    gal.appendChild(shot);
  });

  modal.hidden = false;
  pmScroll.scrollTop = 0;
  document.documentElement.style.overflow = "hidden";
  if (lenis) lenis.stop();

  const content = $$(".project-modal__content > *", modal);
  const src = sourceOf(card);
  if (hasGsap && !reducedMotion && src) {
    gsap.set(pmWindow, { clearProps: "transform" });
    const from = src.getBoundingClientRect();
    const to = pmWindow.getBoundingClientRect();
    src.classList.add("is-source");
    gsap.set(pmWindow, { transformOrigin: "0 0" });
    gsap.fromTo(
      pmWindow,
      { x: from.left - to.left, y: from.top - to.top, scaleX: from.width / to.width, scaleY: from.height / to.height },
      { x: 0, y: 0, scaleX: 1, scaleY: 1, duration: 0.95, ease: "expo.inOut", clearProps: "transform" }
    );
    gsap.fromTo(pmBackdrop, { opacity: 0 }, { opacity: 1, duration: 0.7 });
    gsap.fromTo(content, { y: 40, opacity: 0 }, { y: 0, opacity: 1, duration: 1, ease: "expo.out", stagger: 0.07, delay: 0.5, clearProps: "transform,opacity" });
    gsap.fromTo("#pmMedia > *", { scale: 1.15 }, { scale: 1, duration: 1.8, ease: "expo.out" });
  }
  $(".pm-close", modal).focus({ preventScroll: true });
}

function finishClose() {
  if (lightbox.open) lightbox.close();
  modal.hidden = true;
  document.documentElement.style.overflow = "";
  $$("video", modal).forEach((v) => v.pause());
  if (lenis) lenis.start();
  if (hasGsap) gsap.set([pmWindow, pmBackdrop], { clearProps: "transform,opacity" });
  sourceOf(openCard)?.classList.remove("is-source");
  const f = lastFocus;
  openCard = null;
  lastFocus = null;
  if (f && document.contains(f)) f.focus({ preventScroll: true });
}

function closeProject(instant = false) {
  if (modal.hidden) return;
  const src = sourceOf(openCard);
  if (hasGsap) gsap.killTweensOf([pmWindow, pmBackdrop]);
  if (!instant && hasGsap && !reducedMotion && src && document.contains(src)) {
    gsap.set(pmWindow, { clearProps: "transform" });
    const from = src.getBoundingClientRect();
    const to = pmWindow.getBoundingClientRect();
    gsap.set(pmWindow, { transformOrigin: "0 0" });
    gsap.to(pmWindow, {
      x: from.left - to.left,
      y: from.top - to.top,
      scaleX: from.width / to.width,
      scaleY: from.height / to.height,
      duration: 0.7,
      ease: "expo.inOut",
      onComplete: finishClose,
    });
    gsap.to(pmBackdrop, { opacity: 0, duration: 0.55 });
  } else finishClose();
}

modal.addEventListener("click", (e) => {
  if (e.target.closest("[data-close]")) closeProject();
});
document.addEventListener("keydown", (e) => {
  if (modal.hidden || lightbox.open) return; // Esc closes only the fullscreen view first
  if (e.key === "Escape") closeProject();
  // Keep focus inside the window
  if (e.key === "Tab") {
    const f = $$('a[href]:not([hidden]), button, video[controls], [tabindex="0"]', pmWindow).filter((x) => x.offsetParent !== null);
    if (!f.length) return;
    const first = f[0];
    const last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }
});

// Coming back with the browser's Back button (page restored from cache):
// never leave a window open or the scroll locked.
window.addEventListener("pageshow", (e) => {
  if (!e.persisted) return;
  // a restored page must never show the title frozen mid-entrance
  if (introTl) introTl.progress(1);
  closeProject(true);
  document.documentElement.style.overflow = "";
  if (lenis) lenis.start();
  closeMenu();
});

// ---------------------------------------------------------
// Arriving with a hash (e.g. from a case study's "Back to the gallery" link)
// ---------------------------------------------------------
window.addEventListener("load", () => {
  if (hasGsap) ScrollTrigger.refresh();
  // A shared project link (?project=id, or an old case study address that forwards here):
  // go to the gallery and open that project's window
  const projectId = new URLSearchParams(location.search).get("project");
  if (projectId) {
    const i = list.findIndex((p) => detailKey(p) === projectId);
    if (i >= 0) {
      setTimeout(() => {
        scrollToTarget($("#work"), true);
        setTimeout(() => openProject(list[i], gallery.querySelector(`.gcard[data-index="${i}"]`)), 120);
        // tidy the address so a reload doesn't reopen the window
        history.replaceState(null, "", location.pathname + "#work");
      }, 50);
      return;
    }
  }
  const id = location.hash.slice(1);
  if (!id || id === "top") return;
  const el = document.getElementById(id);
  if (!el) return;
  setTimeout(() => {
    if (id === "contact") scrollToTarget(contactLandingY(), true);
    else scrollToTarget(el, true);
  }, 50);
});

// ---------------------------------------------------------
// Logging off: the terminal lines type in one by one when the last screen comes into view
// ---------------------------------------------------------
const logoff = $("#logoff");
if (logoff) {
  if (reducedMotion || !("IntersectionObserver" in window)) logoff.classList.add("is-on");
  else {
    const logoffIO = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          logoff.classList.add("is-on");
          logoffIO.disconnect();
        }
      },
      { threshold: 0.35 }
    );
    logoffIO.observe(logoff);
  }
}
