/*
  script.js: everything the page DOES.
  Loaded at the bottom of index.html, so all the HTML exists when this runs.
  Read it top to bottom: physics, table, drawing helpers, then one part per section.
*/

/* ==============================================================
   PART A: THE PHYSICS
   We simulate the ball one tiny time step at a time.
   This is the "real world" the reader is measuring.
   ============================================================== */
const PHYS = {
  g: 9.81,                    // gravity, m/s²
  drag: 0.12,                 // air drag strength
  angle: 60 * Math.PI / 180,  // fixed hood angle, in radians
  h0: 0.6,                    // height the ball leaves the shooter, m
  goalH: 2.6,                 // height of the goal opening, m
  tol: 0.12,                  // max distance from goal centre that still scores, m
  wheelR: 0.0508,             // flywheel radius (2 in), m
  eff: 0.5                    // ball leaves at half the wheel's surface speed
};

// simulateShot(rpm, d): fly a ball toward a goal d metres away.
// Returns "path" (points to draw) and "err": how far past (+) or short (−) of the goal
// centre the ball was when it came down through goal height (null = never got that high).
function simulateShot(rpm, d,angleDeg=60,eff=PHYS.eff) {
  const v = rpm * 2 * Math.PI * PHYS.wheelR / 60 * eff;
  const ang = angleDeg *Math.PI / 180; // RPM -> ball speed, m/s
  let vx = v * Math.cos(ang), vy = v * Math.sin(ang);
  let x = 0, y = PHYS.h0, err = null;
  const dt = 0.002, path = [[x, y]];
  for (let i = 0; i < 4000; i++) {
    const speed = Math.hypot(vx, vy);
    vx += -PHYS.drag * speed * vx * dt;              // drag slows it...
    vy += (-PHYS.g - PHYS.drag * speed * vy) * dt;   // ...gravity pulls it down
    const prevY = y;
    x += vx * dt;
    y += vy * dt;
    if (i % 5 === 0) path.push([x, y]);
    // Did it just fall through the goal height?
    if (err === null && prevY >= PHYS.goalH && y < PHYS.goalH) {
      err = x - d;
      // A scoring ball drops into the goal, so the flight ends here
      if (Math.abs(err) <= PHYS.tol) {
        path.push([x, PHYS.goalH - 0.35]);
        return { path, err };
      }
    }
    if (y < 0) break;  // hit the floor
  }
  path.push([x, Math.max(y, 0)]);
  return { path, err };
}
const scored = err => err !== null && Math.abs(err) <= PHYS.tol;

// idealRPM(d): the "true answer" for a distance, found by binary search.
// Too far? Try lower. Too short? Try higher. 40 halvings is plenty.
function idealRPM(d) {
  let lo = 1000, hi = 9000;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2, e = simulateShot(mid, d).err;
    if (e === null || e < 0) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}

/* ==============================================================
   PART B: THE INTERPOLATION TABLE (the heart of the lesson)
   ============================================================== */
// A list of [distance, rpm] pairs, always sorted by distance
let table = [];
let mode = 'linear';  // 'linear' or 'nearest'

// lookup(d): ask the table for an RPM at distance d
function lookup(d) {
  if (table.length === 0) return null;
  const first = table[0], last = table[table.length - 1];
  // Outside the table: hold the edge value, never extrapolate
  if (d <= first[0]) return { rpm: first[1], edge: true };
  if (d >= last[0]) return { rpm: last[1], edge: true };
  // Find the two measurements d sits between
  let i = 0;
  while (table[i + 1][0] < d) i++;
  const lo = table[i], hi = table[i + 1];
  if (mode === 'nearest') {
    return { rpm: (d - lo[0] < hi[0] - d) ? lo[1] : hi[1], lo, hi };
  }
  // t = how far along we are from lo to hi (0 = at lo, 1 = at hi)
  const t = (d - lo[0]) / (hi[0] - lo[0]);
  return { rpm: lo[1] + (hi[1] - lo[1]) * t, lo, hi };
}

// Keep the table in this browser so a refresh doesn't lose it (try/catch: storage can be blocked)
function saveTable() {
  try { localStorage.setItem('explorables-table', JSON.stringify(table)); } catch (e) {}
}
try {
  const saved = JSON.parse(localStorage.getItem('explorables-table') || '[]');
  if (Array.isArray(saved)) table = saved.filter(p => Array.isArray(p) && isFinite(p[0]) && isFinite(p[1]));
} catch (e) {}

/* ==============================================================
   PART C: DRAWING HELPERS
   ============================================================== */
// A canvas can't read CSS variables, so we let the browser resolve them
// on a hidden element and read back the final colour.
const probe = document.createElement('span');
probe.style.display = 'none';
document.body.appendChild(probe);
function colour(name) {
  probe.style.color = `var(${name})`;
  return getComputedStyle(probe).color;
}
function colours() {
  return { ink: colour('--ink'), mute: colour('--mute'), line: colour('--line'), blue: colour('--blue'),
           red: colour('--red'), bg: colour('--bg'), yellow: '#ffc20e' };
}

// prep(canvas): match the canvas pixels to its box (sharp on any screen), clear it,
// and return the drawing context plus its width and height in CSS pixels.
function prep(cv) {
  const r = window.devicePixelRatio || 1, w = cv.clientWidth, h = cv.clientHeight;
  cv.width = Math.round(w * r);
  cv.height = Math.round(h * r);
  const ctx = cv.getContext('2d');
  ctx.setTransform(r, 0, 0, r, 0, 0);
  ctx.font = '13px Barlow, sans-serif';
  return { ctx, w, h };
}
// Redraw whenever the canvas box changes size (window resize, phone rotation)
function watch(cv, draw) { new ResizeObserver(draw).observe(cv); }
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const $ = id => document.getElementById(id);

/* ==============================================================
   PART D: THE SIDE VIEW OF A SHOT (used in Section 1 and Step 1)
   ============================================================== */
// progress (0..1) = how much of the flight to draw, for the animation
function drawSide(cv, d, shot, progress) {
  const { ctx, w, h } = prep(cv), c = colours();
  const pad = 26, maxX = 8, maxY = 4.2;
  const X = m => pad + m / maxX * (w - pad * 2);       // metres -> pixels, left to right
  const Y = m => h - pad - m / maxY * (h - pad * 2);   // metres -> pixels, bottom to top
  // Floor with a mark every metre (every 2 m on narrow screens)
  ctx.strokeStyle = c.ink; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(X(0), Y(0)); ctx.lineTo(X(maxX), Y(0)); ctx.stroke();
  ctx.fillStyle = c.mute;
  for (let m = 0; m <= maxX; m += (w > 420 ? 1 : 2)) ctx.fillText(m + ' m', X(m) - 8, h - 6);
  // Robot: blue body, yellow bumper
  ctx.fillStyle = c.blue; ctx.fillRect(X(0) - 4, Y(0.55), X(0.5) - X(0) + 4, Y(0) - Y(0.55));
  ctx.fillStyle = c.yellow; ctx.fillRect(X(0) - 4, Y(0.2), X(0.5) - X(0) + 4, Y(0.08) - Y(0.2));
  // Goal: a post and a red opening at goal height
  ctx.strokeStyle = c.ink; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(X(d + PHYS.tol) + 6, Y(0)); ctx.lineTo(X(d + PHYS.tol) + 6, Y(PHYS.goalH)); ctx.stroke();
  ctx.strokeStyle = c.red; ctx.lineWidth = 4;
  ctx.beginPath(); ctx.moveTo(X(d - PHYS.tol), Y(PHYS.goalH)); ctx.lineTo(X(d + PHYS.tol), Y(PHYS.goalH)); ctx.stroke();
  ctx.fillStyle = c.mute; ctx.fillText('goal', X(d) - 12, Y(PHYS.goalH) - 10);
  if (!shot) return;
  // Flight path up to "progress"
  const n = Math.max(1, Math.floor(shot.path.length * progress));
  const pts = shot.path.slice(0, n).map(([x, y]) => [X(Math.min(x, maxX + 0.5)), Y(y)]);
  ctx.strokeStyle = c.blue; ctx.lineWidth = 2.5;
  ctx.beginPath();
  pts.forEach(([px, py], i) => i ? ctx.lineTo(px, py) : ctx.moveTo(px, py));
  ctx.stroke();
  // The ball
  const [bx, by] = pts[pts.length - 1];
  ctx.fillStyle = c.yellow; ctx.strokeStyle = c.ink; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.arc(bx, by, 7, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
}

// Play the flight over one second, then run "done"
function animateShot(cv, d, shot, done) {
  if (reduceMotion) { drawSide(cv, d, shot, 1); if (done) done(); return; }
  const start = performance.now();
  function frame(now) {
    const p = Math.min(1, (now - start) / 1000);
    drawSide(cv, d, shot, p);
    if (p < 1) requestAnimationFrame(frame); else if (done) done();
  }
  requestAnimationFrame(frame);
}

// Turn a shot error into a short sentence and a hit/miss colour
function describe(err) {
  if (err === null) return { text: 'Never reached the goal height', ok: false };
  if (scored(err)) return { text: 'Scored!', ok: true };
  return { text: (err > 0 ? 'Long by ' : 'Short by ') + Math.abs(err).toFixed(2) + ' m', ok: false };
}
function setStatus(el, text, ok) { el.textContent = text; el.className = 'status ' + (ok ? 'hit' : 'miss'); }

/* ==============================================================
   SECTION 1: THE FIELD (drag the robot)
   ============================================================== */
const field = $('field'), side1 = $('side1');
const FIELD = { w: 8.3, h: 8.2, goal: [0.6, 4.1] };     // half a field, goal on the left
const FIXED_RPM = Math.round(idealRPM(4) / 25) * 25;   // the speed that scores from 4 m
let robot = [4.6, 4.1];                                // starts 4 m from the goal
const distance = () => Math.hypot(robot[0] - FIELD.goal[0], robot[1] - FIELD.goal[1]);

// Fit the field in the canvas without stretching it
function fieldScale() {
  const pad = 14, s = Math.min((field.clientWidth - pad * 2) / FIELD.w, (field.clientHeight - pad * 2) / FIELD.h);
  return { s, ox: (field.clientWidth - FIELD.w * s) / 2, oy: (field.clientHeight - FIELD.h * s) / 2 };
}

function drawField() {
  const { ctx } = prep(field), c = colours(), { s, ox, oy } = fieldScale();
  const P = (x, y) => [ox + x * s, oy + y * s];  // field metres -> canvas pixels
  ctx.fillStyle = c.bg; ctx.strokeStyle = c.ink; ctx.lineWidth = 2;
  ctx.fillRect(ox, oy, FIELD.w * s, FIELD.h * s);
  ctx.strokeRect(ox, oy, FIELD.w * s, FIELD.h * s);
  // A ring every metre around the goal; the 4 m ring (where the shot works) is blue
  const [gx, gy] = P(...FIELD.goal);
  ctx.save();
  ctx.beginPath(); ctx.rect(ox, oy, FIELD.w * s, FIELD.h * s); ctx.clip();
  for (let m = 1; m <= 9; m++) {
    ctx.strokeStyle = m === 4 ? c.blue : c.line; ctx.lineWidth = m === 4 ? 2 : 1;
    ctx.beginPath(); ctx.arc(gx, gy, m * s, 0, Math.PI * 2); ctx.stroke();
  }
  ctx.restore();
  ctx.fillStyle = c.red;
  ctx.beginPath(); ctx.arc(gx, gy, 9, 0, Math.PI * 2); ctx.fill();
  // Dashed line from robot to goal, labelled with the distance
  const [rx, ry] = P(...robot);
  ctx.strokeStyle = c.ink; ctx.lineWidth = 1.5; ctx.setLineDash([5, 4]);
  ctx.beginPath(); ctx.moveTo(gx, gy); ctx.lineTo(rx, ry); ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = c.ink; ctx.font = '600 15px Barlow, sans-serif';
  ctx.fillText(distance().toFixed(2) + ' m', (gx + rx) / 2 + 8, (gy + ry) / 2 - 8);
  // The robot, turned to face the goal
  const size = Math.max(18, 0.8 * s);
  ctx.save();
  ctx.translate(rx, ry);
  ctx.rotate(Math.atan2(gy - ry, gx - rx));
  ctx.fillStyle = c.yellow; ctx.fillRect(-size / 2 - 3, -size / 2 - 3, size + 6, size + 6);
  ctx.fillStyle = c.blue; ctx.fillRect(-size / 2, -size / 2, size, size);
  ctx.fillStyle = '#fff';
  ctx.beginPath(); ctx.moveTo(size / 2 - 3, 0); ctx.lineTo(size / 2 - 11, -6); ctx.lineTo(size / 2 - 11, 6); ctx.fill();
  ctx.restore();
}

function updateHero(animate) {
  const d = distance(), shot = simulateShot(FIXED_RPM, d), r = describe(shot.err);
  setStatus($('status1'), `Distance ${d.toFixed(2)} m · ${FIXED_RPM} RPM · ${r.text}`, r.ok);
  if (animate) animateShot(side1, d, shot); else drawSide(side1, d, shot, 1);
}

// Pointer events handle mouse, touch and pen with the same code
let dragging = false;
function moveRobot(e) {
  const rect = field.getBoundingClientRect(), { s, ox, oy } = fieldScale();
  const x = (e.clientX - rect.left - ox) / s, y = (e.clientY - rect.top - oy) / s;
  robot = [Math.max(0.3, Math.min(FIELD.w - 0.3, x)), Math.max(0.3, Math.min(FIELD.h - 0.3, y))];
  drawField();
  updateHero(false);
}
field.addEventListener('pointerdown', e => { dragging = true; field.setPointerCapture(e.pointerId); moveRobot(e); });
field.addEventListener('pointermove', e => { if (dragging) moveRobot(e); });
field.addEventListener('pointerup', () => { if (dragging) { dragging = false; updateHero(true); } });
$('shoot1').addEventListener('click', () => updateHero(true));
watch(field, drawField);
watch(side1, () => updateHero(false));

/* ==============================================================
   STEP 1: MEASURE AND SAVE
   ============================================================== */
const d2 = $('d2'), r2 = $('r2'), a2 = $('a2'), side2 = $('side2'), saveBtn = $('save'), status2 = $('status2');
let lastShot = null;  // the last shot, so "Save" knows whether it scored

function showInputs() {
  $('d2o').textContent = (+d2.value).toFixed(2) + ' m';
  $('r2o').textContent = r2.value + ' RPM';
  $('a2o').textContent = a2.value + '°';
}
// Moving a slider makes the last result out of date
[d2, r2,a2].forEach(input => input.addEventListener('input', () => {
  showInputs();
  lastShot = null;
  saveBtn.disabled = true;
  status2.textContent = '';
  drawSide(side2, +d2.value, null, 0);
}));

$('shoot2').addEventListener('click', () => {
  const d = +d2.value, rpm = +r2.value, shot = simulateShot(rpm, d,a2.value), r = describe(shot.err);
  status2.textContent = '';
  animateShot(side2, d, shot, () => {
    setStatus(status2, r.text, r.ok);
    lastShot = { d, rpm, ok: r.ok };
    saveBtn.disabled = !r.ok;  // only scoring shots can be saved
  });
});

saveBtn.addEventListener('click', () => {
  if (!lastShot || !lastShot.ok) return;
  if(+a2.value !== 60){
    setStatus(status2, 'Set the angle back to 60° to save. The table is for 60° only.', false);
    return;
  }
  table = table.filter(p => p[0] !== lastShot.d);  // one RPM per distance
  table.push([lastShot.d, lastShot.rpm]);
  table.sort((a, b) => a[0] - b[0]);               // keep it sorted by distance
  saveBtn.disabled = true;
  setStatus(status2, `Saved ${lastShot.d.toFixed(2)} m → ${lastShot.rpm} RPM`, true);
  tableChanged();
});

// Three correct measurements, deliberately too few: Step 3 shows why
$('example').addEventListener('click', () => {
  table = [2.5, 4.75, 7].map(d => [d, Math.round(idealRPM(d) / 25) * 25]);
  tableChanged();
});
$('clear').addEventListener('click', () => { table = []; tableChanged(); });

function renderTable() {
  $('ptsBody').innerHTML = table.map((p, i) =>
    `<tr><td>${p[0].toFixed(2)} m</td><td>${Math.round(p[1])}</td><td><button type="button" data-del="${i}">Remove</button></td></tr>`
  ).join('');
  $('ptsEmpty').style.display = table.length ? 'none' : 'block';
}
// One listener for all Remove buttons (event delegation)
$('ptsBody').addEventListener('click', e => {
  const i = e.target.dataset.del;
  if (i !== undefined) { table.splice(+i, 1); tableChanged(); }
});

/* ==============================================================
   STEP 2: THE CHART
   ============================================================== */
const chart = $('chart'), d3 = $('d3'), truth = $('truth');
// The true curve takes a moment to compute, so do it once
const TRUE_CURVE = [];
for (let d = 2; d <= 7.5001; d += 0.1) TRUE_CURVE.push([d, idealRPM(d)]);

function drawChart() {
  const { ctx, w, h } = prep(chart), c = colours();
  const L = w < 520 ? 40 : 56, R = 14, T = 14, B = 34;
  const X = d => L + (d - 2) / 5.5 * (w - L - R);          // distance 2..7.5 m
  const Y = r => h - B - (r - 2500) / 4500 * (h - T - B);   // RPM 2500..7000
  // Grid and labels
  ctx.strokeStyle = c.line; ctx.fillStyle = c.mute; ctx.lineWidth = 1;
  for (let r = 3000; r <= 7000; r += 1000) {
    ctx.beginPath(); ctx.moveTo(L, Y(r)); ctx.lineTo(w - R, Y(r)); ctx.stroke();
    ctx.fillText(w < 520 ? r / 1000 + 'k' : String(r), 6, Y(r) + 4);
  }
  for (let d = 2; d <= 7.5; d++) ctx.fillText(d + ' m', X(d) - 10, h - 10);
  // True curve (only when the checkbox is ticked)
  if (truth.checked) {
    ctx.strokeStyle = c.mute; ctx.lineWidth = 2; ctx.setLineDash([6, 5]);
    ctx.beginPath();
    TRUE_CURVE.forEach(([d, r], i) => i ? ctx.lineTo(X(d), Y(r)) : ctx.moveTo(X(d), Y(r)));
    ctx.stroke(); ctx.setLineDash([]);
  }
  // The table: straight segments (linear) or stairs (nearest), flat past both ends
  if (table.length) {
    ctx.strokeStyle = c.blue; ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(X(2), Y(table[0][1]));
    table.forEach((p, i) => {
      if (mode === 'nearest' && i > 0) {
        const mid = (table[i - 1][0] + p[0]) / 2;
        ctx.lineTo(X(mid), Y(table[i - 1][1]));
        ctx.lineTo(X(mid), Y(p[1]));
      }
      ctx.lineTo(X(p[0]), Y(p[1]));
    });
    ctx.lineTo(X(7.5), Y(table[table.length - 1][1]));
    ctx.stroke();
    table.forEach(p => {
      ctx.fillStyle = c.bg; ctx.strokeStyle = c.blue; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.arc(X(p[0]), Y(p[1]), 6, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    });
  }
  // The question: a dashed line at the robot's distance and the table's answer
  const q = +d3.value, ans = lookup(q);
  ctx.strokeStyle = c.ink; ctx.lineWidth = 1; ctx.setLineDash([4, 4]);
  ctx.beginPath(); ctx.moveTo(X(q), T); ctx.lineTo(X(q), h - B); ctx.stroke();
  ctx.setLineDash([]);
  if (ans) {
    ctx.fillStyle = c.yellow; ctx.strokeStyle = c.ink; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(X(q), Y(ans.rpm), 8, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  }
  $('formula').textContent = explain(q, ans);
}

// Write the calculation with real numbers so the formula is never abstract
function explain(q, a) {
  if (table.length < 2) return 'Save at least two points in Step 1 (or load the example) to see interpolation.';
  const D = v => v.toFixed(2), R = v => Math.round(v);
  if (a.edge) return `${D(q)} m is outside your table → hold the edge value: ${R(a.rpm)} RPM`;
  if (mode === 'nearest') return `Closest measurement to ${D(q)} m → ${R(a.rpm)} RPM`;
  return `rpm = ${R(a.lo[1])} + (${R(a.hi[1])} − ${R(a.lo[1])}) × (${D(q)} − ${D(a.lo[0])}) / (${D(a.hi[0])} − ${D(a.lo[0])}) = ${R(a.rpm)}`;
}

d3.addEventListener('input', () => { $('d3o').textContent = (+d3.value).toFixed(2) + ' m'; drawChart(); });
truth.addEventListener('change', drawChart);
document.querySelectorAll('.toggle button').forEach(btn => btn.addEventListener('click', () => {
  mode = btn.dataset.mode;
  document.querySelectorAll('.toggle button').forEach(b => b.setAttribute('aria-pressed', b === btn));
  drawChart();
  runSweep();  // Step 3 uses the same method
}));
watch(chart, drawChart);

/* ==============================================================
   STEP 3: TEST FROM EVERYWHERE
   ============================================================== */
const sweep = $('sweep');
let results = [];  // [distance, err] for each test shot

function runSweep() {
  results = [];
  if (table.length) {
    const eff = $('oldBall').checked ? 0.48 : PHYS.eff; // worn ball = a bit slower
    for (let i = 0; i <= 90; i++) {
      const d = 2.5 + i * 0.05;
      results.push([d, simulateShot(lookup(d).rpm, d, 60, eff).err]);
    }
  }
  drawSweep();
  checkGoals();
}

function drawSweep() {
  const { ctx, w, h } = prep(sweep), c = colours();
  const L = w < 520 ? 40 : 52, R = 14, T = 14, B = 34, lim = 0.8;
  const X = d => L + (d - 2.5) / 4.5 * (w - L - R);
  const Y = e => T + (lim - e) / (lim * 2) * (h - T - B);  // miss −0.8..+0.8 m
  // Shaded band = inside the goal
  ctx.globalAlpha = 0.12; ctx.fillStyle = c.blue;
  ctx.fillRect(L, Y(PHYS.tol), w - L - R, Y(-PHYS.tol) - Y(PHYS.tol));
  ctx.globalAlpha = 1;
  ctx.strokeStyle = c.line; ctx.fillStyle = c.mute; ctx.lineWidth = 1;
  [[lim, 'long'], [0, '0'], [-lim, 'short']].forEach(([e, label]) => {
    ctx.beginPath(); ctx.moveTo(L, Y(e)); ctx.lineTo(w - R, Y(e)); ctx.stroke();
    ctx.fillText(label, 4, Y(e) + 4);
  });
  for (let d = 3; d <= 7; d++) ctx.fillText(d + ' m', X(d) - 10, h - 10);
  if (!results.length) { ctx.fillText('Your table is empty: save some points in Step 1.', L + 10, T + 24); return; }
  // One dot per shot: blue scored, red missed (pinned to the edge if way off)
  results.forEach(([d, e]) => {
    const ok = scored(e), y = Y(e === null ? -lim : Math.max(-lim, Math.min(lim, e)));
    ctx.fillStyle = ok ? c.blue : c.red;
    ctx.beginPath(); ctx.arc(X(d), y, ok ? 3.5 : 4.5, 0, Math.PI * 2); ctx.fill();
  });
}

// The challenge
const GOALS = [
  ['Every test shot scores', () => results.length > 0 && results.every(r => scored(r[1]))],
  ['Using 5 measurements or fewer', () => table.length > 0 && table.length <= 5],
  ['With straight-line interpolation', () => mode === 'linear']
];
function checkGoals() {
  const hits = results.filter(r => scored(r[1])).length, done = GOALS.map(g => g[1]());
  $('status4').textContent = results.length ? `${hits} of ${results.length} shots scored` : '';
  $('goals').innerHTML = GOALS.map((g, i) =>
    `<div class="${done[i] ? 'ok' : ''}">${done[i] ? 'Done' : 'Not yet'}<small>${g[0]}</small></div>`).join('');
  $('win').textContent = done.every(Boolean) ? 'Your robot can now score from anywhere between 2.5 and 7 metres.' : '';
}
$('runSweep').addEventListener('click', runSweep);
$('oldBall').addEventListener('change', runSweep);
watch(sweep, drawSweep);

/* ==============================================================
   STEP 4: GENERATE THE ROBOT CODE
   ============================================================== */
function renderCode() {
  const rows = table.length
    ? table.map(p => `    TABLE.put(${p[0].toFixed(2)}, ${Math.round(p[1])}.0);`).join('\n')
    : '    // Save some points in Step 1 and they will appear here';
  $('code').textContent =
`import edu.wpi.first.math.interpolation.InterpolatingDoubleTreeMap;

public class ShooterTable {
  // Key = distance to the goal in metres, value = flywheel RPM
  private static final InterpolatingDoubleTreeMap TABLE = new InterpolatingDoubleTreeMap();

  static {
${rows}
  }

  // WPILib draws the straight line for you and holds the edge values
  public static double rpmFor(double distanceMeters) {
    return TABLE.get(distanceMeters);
  }
}`;
}
$('copy').addEventListener('click', async e => {
  try { await navigator.clipboard.writeText($('code').textContent); e.target.textContent = 'Copied'; }
  catch (err) { e.target.textContent = 'Select the code to copy'; }
  setTimeout(() => { e.target.textContent = 'Copy code'; }, 1800);
});

/* ==============================================================
   KEEP EVERYTHING IN SYNC
   When the table changes, every part that uses it updates.
   ============================================================== */
function tableChanged() {
  saveTable();
  renderTable();
  drawChart();
  runSweep();
  renderCode();
}

// First draw when the page opens
showInputs();
$('d3o').textContent = (+d3.value).toFixed(2) + ' m';
drawField();
updateHero(false);
drawSide(side2, +d2.value, null, 0);
tableChanged();
// Redraw the canvases if the system switches between light and dark mode
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
  drawField(); updateHero(false); drawChart(); drawSweep();
});

const answers = { q1: 3737, q2: 3602, q3: 6375 };

$('checkQuiz').addEventListener('click', () => {
  let right = 0;
  for (const id in answers) {
    const box = $(id);
    const ok = id === 'q3' ? +box.value === answers[id] : Math.abs(+box.value - answers[id]) <= 10;
    box.style.borderColor = ok ? 'var(--blue)' : 'var(--red)';
    if (ok) right++;
  }
  const q3ok = +$('q3').value === answers.q3;
  $('q3hint').textContent = q3ok ? '' : 'Easy to miss, but as you saw in the chart above, any distance past the last point in the table always uses the last value.';
  if (right === 3) setStatus($('quizResult'), 'All 3 right! You can do interpolation by hand now.', true);
  else $('quizResult').textContent = '';
});