// Copies MediaPipe's WebAssembly files into public/ so the app can run with no internet.
import { cpSync, mkdirSync } from "node:fs";
const src = "node_modules/@mediapipe/tasks-vision/wasm";
const dest = "public/wasm";
mkdirSync(dest, { recursive: true });
for (const f of ["vision_wasm_internal.js", "vision_wasm_internal.wasm"]) {
  cpSync(`${src}/${f}`, `${dest}/${f}`);
}
console.log("Copied MediaPipe wasm to public/wasm");
