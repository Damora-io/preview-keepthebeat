/* Keep the Beat. Game by Damora. No network calls after load; nothing typed is sent or stored. */
(() => {
"use strict";
const $ = id => document.getElementById(id), body = document.body, root = document.documentElement;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), lerp = (a, b, t) => a + (b - a) * t;
const reduced = matchMedia("(prefers-reduced-motion:reduce)").matches;

/* ---------- scoring: pure, no randomness ----------
   Every gap between two taps earns its own length in seconds, times how close the
   rate is to 100 to 120 and how even the last taps are. Nothing else counts. */
const rateQ = (r, lo, hi) => r >= lo - .5 && r <= hi + .5 ? 1 : r < lo ? clamp(1 - (lo - .5 - r) / 14, 0, 1) : clamp(1 - (r - hi - .5) / 14, 0, 1);
const evenQ = cv => clamp(1 - (cv - .07) / .28, .2, 1);
class Score {
  constructor(o) { Object.assign(this, { t0: 0, secs: 60, lo: 100, hi: 120 }, o); this.last = null; this.iv = []; this.all = []; this.total = 0; this.n = this.secs * 4; this.q = new Float32Array(this.n); this.now = { rate: 0, cv: 0, q: 0 }; }
  tap(t) {
    if (this.last !== null && t - this.last < 90) return false;           // two thumbs landing together is one push
    if (this.last !== null) {
      const d = t - this.last;
      if (d > 1500) { this.iv = []; this.now = { rate: 0, cv: 0, q: 0 }; }
      else {
        this.iv.push(d); if (this.iv.length > 5) this.iv.shift();
        if (t > this.t0 && t <= this.t0 + this.secs * 1000 + 1) this.all.push(d);
        const m = this.iv.reduce((a, b) => a + b, 0) / this.iv.length, sd = Math.sqrt(this.iv.reduce((a, b) => a + (b - m) ** 2, 0) / this.iv.length);
        const rate = 60000 / m, cv = this.iv.length < 3 ? 0 : sd / m;
        this.now = { rate, cv, q: rateQ(rate, this.lo, this.hi) * evenQ(cv) };
        this.add(this.last, t, this.now.q);
      }
    }
    this.last = t; return true;
  }
  add(a, b, q) {
    a = Math.max(a, this.t0) - this.t0; b = Math.min(b, this.t0 + this.secs * 1000) - this.t0; if (b <= a) return;
    this.total += (b - a) / 1000 * q;
    for (let i = Math.floor(a / 250); i < this.n && i * 250 < b; i++) this.q[i] += q * (Math.min(b, (i + 1) * 250) - Math.max(a, i * 250)) / 250;
  }
  finish() { const end = this.t0 + this.secs * 1000; if (this.last !== null && end - this.last < 800) this.add(this.last, end, this.now.q); this.total = Math.min(this.secs, this.total); return this; }
  get average() { return this.all.length ? Math.round(60000 / (this.all.reduce((a, b) => a + b, 0) / this.all.length)) : 0; }
}

/* ---------- sound: all made here ---------- */
let ac = null, out = null, muted = false;
const unlock = () => {
  try {
    if (!ac) { ac = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: "interactive" }); const c = ac.createDynamicsCompressor(); out = ac.createGain(); out.gain.value = muted ? 0 : .9; out.connect(c); c.connect(ac.destination); }
    if (navigator.audioSession) navigator.audioSession.type = "playback";
    if (ac.state !== "running") ac.resume();
  } catch (e) { ac = null; }
};
let live = [];
const tone = (type, f0, f1, t, dur, v) => {
  if (!ac) return; const o = ac.createOscillator(), g = ac.createGain(); t = Math.max(t, ac.currentTime);
  o.type = type; o.frequency.setValueAtTime(f0, t); if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + dur * .5);
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + .004); g.gain.exponentialRampToValueAtTime(.0001, t + dur);
  o.connect(g); g.connect(out); o.start(t); o.stop(t + dur + .02); live.push(o); o.onended = () => { live = live.filter(x => x !== o); };
};
const at = () => ac ? ac.currentTime : 0;
const thump = (t, v = 1) => { tone("sine", 165, 52, t, .2, .75 * v); tone("triangle", 330, 120, t, .06, .22 * v); tone("sine", 130, 46, t + .15, .17, .34 * v); };
const tick = (t, v = 1) => tone("sine", 1180, 1180, t, .07, .16 * v);
const bell = (f, t, v = 1) => { tone("sine", f, f, t, 1.3, .13 * v); tone("sine", f * 2, f * 2, t, .7, .045 * v); tone("sine", f * 3.01, f * 3.01, t, .25, .02 * v); };
const hush = () => { live.forEach(o => { try { o.stop(); } catch (e) {} }); live = []; };
const CH = [[261.6, 329.6, 392, 523.3], [220, 261.6, 329.6, 440], [174.6, 220, 261.6, 349.2], [196, 246.9, 293.7, 392]];
const buzz = p => { try { navigator.vibrate && navigator.vibrate(p); } catch (e) {} };
let wl = null; const awake = async on => { try { if (on) { if (!wl && navigator.wakeLock) { wl = await navigator.wakeLock.request("screen"); wl.addEventListener("release", () => { wl = null; }); } } else if (wl) { wl.release(); wl = null; } } catch (e) {} };

/* ---------- the heart from their site, as one line ---------- */
const HP = [[0, 0], [-30, 86], [-290, 236], [-290, 426], [-290, 596], [-70, 636], [0, 456], [70, 636], [290, 596], [290, 426], [290, 236], [30, 86], [0, 0]];
const OUT = (() => {
  const p = [], L = [0]; for (let s = 0; s < 4; s++) for (let i = s ? 1 : 0; i <= 120; i++) { const t = i / 120, u = 1 - t, k = s * 3, f = j => u * u * u * HP[k][j] + 3 * u * u * t * HP[k + 1][j] + 3 * u * t * t * HP[k + 2][j] + t * t * t * HP[k + 3][j]; p.push([f(0), f(1)]); }
  for (let i = 1; i < p.length; i++) L.push(L[i - 1] + Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]));
  const T = L[L.length - 1], r = []; let j = 0; for (let i = 0; i <= 240; i++) { const d = T * i / 240; while (j < L.length - 2 && L[j + 1] < d) j++; const u = (d - L[j]) / (L[j + 1] - L[j]); r.push([lerp(p[j][0], p[j + 1][0], u), lerp(p[j][1], p[j + 1][1], u)]); } return r;
})();
const CY = 300;                                                            // the heart grows and presses around this point
const BEAT = [[0, 0], [34, 26], [66, 0], [92, 0], [108, -24], [142, 205], [176, -46], [200, 0], [240, 0], [282, 52], [326, 0]];

/* ---------- state ---------- */
let C, W = 0, H = 0, D = 1, state = "load", side = false;
const cv = $("c"), g = cv.getContext("2d", { alpha: false });
const geo = { cx: 0, base: 0, w: 0 }, aim = { cx: 0, base: 0, w: 0, xmax: 0 };
let warm = 0, warmTo = 0, bg = [18, 11, 12], waves = [], lastWave = 0, beats = [], press = 0, pressV = 0, glow = 0;
let roses = new Float32Array(15), roseTo = new Float32Array(15), sprites = [], born = 0, fillIn = 0, breath = 0;
let sc = null, P = null, leadT0 = 0, guideK = 0, visK = 0, idleT = 0, good = 0, wordState = "", cand = "", candN = 0, result = null, endT = 0;
const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)), css = c => `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})`;
let NIGHT, INK, BLUSH, HOT, DUST;
const ramp = v => { v = clamp(v, 0, 1) * (NIGHT.length - 1); const i = Math.min(NIGHT.length - 2, v | 0), u = v - i; return NIGHT[i].map((c, k) => lerp(c, NIGHT[i + 1][k], u)); };
const mix = (a, b, t) => a.map((c, k) => lerp(c, b[k], t));

const layout = snap => {
  W = cv.clientWidth; H = cv.clientHeight; D = Math.min(2, window.devicePixelRatio || 1);
  cv.width = Math.round(W * D); cv.height = Math.round(H * D);
  const wide = W > H * 1.1, short = wide && H < 560, act = state === "lead" || state === "play" || state === "prac"; side = act ? short : wide;
  let px = 0;
  if (side) { px = Math.round(W * (short ? .5 : .53)); aim.cx = px * .5; aim.w = Math.min(H * (short ? .66 : .7), px * .74); aim.base = short ? H - 30 : H * .5 + aim.w * .5; aim.xmax = px - 6; }
  else {
    aim.cx = W / 2; aim.xmax = W + 40; const big = W > 700 && H >= 800;
    if (state === "end" || state === "claim" || state === "saw") { aim.w = Math.min(W * .62, H * .33); aim.base = H * .44; }
    else if (act) { aim.w = Math.min(W * .78, H * (big ? .46 : .42)); aim.base = H * (big ? .57 : .56); }
    else { aim.w = Math.min(W * .78, H * .41); aim.base = H * .535; }
  }
  const below = H - aim.base, S = root.style, set = (k, v) => S.setProperty(k, v);
  set("--px", px + "px"); set("--base", aim.base + "px"); body.classList.toggle("side", side);
  if (side) { set("--wy", H * .36 + "px"); set("--ws", Math.min(108, H * .27) + "px"); set("--hy", H * .55 + "px"); set("--gy", H * .67 + "px"); }
  else { set("--wy", aim.base + below * .25 + "px"); set("--ws", Math.min(W * .27, below * .3, 150) + "px"); set("--hy", aim.base + below * .48 + "px"); set("--gy", aim.base + below * .63 + "px"); }
  set("--gw", Math.min(side ? W - px - 60 : W - 72, 420) + "px");
  if (snap) Object.assign(geo, { cx: aim.cx, base: aim.base, w: aim.w });
  makeRoses();
};
let imgs = [], roseR = 0;
const makeRoses = () => { const R = Math.ceil(aim.w * .125 * D * 1.12); if (!imgs.length || R === roseR) return; roseR = R; sprites = imgs.map(im => { const c = document.createElement("canvas"); c.width = c.height = R * 2; c.getContext("2d").drawImage(im, 0, 0, R * 2, R * 2); return c; }); };

const go = s => {
  state = s; body.dataset.state = s; body.classList.remove("ready"); layout(false); $("toast").className = "";
  if (s === "start" || s === "end") $("stage").scrollTop = 0;
  const m = s === "menu" ? ".p-menu" : s === "claim" ? ".p-claim" : s === "saw" ? ".p-lead" : ""; if (m) document.querySelector(m).scrollTop = 0;
};
const say = (w, hint) => { const e = $("word"); if (e.textContent !== w) { e.textContent = w; e.classList.remove("pop"); void e.offsetWidth; e.classList.add("pop"); } if (hint !== undefined) $("hint").textContent = hint; };
const text = (id, v) => { v = String(v); const e = $(id); if (e.textContent !== v) e.textContent = v; };
const toast = t => { $("toast").textContent = t; $("toast").className = "on"; clearTimeout(toast.t); toast.t = setTimeout(() => { $("toast").className = ""; }, 3200); };

const pump = (t, a, onbeat) => {
  press = Math.max(press, .25); pressV = reduced ? 5 : 15; glow = onbeat ? 1 : .35;
  beats.unshift({ t, a }); if (beats.length > 40) beats.pop();
  if (!reduced && t - lastWave > 380) { lastWave = t; waves.push({ t, c: ramp(warm + (onbeat ? .1 : -.06)) }); if (waves.length > 4) waves.shift(); }
};

/* ---------- the game ---------- */
const period = () => 60000 / C.rate.guide;
const startRound = () => {
  unlock(); hush(); awake(true); if (document.activeElement) document.activeElement.blur();
  const t = performance.now() + 700; leadT0 = t; guideK = visK = 0; good = 0; wordState = ""; cand = ""; candN = 0; warmTo = 0; result = null; P = null;
  sc = new Score({ t0: t + C.rate.guideBeats * period(), secs: C.seconds, lo: C.rate.low, hi: C.rate.high });
  roseTo.fill(0); beats = []; body.classList.remove("tapping"); text("left", C.seconds); text("leftl", "seconds left"); text("on", 0); text("onl", "on the beat");
  root.style.setProperty("--dx", "0px"); go("lead"); say(C.words.listen, C.words.listenHint);
};
const judge = () => { const n = sc.now; if (!n.rate) return "none"; if (n.rate < C.rate.low - .5) return "faster"; if (n.rate > C.rate.high + .5) return "slower"; return n.cv > .15 ? "steady" : "hold"; };
const gauge = r => { const gw = Math.min(side ? W - Math.round(W * .5) - 60 : W - 72, 420); root.style.setProperty("--dx", clamp((r - 60) / 100, 0, 1) * gw + "px"); };
const tap = (ts, x, y) => {
  const now = performance.now(), t = Math.abs(now - ts) < 1000 ? ts : now;
  if (state === "prac") { if (ac && ac.state !== "running") ac.resume(); if (P.sc.tap(t)) { press = Math.max(press, .2); if (P.sc.now.rate) { body.classList.add("tapping"); gauge(P.sc.now.rate); P.rate = Math.round(P.sc.now.rate); P.rateT = now; } } return; }
  if (state !== "lead" && state !== "play") return;
  if (!sc.tap(t)) return;
  const n = sc.now, ok = n.q > .8 && sc.iv.length > 1; good = ok ? good + 1 : 0;
  warmTo = state === "play" ? n.q * (.42 + .58 * Math.min(1, sc.total / 36)) : 0; buzz(ok ? 14 : 8);
  pump(now, sc.iv.length < 2 ? .6 : .35 + .65 * n.q, ok);
  thump(at(), ok ? .9 : .55);
  if (ok && state === "play") { const k = good - 1, ch = CH[(k >> 3) % 4]; if (k % 2 === 0) bell(ch[(k >> 1) % 4] * (k % 16 > 7 ? 2 : 1), at(), .8); }
  if (n.rate) gauge(n.rate);
  if (state === "play") { const j = judge(); if (j === cand) candN++; else { cand = j; candN = 1; } if (j !== wordState && candN >= 2) { wordState = j; say(C.words[j]); } }
};
const finish = () => {
  sc.finish(); const s = Math.round(sc.total); result = { s, avg: sc.average }; endT = performance.now(); awake(false);
  roseTo.set(slots()); warmTo = s / C.seconds; text("line", C.words.lines.find(l => s >= l[0])[1]);
  $("avg").innerHTML = ""; const b = document.createElement("b"); b.textContent = result.avg || "0"; const b2 = document.createElement("b"); b2.textContent = `${s} of ${C.seconds}`; $("avg").append("On the beat for ", b2, " seconds.", document.createElement("br"), "Average rate ", b, " a minute.");
  go("end"); buzz([20, 60, 20]); [0, 1, 2, 3].forEach(i => bell(CH[0][i] * (i === 3 ? 1 : 1), at() + i * .11, 1.1)); bell(1046.5, at() + .5, .7);
  settle(900);
};
// buttons wake up only once the player has stopped tapping, so a tap still in flight presses nothing
let quiet = 0; const settle = ms => { clearTimeout(quiet); quiet = setTimeout(() => { if (state === "end") body.classList.add("ready"); }, ms); };
const slots = () => { const r = new Float32Array(15), k = sc.n / 15; for (let i = 0; i < sc.n; i++) r[Math.min(14, (i / k) | 0)] += sc.q[i] / k; return r; };
const home = () => { roseTo.fill(0); [[8, 1], [9, .92], [10, .74], [11, .5]].forEach(([i, v]) => { roseTo[i] = v; }); warmTo = 0; idleT = performance.now() + 500; beats = []; P = null; hush(); awake(false); go("start"); };
const drop = () => { hush(); home(); toast(C.words.dropped); };

/* ---------- practice timer: every beat is placed on the audio clock ---------- */
const pclock = () => P && P.audio ? ac.currentTime : performance.now() / 1000;
const startPractice = mode => {
  unlock(); hush(); awake(true); if (document.activeElement) document.activeElement.blur();
  P = { mode, audio: !!ac, k: 0, q: [], per: 60 / C.rate.guide, sw: 0, swUntil: -1, count: 0, br: 0, log: [], rate: 0, rateT: 0, sc: new Score({ t0: 1e15, lo: C.rate.low, hi: C.rate.high }) };
  P.T0 = pclock() + .9; roseTo.fill(0); beats = []; warmTo = .55; body.classList.remove("tapping"); text("onl", "total"); say("Ready", ""); go("prac");
};
const kind = k => { if (P.mode === "hands") return { push: 1, n: 0 }; const N = C.practice.pushes, B = C.practice.breathBeats, c = k % (N + B); return c < N ? { push: 1, n: c + 1 } : { push: 0, br: c - N < Math.ceil(B / 2) ? 1 : 2, first: c === N || c === N + Math.ceil(B / 2) }; };
const pump2 = () => {
  if (!P) return;
  // if the phone refuses sound, carry on silently on the normal clock instead of freezing
  if (P.audio && ac.state !== "running" && !document.hidden) { P.wait = P.wait || performance.now(); if (performance.now() - P.wait > 1500) { const d = performance.now() / 1000 - ac.currentTime; P.audio = false; P.T0 += d; P.swUntil += d; P.q.forEach(e => { e.t += d; }); } } else P.wait = 0;
  const now = pclock(), ahead = document.hidden ? 1.7 : .25;
  while (P.T0 + P.k * P.per < now + ahead) {
    const t = P.T0 + P.k * P.per, e = kind(P.k), n = Math.floor((t - P.T0 + 1e-6) / C.practice.switchSeconds); e.t = t; e.k = P.k;
    if (n > P.sw) { P.sw = n; e.sw = true; }
    if (P.audio) { if (e.push) { thump(t, 1); tick(t, e.n === 1 ? 1.6 : 1); } else if (e.first) bell(e.br === 1 ? 392 : 523.3, t, 1.5); if (e.sw) [523.3, 659.3, 784].forEach((f, i) => bell(f, t + i * .13, 2.4)); }
    P.q.push(e); P.log.push({ k: e.k, t, seen: now, n: e.n || 0, br: e.br || 0, sw: !!e.sw }); P.k++;
  }
};
setInterval(pump2, 25);
const mmss = s => { s = Math.max(0, s); return Math.floor(s / 60) + ":" + String(Math.floor(s % 60)).padStart(2, "0"); };
const pracFrame = now => {
  const c = pclock(), el = c - P.T0, S = C.practice.switchSeconds;
  while (P.q.length && P.q[0].t <= c) {
    const e = P.q.shift(); P.on = e; if (e.push) { pump(now, .9, true); buzz(18); } else if (e.first) buzz(40);
    P.count = e.n; P.br = e.push ? 0 : e.br; if (e.sw) { P.swUntil = e.t + 4.4; buzz([80, 60, 80, 60, 160]); }
  }
  warmTo = c < P.swUntil ? 1 : P.br ? .3 : .6; text("on", mmss(el));
  if (el < 0) return;
  const full = P.mode === "hands" ? (c < P.swUntil ? 15 : el % S / S * 15) : P.br ? 0 : P.count / 2; for (let i = 0; i < 15; i++) roseTo[i] = clamp(full - i, 0, 1);
  if (c < P.swUntil) say("Switch", "Trade places now"); else { const w = mmss(Math.ceil(S - el % S - 1e-6)), e = $("word"); if (e.textContent !== w) { e.classList.remove("pop"); e.textContent = w; } text("hint", now - P.rateT < 4000 && P.rate ? `to the switch. Your taps: ${P.rate} a minute` : "to the switch"); }
  body.classList.toggle("tapping", now - P.rateT < 4000 && !!P.rate);
};

/* ---------- drawing ---------- */
const trace = (cx, cy, s) => { g.beginPath(); g.moveTo(cx + HP[0][0] * s, cy - (HP[0][1] - CY) * s); for (let i = 1; i < 13; i += 3) g.bezierCurveTo(cx + HP[i][0] * s, cy - (HP[i][1] - CY) * s, cx + HP[i + 1][0] * s, cy - (HP[i + 1][1] - CY) * s, cx + HP[i + 2][0] * s, cy - (HP[i + 2][1] - CY) * s); g.closePath(); };
const wave = (now, dir, x0, base, s, lim) => {
  const V = Math.max(118, W / 2 / 1.75), pts = [[0, 0]];
  for (let i = 0; i < beats.length; i++) {
    const b = beats[i], td = Math.min(430, i ? (beats[i - 1].t - b.t) * .92 : 430), a = b.a * s; let prev = null;
    for (let j = BEAT.length - 1; j >= 0; j--) { const d = (now - b.t - BEAT[j][0] / 326 * td) / 1000 * V, y = BEAT[j][1] * a; if (d >= 0) { if (prev && prev[0] < 0) { const u = -prev[0] / (d - prev[0]); pts.push([0, lerp(prev[1], y, u)]); } pts.push([d, y]); } prev = [d, y]; }
    if (pts[pts.length - 1][0] > lim) break;
  }
  if (breath > .02 && pts.length > 1) { const near = (now - beats[0].t - 430) / 1000 * V; if (near > 24) { const sw = []; for (let d = 0; d < Math.min(near, lim); d += 6) sw.push([d, breath * 26 * s * (1 + Math.sin(now / 420 - d / 34)) * Math.min(1, (near - d) / 40)]); pts.splice(0, 1, ...sw); } }
  g.beginPath(); g.moveTo(x0, base - pts[0][1]); for (const p of pts) { if (p[0] > lim) { g.lineTo(x0 + dir * lim, base); break; } g.lineTo(x0 + dir * p[0], base - p[1]); }
  if (pts[pts.length - 1][0] < lim) g.lineTo(x0 + dir * lim, base); g.stroke();
};
const words = (str, y, size, x, font) => { g.font = font || `${size}px "League Gothic"`; g.fillText(str, x, y); };
let prevT = 0;
const frame = now => {
  requestAnimationFrame(frame); const dt = Math.min(.05, (now - prevT) / 1000 || .016); prevT = now;
  if (state === "claim" || state === "saw" || state === "menu") return;    // a solid sheet covers the drawing

  // time
  if (state === "lead" || state === "play") {
    const per = period(), until = C.rate.guideBeats * per + C.rate.guideSeconds * 1000;
    while (leadT0 + guideK * per < now + 140) { const k = guideK * per; if (k < until) { const v = k < until - 5000 ? 1 : (until - k) / 5000; if (state === "lead" && guideK < 8) thump(at() + Math.max(0, leadT0 + k - now) / 1000, v); tick(at() + Math.max(0, leadT0 + k - now) / 1000, v * 1.1); } guideK++; }
    while (leadT0 + visK * per <= now) { if (state === "lead" && visK < C.rate.guideBeats) { if (!sc.iv.length) { pump(now, .75, false); buzz(10); } if (visK === C.rate.guideBeats / 2) say(C.words.join, C.words.joinHint); } visK++; }
    if (state === "lead" && now >= sc.t0) { state = "play"; body.dataset.state = "play"; wordState = sc.iv.length ? judge() : "none"; say(C.words[wordState], ""); }
    if (state === "play") {
      const el = now - sc.t0; text("left", Math.max(0, Math.ceil(C.seconds - el / 1000))); text("on", Math.floor(sc.total));
      if (now - (sc.last || 0) > 1300) { warmTo = 0; good = 0; if (wordState !== "none") { wordState = cand = "none"; say(C.words.none); } }
      const off = el - C.rate.guideSeconds * 1000; text("hint", off > -400 && off < 3600 ? C.words.alone : "");
      roseTo.set(slots()); if (el >= C.seconds * 1000) finish();
    }
  } else if (state === "prac") pracFrame(now);
  else if (state === "start" || state === "end") { if (reduced) beats = [600, 1145, 1690].map(d => ({ t: now - d, a: .85 })); if (now >= idleT) { const p = state === "end" ? 1100 : period(); idleT = Math.max(idleT + p, now); if (fillIn > .9 && !reduced) pump(now, state === "end" ? .5 + .5 * (result ? result.s / C.seconds : 0) : .85, state === "end"); } }

  // motion
  const k = 1 - Math.exp(-dt * 9); geo.cx = lerp(geo.cx, aim.cx, k); geo.base = lerp(geo.base, aim.base, k); geo.w = lerp(geo.w, aim.w, k);
  warm += (warmTo - warm) * (1 - Math.exp(-dt / (warmTo > warm ? 1.3 : .9))); bg = mix(bg, ramp(warm), 1 - Math.exp(-dt * 2.2));
  pressV += (-260 * press - 17 * pressV) * dt; press += pressV * dt; glow *= Math.exp(-dt * 6);
  breath = lerp(breath, state === "prac" && P && P.br ? 1 : 0, 1 - Math.exp(-dt * 3));
  born = reduced ? 2 : born + dt; fillIn = clamp((born - .95) / .35, 0, 1);
  const sw = born > 1.35 ? 1 : 0; for (let i = 0; i < 15; i++) roses[i] = lerp(roses[i], roseTo[i] * sw, 1 - Math.exp(-dt * 5));

  // ground: one flat colour, painted warmer by each push
  g.setTransform(D, 0, 0, D, 0, 0); const cx = geo.cx, s = geo.w / 580, cy = geo.base - CY * s, far = Math.hypot(Math.max(cx, W - cx), Math.max(cy, H - cy)) / (.30 * 580);
  g.fillStyle = css(bg); g.fillRect(0, 0, W, H);
  waves = waves.filter(w => { const u = (now - w.t) / 850; if (u >= 1) { bg = w.c; return false; } g.fillStyle = css(w.c); trace(cx, cy, lerp(s * .9, Math.max(far, s), 1 - (1 - u) ** 2)); g.fill(); g.strokeStyle = `rgba(255,213,213,${.55 * (1 - u) ** 4})`; g.lineWidth = Math.max(2, geo.w * .008); g.stroke(); return true; });

  // the line
  const lw = Math.max(3.6, geo.w * .0125); g.lineJoin = g.lineCap = "round"; g.lineWidth = lw; g.strokeStyle = css(BLUSH);
  const lineIn = clamp(born / .45, 0, 1), rightIn = clamp((born - 1) / .5, 0, 1);
  if (lineIn < 1) { g.beginPath(); g.moveTo(-10, geo.base); g.lineTo(lerp(-10, cx, lineIn), geo.base); g.stroke(); } else wave(now, -1, cx, geo.base, s * .78, cx + 20);
  if (rightIn > 0) wave(now, 1, cx, geo.base, s * .78, (aim.xmax - cx) * rightIn);

  // the heart
  const sq = s * (1 - clamp(press, -.25, 1) * .11) * (1 + breath * .05 * (reduced ? 0 : 1 + Math.sin(now / 420))), e = fillIn ? 1 + 1.9 * (fillIn - 1) ** 3 + .9 * (fillIn - 1) ** 2 : 0;
  if (fillIn < 1) { const n = Math.round(clamp((born - .4) / .75, 0, 1) * 240); if (n > 0) { g.beginPath(); for (let i = 0; i <= n; i++) g[i ? "lineTo" : "moveTo"](cx + OUT[i][0] * s, cy - (OUT[i][1] - CY) * s); g.stroke(); } }
  if (e > 0) {
    const lit = state === "play" || state === "lead" ? clamp(.35 + warm * .75, 0, 1) : 1; trace(cx, cy, sq * e); g.fillStyle = css(mix(mix(DUST, BLUSH, lit), [255, 255, 255], glow * .55)); g.fill();
    if (e < 1) { g.globalAlpha = e; } g.fillStyle = css(INK); g.textAlign = "center"; g.textBaseline = "alphabetic"; const w = 580 * sq, y0 = cy + CY * sq, y = v => y0 - v * w;
    // the round, drawn as one line inside the heart
    if (state === "play" || state === "end") {
      const upto = state === "end" ? 240 : clamp((now - sc.t0) / (C.seconds * 1000) * 240, 0, 240), f = .735, Q = sc.n / 240, pt = i => [cx + OUT[i][0] * sq * f, cy - (OUT[i][1] - CY - 12) * sq * f];
      const run = (on, col, width) => { g.strokeStyle = col; g.lineWidth = width; g.beginPath(); let pen = false; for (let i = 0; i < Math.floor(upto); i++) { const v = sc.q[(i * Q) | 0] > .55 || (state === "play" && i > upto - 5 && sc.now.q > .55); if (v === on) { const a = pt(i), b = pt(i + 1); if (!pen) g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); pen = true; } else pen = false; } g.stroke(); };
      run(false, "rgba(18,11,12,.2)", geo.w * .008); run(true, css(HOT), geo.w * .022);
      if (state === "play") { const a = pt(Math.min(240, Math.floor(upto))); g.fillStyle = css(HOT); g.beginPath(); g.arc(a[0], a[1], geo.w * .026, 0, 7); g.fill(); g.fillStyle = css(INK); }
    }
    const lab = (t, v) => words(t, y(v), 0, cx, `700 ${Math.max(14, w * .06)}px "Albert Sans"`);
    if (state === "start" || state === "load") { words(C.titleLines[0].toUpperCase(), y(.605), w * .185, cx); words(C.titleLines[1].toUpperCase(), y(.315), w * .355, cx); }
    else if (state === "end") { words(String(result.s), y(.425), w * .3, cx); lab(`of ${C.seconds}`, .345); }
    else if (state === "prac") {
      if (!P.on) words("READY", y(.42), w * .22, cx);
      else if (P.br) { words("BREATHE", y(.44), w * .2, cx); lab(`${P.br} of 2`, .345); }
      else if (P.mode === "hands") { words("PUSH", y(.44), w * .27, cx); }
      else { words(String(P.count), y(.43), w * .31, cx); lab(`of ${C.practice.pushes}`, .365); }
    } else { const r = sc && now - (sc.last || 0) < 1300 && sc.now.rate ? Math.round(sc.now.rate) : 0; words(state === "lead" && !r ? String(C.rate.guide) : r ? String(r) : "0", y(.45), w * .29, cx); lab(C.words.perMinute, .38); }
    g.globalAlpha = 1;
  }
  // a rose for every four seconds on the beat
  if (sprites.length) for (let i = 0; i < 15; i++) { const v = roses[i]; if (v < .04) continue; const p0 = OUT[Math.round((i + .5) * 16)], p = [p0[0] * 1.05, CY + (p0[1] - CY) * 1.05], r = geo.w * .125 * (.3 + .7 * v) * Math.min(1, v * 6) * (1 + glow * .05); g.save(); g.translate(cx + p[0] * sq, cy - (p[1] - CY) * sq); g.rotate(i * 1.7 + (1 - v) * 1.2 + (reduced ? 0 : now / 26000 * (i % 2 ? 1 : -1))); g.drawImage(sprites[i % sprites.length], -r, -r, r * 2, r * 2); g.restore(); }
};

/* ---------- input ---------- */
const busy = () => state === "lead" || state === "play" || state === "prac";
const stage = $("stage"), isBtn = e => e.target.closest && e.target.closest("button,a,input,label");
stage.addEventListener("pointerdown", e => { if (state === "end" && !body.classList.contains("ready")) return settle(800); if (busy() && !isBtn(e) && (e.pointerType !== "mouse" || e.button === 0)) tap(e.timeStamp); });
stage.addEventListener("touchstart", e => { if (busy() && !isBtn(e) && e.cancelable) e.preventDefault(); }, { passive: false });
document.addEventListener("touchmove", e => { if (!(e.target.closest && e.target.closest(".sheet")) && e.cancelable) e.preventDefault(); }, { passive: false });
["gesturestart", "dblclick", "contextmenu", "selectstart"].forEach(n => document.addEventListener(n, e => { if (!(e.target.matches && e.target.matches("input"))) e.preventDefault(); }, { passive: false }));
const isTapKey = e => e.code === "Space" || e.code === "Enter";
addEventListener("keydown", e => { if (e.code === "KeyM" && !(e.target.matches && e.target.matches("input"))) return $("mute").click(); if (state === "end" && !body.classList.contains("ready") && isTapKey(e)) { e.preventDefault(); return settle(800); } if (!busy()) return; if (e.code === "Escape") return home(); if (isTapKey(e) && !(state === "prac" && isBtn(e))) { e.preventDefault(); if (!e.repeat) tap(e.timeStamp); } }, true);
addEventListener("keyup", e => { if (busy() && isTapKey(e) && !(state === "prac" && isBtn(e))) e.preventDefault(); }, true);
document.addEventListener("visibilitychange", () => { if (document.hidden) { if (state === "lead" || state === "play") drop(); } else if (state === "prac") { awake(true); if (ac && ac.state !== "running") ac.resume(); } });
let rz; addEventListener("resize", () => { layout(!busy()); clearTimeout(rz); rz = setTimeout(() => layout(true), 250); });

/* ---------- screens ---------- */
const share = async () => {
  const t = C.words.challengeText.replace("{s}", result ? result.s : 0), url = location.href.split(/[?#]/)[0];
  if (navigator.share) { try { await navigator.share({ title: C.name, text: t, url }); return; } catch (e) { if (e.name === "AbortError") return; } }
  let ok = false; try { await navigator.clipboard.writeText(t + " " + url); ok = true; } catch (e) { const a = document.createElement("textarea"); a.value = t + " " + url; a.style.cssText = "position:fixed;top:0;opacity:0;font-size:16px;user-select:text"; body.append(a); a.select(); try { ok = document.execCommand("copy"); } catch (x) {} a.remove(); }
  toast(ok ? C.words.copied : url);
};
const claim = e => {
  e.preventDefault(); const n = $("name").value.trim(), p = $("phone").value.trim(), d = p.replace(/\D/g, ""), okN = n.length > 0, okP = d.length === 10 || (d.length === 11 && d[0] === "1");
  text("e-name", okN ? "" : "Add your name."); text("e-phone", okP ? "" : "Add a 10-digit phone number."); $("name").toggleAttribute("aria-invalid", !okN); $("phone").toggleAttribute("aria-invalid", !okP);
  if (!okN || !okP) return $(okN ? "phone" : "name").focus();
  const x = d.slice(-10); text("l-name", n); text("l-phone", `${x.slice(0, 3)} ${x.slice(3, 6)} ${x.slice(6)}`); text("l-time", new Date().toLocaleTimeString("en-CA", { hour: "numeric", minute: "2-digit" }));
  text("l-score", `${result.s} of ${C.seconds} seconds`); text("l-rate", `${result.avg} a minute`); text("l-prize", C.prize.replace(/^a /, "").replace(/^./, c => c.toUpperCase())); text("l-ok", $("ok").checked ? "Yes" : "No");
  document.activeElement.blur(); $("form").reset(); go("saw");
};

const boot = async () => {
  try { C = JSON.parse($("cfg").textContent); } catch (e) { C = {}; }
  if (location.protocol.startsWith("http")) try { C = await (await fetch("config.json")).json(); } catch (e) {}
  const c = C.colours, S = root.style, w = C.words; ["ink", "blush", "rose", "hot"].forEach(k => S.setProperty("--" + k, c[k]));
  NIGHT = c.night.map(hex); INK = hex(c.ink); BLUSH = hex(c.blush); HOT = hex(c.hot); DUST = mix(BLUSH, INK, .3); bg = NIGHT[0].slice();
  document.title = `${C.name} | ${C.business}`; text("h1", C.name); $("logo").src = C.logo; $("logo").alt = C.business;
  text("intro", w.intro); text("start", w.start); text("practice", w.practice); text("claim", w.claim); text("again", w.again); text("again2", w.again); text("share", w.challenge); text("prize", C.prize); text("consent", w.consent); text("leadh", `What ${C.business} would see`);
  document.querySelectorAll(".sm").forEach(e => { e.textContent = w.small; }); document.querySelectorAll(".psm").forEach(e => { e.textContent = w.practiceSmall; });
  w.basics.forEach(t => { const li = document.createElement("li"); li.textContent = t; $("basics").append(li); });
  $("start").onclick = $("again").onclick = $("again2").onclick = startRound; $("practice").onclick = () => go("menu"); $("menuback").onclick = $("stop").onclick = home;
  $("logo").onclick = home; $("m-hands").onclick = () => startPractice("hands"); $("m-302").onclick = () => startPractice("30");
  $("claim").onclick = () => { text("e-name", ""); text("e-phone", ""); $("form").reset(); go("claim"); }; $("back").onclick = () => { go("end"); body.classList.add("ready"); }; $("share").onclick = share; $("form").onsubmit = claim;
  $("mute").onclick = () => { muted = !muted; if (out) out.gain.value = muted ? 0 : .9; $("mute").setAttribute("aria-pressed", muted); $("mute").setAttribute("aria-label", muted ? "Turn sound on" : "Mute sound"); };
  await Promise.all([document.fonts.load('40px "League Gothic"'), document.fonts.load('700 16px "Albert Sans"')]).catch(() => {});
  home(); layout(true); requestAnimationFrame(frame);
  imgs = await Promise.all(C.roses.map(src => new Promise(r => { const i = new Image(); i.onload = () => r(i); i.onerror = () => r(null); i.src = src; }))).then(a => a.filter(Boolean)); roseR = 0; makeRoses();
};
window.KTB = { Score, get state() { return state; }, get score() { return sc; }, get result() { return result; }, get practice() { return P; }, clock: pclock, get audio() { return ac && ac.state; } };
boot();
})();
