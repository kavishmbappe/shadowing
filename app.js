// Shadowing: one short YouTube clip, four days, about 10 minutes a day.
const $ = id => document.getElementById(id);
const DAYS = 4, KEY = "shadowing-v1";
const today = () => { const d = new Date(); return [d.getFullYear(), String(d.getMonth()+1).padStart(2,"0"), String(d.getDate()).padStart(2,"0")].join("-"); };
const sleep = ms => new Promise(r => setTimeout(r, ms));

// ---------- saved progress (this browser only) ----------
let S = {clip: null, day: 1, last: null, sessions: 0, furi: true, eng: false};
try { S = {...S, ...JSON.parse(localStorage.getItem(KEY) || "{}")}; } catch {}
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

let clips = [], clip, steps = [], at = 0, player, ready = false, run = 0, rep = 0, li = 0, practice = false, urls = [];
const start = () => clip.lines[0].s, end = () => clip.lines.at(-1).e;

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
function minutes() {
  const len = end() - start();
  return Math.round(steps.reduce((t, s) => t + (s.mode === "record" ? 75 : s.mode === "lines" ? clip.lines.reduce((a, l) => a + (l.e - l.s) * 2.3 + .5, 0) * s.reps : (len / s.rate + 2) * s.reps) + 8, 0) / 60);
}
function draw() {
  document.body.classList.toggle("nofuri", !S.furi); document.body.classList.toggle("noen", !S.eng);
  $("furi").setAttribute("aria-pressed", S.furi); $("eng").setAttribute("aria-pressed", S.eng);
  $("title").textContent = clip.title;
  $("sub").textContent = `Day ${S.day} of ${DAYS}, about ${minutes()} minutes`;
  $("days").setAttribute("aria-label", `Day ${S.day} of ${DAYS}`);
  const doneToday = S.last === today();
  $("days").replaceChildren(...Array.from({length: DAYS}, (_, i) => el("span", {className: i + 1 < S.day || (i + 1 === S.day && doneToday) ? "done" : i + 1 === S.day ? "now" : ""}, String(i + 1))));
  $("route").replaceChildren(...steps.map((s, i) => el("li", {className: i < at ? "done" : i === at ? "now" : ""}, s.name)));
  $("credit").replaceChildren("Clip from ", el("a", {href: `https://www.youtube.com/watch?v=${clip.video}&t=${Math.floor(start())}s`, target: "_blank", rel: "noopener"}, clip.speaker + " on YouTube"), `. Sessions done: ${S.sessions}`);
  $("skip").hidden = clips.length < 2;
}
function drawLines() {
  $("lines").replaceChildren(...clip.lines.map((l, i) => el("li", {}, el("button", {type: "button", title: "Play this line", onclick: () => playLine(i)}, el("span", {lang: "ja"}, ...ruby(l.ja)), el("span", {className: "en"}, l.en)))));
}
const light = i => [...$("lines").querySelectorAll("button")].forEach((b, k) => b.classList.toggle("on", k === i));
function words(show) { $("lines").hidden = $("opts").hidden = !show; $("cover").hidden = show; }

// ---------- video ----------
class Stopped extends Error {}
const check = id => { if (id !== run) throw new Stopped(); };
// YouTube may turn on its own captions, which would give away the listening parts.
const hideCaptions = () => { try { player.unloadModule("captions"); } catch {} };
// Play from a to b seconds, then pause. Resolves when b is reached.
async function play(a, b, rate, id) {
  player.setPlaybackRate(rate); player.seekTo(a, true); player.playVideo();
  const t0 = performance.now(); let began = false;
  for (;;) {
    await sleep(40);
    check(id);
    const t = player.getCurrentTime(), playing = player.getPlayerState() === 1;
    const fresh = began || Math.abs(t - a) < 1.2 || performance.now() - t0 > 1200; // ignore the old position until the jump lands
    if (playing && fresh && t >= a - 1 && t < b) { if (!began) { began = true; note(""); if (player.getPlaybackRate() !== rate) player.setPlaybackRate(rate); hideCaptions(); } light(clip.lines.findIndex(l => t >= l.s - .05 && t < l.e - .05)); }
    if ((began || (playing && fresh && t < b + 5)) && t >= b - .06) break;
    if (!began && performance.now() - t0 > 3500) note("If the video hasn't started, tap play on it once. If an ad is showing, let it finish and this will carry on.");
  }
  player.pauseVideo(); light(-1);
}
async function wait(ms, id) { const t = performance.now(); while (performance.now() - t < ms) { await sleep(40); check(id); } }
const halt = () => { run++; if (ready) player.pauseVideo(); light(-1); };

async function playLine(i) {
  if (!ready || recorder) return;
  const s = steps[at]; halt(); const id = run;
  if (s && s.mode !== "record" && at < steps.length) idle("Keep going");
  try { await play(clip.lines[i].s, clip.lines[i].e, s?.rate || 1, id); } catch (e) { if (!(e instanceof Stopped)) throw e; }
}

// ---------- running a step ----------
function show() {
  const s = steps[at]; rep = li = 0; halt(); note(""); $("takes").replaceChildren(); draw(); words(s.text);
  $("step").textContent = s.name; $("how").textContent = s.how; $("count").textContent = "";
  if (s.name === "Shadow") note(clip.tip);
  if (s.mode === "record") recordStep(); else idle("Start");
}
function idle(label) { acts(btn(label, go, true), btn(at < steps.length - 1 ? "Skip this part" : "Finish", next)); }
async function go() {
  if (!ready) { note("The video is still loading. Give it a second."); return; }
  const s = steps[at]; halt(); const id = run; note("");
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
    light(-1); $("count").textContent = "Done"; acts(btn("Next: " + steps[at + 1].name, next, true), btn("Do it again", () => { rep = li = 0; go(); }));
  } catch (e) { if (!(e instanceof Stopped)) { console.error(e); note("Something went wrong with the video. Reload the page and try again."); } }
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
  const k = `${clip.id}:first`; let first = await store.get(k);
  if (!practice && (S.day === 1 || !first)) { await store.put(k, blob); first = null; }
  urls.forEach(URL.revokeObjectURL); urls = [];
  $("count").textContent = "Now compare";
  $("takes").replaceChildren(take("You, just now", blob), ...(first ? [take("You, first recording", first)] : []));
  acts(btn("Finish", next, true), btn("Hear the original", () => { halt(); play(start(), end(), 1, run).catch(() => {}); }), btn("Record again", record));
}

// ---------- finishing a day ----------
function finish() {
  halt(); stopMic();
  if (!practice) { S.sessions++; S.last = today(); save(); }
  doneScreen();
}
function doneScreen() {
  practice = true; at = steps.length; draw(); note(""); words(true); $("takes").replaceChildren(); $("count").textContent = "";
  const n = clips.findIndex(c => c.id === clip.id), more = clips[n + 1];
  $("step").textContent = "Done for today";
  $("how").textContent = S.day < DAYS ? `Come back tomorrow for day ${S.day + 1} of this clip. The night in between helps it stick.`
    : more ? `That's this clip finished. Tomorrow you start "${more.title}".` : "That's every clip finished. Ask Claude to add more to your shadowing site.";
  acts(btn("Practice again", () => { at = 0; show(); }));
}
// A new calendar day moves you to the next day, or to the next clip after day 4.
function rollover() {
  if (!S.last || S.last === today()) return;
  if (S.day < DAYS) S.day++; else { const n = clips.findIndex(c => c.id === S.clip); if (n + 1 < clips.length) S.clip = clips[n + 1].id; S.day = 1; }
  S.last = null; save();
}
function load() {
  clip = clips.find(c => c.id === S.clip) || clips[0]; if (S.clip !== clip.id) { S.clip = clip.id; S.day = 1; S.last = null; save(); }
  steps = plan(S.day); at = 0; drawLines();
  practice = S.last === today(); if (practice) doneScreen(); else show();
}
$("furi").onclick = () => { S.furi = !S.furi; save(); draw(); };
$("eng").onclick = () => { S.eng = !S.eng; save(); draw(); };
$("skip").onclick = () => { halt(); stopMic(); const n = clips.findIndex(c => c.id === clip.id), old = clip.video; S.clip = clips[(n + 1) % clips.length].id; S.day = 1; S.last = null; save(); load(); if (ready && old !== clip.video) player.cueVideoById(clip.video, start()); };
document.addEventListener("visibilitychange", () => { if (!document.hidden && S.last && S.last !== today()) { rollover(); load(); } });

(async () => {
  try { clips = await (await fetch("clips.json", {cache: "no-cache"})).json(); }
  catch { $("title").textContent = "Couldn't load your clips"; $("sub").textContent = "Check your connection and reload."; return; }
  rollover(); load();
  window.onYouTubeIframeAPIReady = () => {
    player = new YT.Player("player", {videoId: clip.video, playerVars: {playsinline: 1, rel: 0, start: Math.floor(start()), cc_load_policy: 0, origin: location.origin},
      events: {onReady: () => { ready = true; }, onError: () => note("YouTube wouldn't play this video. Try the next clip, or ask Claude to swap it.")}});
  };
  const s = el("script", {src: "https://www.youtube.com/iframe_api"}); s.onerror = () => note("YouTube didn't load. Check your connection, or turn off blockers for this site."); document.head.append(s);
})();
