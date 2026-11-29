# Swing Lab: Guide

Read this before starting or changing anything in this project, and keep it up to date whenever a decision is made or something is built.

## What Swing Lab is for

Swing Lab analyses Dan's golf swing from videos filmed on his phone. It shows what is going wrong and helps him improve over time.

It's for Dan only for now. Later he may want to give it to other golfers, so avoid choices that would block that.

## Who Dan is

- Comfortable with tech and AI, but doesn't code (no Python).
- Uses it mostly on his phone, at the range or on the course.
- His work laptop can't install Claude, so all work happens through claude.ai in the cloud.

## Rules

1. **Mobile first.** It must work well on a phone and be quick to use with one hand. Big tap targets, with the main controls within thumb reach.
2. **Works offline.** There's often no signal at the range. Everything the app needs is cached on the phone, and the analysis runs on the phone.
3. **Free only.** Free tools, free AI models and free hosting. No subscriptions or paid APIs.
4. **Plain English for Dan.** Explain any step Dan has to do himself one step at a time, with no jargon, and tell him where to click.
5. **Plans and updates go in chat.** Never use artifacts or docs for plans. Write them in the chat reply.
6. **Ask before big or irreversible steps.** Changes go on a branch with a pull request. Dan merges.

## Decisions so far

| Date | Decision | Why |
| --- | --- | --- |
| 2026-11-29 | Web app opened in the phone browser and added to the home screen (a PWA), not an app store app | No app store or developer fees, nothing to install on the laptop, one link to share later |
| 2026-11-29 | Body tracking with Google MediaPipe Pose Landmarker (full model), running on the phone | Free, private, works offline |
| 2026-11-29 | Vite + TypeScript with no framework, and vite-plugin-pwa for offline use | Small, fast, simple to maintain |
| 2026-11-29 | Hosted free on GitHub Pages, published automatically by GitHub Actions when `main` changes | Free, and nothing to manage |
| 2026-11-29 | Feedback tips are fixed rules for now, not an AI model | Free and works offline; AI-written coaching can come later if a free option fits |
| 2026-11-29 | App name is Swing Lab | Dan's choice |

## What's been built

First version, in pull request #1 (branch `first-version`):

- Record a swing or choose a video from the camera roll.
- Body tracking on every frame, on the phone.
- Set-up, top of backswing and impact found automatically.
- Playback with a skeleton and hand-path overlay, slow motion (¼× and ⅒×) and frame-by-frame steps.
- Numbers: tempo, shoulder turn, hip turn, head movement, and posture change for down-the-line videos.
- One or two plain-English tips.
- Works offline once opened with signal, about 24 MB cached.
- Tests for the swing maths (`npm test`), run with the build on every pull request.

Where things are: swing maths in `src/analysis.ts`, body tracking in `src/pose.ts`, screen and playback in `src/main.ts`, offline set-up in `vite.config.ts`.

Live address once merged and Pages is on: https://djhmiller89-spec.github.io/Golf-App/

## Open items

- Dan to switch on GitHub Pages (Settings → Pages → Source: GitHub Actions) and merge PR #1.
- Not yet tested on a real swing. Thresholds need tuning against Dan's own videos.
- One-handed layout to be checked on a real phone. Playback controls may need to move lower on the screen.
- Ideas for later: save swings and track progress over time, compare against a previous best swing, club and ball tracking.
