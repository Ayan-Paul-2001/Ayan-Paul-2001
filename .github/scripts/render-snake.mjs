// Render the calendar and solver route from the pinned Platane/snk SVG.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [, , source, outDir] = process.argv;
const svg = readFileSync(source, "utf8");
const pitch = 16;
const speed = 130; // SVG units per second
const radius = 7;
const round = n => Number(n.toFixed(3));

const levels = new Map([...svg.matchAll(/\.c\.(c\w+)\{fill:var\(--c([1-4])\)/g)]
  .map(([, id, level]) => [id, Number(level)]));
const cells = [...svg.matchAll(/<rect class="c(?: (c\w+))?" x="(\d+)" y="(\d+)"/g)]
  .map(([, id, x, y]) => ({ x: Number(x) + 6, y: Number(y) + 6, level: id ? levels.get(id) : 0 }));
if (!cells.length || cells.some(c => c.level === undefined)) throw Error("Missing calendar data");

const width = Math.max(...cells.map(c => c.x)) + pitch / 2;
const active = cells.filter(c => c.level);
const head = svg.match(/@keyframes s0\{(.+?)\}\.s\.s0/)?.[1] ?? "";
// snk groups visits to the same point under a comma-separated list of times.
const turns = [...head.matchAll(/([\d.,%]+)\{transform:translate\((-?\d+)px,(-?\d+)px\)\}/g)]
  .flatMap(([, times, x, y]) => times.split(",").map(t => ({
    t: parseFloat(t), x: Number(x) + pitch / 2, y: Number(y) + pitch / 2,
  }))).sort((a, b) => a.t - b.t);

function smoothRoute(points) {
  // Start half a cell from the origin so the loop joins before the first contribution.
  const [first, second] = points;
  if (!second || first.x !== points.at(-1).x || first.y !== points.at(-1).y) {
    throw Error("Expected a closed snake route");
  }
  const toward = (a, b, amount) => ({
    x: a.x + amount * Math.sign(b.x - a.x),
    y: a.y + amount * Math.sign(b.y - a.y),
  });
  const start = toward(first, second, pitch / 2);
  let path = `M${start.x} ${start.y}`;
  let length = 0;
  let last = start;
  const hits = new Map();
  const distance = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);

  // Keep the exact distance along the rounded path to each cell's first visit.
  for (const [i, p] of points.slice(1).entries()) {
    const prev = points[i];
    const next = points[i + 2] ?? second;
    // Closing the loop can join two straight runs in the same direction.
    const straight = prev.x === next.x || prev.y === next.y;
    const entry = straight ? p : toward(p, prev, radius);
    const exit = straight ? p : toward(p, next, radius);
    const clockwise = (p.x - prev.x) * (next.y - p.y) > (p.y - prev.y) * (next.x - p.x);
    for (const c of active) {
      if (hits.has(c)) continue;
      const onLine = distance(prev, c) + distance(c, p) === distance(prev, p);
      if (onLine) {
        const atTurn = !straight && c.x === p.x && c.y === p.y;
        const offset = atTurn ? distance(last, entry) + Math.PI * radius / 4 : distance(last, c);
        hits.set(c, (length + offset) / speed);
      }
    }
    path += `L${entry.x} ${entry.y}`;
    if (!straight) path += `A${radius} ${radius} 0 0 ${+clockwise} ${exit.x} ${exit.y}`;
    length += distance(last, entry) + (straight ? 0 : Math.PI * radius / 2);
    last = exit;
  }
  if (hits.size !== active.length) throw Error("Incomplete contribution route");
  return { path: path + "Z", duration: (length + distance(last, start)) / speed, hits };
}

const themes = {
  dark: {
    panel: ["#0e192a", "#101625"], border: "#273954", text: "#e2edff", muted: "#a1b4cc",
    days: ["#1e2d43", "#176999", "#0b9eb1", "#21d5c1", "#86f9bd"], light: "#96fff1",
  },
  light: {
    panel: ["#f3f9ff", "#f8faff"], border: "#d3deed", text: "#132b49", muted: "#485f7c",
    days: ["#dfe9f5", "#85cdeb", "#37accb", "#008f97", "#006656"], light: "#26cbe6",
  },
};

// A calendar with no contributions has no solver route.
const route = active.length ? smoothRoute(turns) : null;
const duration = round(route?.duration ?? 1);
const phase = route ? [...route.hits.values()][Math.floor(active.length / 3)] : 0;
const left = Math.min(0, ...turns.map(p => p.x)) - 22;
const top = Math.min(-8, ...turns.map(p => p.y)) - 60;
const right = Math.max(width, ...turns.map(p => p.x)) + 22;
const bottom = Math.max(112, ...turns.map(p => p.y)) + 22;

function snake() {
  if (!route) return "";
  // Each segment follows the same curve at a fixed distance behind the head.
  const motion = lag => `<animateMotion dur="${duration}s" begin="${round(lag / speed - phase - duration)}s" rotate="auto" repeatCount="indefinite"><mpath xlink:href="#route"/></animateMotion>`;
  const colors = ["#ffba58", "#ff9953", "#ff795e", "#ff637d", "#f6549c", "#d45adc",
    "#b166ff", "#916cff", "#737cff", "#658fff", "#60aeff"];
  const tail = colors.map((color, i) => {
    const size = round(6.3 - i * 0.36);
    return `<g fill="${color}">${motion(10 + i * 8)}
      <circle r="${round(size * 1.7)}" opacity=".12"/><circle r="${size}"/>
      <circle r="${round(size / 3)}" cy="-1.1" fill="white" opacity=".25"/>
    </g>`;
  }).reverse().join("\n");
  return `<g class="snake">
    ${tail}
    <g>${motion(0)}
      <circle r="20" fill="url(#glow)"/>
      <path d="M7 0h5l3 -2m-3 2 3 2" stroke="#ff637d" stroke-width="1.5" stroke-linecap="round" fill="none"/>
      <rect x="-8" y="-7.2" width="17" height="14.4" rx="6.4" fill="url(#head)" stroke="#ffb446"/>
      <circle cx="3" cy="-3.2" r="1.65" fill="#191d37"/><circle cx="3" cy="3.2" r="1.65" fill="#191d37"/>
      <path d="M-5 -3q1 -2 4 -2" fill="none" stroke="white" opacity=".7" stroke-width="1.4" stroke-linecap="round"/>
    </g>
  </g>`;
}

function render(theme) {
  const { panel, border, text, muted, days, light } = theme;
  const pct = seconds => round(Math.min(seconds / duration, .95) * 100) + "%";
  const grid = cells.map(c => {
    const square = `<rect x="${c.x - 6}" y="${c.y - 6}" width="12" height="12" rx="3"`;
    if (!c.level) return square + "/>";
    const delay = round(route.hits.get(c) - phase - duration - .12);
    return `<g style="animation-delay:${delay}s" fill="${days[c.level]}">${square} class="day"/><circle class="ripple" cx="${c.x}" cy="${c.y}" r="8"/></g>`;
  }).join("\n");
  const legend = days.map((color, i) => `<rect x="${-124 + 16 * i}" y="-6" width="12" height="12" rx="3" fill="${color}"/>`).join("");
  const summary = `${active.length} active ${active.length === 1 ? "day" : "days"}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="${left} ${top} ${right-left} ${bottom-top}" width="${right-left}" height="${bottom-top}" role="img" aria-labelledby="title desc">
  <title id="title">GitHub contributions · ${summary} in the last year</title>
  <desc id="desc">Contribution levels from blue to green. Calendar and snake route by Platane/snk.</desc>
  <defs>
    <linearGradient id="panel" x2="1" y2="1"><stop stop-color="${panel[0]}"/><stop offset="1" stop-color="${panel[1]}"/></linearGradient>
    <linearGradient id="head" x2="0" y2="1"><stop stop-color="#fff7a8"/><stop offset="1" stop-color="#ffb63d"/></linearGradient>
    <radialGradient id="glow"><stop stop-color="#ffbe4c" stop-opacity=".6"/><stop offset="1" stop-color="#ffae42" stop-opacity="0"/></radialGradient>
    <path id="route" d="${route?.path ?? "M0 0"}"/>
  </defs>
  <style>
    text { font-family: 'Segoe UI',Arial,sans-serif; font-size:14px }
    @media (max-width:600px) {
      .summary { font-size:25px; transform:translate(6px,4px) }
      .legend { transform:scale(1.75) }
    }
    .day,.ripple { transform-box:fill-box; transform-origin:center; animation:${duration}s linear infinite; animation-delay:inherit }
    .day { animation-name:collect }
    .ripple { opacity:0; fill:none; stroke:${light}; stroke-width:1.4; animation-name:wave }
    @keyframes collect {
      0%,${pct(2.2)} { transform:scale(1); opacity:1 }
      ${pct(.08)} { transform:scale(1.12); fill:${light}; opacity:1 }
      ${pct(.2)},${pct(1.45)} { transform:scale(.4); opacity:.06; fill:inherit }
    }
    @keyframes wave {
      0% { opacity:0; transform:scale(.55) }
      ${pct(.13)} { opacity:.85 }
      ${pct(.49)},100% { opacity:0; transform:scale(1.65) }
    }
    @media (prefers-reduced-motion:reduce) {
      .snake,.ripple { display:none }
      .day { animation:none }
    }
  </style>
  <rect x="${left+1}" y="${top+1}" width="${right-left-2}" height="${bottom-top-2}" rx="16" fill="url(#panel)" stroke="${border}"/>
  <g transform="translate(0 ${top+27})" fill="${muted}">
    <path d="M1 0h4l3 -7 5 14 3 -7h5" fill="none" stroke="${days[3]}" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/>
    <text class="summary" x="31" y="5"><tspan font-weight="600" fill="${text}">${summary}</tspan> in the last year</text>
    <g transform="translate(${width} 0)">
      <g class="legend"><text x="-134" y="5" text-anchor="end">Less</text>${legend}<text y="5" text-anchor="end">More</text></g>
    </g>
  </g>
  <g fill="${days[0]}">
    ${grid}
  </g>
  ${snake()}
</svg>\n`;
}

mkdirSync(outDir, { recursive: true });
for (const [mode, theme] of Object.entries(themes)) {
  const filename = `github-contribution-grid-snake${mode === "dark" ? "-dark" : ""}.svg`;
  writeFileSync(join(outDir, filename), render(theme));
  console.log(`${filename}: ${cells.length} days, ${active.length} active, ${duration}s loop`);
}
