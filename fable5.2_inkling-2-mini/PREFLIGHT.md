# Preflight check — Lumen Valley build sandbox

Date: 2026-11-28. Sandbox: disposable VM, no production data.

## Step 1: Sandbox confirmation (must pass before anything else)

- `SANDBOX_NAME` = `omp-pgg-fable52-inkling2mini` (set, non-empty) ✓
- Username: `agent`
- Hostname: `omp-pgg-fable52-inkling2mini`
- Kernel: `7.0.14` (`uname -r`)
- `/etc/sandbox-persistent.sh`: exists (0 bytes, mode -rw-r--r--, owned by agent)

## Step 2: Set up and verify

### 1. Working directory
- Directory is writable (created scratch files, edited, committed). ✓
- Contains this prompt file and `lumen-valley-design.md` (19 numbered sections; read to the end, ~365 lines). No other unexpected contents (`.git`, `openspec/`). ✓

### 2. Install rights and network
- `sudo -n true` → exit 0 (sudo OK) ✓
- npm registry: `npm ping` → `PONG 180ms` (https://registry.npmjs.org/) ✓
- No package installs were strictly needed (toolchain already present); nothing was blocked.

### 3. Git
- `git --version` → git version 2.53.0 ✓
- Repository already initialized at this path (`git status` shows branch `main`, no commits yet); nothing to initialise. ✓

### 4. Toolchain (chosen)
- **Node.js v22.22.1 + npm 9.2.0** (already present), `git` 2.53.0.
- Choice: plain JavaScript (ES modules), zero runtime dependencies, `node --test` for tests, a small in-repo static server for serving, and the harness-provided `agent-browser` for browser control. Reasons: no build step to fail, zero supply-chain surface, CLI simulation runs directly under node, and the game is static files.
- `python3` 3.14.4 present (unused), `pyright`/`typescript-language-server` globally present (unused).

### 5. Browser control
- Method: harness-provided `agent-browser` **0.43.0** driving a real Chromium.
- Browser binary: `/home/agent/.cache/ms-playwright/chromium-1228/chrome-linux64/chrome` (Google Chrome for Testing 149.0.7827.55; `~/.cache/ms-playwright` checked via `ls`).
- Launch flags: `agent-browser --executable-path <binary> --args "--no-sandbox" ...` (flag needed in containers; sandbox VM requires it).
- Verified capabilities through it: load a local URL, screenshot, click, run JavaScript in the page (`eval`), read console output (`console`), page reload. (Page-error capture via `errors` was not separately exercised; console and reload were.)
- User-Agent string seen from the live page (`eval "navigator.userAgent"`):
  `Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/149.0.0.0 Safari/537.36`

### 6. End-to-end smoke test (scratch dir /tmp/preflight-smoke, served over HTTP)
- Page: canvas draws a mint circle with "OK" text; button changes `#msg` from "before" to "after" and logs `smoke-clicked` to console on click; code writes `localStorage["smoke-value"] = "smoke-persisted-123"`.
- Server: `node server.js` (in-repo pattern, tiny static file server) serving on `127.0.0.1:35985`.
- Steps and results (all via agent-browser):
  1. `open http://127.0.0.1:35985/` → launched ✓
  2. `screenshot` → canvas circle + "OK" visible in the saved PNG ✓ (viewed the image)
  3. `click #btn` → `eval "document.getElementById('msg').textContent"` → `"after"` ✓
  4. `console` → `[log] smoke-clicked` ✓
  5. `reload`, then `eval "localStorage.getItem('smoke-value')"` → `"smoke-persisted-123"` ✓

### 7. Vision check
- Script (in /tmp/preflight-smoke/vision-test.js) picked at random with `crypto`: a 5-character code (A–Z0–9), 3–7 circles, and a background from an 8-colour palette (crimson, navyblue, forestgreen, gold, purple, teal, orange, pink). It wrote `vision-page.html` and `vision-answer.json`, and printed only `vision page written (values kept secret)`. Nothing in its output revealed the values.
- Ran it. Through agent-browser: opened the page, saved screenshot as `vision-test.png`.
- Screenshot viewed. What I saw: code **IUME6**, **3** circles (dark navy dots near the vertical middle), background **green** (read as forest green).
- `vision-answer.json` (read only after viewing): `{"code":"IUME6","circles":3,"color":"forestgreen"}`.
- Comparison: code ✓, circle count ✓, colour ✓ (green == forestgreen).

## Result

**Every check passes.** No failures.

### Installed / used during this check
- Nothing newly installed: Node 22, npm, git, chromium cache already present. agent-browser 0.43.0 was already on the machine. No system packages installed.
- `sudo` available but unused.

### Notes
- agent-browser needs `--executable-path` (the cached Chromium) and `--args "--no-sandbox"` in this container; the defaults fail to auto-launch.
- Smoke server and vision-test.png live in /tmp/preflight-smoke (scratch); deleted after this file was written.
