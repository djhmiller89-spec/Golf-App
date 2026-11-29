// Swing analysis: finds the key positions and works out the numbers from pose data.
// Pure functions with no browser dependencies, so they can be unit tested.

export interface Point2 {
  x: number; // 0..1 across the frame
  y: number; // 0..1 down the frame
  visibility?: number;
}

export interface Point3 {
  x: number; // metres, hip-centred
  y: number;
  z: number;
}

export interface PoseFrame {
  t: number; // seconds into the video
  image: Point2[]; // 33 landmarks, normalised to the frame
  world: Point3[]; // 33 landmarks, metres
}

export type View = "face-on" | "down-the-line";

export interface KeyFrames {
  address: number; // index into frames
  top: number;
  impact: number;
  finish: number;
}

export interface Metrics {
  shoulderTurn: number; // degrees, address to top
  hipTurn: number; // degrees, address to top
  tempo: number; // backswing time / downswing time
  backswingSecs: number;
  downswingSecs: number;
  headMoveCm: number; // address to impact, approximate
  spineAngleChange: number; // degrees, address to impact (positive = more upright)
}

export interface Analysis {
  view: View;
  keyFrames: KeyFrames;
  metrics: Metrics;
  tips: string[];
}

// MediaPipe landmark indices
export const LM = {
  nose: 0,
  leftShoulder: 11,
  rightShoulder: 12,
  leftElbow: 13,
  rightElbow: 14,
  leftWrist: 15,
  rightWrist: 16,
  leftHip: 23,
  rightHip: 24,
  leftKnee: 25,
  rightKnee: 26,
  leftAnkle: 27,
  rightAnkle: 28,
} as const;

// An average adult's shoulder width (joint to joint), used to turn
// "shoulder widths" into rough centimetres.
const SHOULDER_WIDTH_CM = 38;

const mid = (a: Point2, b: Point2): Point2 => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

/** Distance between two points in pixels-ish units, correcting for the frame's shape. */
function dist(a: Point2, b: Point2, aspect: number): number {
  return Math.hypot((a.x - b.x) * aspect, a.y - b.y);
}

function hands(f: PoseFrame): Point2 {
  return mid(f.image[LM.leftWrist], f.image[LM.rightWrist]);
}

function smooth(values: number[], radius: number): number[] {
  return values.map((_, i) => {
    let sum = 0;
    let n = 0;
    for (let j = Math.max(0, i - radius); j <= Math.min(values.length - 1, i + radius); j++) {
      sum += values[j];
      n++;
    }
    return sum / n;
  });
}

/** Angle in degrees of a body line seen from above (x-z plane), using 3D world points. */
function yaw(a: Point3, b: Point3): number {
  return (Math.atan2(b.z - a.z, b.x - a.x) * 180) / Math.PI;
}

function angleDiff(a: number, b: number): number {
  let d = b - a;
  while (d > 180) d -= 360;
  while (d < -180) d += 360;
  return Math.abs(d);
}

/**
 * Turn of a body line between two frames. Uses the 3D estimate, and the 2D
 * narrowing of the line as a cross-check when filmed face-on, taking the larger
 * of the two because MediaPipe's depth estimate tends to under-read big turns.
 */
function turn(
  from: PoseFrame,
  to: PoseFrame,
  a: number,
  b: number,
  view: View,
  aspect: number,
): number {
  const turn3d = angleDiff(yaw(from.world[a], from.world[b]), yaw(to.world[a], to.world[b]));
  if (view !== "face-on") return turn3d;
  const w0 = dist(from.image[a], from.image[b], aspect);
  const w1 = dist(to.image[a], to.image[b], aspect);
  if (w0 <= 0) return turn3d;
  const turn2d = (Math.acos(Math.min(1, w1 / w0)) * 180) / Math.PI;
  return Math.max(turn3d, turn2d);
}

/** Lean of the spine from vertical in degrees (2D). */
function spineAngle(f: PoseFrame, aspect: number): number {
  const hip = mid(f.image[LM.leftHip], f.image[LM.rightHip]);
  const sh = mid(f.image[LM.leftShoulder], f.image[LM.rightShoulder]);
  const dx = (sh.x - hip.x) * aspect;
  const dy = hip.y - sh.y; // up is positive
  return (Math.atan2(Math.abs(dx), dy) * 180) / Math.PI;
}

export function detectView(f: PoseFrame, aspect: number): View {
  const shoulderW = dist(f.image[LM.leftShoulder], f.image[LM.rightShoulder], aspect);
  const hip = mid(f.image[LM.leftHip], f.image[LM.rightHip]);
  const sh = mid(f.image[LM.leftShoulder], f.image[LM.rightShoulder]);
  const torso = dist(hip, sh, aspect);
  // Face-on, shoulders look wide compared with the torso; down the line, they overlap.
  return torso > 0 && shoulderW / torso > 0.45 ? "face-on" : "down-the-line";
}

function median(values: number[], radius: number): number[] {
  return values.map((_, i) => {
    const w = values.slice(Math.max(0, i - radius), Math.min(values.length, i + radius + 1)).sort((a, b) => a - b);
    return w[w.length >> 1];
  });
}

/** Hip-to-shoulder length: a body ruler that stays steady from any camera angle. */
function torsoLength(f: PoseFrame, aspect: number): number {
  return dist(
    mid(f.image[LM.leftHip], f.image[LM.rightHip]),
    mid(f.image[LM.leftShoulder], f.image[LM.rightShoulder]),
    aspect,
  );
}

interface HandTrack {
  x: number[];
  y: number[];
  speed: number[]; // torso lengths per second
}

/**
 * Hand position and speed for every frame. A median filter removes single-frame
 * glitches (a wrist briefly jumping to the wrong place) before speed is measured.
 */
function trackHands(frames: PoseFrame[], aspect: number, fine: boolean): HandTrack {
  const torsos = frames.map((f) => torsoLength(f, aspect)).sort((a, b) => a - b);
  const scale = torsos[torsos.length >> 1] || 0.2;
  // On a quick low-frame-rate scan a downswing spans only a few frames, so smoothing
  // would flatten it; only the glitch filter is used there.
  const clean = (v: number[]) => (fine ? smooth(median(v, 2), 1) : median(v, 1));
  const x = clean(frames.map((f) => hands(f).x));
  const y = clean(frames.map((f) => hands(f).y));
  const raw = frames.map((f, i) => {
    if (i === 0) return 0;
    const dt = Math.max(1 / 240, f.t - frames[i - 1].t);
    return Math.hypot((x[i] - x[i - 1]) * aspect, y[i] - y[i - 1]) / scale / dt;
  });
  return { x, y, speed: fine ? smooth(raw, 1) : raw };
}

/** Index of the frame closest to time t. */
function frameAt(frames: PoseFrame[], t: number): number {
  let best = 0;
  for (let i = 1; i < frames.length; i++) if (Math.abs(frames[i].t - t) < Math.abs(frames[best].t - t)) best = i;
  return best;
}

/**
 * Finds the moments in a clip that look like full-speed swings: the fastest hand
 * movements, at least 2 seconds apart and at least 60% as fast as the fastest.
 * Waggles, practice takeaways and walking about are much slower than a real
 * downswing, so they drop out. Returns times in seconds, in clip order.
 */
export function findSwingCandidates(frames: PoseFrame[], aspect: number): number[] {
  if (frames.length < 5) return [];
  const { speed } = trackHands(frames, aspect, false);
  const max = Math.max(...speed);
  if (max <= 0) return [];
  const peaks = speed
    .map((s, i) => ({ s, i }))
    .filter(({ s, i }) => s >= 0.6 * max && s >= (speed[i - 1] ?? 0) && s >= (speed[i + 1] ?? 0))
    .sort((a, b) => b.s - a.s);
  const chosen: number[] = [];
  for (const p of peaks) {
    const t = frames[p.i].t;
    if (chosen.every((c) => Math.abs(c - t) >= 2)) chosen.push(t);
  }
  return chosen.sort((a, b) => a - b);
}

/**
 * Finds set-up, top of backswing, impact and finish for the swing nearest `around`
 * (seconds), or the fastest swing in the frames if no time is given.
 * - Impact: lowest hands right around the fastest hand movement.
 * - Top: highest hands in the 1.6 seconds before impact (never earlier, so a
 *   club raised during the pre-shot routine can't be mistaken for the top).
 * - Set-up: walking back from the top, the last moment the hands were low and still.
 * - Finish: highest hands in the 1.5 seconds after impact.
 */
export function findKeyFrames(frames: PoseFrame[], aspect: number, around?: number): KeyFrames {
  if (frames.length < 10) throw new Error("Not enough frames with a golfer in them.");
  const { y, speed } = trackHands(frames, aspect, true);
  const t = (i: number) => frames[i].t;
  const inRange = (i: number, from: number, to: number) => t(i) >= from && t(i) <= to;

  let peak = -1;
  for (let i = 1; i < frames.length; i++) {
    if (around !== undefined && Math.abs(t(i) - around) > 0.6) continue;
    if (peak < 0 || speed[i] > speed[peak]) peak = i;
  }
  if (peak < 0) peak = around !== undefined ? frameAt(frames, around) : 0;

  // Impact: lowest hands (image y grows downwards) within 0.12s of peak speed
  let impact = peak;
  for (let i = 0; i < frames.length; i++) {
    if (inRange(i, t(peak) - 0.12, t(peak) + 0.12) && y[i] > y[impact]) impact = i;
  }

  // Top: highest hands in the window before impact
  let top = -1;
  for (let i = 0; i < impact; i++) {
    if (!inRange(i, t(impact) - 1.6, t(impact) - 0.1)) continue;
    if (top < 0 || y[i] < y[top]) top = i;
  }
  if (top < 0) top = Math.max(0, impact - 1);

  // Set-up: hands back near impact height and still, within 3s before the top.
  // (The hands also pause at the top, so stillness alone is not enough.)
  const stillThreshold = Math.max(0.5, speed[peak] * 0.05);
  const lowEnough = y[top] + 0.75 * (y[impact] - y[top]);
  let address = -1;
  for (let i = top - 1; i >= 0 && t(i) >= t(top) - 3; i--) {
    if (y[i] >= lowEnough && speed[i] < stillThreshold) {
      address = i;
      break;
    }
  }
  if (address < 0) {
    // Never fully still: take the lowest hands in the 1.5s before the top
    address = top;
    for (let i = top - 1; i >= 0 && t(i) >= t(top) - 1.5; i--) if (y[i] > y[address]) address = i;
  }

  // Finish: highest hands after impact
  let finish = impact;
  for (let i = impact + 1; i < frames.length && t(i) <= t(impact) + 1.5; i++) if (y[i] < y[finish]) finish = i;

  return { address, top, impact, finish };
}

export function computeMetrics(frames: PoseFrame[], k: KeyFrames, view: View, aspect: number): Metrics {
  const a = frames[k.address];
  const t = frames[k.top];
  const i = frames[k.impact];

  const backswingSecs = t.t - a.t;
  const downswingSecs = i.t - t.t;

  const scale = dist(a.image[LM.leftShoulder], a.image[LM.rightShoulder], aspect);
  const headMove = dist(a.image[LM.nose], i.image[LM.nose], aspect);
  // Down the line the shoulders overlap, so use the hip-to-shoulder length (about 1.3x shoulder width) as the ruler instead.
  const torso = dist(
    mid(a.image[LM.leftHip], a.image[LM.rightHip]),
    mid(a.image[LM.leftShoulder], a.image[LM.rightShoulder]),
    aspect,
  );
  const ruler = view === "face-on" ? scale : torso / 1.3;
  const headMoveCm = ruler > 0 ? (headMove / ruler) * SHOULDER_WIDTH_CM : 0;

  return {
    shoulderTurn: turn(a, t, LM.leftShoulder, LM.rightShoulder, view, aspect),
    hipTurn: turn(a, t, LM.leftHip, LM.rightHip, view, aspect),
    tempo: downswingSecs > 0 ? backswingSecs / downswingSecs : 0,
    backswingSecs,
    downswingSecs,
    headMoveCm,
    spineAngleChange: spineAngle(a, aspect) - spineAngle(i, aspect),
  };
}

export function makeTips(m: Metrics, view: View): string[] {
  const tips: { priority: number; text: string }[] = [];

  if (m.tempo > 0 && m.tempo < 2.3) {
    tips.push({
      priority: 2,
      text: `Your tempo is ${m.tempo.toFixed(1)} to 1, which is quick from the top. Good players are usually near 3 to 1. Try counting "one, two" on the way back and "three" on the way down.`,
    });
  } else if (m.tempo > 4) {
    tips.push({
      priority: 3,
      text: `Your tempo is ${m.tempo.toFixed(1)} to 1, so the backswing is slow compared with the downswing. A slightly quicker, smoother takeaway often helps rhythm.`,
    });
  }

  if (m.headMoveCm > 10) {
    tips.push({
      priority: 1,
      text: `Your head moves about ${Math.round(m.headMoveCm)} cm between set-up and impact. Try to keep it steadier, for example by picturing your head against a wall.`,
    });
  }

  if (m.shoulderTurn < 75) {
    tips.push({
      priority: 2,
      text: `Your shoulders turn about ${Math.round(m.shoulderTurn)}° on the backswing. Aim for around 90°, with your back facing the target at the top.`,
    });
  }

  if (m.shoulderTurn - m.hipTurn < 25 && m.shoulderTurn > 0) {
    tips.push({
      priority: 3,
      text: `Your hips turn nearly as much as your shoulders (${Math.round(m.hipTurn)}° against ${Math.round(m.shoulderTurn)}°). Keeping the hips a little quieter on the backswing builds more coil.`,
    });
  }

  if (view === "down-the-line" && m.spineAngleChange > 8) {
    tips.push({
      priority: 1,
      text: `You stand up by about ${Math.round(m.spineAngleChange)}° through impact. Try to keep your chest down and your bottom back, as at set-up.`,
    });
  }

  tips.sort((x, y) => x.priority - y.priority);
  const out = tips.slice(0, 2).map((t) => t.text);
  if (out.length === 0) out.push("Nothing major stood out in this swing. Nice work.");
  return out;
}

export function analyse(frames: PoseFrame[], aspect: number, around?: number): Analysis {
  const keyFrames = findKeyFrames(frames, aspect, around);
  const view = detectView(frames[keyFrames.address], aspect);
  const metrics = computeMetrics(frames, keyFrames, view, aspect);
  return { view, keyFrames, metrics, tips: makeTips(metrics, view) };
}
