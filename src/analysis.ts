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

/**
 * Finds address, top of backswing and impact.
 * - Impact: where the hands are lowest around the fastest hand movement.
 * - Top: where the hands are highest before impact.
 * - Address: the last moment the hands were still before the backswing.
 */
export function findKeyFrames(frames: PoseFrame[], aspect: number): KeyFrames {
  if (frames.length < 10) throw new Error("Not enough frames with a golfer in them.");

  const ref = frames[0];
  const scale = dist(ref.image[LM.leftShoulder], ref.image[LM.rightShoulder], aspect) || 0.1;
  const hy = smooth(frames.map((f) => hands(f).y), 1);
  const hx = smooth(frames.map((f) => hands(f).x), 1);

  // Hand speed in shoulder widths per second
  const speed = frames.map((f, i) => {
    if (i === 0) return 0;
    const dt = f.t - frames[i - 1].t || 1 / 30;
    const d = Math.hypot((hx[i] - hx[i - 1]) * aspect, hy[i] - hy[i - 1]);
    return d / scale / dt;
  });
  const sp = smooth(speed, 2);

  let peak = 0;
  for (let i = 1; i < sp.length; i++) if (sp[i] > sp[peak]) peak = i;

  // Lowest hands near peak speed (image y grows downwards)
  const win = Math.max(3, Math.round(frames.length * 0.05));
  let impact = peak;
  for (let i = Math.max(1, peak - win); i <= Math.min(frames.length - 1, peak + win); i++) {
    if (hy[i] > hy[impact]) impact = i;
  }

  // Highest hands before impact
  let top = 0;
  for (let i = 0; i < impact; i++) if (hy[i] < hy[top]) top = i;
  if (top === 0 && impact > 2) top = Math.floor(impact / 2);

  // Walk back from the top until the hands are low again and still.
  // (The hands also pause at the top, so stillness alone is not enough.)
  const stillThreshold = Math.max(0.6, sp[peak] * 0.06);
  const lowEnough = hy[top] + 0.75 * (hy[impact] - hy[top]);
  let address = 0;
  for (let i = top - 1; i > 0; i--) {
    if (hy[i] >= lowEnough && sp[i] < stillThreshold) {
      address = i;
      break;
    }
  }

  return { address, top, impact };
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

export function analyse(frames: PoseFrame[], aspect: number): Analysis {
  const keyFrames = findKeyFrames(frames, aspect);
  const view = detectView(frames[keyFrames.address], aspect);
  const metrics = computeMetrics(frames, keyFrames, view, aspect);
  return { view, keyFrames, metrics, tips: makeTips(metrics, view) };
}
