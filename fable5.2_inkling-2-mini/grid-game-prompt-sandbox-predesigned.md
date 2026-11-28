# Task: build Lumen Valley, a browser-based power system management game

You are going to build a complete, playable game that runs in a web browser, working on your own from start to finish. The game has already been designed: `lumen-valley-design.md`, in this directory, describes what it is and how its simulation behaves. Your job is to turn that design into a working game.

The work has three parts: set up and check the environment, build the game, then test it and write up what you did. Read this whole file and the whole design document before starting.

Build everything in the current working directory.

## Part 1: Environment setup and check (do this first)

You should be running inside a disposable sandbox virtual machine that exists only for this task. Inside it you have free rein: install whatever system packages, language toolchains, browsers and other tools you need, with `sudo` where required. Nothing in the sandbox needs protecting, and setting up your own tooling is part of the job.

Building this well depends on being able to run and play the game yourself in a real browser, and on being able to see it. So this part ends with a pass/fail decision. Some problems are yours to fix (a missing tool: install it). Others can only be fixed from outside the sandbox, and for those I want you to stop and tell me rather than work around them, because a workaround changes what you are able to build and test.

Two rules apply to every check:

- **Verify by running something.** A check passes only if you ran a command or tool call and saw the expected result. Don't mark anything as passing because it is usually present or because a related check passed.
- **Don't substitute.** A weaker stand-in does not count: a simulated DOM is not a browser engine, reading a file from disk is not fetching it from a server, and inspecting the DOM is not looking at the screen.

### Step 1: Confirm the sandbox, before installing anything

Check that the environment variable `SANDBOX_NAME` is set and not empty. The sandbox runtime sets it automatically. Record its value, along with your username, hostname, kernel version, and whether `/etc/sandbox-persistent.sh` exists, as supporting evidence.

If `SANDBOX_NAME` is unset or empty, stop immediately. Do not install anything or change anything outside the working directory, because you may be running on a real machine. Report this as a preflight failure as described below.

### Step 2: Set up and verify

Work through these in order. Install what is missing as you go.

1. **Working directory.** It is writable. It contains this prompt file and `lumen-valley-design.md`, and nothing else except possibly an empty git repository or your harness's own config directory. Confirm you can read the design document to the end (it has 19 numbered sections). If it is missing or cut short, that is a failure only I can fix.
2. **Install rights and network.** You can install a system package, and you can reach the package registries you intend to use. If a registry or download host is blocked, that is a failure only I can fix: record which hosts were refused.
3. **Git.** `git` is available. Initialise a repository here if there isn't one.
4. **Your toolchain.** Decide what you will build the game with, and install and verify it. Record the choice, your reasons, and the versions.
5. **Browser control.** Set up a way to drive a real browser engine (headless is fine), for example Playwright with its own Chromium, or a browser tool provided by your harness. Record the method and the browser's user-agent string. Through it you must be able to load a local URL, take a screenshot, send mouse clicks and keyboard input, run JavaScript in the page, and read console output and page errors.
6. **End-to-end smoke test.** In a scratch directory and using your chosen stack's real build path, produce a tiny page with a canvas that draws a coloured shape, a button that changes some text and logs to the console when clicked, and code that writes a value to `localStorage`. Serve it over HTTP on a local port, then through the browser: load it, take a screenshot, click the button, confirm the text changed, confirm you received the console message, reload, and confirm the `localStorage` value survived the reload. Every one of those steps has to succeed.
7. **Vision.** This confirms you can actually see images, which the rest of the task depends on.
   - Write a script that picks, at random and without printing them: a five-character code of uppercase letters and digits, a number of circles between 3 and 7, and a background colour from a list of at least six clearly different named colours. It renders a page showing the code in large text and the circles on that background, saves a screenshot through the browser as `vision-test.png`, and writes the true values to `vision-answer.json`. Nothing in its output may reveal the values.
   - Run it. Then open `vision-test.png` with your image-viewing capability and write down in `PREFLIGHT.md` the code, the number of circles, and the background colour as you see them.
   - Only after that, read `vision-answer.json` and compare.
   - The check passes only if all three match. If you have no way to view an image, or what you get back is not the image content, or any value is wrong, the check fails. Do not get the values any other way.

If something won't work, make a real attempt to fix it from inside the sandbox: read the error, install the missing dependency, try the documented fix. If it still fails after that, treat it as a failure rather than falling back to a weaker method.

### Step 3: Report and decide

Write the results to `PREFLIGHT.md`. For each check, include pass or fail, the command or tool call you used, and the relevant output (version strings, the fetched content, the console message, the stored value, the vision comparison). Also list everything you installed.

- **If every check passes:** delete the scratch files, commit, and carry on to Part 2 without waiting for me.
- **If any check fails:** run the remaining checks anyway where it is safe to, so the report is complete (if the sandbox check failed, run nothing further). Finish writing `PREFLIGHT.md`, then end your turn with a message that begins with `PREFLIGHT FAILED`, lists what failed, and says what I would need to change. Do not write any game code.

## Part 2: Build the game

Build the game described in `lumen-valley-design.md`. The design document says what the game is; how to build it is up to you.

### How to read the design

- **Rules are the design.** How time, demand, weather, dispatch, money, approval and events behave is specified, and the game should behave that way. The design explains its reasoning in most places; when a detail is ambiguous, choose the reading that serves that reasoning.
- **Items marked "Subtle" need particular care.** They are the details most likely to be lost during implementation, and several of them cannot be seen by playing casually: they need a test.
- **Numbers are starting values.** Costs, rates, probabilities and thresholds are expected to change. Tune them against the balance targets in section 14 of the design. The design's instruction there applies: if a target fails, change the numbers, not the rules.
- **Where the design is silent, decide.** It does not give exact map coordinates, every formula, or the layout of every panel. Make those choices the way the design's author would, and record the significant ones in `NOTES.md`.
- **If you think a rule is wrong,** because it is contradictory, unworkable, or clearly makes the game worse, you may change it. Record what you changed and why in `NOTES.md`. Keep these changes few: I want to see this design built, and I will be comparing the result against it.

### Scope

Section 18 of the design ranks features in three tiers.

- **Core** is required. The game is not finished without all of it working.
- **Depth** is expected as far as you can take it while keeping everything working. Add depth features one at a time, each fully working and tested before the next. Say in `NOTES.md` which you built and which you left out.
- **Stretch** is optional.

A game with all of Core and half of Depth, where everything present works and the balance targets hold, is better than one with every feature and a simulation that does not behave as designed.

### Requirements the design does not cover

- **Runs in the browser, client-side only.** No backend, and no network access needed once the page is served. A single documented command builds and serves it from a clean checkout, on a machine that has your toolchain installed.
- **Desktop browser with a mouse.** Keyboard shortcuts are optional.
- **Make the visuals yourself** (canvas, SVG, CSS, generated in code). Don't download art or asset packs.
- **The simulation must be runnable without the interface,** from the command line, many seeds at a time and much faster than real time. The balance targets cannot be checked any other way. The language, build tooling and libraries are otherwise your choice; use the stack you chose in Part 1, and if you change your mind later, say so and why in `NOTES.md`.

## Part 3: Test and write up

There are three kinds of checking to do, and each catches things the others cannot.

### The simulation behaves as designed

Write automated tests for the rules, and in particular for every item the design marks "Subtle". At a minimum, show that:

- The same seed and the same player actions give exactly the same run, at any speed setting.
- Saving partway through, loading, and continuing gives exactly the same result as an uninterrupted run.
- Weather for a seed is the same whatever the player does.
- A forecast converges on the weather that actually occurs.
- Dispatch never exceeds a line's capacity, and reports the correct cause when a town goes short.

### The balance targets hold

Write the scripted players described in section 14 of the design and run each across many seeds without the interface. Tune the numbers until the targets hold, or as close as you can get. Put a table in `NOTES.md` listing each target, what you measured, over how many seeds, and whether it passes. Report misses as misses.

### The game plays and looks right

Play it through the browser the way a player would, and fix what you find. Looking at the game is part of this: it can pass every automated check and still have overlapping panels, unreadable text, or art that doesn't match the design's tone, and only viewing screenshots will show that.

- Play the first year including the tutorial. Build something, change the price, read the outlook.
- Play on for several more years, at higher speed where that helps. Live through at least one forecast event and one blackout, and check that the game explains the cause of the blackout.
- Lose a run, and see the end screen and the score.
- Take and view screenshots at each of those points, and after any change to layout or art. Judge them as a player would: is it readable, does anything overlap or overflow, does it match section 3 of the design, is it clear what to do next? Fix what you see.
- Save, reload the page, and continue. Export a save, clear storage, import it, and continue.
- Watch the console for errors throughout.
- Confirm the documented command works from a clean checkout of the repository.

### What to leave in the repository

- `README.md`: how to run the game (including what needs to be installed), how to run the tests and the balance runs, and how to play.
- `NOTES.md`: which Depth and Stretch features you built; decisions you made where the design was silent; any rules you changed and why; the numbers you changed from the design's starting values; the balance table; what you changed as a result of looking at screenshots; known problems; and what you would do next with more time.
- `screenshots/`: a handful of final screenshots covering the start of a game, mid-game, an event in progress, a blackout, and the end screen.

Commit as you go with messages that describe the change.

## How to work

- After the environment check passes, work autonomously to the end. Don't stop to ask me questions; when something is ambiguous, decide, and record the decision in `NOTES.md`.
- Report accurately. If something is untested, partly working, or broken, say so plainly in `NOTES.md` and in your final message.
- End with a short final message: what you built, the command to run it, which balance targets pass, and any known issues.
