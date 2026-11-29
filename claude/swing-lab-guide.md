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
| 2026-11-29 | Find the swing in two passes: a quick 10 fps scan of the whole clip (up to the last 60 s) for full-speed hand movement, then a 60 fps look at the chosen swing | Dan's first real test picked up his pre-shot routine instead of the swing. Waggles, stretches and slow practice swings are much slower than a real downswing. |
| 2026-11-29 | When there are several full-speed swings, assume the last one is the shot, with a "Try another" button to switch | Practice swings usually come before the shot |

## What's been built

First version, merged in pull request #1 on 2026-11-29:

- Record a swing or choose a video from the camera roll.
- Body tracking on every frame, on the phone.
- Set-up, top of backswing and impact found automatically.
- Playback with a skeleton and hand-path overlay, slow motion (¼× and ⅒×) and frame-by-frame steps.
- Numbers: tempo, shoulder turn, hip turn, head movement, and posture change for down-the-line videos.
- One or two plain-English tips.
- Works offline once opened with signal, about 24 MB cached.
- Tests for the swing maths (`npm test`), run with the build on every pull request.

Where things are: swing maths in `src/analysis.ts`, body tracking in `src/pose.ts`, screen and playback in `src/main.ts`, offline set-up in `vite.config.ts`.

Live address: https://djhmiller89-spec.github.io/Golf-App/ (GitHub Pages, published from `main`).

Swing detection fix (PR #2, branch `fix-swing-detection`):

- Searches the whole clip (up to the last 60 seconds) instead of only the first 15.
- Picks the real swing by its speed and ignores the pre-shot routine.
- The top of the backswing is looked for only in the 1.6 seconds before impact, so a club raised earlier can't be mistaken for it.
- Adds a Finish position and a "Wrong swing? Try another" button.
- Skips duplicate frames and filters out one-frame tracking glitches.

## Open items

- First real test (2026-11-29): the app treated Dan's pre-shot routine as the swing. PR #2 fixes this but still needs checking on a real clip. Thresholds need tuning against Dan's own videos.
- Dan's clips are too big to upload to the chat. He can share them through Google Drive instead.
- One-handed layout to be checked on a real phone. Playback controls may need to move lower on the screen.
- Ideas for later: save swings and track progress over time, compare against a previous best swing, club and ball tracking.

## Later plans: the look Dan is aiming for

Dan shared a screenshot of another golf app (2026-11-29) as inspiration for the look and feel. It's inspiration only and shouldn't be copied. The ideas to work towards, once the swing detection works well:

- Full-screen video with the skeleton drawn over it, using colour to show good and bad joints.
- A clubhead trail showing the path of the club through the swing (needs club tracking).
- Reference lines over the video, such as the spine angle and the swing plane, with angles shown.
- A timeline under the video with the swing phases marked (set-up, takeaway, top, transition, impact, finish), and one-tap buttons to jump to each.
- A tip shown on the video at the moment it applies, for example at the top.
- Controls in one-handed reach: play, slow motion, frame-by-frame and fullscreen at the bottom; tools down one side.
- An overall swing score out of 100.
- Compare two swings side by side.
- A dark theme that's easy to read outdoors.
