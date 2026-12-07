// Case study page: renders one project from window.PROJECT_DETAILS (scripts/project-details.js)
import { projects, categoryLabels } from "./projects-data.js";

const $ = (s) => document.querySelector(s);
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const details = window.PROJECT_DETAILS || {};
const id = new URLSearchParams(location.search).get("id");
const d = details[id];

$("#footerYear").textContent = new Date().getFullYear();

// Match this case study with its entry in the gallery list (for category, year and "next")
const keyOf = (p) => {
  try {
    return new URL(p.href, location.href).searchParams.get("id");
  } catch (_) {
    return null;
  }
};
const index = projects.findIndex((p) => keyOf(p) === id);
const entry = projects[index];

if (!d) {
  $("#caseTitle").textContent = "Project not found";
  $(".case-hero__frame").remove();
  $(".case-body").remove();
} else {
  render();
}

function render() {
  document.title = `${d.title} — Marco Alpoim`;
  $("#casePath").textContent = `MARCO_OS / CASE_STUDY / ${(id || "").toUpperCase()}`;
  $("#caseFile").textContent = `${(id || "project").toUpperCase()}.PNG`;
  $("#caseCategory").textContent = entry ? categoryLabels[entry.category] || "" : "";
  $("#caseYear").textContent = entry ? entry.year : "";

  // Title: the original scrambled-letters reveal, one line per title word
  const lines = [];
  for (let i = 1; i <= 9; i++) {
    const target = d[`titleTarget${i}`];
    if (target) lines.push({ target, random: d[`titleRandom${i}`] || target });
  }
  if (!lines.length) lines.push({ target: d.title, random: d.title });
  const title = $("#caseTitle");
  title.setAttribute("aria-label", lines.map((l) => l.target).join(" "));
  title.innerHTML = "";
  lines.forEach((line, li) => {
    const row = document.createElement("span");
    row.className = "line";
    row.setAttribute("aria-hidden", "true");
    [...line.target].forEach((ch, ci) => {
      const s = document.createElement("span");
      s.className = "scramble-char";
      s.textContent = reducedMotion ? ch : line.random[ci] || ch;
      if (ch === " ") s.innerHTML = "&nbsp;";
      row.appendChild(s);
      if (!reducedMotion) {
        const delay = 200 + li * 120 + ci * 45;
        setTimeout(() => s.classList.add("is-in"), delay);
        setTimeout(() => (s.textContent = ch === " " ? " " : ch), delay + 900);
      }
    });
    title.appendChild(row);
  });
  if (reducedMotion) title.querySelectorAll(".scramble-char").forEach((s) => s.classList.add("is-in"));

  // Links
  if (d.website) {
    const a = document.createElement("a");
    a.className = "cta";
    a.href = d.website;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    a.innerHTML = 'Visit website <span class="cta__arrow" aria-hidden="true">↗</span>';
    $("#caseLinks").appendChild(a);
  }

  // Hero
  const hero = $("#caseHero");
  hero.src = d.hero;
  hero.alt = d.title;

  // Description (the original text, unchanged)
  $("#caseDescription").innerHTML = d.description || "";

  // Gallery
  const gallery = $("#caseGallery");
  (d.gallery || []).forEach((item) => {
    if (item.type === "marquee") {
      const wrap = document.createElement("div");
      wrap.className = "marquee";
      const track = document.createElement("div");
      track.className = "marquee__track";
      // duplicated once so the loop is seamless
      [...item.images, ...item.images].forEach((src, i) => {
        const img = document.createElement("img");
        img.src = src;
        img.alt = "";
        img.loading = "lazy";
        if (i >= item.images.length) img.setAttribute("aria-hidden", "true");
        track.appendChild(img);
      });
      wrap.appendChild(track);
      gallery.appendChild(wrap);
      return;
    }
    const box = document.createElement("figure");
    box.className = "g-item is-hidden";
    box.style.margin = "0";
    box.dataset.size = item.size || "l";
    let el;
    if (item.type === "video") {
      el = document.createElement("video");
      el.src = item.src;
      el.muted = true;
      el.loop = true;
      el.playsInline = true;
      el.autoplay = !reducedMotion;
      el.preload = "metadata";
      if (reducedMotion) el.controls = true;
    } else {
      el = document.createElement("img");
      el.src = item.src;
      el.alt = item.alt || "";
      el.loading = "lazy";
      el.decoding = "async";
    }
    box.appendChild(el);
    gallery.appendChild(box);
  });

  // Reveal gallery items as they float into view
  const io = new IntersectionObserver(
    (entries) =>
      entries.forEach((e) => {
        if (e.isIntersecting) {
          e.target.classList.remove("is-hidden");
          io.unobserve(e.target);
        }
      }),
    { rootMargin: "0px 0px -8% 0px" }
  );
  gallery.querySelectorAll(".g-item").forEach((g) => io.observe(g));

  // Next project
  if (index >= 0) {
    let n = index;
    let next = null;
    for (let i = 1; i <= projects.length; i++) {
      const c = projects[(index + i) % projects.length];
      if (details[keyOf(c)]) {
        next = c;
        n = (index + i) % projects.length;
        break;
      }
    }
    if (next) {
      $("#caseNext").innerHTML = `
        <a href="${next.href.replace("./projects/", "./")}">
          <span class="mono">NEXT_PROJECT — ${String(n + 1).padStart(2, "0")}</span>
          <span class="display">${next.title.toLowerCase()} <span aria-hidden="true">→</span></span>
        </a>`;
    }
  }

  // Gentle parallax on the hero image
  if (!reducedMotion) {
    const frame = $(".case-hero__frame");
    const tick = () => {
      const r = frame.getBoundingClientRect();
      const t = Math.max(-1, Math.min(1, r.top / window.innerHeight));
      hero.style.transform = `scale(1.12) translate3d(0, ${t * -40}px, 0)`;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }
}
