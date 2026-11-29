// Checks the swing maths against made-up clips with known answers.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  analyse,
  findSwingCandidates,
  LM,
  type PoseFrame,
  type Point2,
  type Point3,
} from "../src/analysis.ts";

const ASPECT = 9 / 16; // portrait phone video

interface Body {
  handX: number;
  handY: number; // 0.62 = hands at address, lower number = higher up
  shoulderYaw: number; // radians
  hipYaw: number;
}

const ADDRESS: Body = { handX: 0.5, handY: 0.62, shoulderYaw: 0, hipYaw: 0 };

/** A full swing: backswing, downswing, follow-through, hold the finish, then slowly lower the club. */
function swing(local: number, pace = 1): Body {
  const back = 0.9 / pace, down = 0.3 / pace, through = 0.4 / pace, hold = 0.6 / pace, lower = 1.2;
  let p: number;
  let after = false;
  if (local < back) p = (1 - Math.cos((local / back) * Math.PI)) / 2;
  else if (local < back + down) p = 1 - ((local - back) / down) ** 2;
  else {
    after = true;
    const l = Math.max(0, local - back - down);
    if (l < through) p = (l / through) ** 1.5 * 0.9;
    else if (l < through + hold) p = 0.9;
    else p = 0.9 * (1 + Math.cos((Math.min(1, (l - through - hold) / lower)) * Math.PI)) / 2;
  }
  return {
    handX: 0.5 + (after ? -0.12 : 0.12) * p,
    handY: 0.62 - 0.4 * p,
    shoulderYaw: after ? 0 : p * (Math.PI / 2), // 90 degrees at the top
    hipYaw: after ? 0 : p * (Math.PI / 4), // 45 degrees at the top
  };
}

type Segment = { secs: number; body: (local: number) => Body };
const still = (secs: number): Segment => ({ secs, body: () => ADDRESS });
const waggle = (secs: number): Segment => ({
  secs,
  body: (l) => ({ ...ADDRESS, handX: 0.5 + 0.03 * Math.sin(l * 2 * Math.PI * 1.5) }),
});
/** Slowly lifting the club overhead to stretch, then lowering it. */
const stretch = (secs: number): Segment => ({
  secs,
  body: (l) => ({ ...ADDRESS, handY: 0.62 - 0.5 * Math.sin((l / secs) * Math.PI) }),
});
const fullSwing = (pace = 1): Segment => ({ secs: 2.2 / pace + 1.2, body: (l) => swing(l, pace) });

function makeFrame(t: number, b: Body): PoseFrame {
  const image: Point2[] = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 1 }));
  const world: Point3[] = Array.from({ length: 33 }, () => ({ x: 0, y: 0, z: 0 }));
  const halfSh = 0.19, halfHip = 0.15; // metres
  const shW = 0.11; // half shoulder width across the frame
  const { shoulderYaw: s, hipYaw: h } = b;
  world[LM.leftShoulder] = { x: -halfSh * Math.cos(s), y: -0.5, z: -halfSh * Math.sin(s) };
  world[LM.rightShoulder] = { x: halfSh * Math.cos(s), y: -0.5, z: halfSh * Math.sin(s) };
  world[LM.leftHip] = { x: -halfHip * Math.cos(h), y: 0, z: -halfHip * Math.sin(h) };
  world[LM.rightHip] = { x: halfHip * Math.cos(h), y: 0, z: halfHip * Math.sin(h) };
  image[LM.leftShoulder] = { x: 0.5 - shW * Math.cos(s), y: 0.35 };
  image[LM.rightShoulder] = { x: 0.5 + shW * Math.cos(s), y: 0.35 };
  image[LM.leftHip] = { x: 0.5 - 0.08 * Math.cos(h), y: 0.55 };
  image[LM.rightHip] = { x: 0.5 + 0.08 * Math.cos(h), y: 0.55 };
  image[LM.nose] = { x: 0.5, y: 0.25 };
  image[LM.leftWrist] = { x: b.handX - 0.01, y: b.handY };
  image[LM.rightWrist] = { x: b.handX + 0.01, y: b.handY };
  return { t, image, world };
}

/** Builds a clip from segments, sampled at `fps`, from `from` to `to` seconds. */
function clip(segments: Segment[], fps: number, from = 0, to = Infinity): PoseFrame[] {
  const total = segments.reduce((s, x) => s + x.secs, 0);
  const frames: PoseFrame[] = [];
  for (let i = Math.ceil(from * fps); i / fps <= Math.min(total, to); i++) {
    const t = i / fps;
    let start = 0;
    for (const seg of segments) {
      if (t < start + seg.secs || seg === segments[segments.length - 1]) {
        frames.push(makeFrame(t, seg.body(t - start)));
        break;
      }
      start += seg.secs;
    }
  }
  return frames;
}

/** Runs the app's two passes: a 10 fps search, then 60 fps around the chosen swing. */
function runApp(segments: Segment[]) {
  const coarse = clip(segments, 10);
  const candidates = findSwingCandidates(coarse, ASPECT);
  const c = candidates[candidates.length - 1];
  const fine = clip(segments, 60, c - 2.6, c + 1.6);
  const r = analyse(fine, ASPECT, c);
  const at = (k: keyof typeof r.keyFrames) => fine[r.keyFrames[k]].t;
  return { r, candidates, at };
}

test("a simple swing: key positions, turn and tempo", () => {
  // still 0.5s, backswing 0.5-1.4, top 1.4, impact 1.7
  const { r, at } = runApp([still(0.5), fullSwing(), still(0.5)]);
  assert.ok(Math.abs(at("address") - 0.5) < 0.1, `address at ${at("address")}`);
  assert.ok(Math.abs(at("top") - 1.4) < 0.05, `top at ${at("top")}`);
  assert.ok(Math.abs(at("impact") - 1.7) < 0.05, `impact at ${at("impact")}`);
  assert.ok(at("finish") > 1.9, `finish at ${at("finish")}`);
  assert.equal(r.view, "face-on");
  assert.ok(Math.abs(r.metrics.shoulderTurn - 90) < 5, `shoulders ${r.metrics.shoulderTurn}`);
  assert.ok(Math.abs(r.metrics.hipTurn - 45) < 5, `hips ${r.metrics.hipTurn}`);
  assert.ok(Math.abs(r.metrics.tempo - 3) < 0.5, `tempo ${r.metrics.tempo}`);
  assert.deepEqual(r.tips, ["Nothing major stood out in this swing. Nice work."]);
});

test("ignores a pre-shot routine: stretch overhead, waggles, then the swing", () => {
  // stretch 0-3, still 3-4, waggle 4-6, still 6-7, swing starts at 7: top 7.9, impact 8.2
  const { candidates, at } = runApp([stretch(3), still(1), waggle(2), still(1), fullSwing(), still(1)]);
  assert.equal(candidates.length, 1, `candidates ${candidates}`);
  assert.ok(Math.abs(at("address") - 7) < 0.15, `address at ${at("address")}`);
  assert.ok(Math.abs(at("top") - 7.9) < 0.05, `top at ${at("top")}`);
  assert.ok(Math.abs(at("impact") - 8.2) < 0.05, `impact at ${at("impact")}`);
});

test("a slow practice swing is not mistaken for the shot", () => {
  // practice swing at half pace 1-6.6, still, real swing starts at 8.6: impact 9.8
  const { candidates, at } = runApp([still(1), fullSwing(0.5), still(2), fullSwing(), still(1)]);
  assert.equal(candidates.length, 1, `candidates ${candidates}`);
  assert.ok(Math.abs(at("impact") - 9.8) < 0.05, `impact at ${at("impact")}`);
});

test("with a full-speed practice swing, both are found and the last is the shot", () => {
  // practice swing 1-4.4 (impact 2.2), real swing 7.4-10.8 (impact 8.6)
  const { candidates, at } = runApp([still(1), fullSwing(), still(3), fullSwing(), still(1)]);
  assert.equal(candidates.length, 2, `candidates ${candidates}`);
  assert.ok(Math.abs(at("impact") - 8.6) < 0.05, `impact at ${at("impact")}`);
});

test("a one-frame tracking glitch doesn't count as a swing", () => {
  const segments = [still(2), waggle(2), still(1), fullSwing(), still(1)];
  const coarse = clip(segments, 10);
  // Wrists jump across the frame for a single frame during the waggle
  coarse[30].image[LM.leftWrist] = { x: 0.1, y: 0.1 };
  coarse[30].image[LM.rightWrist] = { x: 0.1, y: 0.1 };
  const candidates = findSwingCandidates(coarse, ASPECT);
  assert.equal(candidates.length, 1, `candidates ${candidates}`);
  assert.ok(candidates[0] > 5, `swing found at ${candidates[0]}`);
});
