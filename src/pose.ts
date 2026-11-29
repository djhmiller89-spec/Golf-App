// Runs MediaPipe pose tracking over a video, entirely on the device.
import { FilesetResolver, PoseLandmarker } from "@mediapipe/tasks-vision";
import type { PoseFrame } from "./analysis";

const BASE = import.meta.env.BASE_URL;
let landmarker: PoseLandmarker | null = null;
// MediaPipe needs timestamps that only ever go up, across every video analysed.
let clock = 0;

async function create(delegate: "GPU" | "CPU"): Promise<PoseLandmarker> {
  const fileset = await FilesetResolver.forVisionTasks(`${BASE}wasm`);
  return PoseLandmarker.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: `${BASE}models/pose_landmarker_full.task`, delegate },
    runningMode: "VIDEO",
    numPoses: 1,
    minPoseDetectionConfidence: 0.5,
    minTrackingConfidence: 0.5,
  });
}

export async function loadPoseModel(): Promise<void> {
  if (landmarker) return;
  try {
    landmarker = await create("GPU");
  } catch {
    landmarker = await create("CPU");
  }
}

function seek(video: HTMLVideoElement, t: number): Promise<void> {
  return new Promise((resolve) => {
    video.addEventListener("seeked", () => resolve(), { once: true });
    video.currentTime = t;
  });
}

// A tiny copy of each frame, used to spot when a seek shows the same frame as
// before (a 30 fps video sampled at 60 fps). Duplicates are skipped so they
// aren't analysed twice and don't fake a pause in the motion.
const thumb = document.createElement("canvas");
thumb.width = 24;
thumb.height = 24;
const thumbCtx = thumb.getContext("2d", { willReadFrequently: true })!;

function fingerprint(video: HTMLVideoElement): string {
  thumbCtx.drawImage(video, 0, 0, thumb.width, thumb.height);
  const px = thumbCtx.getImageData(0, 0, thumb.width, thumb.height).data;
  let h = 0;
  for (let i = 0; i < px.length; i += 4) h = (h * 31 + px[i] + px[i + 1] * 7 + px[i + 2] * 13) | 0;
  return String(h);
}

/** Tracks the body at `fps` between `start` and `end` seconds. */
export async function scanVideo(
  video: HTMLVideoElement,
  start: number,
  end: number,
  fps: number,
  onProgress: (fraction: number) => void,
): Promise<PoseFrame[]> {
  await loadPoseModel();
  const lm = landmarker!;
  const frames: PoseFrame[] = [];
  const step = 1 / fps;
  let last = "";

  video.pause();
  for (let t = Math.max(0, start); t < end; t += step) {
    await seek(video, t);
    onProgress((t - start) / (end - start));
    const fp = fingerprint(video);
    if (fp === last) continue;
    last = fp;
    clock += 34;
    const r = lm.detectForVideo(video, clock);
    if (r.landmarks.length > 0) {
      frames.push({
        t: video.currentTime,
        image: r.landmarks[0].map((p) => ({ x: p.x, y: p.y, visibility: p.visibility })),
        world: r.worldLandmarks[0].map((p) => ({ x: p.x, y: p.y, z: p.z })),
      });
    }
  }
  onProgress(1);
  return frames;
}

/** Longest clip searched for a swing. Longer clips use their last 60 seconds. */
export const MAX_SECONDS = 60;
