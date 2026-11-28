# Preflight report

**Result: ALL CHECKS PASS.** Proceeding to Part 2.

Date: 2026-11-28.

## Step 1: Sandbox identity

| Item | Value | How it was checked |
|---|---|---|
| `SANDBOX_NAME` | `claude-pgg-fable52-opus55` (set, non-empty): **PASS** | `echo "SANDBOX_NAME=[${SANDBOX_NAME}]"` |
| Username | `agent` | `whoami` |
| Hostname | `claude-pgg-fable52-opus55` | `uname -n` (the `hostname` binary is not installed) |
| Kernel | `Linux 7.0.14 #1 SMP PREEMPT Wed Oct 28 08:40:56 UTC 2026 x86_64` | `uname -a` |
| `/etc/sandbox-persistent.sh` | exists (0 bytes) | `ls -la /etc/sandbox-persistent.sh` |
| OS | Docker Hardened Images (Debian) 13 | `/etc/os-release` |
| Workspace mode | direct (no `/run/sandbox/source`) | `[ -d /run/sandbox/source ]` |

## Step 2: Setup and verification

### 1. Working directory: PASS
- `touch .wtest && rm .wtest` printed `writable`.
- At the start it held only `grid-game-prompt-sandbox-predesigned.md` and `lumen-valley-design.md` (`ls -la`).
- I read the whole design document: 365 lines; `grep -c '^## [0-9]'` gives `19`; the last section is "## 19. Out of scope", ending "Real place names, real companies, real prices".

### 2. Install rights and network: PASS (one host blocked, fixed inside the sandbox)
- `sudo apt-get update` reached `deb.debian.org`, `debian-security` and `dhi.io`.
- `sudo apt-get install -y nodejs-24 npm-12 chromium fonts-dejavu-core fonts-noto-core` succeeded.
- npm registry: `npm view vite version` returned `8.4.0`, and `npm install` succeeded.
- **Blocked host:** `cdn.playwright.dev` returned `HTTP 403 "Approval required for cdn.playwright.dev:443."` (seen via `DEBUG=pw:install npx playwright install chromium`). Playwright therefore could not download its own Chrome for Testing build.
  - **Fix inside the sandbox:** installed Debian's `chromium` package (a real Chromium/Blink engine) and pointed Playwright at it with `executablePath: '/usr/bin/chromium'`.
  - This is the same engine family Playwright normally drives. Everything required below (load, screenshot, mouse, keyboard, JS eval, console, page errors) was verified against it, so nothing is lost.

### 3. Git: PASS
- `git --version` gives `git version 2.47.3`.
- `git init` created the repository in the working directory.

### 4. Toolchain: PASS
**Choice:** TypeScript, built and served by Vite; Vitest for tests; tsx to run the headless simulation and balance scripts from the command line.

**Reasons:**
- One language for both the browser game and the headless simulation, so the same simulation module runs under Node for balance runs and under the browser for play.
- Vite gives a one-command dev server and a static production build.
- Type checking matters for a simulation with many interacting state fields.

| Tool | Version | Command |
|---|---|---|
| Node.js | v24.22.3 | `node --version` |
| npm | 12.2.3 | `npm --version` |
| TypeScript | 7.0.2 | `npx tsc --version` |
| Vite | 8.4.0 | `npx vite --version` |
| Vitest | 5.1.2 | `npx vitest --version` |
| esbuild | 0.28.2 (install script approved via `npm install-scripts approve esbuild`) | `npx esbuild --version` |
| tsx | 4.23.15 | package.json |
| Playwright | 1.65.1 | `npx playwright --version` |
| Chromium | 156.0.8078.114 (Debian) | `chromium --version` |

### 5. Browser control: PASS
- **Method:** Playwright 1.65.1 (Node), `chromium.launch({ executablePath: '/usr/bin/chromium' })`, headless.
- **User-agent:** `Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/156.0.0.0 Safari/537.36`
- Verified in the smoke test below: load URL, screenshot, mouse click (`page.click`, `page.mouse.click`), keyboard (`page.keyboard.press('Tab')`), JS eval (`2+3 = 5`), console capture, and page-error capture. A deliberate `throw new Error('deliberate-test-error')` was captured by the `pageerror` handler.

### 6. End-to-end smoke test: PASS
- **Scratch directory:** `preflight-smoke/`, containing an `index.html` and a `src/main.ts`. The page has a canvas that draws an orange circle, a button that changes `#t` from "before" to "after" and logs `button-clicked-ok`, and code that writes `localStorage['smoke'] = 'value-12345'` when it is not already set.
- **Build:** `npx vite build preflight-smoke --outDir dist` (the real Vite build path) gave `✓ built in 123ms`.
- **Serve:** `npx vite preview preflight-smoke --outDir dist --port 4173`. `curl http://localhost:4173/` returned the built HTML.
- **Drive:** `node preflight-smoke/drive.mjs`. Output:
  ```
  UA: Mozilla/5.0 (X11; Linux x86_64) ... HeadlessChrome/156.0.0.0 Safari/537.36
  text before: before
  text after: after
  eval 2+3 = 5
  localStorage before/after reload: value-12345 value-12345 SURVIVED
  console messages: ["Failed to load resource: the server responded with a status of 404 (Not Found)","button-clicked-ok"]
  page errors: []
  ```
  The 404 is the browser's automatic request for `/favicon.ico`, which the smoke page does not provide.
- **Screenshot:** `smoke.png` was taken and viewed. It shows the orange circle, the "Click" button and the text "before".

### 7. Vision: PASS
- **Script:** `preflight-smoke/vision.mjs` uses `crypto.randomInt` to pick:
  - a 5-character `[A-Z0-9]` code;
  - 3 to 7 circles;
  - a background from 8 named colours (red, green, blue, yellow, purple, orange, black, pink).

  It renders the page in Chromium, saves `vision-test.png`, writes `vision-answer.json`, and prints nothing.
- **What I saw**, written to this file before the answer was read:

  | Item | Seen |
  |---|---|
  | Code | **LV24G** |
  | Circles | **4** |
  | Background | **orange** |

- **Answer file** (`cat vision-answer.json`, read afterwards): `{"code":"LV24G","circles":4,"background":"orange"}`
- **Comparison:** code matches, circle count matches, colour matches.

## Installed

- **apt:** `nodejs-24` (24.22.3), `npm-12` (12.2.3), `chromium` (156.0.8078.114) plus its dependencies, `fonts-dejavu-core`, `fonts-noto-core`.
- **npm (devDependencies):** `typescript`, `vite`, `vitest`, `tsx`, `playwright`, `@types/node`.
- **Not installed:** Playwright's bundled browser, because the download host was blocked (see check 2).

## Cleanup
The scratch files (`preflight-smoke/`, `vision-test.png`, `vision-answer.json`) were deleted after the checks, and the preview server was stopped.
