# Swing Lab

Before changing anything, read [claude/swing-lab-guide.md](claude/swing-lab-guide.md).

A phone web app that analyses a golf swing from a video, entirely on the phone. It works with no signal once it's added to the home screen.

## What it does

1. Record a swing, or pick a video from the camera roll.
2. Google's MediaPipe pose tracking finds the golfer's body in every frame, on the device.
3. It finds set-up, the top of the backswing and impact automatically.
4. It shows a skeleton and hand path over the video, with slow motion and frame-by-frame controls.
5. It works out tempo, shoulder turn, hip turn, head movement and (down the line) posture change, and gives one or two tips.

Numbers are camera estimates, best used to compare your own swings over time.

## How it's built

- Vite + TypeScript, no framework.
- `@mediapipe/tasks-vision` Pose Landmarker (full model in `public/models`). The WebAssembly files are copied into `public/wasm` on `npm install`.
- `vite-plugin-pwa` caches the app and model so it works offline.
- Swing logic is in `src/analysis.ts`, with tests in `tests/`.
- GitHub Actions tests and builds every pull request, and publishes `main` to GitHub Pages.

## Developing

```
npm install
npm run dev     # local dev server
npm test        # swing-analysis tests
npm run build   # production build in dist/
```
