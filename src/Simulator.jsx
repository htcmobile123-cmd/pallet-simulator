import { useState, useMemo, useCallback, useRef, useEffect } from "react";

/* ─── Design tokens ─────────────────────────────────────────── */
const T = {
bg: "#111317",
panel: "#181B21",
panel2: "#1E222A",
line: "#2A2F39",
grid: "#232833",
gridMajor: "#2E3542",
board: "#1B2027",
boardEdge: "#3A4252",
text: "#E8EAED",
dim: "#8B93A1",
faint: "#5A6270",
accent: "#4FD1A5",
accentDim: "#2E7D63",
amber: "#F0B35B",
red: "#E5636B",
blue: "#5BA8F0",
};
const mono = "'SF Mono','JetBrains Mono',ui-monospace,Menlo,Consolas,monospace";
const sans = "'Inter',system-ui,sans-serif";

/* ─── Engineering constants ─────────────────────────────────── */
const LEG_KG = 500; // assumed capacity per leg (simplified)
const LEG_SIZE = 120; // leg diameter (mm)
const LEG_H = 100; // leg height (mm)
const SNAP = 25;
const MARGIN = LEG_SIZE / 2 + 20;
// board size range (W and D) and the only available thickness
const MIN_W = 1100, MAX_W = 1200, MIN_D = 1100, MAX_D = 1200;
const BOARD_T = 12;
/* leg shape (mm) — black conical plastic leg with a flared base ring.
   LEG_SIZE is the base-ring (footprint) diameter. */
const LEG_TOP_D = 78; // cone diameter right under the board
const LEG_CONE_D = 100; // cone diameter just above the base ring
const LEG_RING_H = 9; // height of the flared base ring
const LEG_SOCKET_D = 70; // socket hole in the board (seen from the top)

/* leg layout presets: 4 / 5 / 6 / 7 / 8 / 9 legs */
const PRESETS = {
4: (w, d) => [
[200, 200], [w - 200, 200], [200, d - 200], [w - 200, d - 200]],
5: (w, d) => [
[200, 200], [w - 200, 200], [w / 2, d / 2], [200, d - 200], [w - 200, d - 200]],
6: (w, d) => [
[200, 200], [w / 2, 200], [w - 200, 200],
[200, d - 200], [w / 2, d - 200], [w - 200, d - 200]],
7: (w, d) => [
[200, 200], [w / 2, 200], [w - 200, 200],
[w / 2, d / 2],
[200, d - 200], [w / 2, d - 200], [w - 200, d - 200]],
8: (w, d) => [
[200, 200], [w / 2, 200], [w - 200, 200],
[200, d / 2], [w - 200, d / 2],
[200, d - 200], [w / 2, d - 200], [w - 200, d - 200]],
9: (w, d) => [
[200, 200], [w / 2, 200], [w - 200, 200],
[200, d / 2], [w / 2, d / 2], [w - 200, d / 2],
[200, d - 200], [w / 2, d - 200], [w - 200, d - 200]],
};

/* build a one-page PDF that embeds a JPEG (no external libs) */
function jpegToPdfBlob(jpegBytes, pxW, pxH) {
const wPt = 842; // A4-landscape width; height follows the sheet aspect
const hPt = Math.round((wPt * pxH) / pxW);
const enc = new TextEncoder();
const chunks = [];
let offset = 0;
const offsets = [];
const push = (dat) => { const b = typeof dat === "string" ? enc.encode(dat) : dat; chunks.push(b); offset += b.length; };
push("%PDF-1.4\n");
offsets.push(offset); push("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");
offsets.push(offset); push("2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n");
offsets.push(offset); push(`3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${wPt} ${hPt}] /Contents 4 0 R /Resources << /XObject << /Im0 5 0 R >> >> >>\nendobj\n`);
const content = `q\n${wPt} 0 0 ${hPt} 0 0 cm\n/Im0 Do\nQ\n`;
offsets.push(offset); push(`4 0 obj\n<< /Length ${content.length} >>\nstream\n${content}endstream\nendobj\n`);
offsets.push(offset); push(`5 0 obj\n<< /Type /XObject /Subtype /Image /Width ${pxW} /Height ${pxH} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>\nstream\n`);
push(jpegBytes);
push("\nendstream\nendobj\n");
const xrefStart = offset;
let xref = "xref\n0 6\n0000000000 65535 f \n";
offsets.forEach((o) => { xref += String(o).padStart(10, "0") + " 00000 n \n"; });
push(xref);
push(`trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF`);
const total = new Uint8Array(offset);
let p = 0;
chunks.forEach((c) => { total.set(c, p); p += c.length; });
return new Blob([total], { type: "application/pdf" });
}

/* quotation number: Q<yyyymmdd>-<daily sequence>, counted per device */
function nextQuotationNo() {
const today = new Date().toISOString().slice(0, 10).replace(/-/g, "");
let seq = 1;
try {
const saved = JSON.parse(localStorage.getItem("fix3rd_qseq") || "{}");
seq = saved.date === today ? saved.seq + 1 : 1;
localStorage.setItem("fix3rd_qseq", JSON.stringify({ date: today, seq }));
} catch { /* storage unavailable: fall back to 1 */ }
return `Q${today}-${String(seq).padStart(3, "0")}`;
}

/* particle-board look: light beige base with fine wood-chip speckles */
const PB = { base: "#D3C3A4", edge: "#B39568", line: "#8A6F4A" };
const PB_DOTS = (() => {
let r = 7;
const rnd = () => ((r = (r * 16807) % 2147483647) / 2147483647);
const cols = ["#B8A07C", "#C4AE8A", "#E8DCC6", "#9C8160", "#F1E9DA"];
return Array.from({ length: 70 }, () => ({
x: rnd(), y: rnd(), r: 0.012 + rnd() * 0.028, c: cols[Math.floor(rnd() * cols.length)],
}));
})();
const EDGE_DOTS = (() => {
let r = 11;
const rnd = () => ((r = (r * 16807) % 2147483647) / 2147483647);
const cols = ["#C8975C", "#E2C08E", "#A97A45", "#EBD6B0", "#8E6236", "#F0E2C4"];
return Array.from({ length: 55 }, () => ({
x: rnd(), y: rnd(), r: 0.03 + rnd() * 0.06, c: cols[Math.floor(rnd() * cols.length)],
}));
})();
function EdgePattern({ id, size }) {
return (
<pattern id={id} width={size} height={size} patternUnits="userSpaceOnUse">
<rect width={size} height={size} fill="#D9BC8E" />
{EDGE_DOTS.map((p, i) => (
<ellipse key={i} cx={p.x * size} cy={p.y * size} rx={p.r * size} ry={p.r * size * 0.45}
fill={p.c} transform={`rotate(${(i * 23) % 40 - 20} ${p.x * size} ${p.y * size})`} />
))}
</pattern>
);
}
function ParticlePattern({ id, size }) {
return (
<pattern id={id} width={size} height={size} patternUnits="userSpaceOnUse">
<rect width={size} height={size} fill={PB.base} />
{PB_DOTS.map((p, i) => (
<ellipse key={i} cx={p.x * size} cy={p.y * size} rx={p.r * size} ry={p.r * size * 0.6}
fill={p.c} opacity="0.85" transform={`rotate(${(i * 47) % 180} ${p.x * size} ${p.y * size})`} />
))}
</pattern>
);
}

let uid = 0;
const mkLeg = ([x, y]) => ({ id: ++uid, x, y });
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const num = (v) => Number(v) || 0;
/* circular legs: hit / overlap tests by center distance */
const onLeg = (l, x, y) => Math.hypot(l.x - x, l.y - y) <= LEG_SIZE / 2;
const overlaps = (l, x, y) => Math.hypot(l.x - x, l.y - y) < LEG_SIZE;

/* ─── Small components ──────────────────────────────────────── */
function Gauge({ label, value, max, unit, color, note }) {
const pct = clamp(max ? value / max : 0, 0, 1);
return (
<div className="rounded-xl p-4" style={{ background: T.panel2, border: `1px solid ${T.line}` }}>
<div className="flex items-baseline justify-between">
<span className="text-xs tracking-widest uppercase" style={{ color: T.dim }}>{label}</span>
<span className="text-xs" style={{ color: T.faint, fontFamily: mono }}>{note}</span>
</div>
<div className="mt-2 flex items-baseline gap-1">
<span className="text-3xl font-semibold tabular-nums" style={{ color, fontFamily: mono }}>
{value.toLocaleString()}
</span>
<span className="text-sm" style={{ color: T.dim }}>{unit}</span>
</div>
<div className="mt-3 h-1.5 w-full rounded-full overflow-hidden" style={{ background: T.line }}>
<div className="h-full rounded-full" style={{
width: `${pct * 100}%`,
background: `linear-gradient(90deg, ${color}88, ${color})`,
transition: "width .45s cubic-bezier(.22,1,.36,1)",
}} />
</div>
</div>
);
}

function Btn({ children, onClick, active, danger, primary }) {
return (
<button onClick={onClick}
className="px-3 py-1.5 rounded-lg text-xs font-medium transition-colors"
style={{
fontFamily: sans,
background: primary ? T.accent : active ? T.accentDim : T.panel2,
color: primary ? "#0C1712" : danger ? T.red : active ? "#DFFFF3" : T.text,
border: `1px solid ${primary || active ? T.accent : T.line}`,
}}>
{children}
</button>
);
}

function NumField({ label, value, onChange, unit, w = "5.5rem" }) {
return (
<label className="flex items-center gap-2 text-xs" style={{ color: T.dim }}>
<span className="whitespace-nowrap flex-1">{label}</span>
<input
type="number" inputMode="decimal" value={value} step="any"
onChange={(e) => onChange(e.target.value)}
className="rounded-lg px-2 py-1.5 text-right tabular-nums outline-none"
style={{
width: w, background: T.bg, color: T.text,
border: `1px solid ${T.line}`, fontFamily: mono,
}} />
<span className="w-8">{unit}</span>
</label>
);
}

function TextField({ label, value, onChange, placeholder }) {
return (
<label className="flex flex-col gap-1 text-xs" style={{ color: T.dim }}>
<span>{label}</span>
<input
type="text" value={value} placeholder={placeholder}
onChange={(e) => onChange(e.target.value)}
className="rounded-lg px-2.5 py-2 outline-none w-full"
style={{ background: T.bg, color: T.text, border: `1px solid ${T.line}`, fontFamily: sans }} />
</label>
);
}

/* ═══════════════ 3D VIEW (simple axonometric) ═══════════════ */
function Pallet3D({ w, d, t, legs, maxW, maxH }) {
const H = LEG_H + t;
// perspective camera: front-right, slightly above (like a product photo)
const yaw = 30 * Math.PI / 180, pitch = 13 * Math.PI / 180;
const R = 2.6 * Math.max(w, d);
const tgt = [w / 2, d / 2, H / 2];
const cam = [tgt[0] + R * Math.cos(pitch) * Math.sin(yaw), tgt[1] + R * Math.cos(pitch) * Math.cos(yaw), tgt[2] + R * Math.sin(pitch)];
const norm = (v) => { const l = Math.hypot(...v); return v.map((c) => c / l); };
const f = norm([tgt[0] - cam[0], tgt[1] - cam[1], tgt[2] - cam[2]]);
const r = norm([-f[1], f[0], 0]);
const u = [f[1] * r[2] - f[2] * r[1], f[2] * r[0] - f[0] * r[2], f[0] * r[1] - f[1] * r[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const raw = (x, y, z) => {
const v = [x - cam[0], y - cam[1], z - cam[2]];
const zc = dot(v, f);
return [dot(v, r) / zc, -dot(v, u) / zc, zc];
};
// fit everything into the available box
const probe = [];
[0, w].forEach((x) => [0, d].forEach((y) => [0, H].forEach((z) => probe.push(raw(x, y, z)))));
const minX = Math.min(...probe.map((p) => p[0])), maxX = Math.max(...probe.map((p) => p[0]));
const minY = Math.min(...probe.map((p) => p[1])), maxY = Math.max(...probe.map((p) => p[1]));
const sc = Math.min(maxW / (maxX - minX), maxH / (maxY - minY)) * 0.96;
const offX = (maxW - (maxX - minX) * sc) / 2;
const P = (x, y, z) => { const q = raw(x, y, z); return [offX + (q[0] - minX) * sc, 4 + (q[1] - minY) * sc]; };
const poly = (arr) => arr.map((q) => q.map((c) => c.toFixed(1)).join(",")).join(" ");
const circle = (cx, cy, z, rad, n = 36) =>
Array.from({ length: n }, (_, i) => { const a = (i / n) * Math.PI * 2; return P(cx + rad * Math.cos(a), cy + rad * Math.sin(a), z); });
const hull = (pts) => {
const s = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
const lo = [], up = [];
for (const p of s) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
for (const p of s.reverse()) { while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
return lo.slice(0, -1).concat(up.slice(0, -1));
};
const depth = (x, y, z) => raw(x, y, z)[2];
const sorted = [...legs].sort((a, b) => depth(b.x, b.y, 0) - depth(a.x, a.y, 0)); // far → near

// which board side faces can the camera see
const faces = [
{ key: "front", n: [0, 1, 0], c: [[0, d, H], [w, d, H], [w, d, LEG_H], [0, d, LEG_H]], shade: 0.10 },
{ key: "right", n: [1, 0, 0], c: [[w, 0, H], [w, d, H], [w, d, LEG_H], [w, 0, LEG_H]], shade: 0.24 },
{ key: "left", n: [-1, 0, 0], c: [[0, 0, H], [0, d, H], [0, d, LEG_H], [0, 0, LEG_H]], shade: 0.24 },
{ key: "back", n: [0, -1, 0], c: [[0, 0, H], [w, 0, H], [w, 0, LEG_H], [0, 0, LEG_H]], shade: 0.10 },
].filter((fc) => dot(fc.n, [cam[0] - fc.c[0][0], cam[1] - fc.c[0][1], cam[2] - fc.c[0][2]]) > 0);

return (
<g>
{sorted.map((l) => (
<polygon key={"s" + l.id} points={poly(circle(l.x + 10, l.y + 10, 0, LEG_SIZE * 0.62))} fill="#1B2430" opacity="0.16" />
))}
{/* legs: flared base ring + conical body, exactly under each socket */}
{sorted.map((l) => (
<g key={l.id}>
<polygon points={poly(hull([...circle(l.x, l.y, 0, LEG_SIZE / 2), ...circle(l.x, l.y, LEG_RING_H, LEG_CONE_D / 2 + 3)]))}
fill="url(#legRing)" stroke="#0B0C0E" strokeWidth="1" strokeLinejoin="round" />
<polygon points={poly(hull([...circle(l.x, l.y, LEG_RING_H, LEG_CONE_D / 2), ...circle(l.x, l.y, LEG_H, LEG_TOP_D / 2)]))}
fill="url(#legBody)" stroke="#0B0C0E" strokeWidth="1" strokeLinejoin="round" />
</g>
))}
{/* board edges (show the chip core) and top */}
{faces.map((fc) => (
<g key={fc.key}>
<polygon points={poly(fc.c.map((q) => P(...q)))} fill="url(#pbEdge)" stroke={PB.line} strokeWidth="0.8" />
<polygon points={poly(fc.c.map((q) => P(...q)))} fill="#4A3418" opacity={fc.shade} />
</g>
))}
<polygon points={poly([P(0, 0, H), P(w, 0, H), P(w, d, H), P(0, d, H)])}
fill="url(#pbSheet)" stroke={PB.line} strokeWidth="1.2" strokeLinejoin="round" />
{/* sockets in the board top */}
{sorted.map((l) => (
<g key={"k" + l.id}>
<polygon points={poly(circle(l.x, l.y, H, LEG_SOCKET_D / 2 + 6))} fill="#2A2D33" />
<polygon points={poly(circle(l.x, l.y, H, LEG_SOCKET_D / 2))} fill="#0B0C0E" stroke="#6B717C" strokeWidth="0.8" />
<polygon points={poly(circle(l.x, l.y + 6, H, LEG_SOCKET_D / 2 - 10))} fill="#1E2024" />
</g>
))}
</g>
);
}

/* ═══════════════════ QUOTATION SHEET (English only) ═════════ */
function QuotationSheet({ qNo, w, d, t, legs, unitPrice, moq, shipping, customer, preparedBy }) {
const svgRef = useRef(null);
const n = legs.length;
const H = LEG_H + t;
const VAT_RATE = 0.07;
const subtotal = unitPrice * moq;
const vat = Math.round(subtotal * VAT_RATE * 100) / 100;
const totalAmount = subtotal + vat;
const thb = (v) => v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const issue = new Date();
const valid = new Date(issue);
valid.setMonth(valid.getMonth() + 1);
const fmtDate = (dt) => dt.toISOString().slice(0, 10);

const scale = 820 / Math.max(w, 820);
const sScale = Math.max(scale, 0.5);
const bvW = w * scale, bvD = d * scale;
const svW = d * scale;
const elevH = t * sScale + LEG_H * sScale;

const PADX = 120, COLGAP = 170, GAP = 280;
const SROW = 76, PROW = 72; // spec / price table row heights
const rightCol = Math.max(880, svW + 130);
const tableW = rightCol; // spec table: 2 columns × 3 rows
const sheetW = Math.max(PADX * 2 + bvW + COLGAP + rightCol, 1620);
const headerH = 430;
const bvY = headerH;
const rowY = bvY + bvD + GAP;
const priceY = rowY + elevH + 190;
const footerY = priceY + 6 * PROW + 150; // below the price table + notes
const sheetH = footerY + 390;

const ink = "#1B2430", faintInk = "#8A94A6", paper = "#FAFBFC";
const dimStroke = { stroke: faintInk, strokeWidth: 1.5 };
const F = { fontFamily: mono, fill: ink };

const legXs = [...new Set(legs.map((l) => l.x))].sort((a, b) => a - b);
const legYs = [...new Set(legs.map((l) => l.y))].sort((a, b) => a - b);

const renderToCanvas = (cb) => {
const svg = svgRef.current;
const xml = new XMLSerializer().serializeToString(svg);
const url = URL.createObjectURL(new Blob([xml], { type: "image/svg+xml" }));
const img = new Image();
img.onload = () => {
const c = document.createElement("canvas");
c.width = sheetW * 2; c.height = sheetH * 2;
const ctx = c.getContext("2d");
ctx.fillStyle = paper;
ctx.fillRect(0, 0, c.width, c.height);
ctx.drawImage(img, 0, 0, c.width, c.height);
URL.revokeObjectURL(url);
cb(c);
};
img.src = url;
};

const saveBlob = (blob, name) => {
const a = document.createElement("a");
a.href = URL.createObjectURL(blob);
a.download = name;
a.click();
setTimeout(() => URL.revokeObjectURL(a.href), 2000);
};

const downloadPNG = () => renderToCanvas((c) =>
c.toBlob((png) => saveBlob(png, `FiX3RD_Quotation_${qNo}.png`))
);

const downloadPDF = () => renderToCanvas((c) =>
c.toBlob(async (jpg) => {
const bytes = new Uint8Array(await jpg.arrayBuffer());
saveBlob(jpegToPdfBlob(bytes, c.width, c.height), `FiX3RD_Quotation_${qNo}.pdf`);
}, "image/jpeg", 0.93)
);

const HDim = ({ x1, x2, y, text }) => (
<g>
<line x1={x1} y1={y} x2={x2} y2={y} {...dimStroke} />
<line x1={x1} y1={y - 7} x2={x1} y2={y + 7} {...dimStroke} />
<line x1={x2} y1={y - 7} x2={x2} y2={y + 7} {...dimStroke} />
<text x={(x1 + x2) / 2} y={y - 10} textAnchor="middle" fontSize="27" {...F}>{text}</text>
</g>
);
const VDim = ({ y1, y2, x, text }) => (
<g>
<line x1={x} y1={y1} x2={x} y2={y2} {...dimStroke} />
<line x1={x - 7} y1={y1} x2={x + 7} y2={y1} {...dimStroke} />
<line x1={x - 7} y1={y2} x2={x + 7} y2={y2} {...dimStroke} />
<text x={x - 12} y={(y1 + y2) / 2} textAnchor="middle" fontSize="27" {...F}
transform={`rotate(-90 ${x - 12} ${(y1 + y2) / 2})`}>{text}</text>
</g>
);

/* realistic side view of one leg: conical body + flared base ring,
   with the socket shown as hidden (dashed) lines inside the board */
const LegSide = ({ cx }) => {
const top = t * sScale, bot = elevH;
const sx = scale; // horizontal mm → px
const rTop = (LEG_TOP_D / 2) * sx, rCone = (LEG_CONE_D / 2) * sx, rBase = (LEG_SIZE / 2) * sx;
const ringH = LEG_RING_H * sScale;
const ringTop = bot - ringH;
const rSock = (LEG_SOCKET_D / 2) * sx;
const body = `M ${cx - rTop} ${top} L ${cx + rTop} ${top} L ${cx + rCone} ${ringTop} L ${cx - rCone} ${ringTop} Z`;
const ring = `M ${cx - rCone} ${ringTop}
C ${cx - rCone - (rBase - rCone) * 0.5} ${ringTop + ringH * 0.15}, ${cx - rBase} ${ringTop + ringH * 0.45}, ${cx - rBase} ${bot - ringH * 0.25}
L ${cx - rBase} ${bot} L ${cx + rBase} ${bot} L ${cx + rBase} ${bot - ringH * 0.25}
C ${cx + rBase} ${ringTop + ringH * 0.45}, ${cx + rCone + (rBase - rCone) * 0.5} ${ringTop + ringH * 0.15}, ${cx + rCone} ${ringTop} Z`;
return (
<g>
<path d={body} fill="url(#legBody)" stroke="#0B0C0E" strokeWidth="2" strokeLinejoin="round" />
{/* soft highlight on the cone */}
<path d={`M ${cx - rTop * 0.45} ${top + 3} L ${cx - rCone * 0.5} ${ringTop - 2}`}
stroke="#FFFFFF" strokeOpacity="0.22" strokeWidth={Math.max(3, rTop * 0.18)} strokeLinecap="round" />
<path d={ring} fill="url(#legRing)" stroke="#0B0C0E" strokeWidth="2" strokeLinejoin="round" />
{/* socket hole through the board (hidden lines) */}
<rect x={cx - rSock} y={1.5} width={rSock * 2} height={top - 3}
fill="#2A2D33" fillOpacity="0.18" stroke={ink} strokeWidth="1.3" strokeDasharray="5 4" />
</g>
);
};

const Elevation = ({ width, positions, title, showHeightDims }) => (
<g>
<rect x="0" y="0" width={width} height={t * sScale} fill="url(#pbSheet)" stroke={PB.line} strokeWidth="2.5" />
<line x1={-25} y1={elevH} x2={width + 25} y2={elevH}
stroke={faintInk} strokeWidth="1.5" strokeDasharray="12 8" />
{positions.map((p, i) => <LegSide key={i} cx={p * scale} />)}
{showHeightDims && (
<g>
<VDim y1={0} y2={t * sScale} x={width + 45} text={`t=${t}`} />
<VDim y1={t * sScale} y2={elevH} x={width + 95} text={`${LEG_H}`} />
</g>
)}
<VDim y1={0} y2={elevH} x={-55} text={`H=${H}`} />
<text x={width / 2} y={elevH + 60} textAnchor="middle" fontSize="27" fontWeight="700" {...F}>
{title}
</text>
</g>
);

const priceRows = [
["DESCRIPTION", `3RD Pallet ${w.toLocaleString()} × ${d.toLocaleString()} × H${H} mm / ${n} legs`],
["MOQ", `${moq.toLocaleString()} pcs`],
["UNIT PRICE", `${unitPrice.toLocaleString()} THB / pc ${shipping ? "(incl. shipping)" : "(excl. shipping)"}`],
["SUBTOTAL (excl. VAT)", `${thb(subtotal)} THB`],
["VAT 7%", `${thb(vat)} THB`],
["TOTAL (incl. VAT 7%)", `${thb(totalAmount)} THB`],
];

return (
<div>
<svg ref={svgRef} viewBox={`0 0 ${sheetW} ${sheetH}`} className="w-full rounded-xl"
style={{ background: paper, display: "block" }}>
<defs>
<ParticlePattern id="pbSheet" size={26} />
<EdgePattern id="pbEdge" size={16} />
<linearGradient id="legBody" x1="0" y1="0" x2="1" y2="0">
<stop offset="0" stopColor="#2E3136" />
<stop offset="0.28" stopColor="#4A4E55" />
<stop offset="0.6" stopColor="#1C1E22" />
<stop offset="1" stopColor="#0E0F11" />
</linearGradient>
<linearGradient id="legRing" x1="0" y1="0" x2="1" y2="0">
<stop offset="0" stopColor="#25282C" />
<stop offset="0.25" stopColor="#3E4248" />
<stop offset="0.65" stopColor="#17191C" />
<stop offset="1" stopColor="#0B0C0E" />
</linearGradient>
<radialGradient id="legFoot" cx="0.42" cy="0.4" r="0.65">
<stop offset="0" stopColor="#3C4046" />
<stop offset="1" stopColor="#141518" />
</radialGradient>
</defs>

<rect x="14" y="14" width={sheetW - 28} height={sheetH - 28}
fill="none" stroke={ink} strokeWidth="2.5" />

{/* ── Header ── */}
<text x={PADX} y={92} fontSize="60" fontWeight="700" letterSpacing="6" {...F}>QUOTATION</text>
<text x={PADX} y={134} fontSize="24" fill={faintInk} fontFamily={mono}>
3RD Pallet — Custom Layout · unit: mm
</text>

<g fontFamily={mono} fontSize="24" fill={ink}>
<text x={sheetW - PADX} y={62} textAnchor="end">Quotation No: {qNo}</text>
<text x={sheetW - PADX} y={98} textAnchor="end">Date of Issue: {fmtDate(issue)}</text>
<text x={sheetW - PADX} y={134} textAnchor="end" fontWeight="700">Valid Until: {fmtDate(valid)}</text>
</g>

{/* ── Customer block ── */}
<g transform={`translate(${PADX},170)`}>
<line x1="0" y1="0" x2={sheetW - PADX * 2} y2="0" stroke={ink} strokeWidth="1.5" />
<text x="0" y="44" fontSize="21" fill={faintInk} fontFamily={mono}>TO:</text>
<text x="80" y="44" fontSize="32" fontWeight="700" {...F}>{customer.company || "—"}</text>
<text x="80" y="82" fontSize="23" fill={ink} fontFamily={mono}>{customer.address || ""}</text>
<text x="80" y="116" fontSize="23" fill={ink} fontFamily={mono}>
{customer.contact ? `Attn: ${customer.contact}` : ""}
</text>
<line x1="0" y1="140" x2={sheetW - PADX * 2} y2="140" stroke={ink} strokeWidth="1.5" />
</g>

{/* ── BOTTOM VIEW ── */}
<g transform={`translate(${PADX},${bvY})`}>
<text x="0" y="-80" fontSize="21" fontFamily={mono} fill={faintInk} letterSpacing="2">TECHNICAL DRAWING</text>
<rect x="0" y="0" width={bvW} height={bvD} fill="url(#pbSheet)" stroke={PB.line} strokeWidth="3" />
{legs.map((l) => (
<g key={l.id}>
{/* base ring (footprint) */}
<circle cx={l.x * scale} cy={l.y * scale} r={(LEG_SIZE * scale) / 2}
fill="url(#legFoot)" stroke="#0B0C0E" strokeWidth="2" />
{/* cone body inside the ring */}
<circle cx={l.x * scale} cy={l.y * scale} r={(LEG_CONE_D * scale) / 2}
fill="none" stroke="#5A5F68" strokeWidth="1.5" />
<circle cx={l.x * scale} cy={l.y * scale} r={(LEG_TOP_D * scale) / 2}
fill="none" stroke="#5A5F68" strokeWidth="1.2" strokeDasharray="4 3" />
<line x1={l.x * scale - 14} y1={l.y * scale} x2={l.x * scale + 14} y2={l.y * scale} stroke="#E8EAED" strokeWidth="1.5" />
<line x1={l.x * scale} y1={l.y * scale - 14} x2={l.x * scale} y2={l.y * scale + 14} stroke="#E8EAED" strokeWidth="1.5" />
</g>
))}
<HDim x1={0} x2={bvW} y={-30} text={`${w.toLocaleString()}`} />
<VDim y1={0} y2={bvD} x={-30} text={`${d.toLocaleString()}`} />

{/* leg position chain dims — X (edge → leg → … → edge) */}
{(() => {
const pts = [0, ...legXs, w];
return pts.slice(0, -1).map((p, i) => {
const a = p * scale, b = pts[i + 1] * scale;
const mm = pts[i + 1] - p;
if (mm <= 0) return null;
const fs = b - a < 75 ? 18 : 23;
return (
<g key={"cx" + i}>
<line x1={a} y1={bvD + 50} x2={b} y2={bvD + 50} {...dimStroke} />
<line x1={a} y1={bvD + 43} x2={a} y2={bvD + 57} {...dimStroke} />
<line x1={b} y1={bvD + 43} x2={b} y2={bvD + 57} {...dimStroke} />
<text x={(a + b) / 2} y={bvD + 42} textAnchor="middle" fontSize={fs} {...F}>{mm}</text>
</g>
);
});
})()}
{/* extension lines from leg centers down to the X chain */}
{legXs.map((x, i) => (
<line key={"ex" + i} x1={x * scale} y1={bvD} x2={x * scale} y2={bvD + 52}
stroke={faintInk} strokeWidth="1" strokeDasharray="4 4" />
))}

{/* leg position chain dims — Y */}
{(() => {
const pts = [0, ...legYs, d];
return pts.slice(0, -1).map((p, i) => {
const a = p * scale, b = pts[i + 1] * scale;
const mm = pts[i + 1] - p;
if (mm <= 0) return null;
const fs = b - a < 75 ? 18 : 23;
return (
<g key={"cy" + i}>
<line x1={bvW + 45} y1={a} x2={bvW + 45} y2={b} {...dimStroke} />
<line x1={bvW + 38} y1={a} x2={bvW + 52} y2={a} {...dimStroke} />
<line x1={bvW + 38} y1={b} x2={bvW + 52} y2={b} {...dimStroke} />
<text x={bvW + 35} y={(a + b) / 2} textAnchor="middle" fontSize={fs} {...F}
transform={`rotate(-90 ${bvW + 35} ${(a + b) / 2})`}>{mm}</text>
</g>
);
});
})()}
{legYs.map((y, i) => (
<line key={"ey" + i} x1={bvW} y1={y * scale} x2={bvW + 52} y2={y * scale}
stroke={faintInk} strokeWidth="1" strokeDasharray="4 4" />
))}

<text x={bvW / 2} y={bvD + 112} textAnchor="middle" fontSize="27" fontWeight="700" {...F}>
BOTTOM VIEW
</text>
<text x={bvW / 2} y={bvD + 146} textAnchor="middle" fontSize="19" fill={faintInk} fontFamily={mono}>
* Leg positions dimensioned to leg centers
</text>
</g>

{/* ── SPEC TABLE ── */}
<g transform={`translate(${PADX + bvW + COLGAP},${bvY})`}>
<text x="0" y="-18" fontSize="21" fontFamily={mono} fill={faintInk} letterSpacing="2">SPECIFICATIONS</text>
{[
["BOARD SIZE", `${w.toLocaleString()} × ${d.toLocaleString()} mm`],
["BOARD THICKNESS", `${t} mm`],
["LEG HEIGHT", `${LEG_H} mm`],
["TOTAL HEIGHT", `${H} mm`],
["LEGS (QTY)", `${n} pcs`],
].map(([k, v], i) => (
<g key={k} transform={`translate(${(i % 2) * (tableW / 2)},${Math.floor(i / 2) * SROW})`}>
<rect x="0" y="0" width={tableW / 2} height={SROW} fill={Math.floor(i / 2) % 2 ? "#F2F5F8" : "none"}
stroke={ink} strokeWidth="1.5" />
<text x="16" y="28" fontSize="18" fill={faintInk} fontFamily={mono} letterSpacing="1">{k}</text>
<text x="16" y="62" fontSize="30" fontWeight="600" {...F}>{v}</text>
</g>
))}
</g>

{/* ── 3D VIEW (reference image) ── */}
<g transform={`translate(${PADX + bvW + COLGAP},${bvY + 3 * SROW + 80})`}>
<text x="0" y="-18" fontSize="21" fontFamily={mono} fill={faintInk} letterSpacing="2">3D VIEW</text>
<Pallet3D w={w} d={d} t={t} legs={legs}
maxW={sheetW - PADX - (PADX + bvW + COLGAP)} maxH={bvD - 3 * SROW - 130} />
<text x="0" y={bvD - 3 * SROW - 80} fontSize="19" fill={faintInk} fontFamily={mono}>
* Illustration for reference only
</text>
</g>

{/* ── FRONT / SIDE VIEWS ── */}
<g transform={`translate(${PADX},${rowY})`}>
<Elevation width={bvW} positions={legXs} title="FRONT VIEW" showHeightDims={false} />
</g>
<g transform={`translate(${PADX + bvW + COLGAP},${rowY})`}>
<Elevation width={svW} positions={legYs} title="SIDE VIEW" showHeightDims={true} />
</g>

{/* ── PRICE TABLE ── */}
<g transform={`translate(${PADX},${priceY})`}>
<text x="0" y="-18" fontSize="21" fontFamily={mono} fill={faintInk} letterSpacing="2">PRICE</text>
{priceRows.map(([k, v], i, arr) => {
const last = i === arr.length - 1;
const rowW = sheetW - PADX * 2;
return (
<g key={k} transform={`translate(0,${i * PROW})`}>
<rect x="0" y="0" width={rowW} height={PROW}
fill={last ? "#E7F3EE" : i % 2 ? "#F2F5F8" : "none"} stroke={ink} strokeWidth="1.5" />
<text x="20" y="46" fontSize="21" fill={faintInk} fontFamily={mono} letterSpacing="1">{k}</text>
{i === 0 ? (
<text x="400" y="47" fontSize="28" fontWeight="500" {...F}>{v}</text>
) : (
<text x={rowW - 24} y="48" textAnchor="end"
fontSize={last ? 36 : 28} fontWeight={last ? "700" : "500"} {...F}>{v}</text>
)}
</g>
);
})}
<g fontFamily={mono} fontSize="21" fill={faintInk}>
<text x="0" y={priceRows.length * PROW + 40}>
* Unit price excludes VAT 7%. {shipping ? "Shipping cost is included in the unit price." : "Shipping cost is not included."}
</text>
<text x="0" y={priceRows.length * PROW + 74}>
* This quotation is valid for 1 month from the date of issue.
</text>
</g>
</g>

{/* ── Footer: company info + prepared by ── */}
<g transform={`translate(${PADX},${footerY})`}>
<line x1="0" y1="0" x2={sheetW - PADX * 2} y2="0" stroke={ink} strokeWidth="1.5" />

{/* left: full company block */}
<text x="0" y="46" fontSize="30" fontWeight="700" {...F}>FiX3RD Co., Ltd.</text>
<g fontFamily={mono} fontSize="20" fill={ink}>
<text x="0" y="86">Head Office: 333/14, Moo 2, Racha Thewa Subdistrict, Bang Phli District, Samut Prakan Province.</text>
<text x="0" y="118">Branch Office: No. 168/29, Soi Chonburi-Ban Bueng 1, Chonburi-Ban Bueng Road, Ban Bueng Subdistrict, Ban Bueng District, Chonburi Province.</text>
<text x="0" y="150">Tax ID: 0205568056071 · Tel: 081-444-5023 · Line ID: chiharu_ito</text>
<text x="0" y="182">Email: mk@carry.in.th / chiharuito@hotmail.com · URL: www.fix3rd.com</text>
</g>

{/* right: prepared by */}
<g transform={`translate(${sheetW - PADX * 2},200)`}>
<text x="0" y="38" textAnchor="end" fontSize="21" fontFamily={mono} fill={faintInk}>Prepared by</text>
<text x="0" y="78" textAnchor="end" fontSize="30" fontWeight="700" {...F}>{preparedBy || "—"}</text>
<line x1="-400" y1="98" x2="0" y2="98" stroke={faintInk} strokeWidth="1.5" />
<text x="0" y="126" textAnchor="end" fontSize="18" fontFamily={mono} fill={faintInk}>
Authorized signature
</text>
</g>

<text x="0" y="300" fontSize="17" fontFamily={mono} fill={faintInk}>
Drawing scale: reference only
</text>
</g>
</svg>

<div className="mt-4 flex gap-2">
<Btn primary onClick={downloadPDF}>Download PDF</Btn>
<Btn onClick={downloadPNG}>Download PNG</Btn>
</div>
</div>
);
}

/* ═══════════════════ MAIN APP ═══════════════════════════════ */
export default function PalletLegEditor() {
const [step, setStep] = useState("edit");
const [qNo, setQNo] = useState("");
const [w, setW] = useState(1100);
const [d, setD] = useState(1100);
const [wIn, setWIn] = useState("1100");
const [dIn, setDIn] = useState("1100");
const t = BOARD_T; // thickness is fixed
const [boardPrice, setBoardPrice] = useState("135");
const [legPrice, setLegPrice] = useState("21.5");
const [profit, setProfit] = useState("30");
const [moqIn, setMoqIn] = useState("100");
const [shipping, setShipping] = useState(false);
const [shipCost, setShipCost] = useState("0");
const [company, setCompany] = useState("");
const [address, setAddress] = useState("");
const [contact, setContact] = useState("");
const [preparedBy, setPreparedBy] = useState("Chiharu Ito Jr.");
const [legs, setLegs] = useState(PRESETS[5](1100, 1100).map(mkLeg));
const [cursor, setCursor] = useState(null);
const [flash, setFlash] = useState(null);
const svgRef = useRef(null);

/* ── saved layouts (stored in this browser) ── */
const SAVE_KEY = "fix3rd_saved_layouts";
const readSaved = () => { try { return JSON.parse(localStorage.getItem(SAVE_KEY) || "[]"); } catch { return []; } };
const [saved, setSaved] = useState(readSaved);
const [saveName, setSaveName] = useState("");
const [savedMsg, setSavedMsg] = useState("");
const writeSaved = (list) => {
setSaved(list);
try { localStorage.setItem(SAVE_KEY, JSON.stringify(list)); } catch { /* storage full or blocked */ }
};
const saveLayout = () => {
const name = saveName.trim() || company.trim() || `Layout ${new Date().toLocaleString()}`;
const entry = {
id: Date.now(), name, savedAt: new Date().toISOString(),
w, d, legs: legs.map(({ x, y }) => ({ x, y })),
boardPrice, legPrice, profit, moqIn, shipping, shipCost,
company, address, contact, preparedBy,
};
// same name → overwrite
writeSaved([entry, ...saved.filter((s) => s.name !== name)]);
setSaveName("");
setSavedMsg(`Saved "${name}"`);
setTimeout(() => setSavedMsg(""), 2500);
};
const loadLayout = (e) => {
setW(e.w); setD(e.d); setWIn(String(e.w)); setDIn(String(e.d));
setLegs(e.legs.map((l) => mkLeg([l.x, l.y])));
setSelectedId(null);
setBoardPrice(e.boardPrice); setLegPrice(e.legPrice); setProfit(e.profit);
setMoqIn(e.moqIn); setShipping(e.shipping); setShipCost(e.shipCost);
setCompany(e.company); setAddress(e.address); setContact(e.contact); setPreparedBy(e.preparedBy);
setSavedMsg(`Loaded "${e.name}"`);
setTimeout(() => setSavedMsg(""), 2500);
};
const deleteLayout = (id) => writeSaved(saved.filter((s) => s.id !== id));

const applySize = () => {
const nw = clamp(Math.round(num(wIn)) || 1100, MIN_W, MAX_W);
const nd = clamp(Math.round(num(dIn)) || 1100, MIN_D, MAX_D);
setW(nw); setD(nd); setWIn(String(nw)); setDIn(String(nd));
// keep each leg's distance from its nearest edge (centered legs stay centered)
const refit = (v, old, nu) => v === old / 2 ? nu / 2 : v < old / 2 ? v : nu - (old - v);
setLegs((ls) => ls.map((l) => ({
...l,
x: clamp(Math.round(refit(l.x, w, nw)), MARGIN, nw - MARGIN),
y: clamp(Math.round(refit(l.y, d, nd)), MARGIN, nd - MARGIN),
})));
};

const PAD = 90;
const toMM = useCallback((e) => {
const svg = svgRef.current;
if (!svg) return null;
const pt = svg.createSVGPoint();
pt.x = e.clientX; pt.y = e.clientY;
const p = pt.matrixTransform(svg.getScreenCTM().inverse());
return { x: p.x - PAD, y: p.y - PAD };
}, []);
const snap = (v) => Math.round(v / SNAP) * SNAP;

const dragRef = useRef(null); // { id, sx, sy, moved } | { consumed }
const [dragId, setDragId] = useState(null);
const [selectedId, setSelectedId] = useState(null);
const [draftX, setDraftX] = useState("");
const [draftY, setDraftY] = useState("");
const DRAG_THRESHOLD = 20; // mm of movement before a press becomes a drag

const selectedLeg = legs.find((l) => l.id === selectedId) || null;

// keep the X/Y draft fields in sync with the selected leg
useEffect(() => {
const l = legs.find((x) => x.id === selectedId);
if (l) { setDraftX(String(l.x)); setDraftY(String(l.y)); }
}, [selectedId, legs]);

const moveLeg = (id, nx, ny) => {
const x = clamp(Math.round(nx), MARGIN, w - MARGIN);
const y = clamp(Math.round(ny), MARGIN, d - MARGIN);
setLegs((ls) => {
if (ls.some((l) => l.id !== id && overlaps(l, x, y))) return ls;
return ls.map((l) => (l.id === id ? { ...l, x, y } : l));
});
};

const deleteSelected = () => {
if (selectedId == null) return;
setLegs((ls) => ls.filter((l) => l.id !== selectedId));
setSelectedId(null);
};

const handlePointerDown = (e) => {
const p = toMM(e);
if (!p || p.x < 0 || p.y < 0 || p.x > w || p.y > d) return;
const hit = legs.find((l) => onLeg(l, p.x, p.y));
if (hit) {
dragRef.current = { id: hit.id, sx: p.x, sy: p.y, moved: false };
setDragId(hit.id);
svgRef.current?.setPointerCapture?.(e.pointerId);
e.preventDefault();
}
};

const handlePointerMove = (e) => {
const p = toMM(e);
const drag = dragRef.current;
if (drag && drag.id != null && p) {
if (!drag.moved && Math.hypot(p.x - drag.sx, p.y - drag.sy) > DRAG_THRESHOLD) {
drag.moved = true;
setSelectedId(drag.id);
}
if (drag.moved) {
const x = clamp(snap(p.x), MARGIN, w - MARGIN);
const y = clamp(snap(p.y), MARGIN, d - MARGIN);
setLegs((ls) => {
if (ls.some((l) => l.id !== drag.id && overlaps(l, x, y))) return ls;
return ls.map((l) => (l.id === drag.id ? { ...l, x, y } : l));
});
setCursor({ x, y });
return;
}
}
if (!p || p.x < 0 || p.y < 0 || p.x > w || p.y > d) { setCursor(null); return; }
setCursor({ x: snap(p.x), y: snap(p.y) });
};

const handlePointerUp = () => {
const drag = dragRef.current;
if (drag && drag.id != null) {
if (!drag.moved) {
// tap on a leg → select / deselect it (edit position below)
setSelectedId((prev) => (prev === drag.id ? null : drag.id));
}
dragRef.current = { consumed: true }; // suppress the follow-up click event
setDragId(null);
setTimeout(() => { if (dragRef.current?.consumed) dragRef.current = null; }, 0);
}
};

const handleClick = (e) => {
if (dragRef.current) { dragRef.current = null; return; } // click came from a leg tap/drag
const p = toMM(e);
if (!p || p.x < 0 || p.y < 0 || p.x > w || p.y > d) return;
if (legs.some((l) => onLeg(l, p.x, p.y))) return;
const x = clamp(snap(p.x), MARGIN, w - MARGIN);
const y = clamp(snap(p.y), MARGIN, d - MARGIN);
if (legs.some((l) => overlaps(l, x, y))) return;
const leg = mkLeg([x, y]);
setLegs((ls) => [...ls, leg]);
setSelectedId(leg.id);
setFlash(leg.id);
setTimeout(() => setFlash(null), 400);
};

/* derived */
const n = legs.length;
const moq = Math.max(1, Math.round(num(moqIn)));
const boardLimit = Math.round((w * d) / (1100 * 1100) * 2000 / 100) * 100 || 2000;
const capacity = Math.min(n * LEG_KG, boardLimit);
const cost = num(boardPrice) + num(legPrice) * n; // material cost
const basePrice = cost * (1 + num(profit) / 100); // with margin
const shipPerPc = shipping ? num(shipCost) / moq : 0; // shipping ÷ MOQ
const unitPrice = Math.round(basePrice + shipPerPc); // final unit price
const unstable = n < 3;
const capped = n * LEG_KG > boardLimit;
const status = unstable
? { color: T.red, msg: "Fewer than 3 legs — cannot stand" }
: n < 4
? { color: T.amber, msg: "4+ legs recommended (corner support)" }
: capped
? { color: T.blue, msg: "Board load limit reached (legs have margin)" }
: { color: T.accent, msg: "Configuration OK" };

const gridLines = useMemo(() => {
const minor = [], major = [];
for (let x = 0; x <= w; x += 50) (x % 250 === 0 ? major : minor).push(["v", x]);
for (let y = 0; y <= d; y += 50) (y % 250 === 0 ? major : minor).push(["h", y]);
return { minor, major };
}, [w, d]);

const vbW = w + PAD * 2, vbH = d + PAD * 2;

return (
<div className="min-h-screen w-full" style={{ background: T.bg, color: T.text, fontFamily: sans }}>
<div className="mx-auto max-w-5xl px-4 py-6">

<header className="flex flex-wrap items-end justify-between gap-3 pb-4"
style={{ borderBottom: `1px solid ${T.line}` }}>
<div>
<div className="text-xs tracking-widest uppercase" style={{ color: T.accent, fontFamily: mono }}>
FiX3RD · Leg Layout Editor
</div>
<h1 className="text-xl font-semibold mt-1">Smart Pallet Load Simulator</h1>
</div>
<div className="flex items-center gap-2">
<span className="text-xs" style={{ color: step === "edit" ? T.accent : T.faint, fontFamily: mono }}>1 LAYOUT</span>
<span style={{ color: T.faint }}>→</span>
<span className="text-xs" style={{ color: step === "drawing" ? T.accent : T.faint, fontFamily: mono }}>2 QUOTATION</span>
</div>
</header>

{step === "drawing" ? (
<div className="mt-5">
<div className="mb-4 flex gap-2">
<Btn onClick={() => setStep("edit")}>← Back to editor</Btn>
</div>
<QuotationSheet qNo={qNo} w={w} d={d} t={t} legs={legs}
unitPrice={unitPrice} moq={moq} shipping={shipping}
customer={{ company, address, contact }}
preparedBy={preparedBy} />
</div>
) : (
<div className="mt-5 grid grid-cols-1 lg:grid-cols-3 gap-5">

{/* ── Canvas ── */}
<div className="lg:col-span-2 rounded-2xl p-4"
style={{ background: T.panel, border: `1px solid ${T.line}` }}>

<div className="flex flex-wrap items-center gap-3 mb-3 pb-3"
style={{ borderBottom: `1px solid ${T.line}` }}>
<NumField label="W" value={wIn} onChange={setWIn} unit="mm" w="5rem" />
<NumField label="D" value={dIn} onChange={setDIn} unit="mm" w="5rem" />
<Btn onClick={applySize}>Apply size</Btn>
<div className="flex items-center gap-1.5 ml-auto">
<span className="text-xs" style={{ color: T.dim }}>Thickness</span>
<Btn active>{BOARD_T} mm</Btn>
</div>
</div>

<div className="flex flex-wrap items-center justify-between gap-2 mb-3">
<div className="flex flex-wrap items-center gap-2">
<span className="text-xs" style={{ color: T.dim }}>Presets</span>
{[4, 5, 6, 7, 8, 9].map((k) => (
<Btn key={k} onClick={() => { setLegs(PRESETS[k](w, d).map(mkLeg)); setSelectedId(null); }}>
{k}
</Btn>
))}
<Btn danger onClick={() => { setLegs([]); setSelectedId(null); }}>Clear</Btn>
</div>
<div className="text-xs" style={{ color: T.faint, fontFamily: mono }}>
{cursor ? `X ${cursor.x} · Y ${cursor.y} mm` : "SNAP 25 mm"}
</div>
</div>

<svg ref={svgRef} viewBox={`0 0 ${vbW} ${vbH}`} className="w-full select-none"
style={{ cursor: dragId ? "grabbing" : "crosshair", touchAction: "none", display: "block" }}
onPointerDown={handlePointerDown}
onPointerMove={handlePointerMove}
onPointerUp={handlePointerUp}
onPointerCancel={handlePointerUp}
onMouseLeave={() => setCursor(null)}
onClick={handleClick}>
<defs>
<ParticlePattern id="pbEditor" size={45} />
<radialGradient id="edLegFoot" cx="0.4" cy="0.38" r="0.7">
<stop offset="0" stopColor="#3A3E45" />
<stop offset="1" stopColor="#121316" />
</radialGradient>
<radialGradient id="edLegCone" cx="0.38" cy="0.35" r="0.75">
<stop offset="0" stopColor="#4A4F57" />
<stop offset="1" stopColor="#16181B" />
</radialGradient>
</defs>
<g transform={`translate(${PAD},${PAD})`}>
<rect x="0" y="0" width={w} height={d} rx="14"
fill="url(#pbEditor)" stroke={PB.edge} strokeWidth="6" />
{gridLines.minor.map(([o, v], i) => o === "v"
? <line key={"m" + i} x1={v} y1="0" x2={v} y2={d} stroke={PB.line} strokeOpacity="0.18" strokeWidth="1" />
: <line key={"m" + i} x1="0" y1={v} x2={w} y2={v} stroke={PB.line} strokeOpacity="0.18" strokeWidth="1" />)}
{gridLines.major.map(([o, v], i) => o === "v"
? <line key={"M" + i} x1={v} y1="0" x2={v} y2={d} stroke={PB.line} strokeOpacity="0.38" strokeWidth="1.5" />
: <line key={"M" + i} x1="0" y1={v} x2={w} y2={v} stroke={PB.line} strokeOpacity="0.38" strokeWidth="1.5" />)}

<g stroke={T.faint} strokeWidth="2" fill={T.faint} fontFamily={mono} fontSize="34">
<line x1="0" y1={-45} x2={w} y2={-45} />
<line x1="0" y1={-58} x2="0" y2={-32} />
<line x1={w} y1={-58} x2={w} y2={-32} />
<text x={w / 2} y={-62} textAnchor="middle" stroke="none">{w.toLocaleString()} mm</text>
<line x1={-45} y1="0" x2={-45} y2={d} />
<line x1={-58} y1="0" x2={-32} y2="0" />
<line x1={-58} y1={d} x2={-32} y2={d} />
<text x={-62} y={d / 2} textAnchor="middle" stroke="none"
transform={`rotate(-90 ${-62} ${d / 2})`}>{d.toLocaleString()} mm</text>
</g>

{cursor && !dragId && !legs.some((l) => onLeg(l, cursor.x, cursor.y)) && (
<circle cx={cursor.x} cy={cursor.y} r={LEG_SIZE / 2}
fill="none" stroke={T.accent} strokeWidth="3" strokeDasharray="10 8" opacity="0.55" />
)}

{legs.map((l) => {
const active = dragId === l.id || selectedId === l.id;
return (
<g key={l.id} style={{ cursor: "grab" }}>
{active && (
<circle cx={l.x} cy={l.y} r={LEG_SIZE / 2 + 16}
fill="none" stroke={T.accent} strokeWidth="2" strokeDasharray="8 8" opacity="0.6" />
)}
{/* base ring */}
<circle cx={l.x} cy={l.y} r={LEG_SIZE / 2} fill="url(#edLegFoot)"
stroke={active || flash === l.id ? T.accent : "#6B717C"} strokeWidth={active ? 5 : 3}
style={{ transition: "stroke .2s" }} />
{/* cone body */}
<circle cx={l.x} cy={l.y} r={LEG_CONE_D / 2} fill="url(#edLegCone)" stroke="#0A0B0D" strokeWidth="2" />
{/* socket in the board */}
<circle cx={l.x} cy={l.y} r={LEG_SOCKET_D / 2} fill="#0B0C0E" stroke="#8B919B" strokeWidth="3" />
<circle cx={l.x - 11} cy={l.y} r="9" fill="#24272C" />
<circle cx={l.x + 11} cy={l.y} r="9" fill="#24272C" />
</g>
);
})}
</g>
</svg>

<p className="mt-3 text-xs leading-relaxed" style={{ color: T.dim }}>
Tap an empty area to add a leg · tap a leg to select it (edit exact position below) · drag to move.
Board size: W {MIN_W.toLocaleString()}–{MAX_W.toLocaleString()} / D {MIN_D.toLocaleString()}–{MAX_D.toLocaleString()} mm · thickness {BOARD_T} mm.
</p>

{/* selected leg — exact position editor */}
{selectedLeg && (
<div className="mt-3 rounded-xl p-4 flex flex-col gap-3"
style={{ background: T.panel2, border: `1px solid ${T.accent}` }}>
<div className="flex items-center justify-between">
<span className="text-xs tracking-widest uppercase" style={{ color: T.accent }}>
Selected leg — exact position (mm)
</span>
<div className="flex gap-2">
<Btn danger onClick={deleteSelected}>Delete leg</Btn>
<Btn onClick={() => setSelectedId(null)}>Done</Btn>
</div>
</div>

<div className="flex flex-wrap items-center gap-4">
{/* directional pad (25 mm / tap) */}
<div className="grid grid-cols-3 gap-1" style={{ width: "8.5rem" }}>
<span />
<Btn onClick={() => moveLeg(selectedLeg.id, selectedLeg.x, selectedLeg.y - 25)}>↑</Btn>
<span />
<Btn onClick={() => moveLeg(selectedLeg.id, selectedLeg.x - 25, selectedLeg.y)}>←</Btn>
<div className="flex items-center justify-center text-xs rounded-lg"
style={{ color: T.faint, border: `1px dashed ${T.line}`, fontFamily: mono }}>25</div>
<Btn onClick={() => moveLeg(selectedLeg.id, selectedLeg.x + 25, selectedLeg.y)}>→</Btn>
<span />
<Btn onClick={() => moveLeg(selectedLeg.id, selectedLeg.x, selectedLeg.y + 25)}>↓</Btn>
<span />
</div>

{/* exact numeric position */}
<div className="flex flex-col gap-2 flex-1" style={{ minWidth: "14rem" }}>
<div className="flex items-center gap-2">
<span className="text-xs w-24" style={{ color: T.dim }}>X (from left)</span>
<input type="number" inputMode="numeric" value={draftX}
onChange={(e) => setDraftX(e.target.value)}
onBlur={() => moveLeg(selectedLeg.id, num(draftX), selectedLeg.y)}
onKeyDown={(e) => e.key === "Enter" && moveLeg(selectedLeg.id, num(draftX), selectedLeg.y)}
className="rounded-lg px-2 py-1.5 text-right tabular-nums outline-none flex-1"
style={{ minWidth: "4rem", background: T.bg, color: T.text, border: `1px solid ${T.line}`, fontFamily: mono }} />
<span className="text-xs" style={{ color: T.dim }}>mm</span>
</div>
<div className="flex items-center gap-2">
<span className="text-xs w-24" style={{ color: T.dim }}>Y (from top)</span>
<input type="number" inputMode="numeric" value={draftY}
onChange={(e) => setDraftY(e.target.value)}
onBlur={() => moveLeg(selectedLeg.id, selectedLeg.x, num(draftY))}
onKeyDown={(e) => e.key === "Enter" && moveLeg(selectedLeg.id, selectedLeg.x, num(draftY))}
className="rounded-lg px-2 py-1.5 text-right tabular-nums outline-none flex-1"
style={{ minWidth: "4rem", background: T.bg, color: T.text, border: `1px solid ${T.line}`, fontFamily: mono }} />
<span className="text-xs" style={{ color: T.dim }}>mm</span>
</div>
</div>
</div>

<div className="flex flex-wrap gap-x-5 gap-y-1 text-xs pt-2"
style={{ borderTop: `1px solid ${T.line}`, color: T.faint, fontFamily: mono }}>
<span>← left <span style={{ color: T.text }}>{selectedLeg.x}</span></span>
<span>right → <span style={{ color: T.text }}>{w - selectedLeg.x}</span></span>
<span>↑ top <span style={{ color: T.text }}>{selectedLeg.y}</span></span>
<span>bottom ↓ <span style={{ color: T.text }}>{d - selectedLeg.y}</span></span>
<span style={{ color: T.faint }}>(to leg center · min {MARGIN} from each edge)</span>
</div>
</div>
)}

{/* customer / quotation info */}
<div className="mt-4 pt-4 grid grid-cols-1 sm:grid-cols-2 gap-3"
style={{ borderTop: `1px solid ${T.line}` }}>
<div className="sm:col-span-2 text-xs tracking-widest uppercase" style={{ color: T.dim }}>
Quotation details
</div>
<TextField label="Customer company" value={company} onChange={setCompany} placeholder="e.g. Tri-Wall (Thailand) Co., Ltd." />
<TextField label="Contact person (Attn)" value={contact} onChange={setContact} placeholder="e.g. Khun Panwipa" />
<div className="sm:col-span-2">
<TextField label="Customer address" value={address} onChange={setAddress} placeholder="e.g. 123 Bangna-Trad Rd., Bangkok 10260" />
</div>
<TextField label="Prepared by" value={preparedBy} onChange={setPreparedBy} />
</div>

{/* saved layouts */}
<div className="mt-4 pt-4 flex flex-col gap-3" style={{ borderTop: `1px solid ${T.line}` }}>
<div className="flex items-center justify-between">
<span className="text-xs tracking-widest uppercase" style={{ color: T.dim }}>Saved layouts</span>
<span className="text-xs" style={{ color: T.accent }}>{savedMsg}</span>
</div>
<div className="flex gap-2 items-end">
<div className="flex-1">
<TextField label="Name (blank = customer company)" value={saveName} onChange={setSaveName}
placeholder="e.g. Tri-Wall 5 legs 1100" />
</div>
<Btn primary onClick={saveLayout}>Save</Btn>
</div>
{saved.length === 0 ? (
<div className="text-xs" style={{ color: T.faint }}>
No saved layouts yet. Layout, prices and customer details are saved in this browser.
</div>
) : (
<div className="flex flex-col gap-1.5">
{saved.map((e) => (
<div key={e.id} className="flex items-center gap-2 rounded-lg px-3 py-2 text-xs"
style={{ background: T.panel2, border: `1px solid ${T.line}` }}>
<div className="flex-1 min-w-0">
<div className="truncate" style={{ color: T.text }}>{e.name}</div>
<div style={{ color: T.faint, fontFamily: mono }}>
{e.w}×{e.d} · {e.legs.length} legs · {e.savedAt.slice(0, 10)}
</div>
</div>
<Btn onClick={() => loadLayout(e)}>Load</Btn>
<Btn danger onClick={() => deleteLayout(e.id)}>Delete</Btn>
</div>
))}
</div>
)}
</div>
</div>

{/* ── Dashboard ── */}
<div className="flex flex-col gap-4">

<div className="rounded-xl p-5"
style={{ background: T.panel2, border: `1px solid ${T.line}` }}>
<div className="text-xs tracking-widest uppercase" style={{ color: T.dim }}>
Total legs placed
</div>
<div className="mt-1 flex items-baseline gap-2">
<span className="text-5xl font-bold tabular-nums" style={{ color: T.accent, fontFamily: mono }}>{n}</span>
<span className="text-base" style={{ color: T.dim }}>pcs</span>
</div>
<div className="mt-2 flex items-center gap-2 text-xs" style={{ color: status.color }}>
<span className="inline-block h-2 w-2 rounded-full"
style={{ background: status.color, boxShadow: `0 0 8px ${status.color}` }} />
{status.msg}
</div>
</div>

<Gauge label="Est. load capacity (static)" value={capacity} max={boardLimit}
unit="kg" color={unstable ? T.red : capped ? T.blue : T.accent}
note={`${LEG_KG}kg/leg · limit ${boardLimit.toLocaleString()}kg`} />

{/* price calculator */}
<div className="rounded-xl p-4 flex flex-col gap-2.5"
style={{ background: T.panel2, border: `1px solid ${T.line}` }}>
<div className="text-xs tracking-widest uppercase" style={{ color: T.dim }}>
Price calculator
</div>
<NumField label="Board price" value={boardPrice} onChange={setBoardPrice} unit="THB" />
<NumField label="Leg unit price" value={legPrice} onChange={setLegPrice} unit="THB" />
<NumField label="Profit margin" value={profit} onChange={setProfit} unit="%" />
<NumField label="MOQ" value={moqIn} onChange={setMoqIn} unit="pcs" />

<div className="flex items-center justify-between pt-1">
<span className="text-xs" style={{ color: T.dim }}>Shipping</span>
<div className="flex gap-1.5">
<Btn active={!shipping} onClick={() => setShipping(false)}>Excluded</Btn>
<Btn active={shipping} onClick={() => setShipping(true)}>Included</Btn>
</div>
</div>
{shipping && (
<NumField label="Shipping cost (total)" value={shipCost} onChange={setShipCost} unit="THB" />
)}

<div className="pt-2 text-xs flex flex-col gap-1"
style={{ borderTop: `1px solid ${T.line}`, color: T.faint, fontFamily: mono }}>
<div className="flex justify-between">
<span>Material cost (board + legs×{n})</span>
<span>{cost.toLocaleString(undefined, { maximumFractionDigits: 1 })}</span>
</div>
<div className="flex justify-between">
<span>+ Margin {num(profit)}%</span>
<span>{basePrice.toLocaleString(undefined, { maximumFractionDigits: 1 })}</span>
</div>
{shipping && (
<div className="flex justify-between">
<span>+ Shipping ÷ MOQ ({moq.toLocaleString()})</span>
<span>{shipPerPc.toLocaleString(undefined, { maximumFractionDigits: 2 })}</span>
</div>
)}
</div>
<div className="flex items-baseline justify-between">
<span className="text-xs" style={{ color: T.dim }}>Unit selling price</span>
<span className="text-2xl font-bold tabular-nums" style={{ color: T.amber, fontFamily: mono }}>
{unitPrice.toLocaleString()} <span className="text-sm font-normal" style={{ color: T.dim }}>THB/pc</span>
</span>
</div>
<div className="flex items-baseline justify-between">
<span className="text-xs" style={{ color: T.dim }}>Total (× MOQ)</span>
<span className="text-base font-semibold tabular-nums" style={{ color: T.text, fontFamily: mono }}>
{(unitPrice * moq).toLocaleString()} <span className="text-xs font-normal" style={{ color: T.dim }}>THB</span>
</span>
</div>
</div>

{/* spec summary */}
<div className="rounded-xl p-4 text-xs flex flex-col gap-1.5"
style={{ background: T.panel2, border: `1px solid ${T.line}`, color: T.dim, fontFamily: mono }}>
<div className="flex justify-between"><span>BOARD</span><span style={{ color: T.text }}>{w.toLocaleString()} × {d.toLocaleString()} × t{t}</span></div>
<div className="flex justify-between"><span>LEG HEIGHT</span><span style={{ color: T.text }}>{LEG_H} mm</span></div>
<div className="flex justify-between"><span>TOTAL HEIGHT</span><span style={{ color: T.text }}>{LEG_H + t} mm</span></div>
</div>

<button onClick={() => { setQNo(nextQuotationNo()); setStep("drawing"); }}
className="w-full py-3 rounded-xl text-sm font-semibold transition-transform active:scale-95"
style={{ background: T.accent, color: "#0C1712", border: `1px solid ${T.accent}` }}>
Next — Generate quotation →
</button>

<p className="text-xs leading-relaxed" style={{ color: T.faint }}>
* The quotation shows the selling price only (cost, margin and shipping breakdown stay hidden).
Load capacity is a simplified model.
</p>
</div>
</div>
)}
</div>
</div>
);
}
