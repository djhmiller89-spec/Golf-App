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
    const done = () => {
      video.removeEventListener("seeked", done);
      resolve();
    };
    video.addEventListener("seeked", done);
    video.currentTime = t;
  });
}

export const MAX_SECONDS = 15;

/** Steps through the video and returns the pose in every frame where a person was found. */
export async function trackVideo(
  video: HTMLVideoElement,
  onProgress: (fraction: number) => void,
): Promise<PoseFrame[]> {
  await loadPoseModel();
  const lm = landmarker!;
  const duration = Math.min(video.duration, MAX_SECONDS);
  // Short clips get finer sampling so fast downswings are not missed.
  const fps = duration <= 6 ? 60 : 30;
  const step = 1 / fps;
  const frames: PoseFrame[] = [];

  video.pause();
  for (let t = 0; t < duration; t += step) {
    await seek(video, t);
    clock += 34;
    const r = lm.detectForVideo(video, clock);
    if (r.landmarks.length > 0) {
      frames.push({
        t: video.currentTime,
        image: r.landmarks[0].map((p) => ({ x: p.x, y: p.y, visibility: p.visibility })),
        world: r.worldLandmarks[0].map((p) => ({ x: p.x, y: p.y, z: p.z })),
      });
    }
    onProgress(t / duration);
  }
  onProgress(1);
  return frames;
}
