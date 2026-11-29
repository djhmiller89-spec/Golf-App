// Checks the swing maths against a made-up swing with known answers.
import { test } from "node:test";
import assert from "node:assert/strict";
import { analyse, LM, type PoseFrame, type Point2, type Point3 } from "../src/analysis.ts";

const FPS = 60;
const ASPECT = 9 / 16; // portrait phone video

/** A face-on swing: still for 0.5s, backswing 0.9s, downswing 0.3s, follow-through 0.6s. */
function syntheticSwing(): PoseFrame[] {
  const frames: PoseFrame[] = [];
  const address = 0.5, top = 1.4, impact = 1.7, end = 2.3;
  for (let i = 0; i <= end * FPS; i++) {
    const t = i / FPS;
    // progress of the backswing (0 at address, 1 at top, back to 0 at impact)
    let p: number;
    if (t < address) p = 0;
    else if (t < top) p = (1 - Math.cos(((t - address) / (top - address)) * Math.PI)) / 2;
    else if (t < impact) p = 1 - ((t - top) / (impact - top)) ** 2;
    else p = Math.min(1, ((t - impact) / 0.4) ** 1.5) * 0.9; // follow-through
    const handY = 0.62 - 0.4 * p;
    const handX = 0.5 + (t < impact ? 0.12 : -0.12) * p;

    const shoulderYaw = (t <= impact ? p : 0) * (Math.PI / 2); // 90 degrees at top
    const hipYaw = (t <= impact ? p : 0) * (Math.PI / 4); // 45 degrees at top

    const image: Point2[] = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 1 }));
    const world: Point3[] = Array.from({ length: 33 }, () => ({ x: 0, y: 0, z: 0 }));
    const halfSh = 0.19, halfHip = 0.15; // metres
    const shW = 0.22 / 2; // normalised half-width across the frame (x)

    world[LM.leftShoulder] = { x: -halfSh * Math.cos(shoulderYaw), y: -0.5, z: -halfSh * Math.sin(shoulderYaw) };
    world[LM.rightShoulder] = { x: halfSh * Math.cos(shoulderYaw), y: -0.5, z: halfSh * Math.sin(shoulderYaw) };
    world[LM.leftHip] = { x: -halfHip * Math.cos(hipYaw), y: 0, z: -halfHip * Math.sin(hipYaw) };
    world[LM.rightHip] = { x: halfHip * Math.cos(hipYaw), y: 0, z: halfHip * Math.sin(hipYaw) };

    image[LM.leftShoulder] = { x: 0.5 - shW * Math.cos(shoulderYaw), y: 0.35 };
    image[LM.rightShoulder] = { x: 0.5 + shW * Math.cos(shoulderYaw), y: 0.35 };
    image[LM.leftHip] = { x: 0.5 - 0.08 * Math.cos(hipYaw), y: 0.55 };
    image[LM.rightHip] = { x: 0.5 + 0.08 * Math.cos(hipYaw), y: 0.55 };
    image[LM.nose] = { x: 0.5, y: 0.25 };
    image[LM.leftWrist] = { x: handX - 0.01, y: handY };
    image[LM.rightWrist] = { x: handX + 0.01, y: handY };
    frames.push({ t, image, world });
  }
  return frames;
}

test("finds the key positions of a swing", () => {
  const frames = syntheticSwing();
  const r = analyse(frames, ASPECT);
  const tAddr = frames[r.keyFrames.address].t;
  const tTop = frames[r.keyFrames.top].t;
  const tImp = frames[r.keyFrames.impact].t;
  assert.ok(Math.abs(tAddr - 0.5) < 0.1, `address at ${tAddr}`);
  assert.ok(Math.abs(tTop - 1.4) < 0.05, `top at ${tTop}`);
  assert.ok(Math.abs(tImp - 1.7) < 0.05, `impact at ${tImp}`);
});

test("measures turn and tempo", () => {
  const r = analyse(syntheticSwing(), ASPECT);
  assert.equal(r.view, "face-on");
  assert.ok(Math.abs(r.metrics.shoulderTurn - 90) < 5, `shoulders ${r.metrics.shoulderTurn}`);
  assert.ok(Math.abs(r.metrics.hipTurn - 45) < 5, `hips ${r.metrics.hipTurn}`);
  assert.ok(Math.abs(r.metrics.tempo - 3) < 0.5, `tempo ${r.metrics.tempo}`);
  assert.ok(r.metrics.headMoveCm < 1, `head ${r.metrics.headMoveCm}`);
});

test("a good swing gets no warnings", () => {
  const r = analyse(syntheticSwing(), ASPECT);
  assert.deepEqual(r.tips, ["Nothing major stood out in this swing. Nice work."]);
});
