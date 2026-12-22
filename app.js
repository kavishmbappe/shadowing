// Shadowing: one short YouTube clip, four days, about 10 minutes a day.
const $ = id => document.getElementById(id);
const DAYS = 4, KEY = "shadowing-v2", OLD = "shadowing-v1", COUNTS_AT = 3; // minutes needed for a day to count
const iso = d => [d.getFullYear(), String(d.getMonth()+1).padStart(2,"0"), String(d.getDate()).padStart(2,"0")].join("-");
const today = () => iso(new Date());
const sleep = ms => new Promise(r => setTimeout(r, ms));

// ---------- saved progress (this browser only) ----------
// log: one entry per clip per day practiced {d: date, clip, min}. Everything else on the home page is worked out from it.
// now: a session you're partway through {d, clip, at: step, ms: time practiced}
let S = {log: [], clip: null, picked: 0, goal: 5, furi: true, eng: false, now: null};
try {
  const v2 = localStorage.getItem(KEY), v1 = localStorage.getItem(OLD);
  if (v2) S = {...S, ...JSON.parse(v2)};
  else if (v1) { const o = JSON.parse(v1); S.clip = o.clip; S.furi = o.furi ?? true; S.eng = o.eng ?? false; if (o.last) S.log.push({d: o.last, clip: o.clip, min: 10}); }
} catch {}
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch {} };

// ---------- recordings (this browser only) ----------
const store = (() => {
  const open = () => new Promise((ok, no) => { const r = indexedDB.open("shadowing", 1); r.onupgradeneeded = () => r.result.createObjectStore("takes"); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  const run = async (mode, fn) => { const db = await open(); return new Promise((ok, no) => { const q = fn(db.transaction("takes", mode).objectStore("takes")); q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); }); };
  return { get: k => run("readonly", s => s.get(k)).catch(() => null), put: (k, v) => run("readwrite", s => s.put(v, k)).catch(() => null) };
})();

// ---------- the steps for each day ----------
function plan(day) {
  const rec = {name: "Record", mode: "record", text: true, how: day === 1
    ? "Read it out loud once, on your own. It's your starting point, so it doesn't need to be good."
    : day === DAYS ? "Last recording of this clip. Then hear it next to your first one." : "Read it out loud once, copying the speaker's rhythm. Then compare."};
  if (day === 1) return [
    {name: "Listen", mode: "play", reps: 2, rate: 1, text: false, how: "Just listen. Don't speak yet, and don't worry about catching everything."},
    {name: "Read", mode: "play", reps: 2, rate: 1, text: true, how: "Follow the words as they're spoken. Turn on English if you're lost."},
    {name: "Repeat", mode: "lines", reps: 3, rate: 1, text: true, how: "You hear one line, then the video stops. Say it back the same way, three times each."},
    {name: "Slow", mode: "play", reps: 3, rate: .75, text: true, how: "Now speak along, about half a second behind. It's slowed down."},
    {name: "Shadow", mode: "play", reps: 4, rate: 1, text: true, how: "Same thing at real speed. If you trip, skip ahead and catch up. Don't stop."}, rec];
  return [
    {name: "Listen", mode: "play", reps: 1, rate: 1, text: false, how: "One listen to get the voice back in your head."},
    {name: "Repeat", mode: "lines", reps: 2, rate: 1, text: true, how: "You hear one line, then the video stops. Say it back, twice each."},
    {name: "Slow", mode: "play", reps: 2, rate: .75, text: true, how: "Speak along half a second behind, slowed down."},
    {name: "Shadow", mode: "play", reps: 6, rate: 1, text: true, how: "Real speed. Copy where the voice goes up, down and pauses."},
    {name: "No text", mode: "play", reps: 5, rate: 1, text: false, how: "Shadow with the words hidden. Mumble through the parts you miss."}, rec];
}

let clips = [], clip, steps = [], at = 0, player, ready = false, run = 0, rep = 0, li = 0, urls = [], active = false, day = 1;
const start = () => clip.lines[0].s, end = () => clip.lines.at(-1).e;

// ---------- working things out from the log ----------
function status(id) {
  const dates = new Set(S.log.filter(x => x.clip === id).map(x => x.d)), n = dates.size, t = dates.has(today());
  return {done: Math.min(n, DAYS), today: t, finished: n >= DAYS, day: Math.min(t ? n : n + 1, DAYS)};
}
const practiced = () => new Set(S.log.map(x => x.d));
const minutesTotal = () => S.log.reduce((a, x) => a + x.min, 0);
const clipsDone = () => clips.filter(c => status(c.id).finished).length;
const monday = d => { const m = new Date(d.getFullYear(), d.getMonth(), d.getDate()); m.setDate(m.getDate() - (m.getDay() + 6) % 7); return m; };
const weekDates = m => Array.from({length: 7}, (_, i) => iso(new Date(m.getFullYear(), m.getMonth(), m.getDate() + i)));
const weekCount = m => { const p = practiced(); return weekDates(m).filter(d => p.has(d)).length; };
function weeksHit() { // weeks in a row at the goal; this week only adds to it, it never breaks it
  const m = monday(new Date()); let n = weekCount(m) >= S.goal ? 1 : 0;
  for (let k = 0; k < 520; k++) { m.setDate(m.getDate() - 7); if (weekCount(m) < S.goal) break; n++; }
  return n;
}
const MILES = [["First session", () => practiced().size, 1, "day"], ["First clip finished", clipsDone, 1, "clip"], ["7 days of practice", () => practiced().size, 7, "days"], ["60 minutes of practice", minutesTotal, 60, "minutes"],
  ["3 clips finished", clipsDone, 3, "clips"], ["20 days of practice", () => practiced().size, 20, "days"], ["300 minutes of practice", minutesTotal, 300, "minutes"], ["50 days of practice", () => practiced().size, 50, "days"], ["1,000 minutes of practice", minutesTotal, 1000, "minutes"]];
const earned = () => MILES.filter(m => m[1]() >= m[2]).map(m => m[0]);
// Stay on your clip until all four days are done, then move on the day after.
function current() {
  let c = clips.find(c => c.id === S.clip) || clips[0]; const st = status(c.id);
  if (st.finished && !st.today && S.picked !== today()) c = clips.find(x => !status(x.id).finished) || c;
  return c;
}

// ---------- drawing ----------
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
function ruby(text) {
  const out = []; let i = 0;
  for (const m of text.matchAll(/\[([^|\]]+)\|([^\]]+)\]/g)) { out.push(text.slice(i, m.index), el("ruby", {}, m[1], el("rt", {}, m[2]))); i = m.index + m[0].length; }
  out.push(text.slice(i)); return out;
}
const btn = (label, fn, go) => el("button", {type: "button", className: go ? "go" : "", onclick: fn}, label);
const acts = (...b) => $("acts").replaceChildren(...b);
const note = t => { $("note").hidden = !t; $("note").textContent = t || ""; };
const plural = (n, w) => `${n.toLocaleString("en")} ${w}${n === 1 ? "" : "s"}`;
const pips = st => el("span", {className: "pips", role: "img", ariaLabel: `${st.done} of ${DAYS} days done`}, ...Array.from({length: DAYS}, (_, i) => el("i", {className: i < st.done ? "on" : ""})));
const stamp = () => el("b", {className: "stamp", lang: "ja"}, "済");
function planMinutes(c, d) {
  const len = c.lines.at(-1).e - c.lines[0].s;
  return Math.round(plan(d).reduce((t, s) => t + (s.mode === "record" ? 75 : s.mode === "lines" ? c.lines.reduce((a, l) => a + (l.e - l.s) * 2.3 + .5, 0) * s.reps : (len / s.rate + 2) * s.reps) + 8, 0) / 60);
}

// ---------- home page ----------
let month = 0;
function home() {
  const c = current(), st = status(c.id), n = S.now, going = n && n.d === today() && n.clip === c.id && (n.at > 0 || n.ms > 0);
  $("hThumb").style.backgroundImage = /^[\w-]{11}$/.test(c.video) ? `url(https://i.ytimg.com/vi/${c.video}/hq720.jpg)` : "";
  $("hTitle").textContent = c.title; $("hBy").textContent = c.speaker;
  $("hPips").replaceChildren(pips(st));
  $("hState").textContent = going ? `Day ${st.day} of ${DAYS}. You stopped at ${plan(st.day)[n.at]?.name || "the start"}.` : st.today ? (st.finished ? "You finished this clip today." : `Day ${st.done} is done. Day ${st.done + 1} opens tomorrow.`) : st.finished ? "You've finished every clip. Ask Claude for more, or replay one." : `Day ${st.day} of ${DAYS}, about ${planMinutes(c, st.day)} minutes`;
  $("hGo").textContent = going ? "Keep going" : st.today || st.finished ? "Practice again" : "Start today's session";
  $("hGo").onclick = () => open(c.id);
  // this week
  const m = monday(new Date()), p = practiced(), wk = weekCount(m), left = S.goal - wk, hit = weeksHit();
  $("wHead").textContent = `${wk} of ${S.goal} days this week`;
  $("wText").textContent = left > 0 ? (wk ? `${plural(left, "more day")} to reach your goal.` : "Do one today to get this week started.") : "You hit your goal this week.";
  if (hit > 1) $("wText").textContent += ` That's ${hit} weeks in a row.`;
  $("week").replaceChildren(...weekDates(m).map((d, i) => el("li", {className: d === today() ? "now" : "", ariaLabel: ["Monday","Tuesday","Wednesday","Thursday","Friday","Saturday","Sunday"][i] + (p.has(d) ? ", practiced" : "")}, el("span", {}, "MTWTFSS"[i]), p.has(d) ? stamp() : el("b", {}))));
  $("goal").value = S.goal;
  // month card
  const now = new Date(), f = new Date(now.getFullYear(), now.getMonth() + month, 1), days = new Date(f.getFullYear(), f.getMonth() + 1, 0).getDate();
  $("mName").textContent = f.toLocaleDateString("en", {month: "long", year: "numeric"}); $("mNext").disabled = month >= 0;
  $("month").replaceChildren(...Array.from({length: (f.getDay() + 6) % 7}, () => el("li")), ...Array.from({length: days}, (_, i) => { const d = iso(new Date(f.getFullYear(), f.getMonth(), i + 1)); return el("li", {className: d === today() ? "now" : "", ariaLabel: `${i + 1}${p.has(d) ? ", practiced" : ""}`}, p.has(d) ? stamp() : el("span", {}, String(i + 1))); }));
  // totals and milestones
  $("tMin").textContent = minutesTotal().toLocaleString("en"); $("tDays").textContent = p.size; $("tClips").textContent = clipsDone();
  const got = earned(), nx = MILES.find(x => x[1]() < x[2]);
  $("nextM").hidden = !nx;
  if (nx) { $("nmName").textContent = nx[0]; $("nmNum").textContent = `${nx[1]()} of ${nx[2].toLocaleString("en")} ${nx[3]}`; $("nmBar").style.width = Math.min(100, nx[1]() / nx[2] * 100) + "%"; }
  $("got").replaceChildren(...got.map(g => el("li", {}, g))); $("got").hidden = !got.length;
  // clips
  $("clips").replaceChildren(...clips.map(k => {
    const s = status(k.id), row = el("li", {className: k.id === c.id ? "cur" : ""}, el("div", {className: "cinfo"}, el("strong", {}, k.title), el("span", {className: "soft"}, s.finished ? "Finished" : s.done ? `Day ${s.done} of ${DAYS} done` : "Not started")), pips(s), btn(s.finished ? "Replay" : k.id === c.id ? "Open" : s.done ? "Continue" : "Start", () => { S.clip = k.id; S.picked = today(); save(); open(k.id); }));
    const takes = el("div", {className: "takes"}); row.append(takes);
    if (s.done > 1) Promise.all([store.get(k.id + ":first"), store.get(k.id + ":last")]).then(([a, b]) => { if (a && b) takes.append(btn("Hear my first and latest", e => { takes.replaceChildren(take("First recording", a), take("Latest recording", b)); })); });
    return row;
  }));
}

// ---------- moving between home and a session ----------
function open(id) {
  clip = clips.find(c => c.id === id); if (S.clip !== id) { S.clip = id; save(); }
  day = status(id).day;
  steps = plan(day); at = 0;
  if (S.now && S.now.d === today() && S.now.clip === id) at = Math.min(S.now.at, steps.length - 1); else S.now = {d: today(), clip: id, at: 0, ms: 0};
  save(); drawLines();
  if (location.hash === "#session") view(); else location.hash = "session";
}
function view() {
  const inSession = location.hash === "#session";
  if (inSession && !clip) return open(current().id);
  $("home").hidden = inSession; $("session").hidden = !inSession; scrollTo(0, 0);
  if (inSession) { loadVideo(); show(); } else { halt(); stopMic(); home(); }
}
const goHome = () => { location.hash = ""; };
addEventListener("hashchange", () => { if (!takeSync()) view(); });

function draw() {
  document.body.classList.toggle("nofuri", !S.furi); document.body.classList.toggle("noen", !S.eng);
  $("furi").setAttribute("aria-pressed", S.furi); $("eng").setAttribute("aria-pressed", S.eng);
  $("title").textContent = clip.title;
  $("sub").textContent = `Day ${day} of ${DAYS}, about ${planMinutes(clip, day)} minutes`;
  $("route").replaceChildren(...steps.map((s, i) => { const b = el("button", {type: "button", className: i < at ? "done" : i === at ? "now" : "", onclick: () => { stopMic(); at = i; show(); }}, s.name); if (i === at) b.setAttribute("aria-current", "step"); return el("li", {}, b); }));
  $("credit").replaceChildren("Clip from ", el("a", {href: `https://www.youtube.com/watch?v=${clip.video}&t=${Math.floor(start())}s`, target: "_blank", rel: "noopener"}, clip.speaker + " on YouTube"));
}
function drawLines() {
  $("lines").replaceChildren(...clip.lines.map((l, i) => el("li", {}, el("button", {type: "button", title: "Play this line", onclick: () => playLine(i)}, el("span", {lang: "ja"}, ...ruby(l.ja)), el("span", {className: "en"}, l.en)))));
}
const light = i => [...$("lines").querySelectorAll("button")].forEach((b, k) => b.classList.toggle("on", k === i));
function words(show) { $("lines").hidden = $("opts").hidden = !show; $("cover").hidden = show; }

// ---------- video ----------
let playing = 0, quietUntil = 0;
const calm = () => { quietUntil = performance.now() + 1500; }; // the player can report "playing" a moment after we pause it
// Pressing play on the video itself should do the same thing as our Start button, not run the whole vlog.
function videoState(e) {
  if (e.data !== 1 || playing || $("session").hidden || !clip) return;
  player.pauseVideo();
  if (performance.now() < quietUntil || active || recorder) return;
  if (steps[at] && steps[at].mode !== "record" && !$("work").hidden && $("count").textContent !== "Done") go();
}
class Stopped extends Error {}
const check = id => { if (id !== run) throw new Stopped(); };
// YouTube may turn on its own captions, which would give away the listening parts.
const hideCaptions = () => { try { player.unloadModule("captions"); } catch {} };
// Play from a to b seconds, then pause. Resolves when b is reached.
async function play(a, b, rate, id) {
  playing = id;
  try { await playRange(a, b, rate, id); } finally { if (playing === id) playing = 0; calm(); }
}
async function playRange(a, b, rate, id) {
  player.setPlaybackRate(rate); player.seekTo(a, true); player.playVideo(); hideCaptions();
  const t0 = performance.now(); let began = false;
  for (;;) {
    await sleep(40);
    check(id);
    const t = player.getCurrentTime(), on = player.getPlayerState() === 1;
    const fresh = began || Math.abs(t - a) < 1.2 || performance.now() - t0 > 1200; // ignore the old position until the jump lands
    if (on && fresh && t >= a - 1 && t < b) { if (!began) { began = true; note(""); if (player.getPlaybackRate() !== rate) player.setPlaybackRate(rate); hideCaptions(); } light(clip.lines.findIndex(l => t >= l.s - .05 && t < l.e - .05)); }
    if ((began || (on && fresh && t < b + 5)) && t >= b - .06) break;
    if (!began && performance.now() - t0 > 3500) note("If the video hasn't started, tap play on it once. If an ad is showing, let it finish and this will carry on.");
  }
  player.pauseVideo(); light(-1);
}
async function wait(ms, id) { const t = performance.now(); while (performance.now() - t < ms) { await sleep(40); check(id); } }
const halt = () => { run++; active = false; playing = 0; calm(); if (ready) player.pauseVideo(); light(-1); };

async function playLine(i) {
  if (!ready || recorder) return;
  const s = steps[at]; halt(); const id = run;
  if (s && s.mode !== "record") idle("Keep going");
  try { await play(clip.lines[i].s, clip.lines[i].e, s?.rate || 1, id); } catch (e) { if (!(e instanceof Stopped)) throw e; }
}
// Only count time you're really practicing: not paused, not in another tab.
setInterval(() => { if ((active || recorder) && !document.hidden && S.now) { S.now.ms += 1000; if (S.now.ms % 5000 === 0) save(); } }, 1000);

// ---------- running a step ----------
function show() {
  const s = steps[at]; rep = li = 0; halt(); note(""); $("takes").replaceChildren(); $("won").hidden = true; $("work").hidden = false; draw(); words(s.text);
  if (S.now) { S.now.at = at; save(); }
  $("step").textContent = s.name; $("how").textContent = s.how; $("count").textContent = "";
  if (s.name === "Shadow") note(clip.tip);
  if (s.mode === "record") recordStep(); else idle("Start");
}
function idle(label) { acts(btn(label, go, true), btn("Skip this part", next)); }
async function go() {
  if (!ready) { note("The video is still loading. Give it a second."); return; }
  const s = steps[at]; halt(); const id = run; note(""); active = true;
  acts(btn("Pause", () => { halt(); idle("Keep going"); $("count").textContent = "Paused"; }, true), btn("Skip this part", next));
  try {
    for (; rep < s.reps; rep++) {
      if (s.mode === "lines") {
        // finish every repeat of one line before moving to the next
        for (; li < clip.lines.length * s.reps; li++) {
          const n = Math.floor(li / s.reps), l = clip.lines[n];
          $("count").textContent = `Line ${n + 1} of ${clip.lines.length}, time ${li % s.reps + 1} of ${s.reps}: listen`;
          await play(l.s, l.e, s.rate, id);
          $("count").textContent = "Your turn, say it"; light(n);
          await wait((l.e - l.s) * 1300 + 500, id);
        }
        break;
      }
      $("count").textContent = `Time ${rep + 1} of ${s.reps}`;
      await play(start(), end(), s.rate, id); await wait(1300, id);
    }
    active = false; light(-1); $("count").textContent = "Done"; acts(btn("Next: " + steps[at + 1].name, next, true), btn("Do it again", () => { rep = li = 0; go(); }));
  } catch (e) { if (!(e instanceof Stopped)) { active = false; console.error(e); note("Something went wrong with the video. Reload the page and try again."); } }
}
function next() { stopMic(); if (at < steps.length - 1) { at++; show(); } else finish(); }

// ---------- recording ----------
let recorder = null, stream = null;
const stopMic = () => { if (recorder && recorder.state !== "inactive") { recorder.onstop = null; recorder.stop(); } recorder = null; stream?.getTracks().forEach(t => t.stop()); stream = null; };
const canRecord = () => navigator.mediaDevices?.getUserMedia && window.MediaRecorder;
function recordStep() {
  if (!canRecord()) { note("This browser can't record. Say the clip out loud once instead, then finish."); acts(btn("Finish", next, true)); return; }
  acts(btn("Record", record, true), btn("Finish without recording", next));
}
async function record() {
  halt(); note(""); $("takes").replaceChildren();
  try { stream = await navigator.mediaDevices.getUserMedia({audio: true}); }
  catch { note("I couldn't use the microphone. Allow it for this site in your browser settings, or finish without recording."); return; }
  const mime = ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg"].find(m => MediaRecorder.isTypeSupported?.(m)), parts = [];
  recorder = new MediaRecorder(stream, mime ? {mimeType: mime} : {});
  recorder.ondataavailable = e => e.data.size && parts.push(e.data);
  recorder.onstop = async () => { const blob = new Blob(parts, {type: recorder.mimeType || mime}); stopMic(); await compare(blob); };
  recorder.start(); $("count").textContent = "Recording. Read it out loud.";
  acts(btn("Stop recording", () => recorder.stop(), true));
}
const take = (label, blob) => { const u = URL.createObjectURL(blob); urls.push(u); return el("div", {}, el("p", {}, label), el("audio", {controls: true, src: u, preload: "metadata"})); };
async function compare(blob) {
  const k = `${clip.id}:first`, st = status(clip.id); let first = await store.get(k);
  if ((st.day === 1 && !st.today) || !first) { await store.put(k, blob); first = null; }
  await store.put(`${clip.id}:last`, blob);
  urls.forEach(URL.revokeObjectURL); urls = [];
  $("count").textContent = "Now compare";
  $("takes").replaceChildren(take("You, just now", blob), ...(first ? [take("You, first recording", first)] : []));
  acts(btn("Finish", next, true), btn("Hear the original", () => { halt(); play(start(), end(), 1, run).catch(() => {}); }), btn("Record again", record));
}

// ---------- finishing a session ----------
function finish() {
  halt(); stopMic();
  const min = Math.round(S.now.ms / 60000), mine = S.log.find(x => x.d === today() && x.clip === clip.id);
  if (!mine && min < COUNTS_AT) {
    at = steps.length - 1; $("takes").replaceChildren(); $("count").textContent = "";
    $("step").textContent = "Not quite a session yet"; $("how").textContent = `You've practiced for ${plural(min, "minute")}. A day counts once you've done at least ${COUNTS_AT}, so your stamps mean something.`;
    acts(btn("Do the Shadow part", () => { at = steps.findIndex(s => s.name === "Shadow"); show(); }, true), btn("Home", goHome)); return;
  }
  const before = earned();
  if (mine) mine.min += min; else S.log.push({d: today(), clip: clip.id, min});
  S.now = null; save();
  const st = status(clip.id), fresh = earned().filter(x => !before.includes(x)), wk = weekCount(monday(new Date()));
  $("work").hidden = true; $("won").hidden = false; steps.length && (at = steps.length); draw(); scrollTo(0, 0);
  $("wonHead").textContent = st.finished ? "Clip finished!" : mine ? "Extra practice done" : `Day ${st.done} done`;
  $("wonText").textContent = `You practiced for ${plural(min, "minute")}. That's ${wk} of ${S.goal} days this week.`;
  $("wonNext").textContent = st.finished ? (clips.some(c => !status(c.id).finished) ? "Your next clip will be waiting tomorrow." : "That's every clip. Ask Claude to add more.") : `Day ${st.done + 1} opens tomorrow. Sleeping on it helps it stick.`;
  $("wonMiles").replaceChildren(...fresh.map(f => el("li", {}, "New milestone: " + f)));
  clip = null;
}

// ---------- moving progress between devices ----------
const pack = () => btoa(JSON.stringify({l: S.log.map(x => [x.d, x.clip, x.min]), c: S.clip, g: S.goal})).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
function merge(text) {
  try {
    const code = text.trim().split("sync=").pop(), o = JSON.parse(atob(code.replace(/-/g, "+").replace(/_/g, "/")));
    if (!Array.isArray(o.l)) return -1; let added = 0;
    for (const [d, c, m] of o.l) {
      if (!/^\d{4}-\d\d-\d\d$/.test(d) || !/^[\w-]{1,60}$/.test(c) || !(m >= 0 && m < 1000)) continue;
      const mine = S.log.find(x => x.d === d && x.clip === c);
      if (!mine) { S.log.push({d, clip: c, min: Math.round(m)}); added++; } else if (m > mine.min) { mine.min = Math.round(m); added++; }
    }
    if (added && clips.some(c => c.id === o.c)) S.clip = o.c;
    save(); return added;
  } catch { return -1; }
}
const said = n => $("syncMsg").textContent = n < 0 ? "That doesn't look like a progress link. Copy it again on the other device." : n ? `Added ${plural(n, "session")} from your other device.` : "Already up to date.";
function takeSync() { if (!location.hash.startsWith("#sync=")) return false; const n = merge(location.hash); history.replaceState(null, "", location.pathname); clip = null; view(); said(n); $("sync").open = true; return true; }
$("copy").onclick = async () => { const link = location.origin + location.pathname + "#sync=" + pack(); try { await navigator.clipboard.writeText(link); $("syncMsg").textContent = "Copied. Now paste it into this box on your other device."; } catch { $("paste").value = link; $("paste").select(); $("syncMsg").textContent = "Copy the text in the box, then paste it on your other device."; } };
$("add").onclick = () => { if (!$("paste").value.trim()) { $("syncMsg").textContent = "Paste your progress link in the box first."; return; } const n = merge($("paste").value); $("paste").value = ""; home(); said(n); };

$("furi").onclick = () => { S.furi = !S.furi; save(); draw(); };
$("eng").onclick = () => { S.eng = !S.eng; save(); draw(); };
$("goal").onchange = e => { S.goal = +e.target.value; save(); home(); };
$("mPrev").onclick = () => { month--; home(); }; $("mNext").onclick = () => { month++; home(); };
$("back").onclick = goHome; $("wonHome").onclick = goHome;
let seen = today();
document.addEventListener("visibilitychange", () => { save(); if (!document.hidden && seen !== today()) { seen = today(); if (location.hash !== "#session") home(); } });

// ---------- YouTube ----------
let asked = false, loaded = null;
function loadVideo() {
  if (ready) { if (loaded !== clip.video) { loaded = clip.video; player.cueVideoById(clip.video, start()); } return; }
  if (asked) return; asked = true;
  window.onYouTubeIframeAPIReady = () => {
    loaded = clip.video;
    player = new YT.Player("player", {videoId: loaded, playerVars: {playsinline: 1, rel: 0, start: Math.floor(start()), cc_load_policy: 0, origin: location.origin},
      events: {onApiChange: hideCaptions, onStateChange: videoState, onReady: () => { ready = true; if (clip && clip.video !== loaded) loadVideo(); }, onError: () => note("YouTube wouldn't play this video. Try another clip, or ask Claude to swap it.")}});
  };
  const s = el("script", {src: "https://www.youtube.com/iframe_api"}); s.onerror = () => { asked = false; note("YouTube didn't load. Check your connection, or turn off blockers for this site."); }; document.head.append(s);
}

(async () => {
  try { clips = await (await fetch("clips.json", {cache: "no-cache"})).json(); }
  catch { $("hTitle").textContent = "Couldn't load your clips"; $("hState").textContent = "Check your connection and reload."; return; }
  save(); if (!takeSync()) view();
})();
