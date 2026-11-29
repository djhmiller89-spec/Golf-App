import "./style.css";
import { registerSW } from "virtual:pwa-register";
import { analyse, findSwingCandidates, LM, type Analysis, type PoseFrame } from "./analysis";
import { MAX_SECONDS, scanVideo } from "./pose";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const video = $<HTMLVideoElement>("video");
const canvas = $<HTMLCanvasElement>("overlay");
const ctx = canvas.getContext("2d")!;
const sections = {
  start: $("start"),
  progress: $("progress"),
  player: $("player"),
  results: $("results"),
  error: $("error"),
};

let frames: PoseFrame[] = [];
let result: Analysis | null = null;
let busy = false;
let candidates: number[] = []; // times of possible swings in the clip
let chosen = 0; // which candidate is shown

// ---------- Offline support ----------
const offlinePill = $("offline-status");
function markOfflineReady() {
  offlinePill.textContent = "Works offline";
  offlinePill.hidden = false;
}
registerSW({ immediate: true, onOfflineReady: markOfflineReady });
if (navigator.serviceWorker?.controller) markOfflineReady();
const standalone =
  window.matchMedia("(display-mode: standalone)").matches ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true;
if (!standalone) $("install").hidden = false;

// ---------- Screens ----------
function show(...names: (keyof typeof sections)[]) {
  for (const [k, el] of Object.entries(sections)) el.hidden = !names.includes(k as keyof typeof sections);
}

function showError(message: string) {
  sections.error.textContent = message;
  show("start", "error");
  busy = false;
}

function setProgress(text: string, fraction?: number) {
  $("progress-text").textContent = text;
  $("progress-bar").style.width = `${Math.round((fraction ?? 0) * 100)}%`;
}

// ---------- Loading a video ----------
for (const id of ["record", "choose"]) {
  $<HTMLInputElement>(id).addEventListener("change", (e) => {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = "";
    if (file) void run(file);
  });
}

$("again").addEventListener("click", () => {
  video.pause();
  show("start");
});

function loadVideo(file: File): Promise<void> {
  return new Promise((resolve, reject) => {
    if (video.src) URL.revokeObjectURL(video.src);
    video.onloadeddata = () => resolve();
    video.onerror = () => reject(new Error("This video format can't be played on this device."));
    video.src = URL.createObjectURL(file);
    video.load();
  });
}

async function run(file: File) {
  if (busy) return;
  busy = true;
  result = null;
  frames = [];
  show("progress", "player");
  setProgress("Opening video…");
  try {
    await loadVideo(file);
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    $("stage").style.aspectRatio = `${video.videoWidth} / ${video.videoHeight}`;

    setProgress("Loading body tracking…");
    const end = video.duration;
    const start = Math.max(0, end - MAX_SECONDS);
    // Pass 1: a quick look through the whole clip to find the full-speed swings.
    const coarse = await scanVideo(video, start, end, 10, (f) =>
      setProgress(`Finding your swing… ${Math.round(f * 100)}%`, f * 0.5),
    );
    candidates = findSwingCandidates(coarse, video.videoWidth / video.videoHeight);
    if (coarse.length < 5 || candidates.length === 0) {
      showError("Couldn't see a golfer in this video. Make sure your whole body is in shot and the light is good.");
      return;
    }
    // The shot is usually the last full swing; practice swings come before it.
    chosen = candidates.length - 1;
    await analyseCandidate();
  } catch (err) {
    console.error(err);
    showError(err instanceof Error ? err.message : "Something went wrong analysing this video.");
  } finally {
    busy = false;
  }
}

/** Pass 2: a close look, frame by frame, at the chosen swing. */
async function analyseCandidate() {
  const c = candidates[chosen];
  show("progress", "player");
  frames = [];
  result = null;
  frames = await scanVideo(video, c - 2.6, Math.min(video.duration, c + 1.6), 60, (f) =>
    setProgress(`Analysing your swing… ${Math.round(f * 100)}%`, 0.5 + f * 0.5),
  );
  if (frames.length < 10) throw new Error("Lost sight of you during the swing. Try filming with your whole body in shot.");
  result = analyse(frames, video.videoWidth / video.videoHeight, c);
  renderResults(result);
  show("player", "results");
  if (video.duration > MAX_SECONDS) {
    $("tips").insertAdjacentHTML("beforeend", `<li>Only the last ${MAX_SECONDS} seconds were searched for a swing.</li>`);
  }
  const other = $<HTMLButtonElement>("other-swing");
  other.hidden = candidates.length < 2;
  other.textContent = `Wrong swing? Try another (${candidates.length} found)`;
  busy = false;
  jumpTo("address");
}

$("other-swing").addEventListener("click", async () => {
  if (busy || candidates.length < 2) return;
  busy = true;
  chosen = (chosen - 1 + candidates.length) % candidates.length;
  try {
    await analyseCandidate();
  } catch (err) {
    showError(err instanceof Error ? err.message : "Something went wrong analysing this video.");
  } finally {
    busy = false;
  }
});

// ---------- Results ----------
function renderResults(r: Analysis) {
  const m = r.metrics;
  $("view").textContent = r.view === "face-on" ? "Face-on" : "Down the line";
  const rows: [string, string, string][] = [
    ["Tempo", `${m.tempo.toFixed(1)} : 1`, `Backswing ${m.backswingSecs.toFixed(2)}s, downswing ${m.downswingSecs.toFixed(2)}s. Good players are often near 3 : 1.`],
    ["Shoulder turn", `${Math.round(m.shoulderTurn)}°`, "Set-up to top. Around 90° is typical for a full swing."],
    ["Hip turn", `${Math.round(m.hipTurn)}°`, "Set-up to top. Around 45° is typical."],
    ["Head movement", `${Math.round(m.headMoveCm)} cm`, "Set-up to impact. Under 10 cm is steady."],
  ];
  if (r.view === "down-the-line") {
    rows.push([
      "Posture change",
      `${m.spineAngleChange > 0 ? "+" : ""}${Math.round(m.spineAngleChange)}°`,
      "How much more upright you are at impact than at set-up. Near 0° is ideal.",
    ]);
  }
  $("metrics").innerHTML = rows
    .map(([label, value, note]) => `<div class="metric"><div class="label">${label}</div><div class="value">${value}</div><div class="note">${note}</div></div>`)
    .join("");
  $("tips").innerHTML = r.tips.map((t) => `<li>${t}</li>`).join("");
}

// ---------- Playback ----------
const playBtn = $<HTMLButtonElement>("play");
const speed = $<HTMLSelectElement>("speed");
const frameStep = () => (frames.length > 1 ? (frames[frames.length - 1].t - frames[0].t) / (frames.length - 1) : 1 / 30);

playBtn.addEventListener("click", () => {
  if (busy) return;
  if (video.paused) {
    if (video.ended || video.currentTime >= Math.min(video.duration, MAX_SECONDS) - 0.05) video.currentTime = 0;
    video.playbackRate = Number(speed.value);
    void video.play();
  } else video.pause();
});
speed.addEventListener("change", () => (video.playbackRate = Number(speed.value)));
video.addEventListener("play", () => (playBtn.textContent = "⏸"));
video.addEventListener("pause", () => (playBtn.textContent = "▶"));
$("back").addEventListener("click", () => stepFrames(-1));
$("fwd").addEventListener("click", () => stepFrames(1));
function stepFrames(n: number) {
  if (busy) return;
  video.pause();
  video.currentTime = Math.max(0, Math.min(video.duration, video.currentTime + n * frameStep()));
}

document.querySelectorAll<HTMLButtonElement>(".keys button").forEach((b) =>
  b.addEventListener("click", () => jumpTo(b.dataset.key as keyof Analysis["keyFrames"])),
);
function jumpTo(key: keyof Analysis["keyFrames"]) {
  if (!result || busy) return;
  video.pause();
  video.currentTime = frames[result.keyFrames[key]].t;
  document.querySelectorAll<HTMLButtonElement>(".keys button").forEach((b) => b.classList.toggle("active", b.dataset.key === key));
}

function nearestFrame(t: number): number {
  let lo = 0;
  let hi = frames.length - 1;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (frames[m].t < t) lo = m + 1;
    else hi = m;
  }
  if (lo > 0 && Math.abs(frames[lo - 1].t - t) < Math.abs(frames[lo].t - t)) lo--;
  return lo;
}

const BONES: [number, number][] = [
  [LM.leftShoulder, LM.rightShoulder],
  [LM.leftShoulder, LM.leftElbow],
  [LM.leftElbow, LM.leftWrist],
  [LM.rightShoulder, LM.rightElbow],
  [LM.rightElbow, LM.rightWrist],
  [LM.leftShoulder, LM.leftHip],
  [LM.rightShoulder, LM.rightHip],
  [LM.leftHip, LM.rightHip],
  [LM.leftHip, LM.leftKnee],
  [LM.leftKnee, LM.leftAnkle],
  [LM.rightHip, LM.rightKnee],
  [LM.rightKnee, LM.rightAnkle],
];

function draw() {
  requestAnimationFrame(draw);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (frames.length === 0 || busy) return;
  const W = canvas.width;
  const H = canvas.height;
  const idx = nearestFrame(video.currentTime);
  const f = frames[idx];
  if (Math.abs(f.t - video.currentTime) > 0.15) return;
  const lw = Math.max(2, W / 200);

  // Hand path from set-up to now
  if (result) {
    const start = result.keyFrames.address;
    ctx.strokeStyle = "rgba(255, 210, 0, 0.9)";
    ctx.lineWidth = lw;
    ctx.beginPath();
    for (let i = start; i <= idx; i++) {
      const p = frames[i].image;
      const x = ((p[LM.leftWrist].x + p[LM.rightWrist].x) / 2) * W;
      const y = ((p[LM.leftWrist].y + p[LM.rightWrist].y) / 2) * H;
      if (i === start) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  // Skeleton
  ctx.strokeStyle = "rgba(0, 255, 140, 0.95)";
  ctx.lineWidth = lw * 1.5;
  ctx.lineCap = "round";
  ctx.beginPath();
  for (const [a, b] of BONES) {
    ctx.moveTo(f.image[a].x * W, f.image[a].y * H);
    ctx.lineTo(f.image[b].x * W, f.image[b].y * H);
  }
  ctx.stroke();
  ctx.fillStyle = "#fff";
  for (const i of [LM.nose, ...BONES.flat()]) {
    ctx.beginPath();
    ctx.arc(f.image[i].x * W, f.image[i].y * H, lw * 1.6, 0, Math.PI * 2);
    ctx.fill();
  }
}
requestAnimationFrame(draw);
