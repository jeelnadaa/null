# Build, test and release

## Build

You need [Rust](https://rustup.rs), [Node.js](https://nodejs.org) 22 or newer, and the [Tauri system libraries](https://tauri.app/start/prerequisites/). On Linux also `libasound2-dev` and `libxdo-dev`.

```sh
cd apps/desktop
npm install
npx tauri dev      # the app, with live reload
npx tauri build    # the installer for this system
```

To work on the interface in a browser, start the core and the page in two terminals. The installed app must be closed, because only one null can use the data folder.

```sh
cargo run -p null-core --example serve
npm run dev --prefix apps/desktop      # then open http://localhost:5180
```

Set `NULL_HOME` to another folder to leave your real library alone.

## Test

```sh
cargo test                                              # storage, queue, rules, security
npm test --prefix apps/desktop                          # weaving, routing, statistics, colours
cargo test -p null-core --test engine -- --ignored      # installs a real engine, about 40 MB
python tools/bench/all.py                               # every capability on your graphics card
python tools/bench/gpu.py all                           # before a release: the checks below, on your graphics card
```

`tools/bench/gpu.py` checks the work itself, not only that it finishes: a painted edit leaves every pixel outside the painted area as it was, a changed part of a song leaves the rest equal to the original, long clips come back as long as they went in with no jump where their parts meet, voices from recordings sound like the recording, reusing steps makes video faster, and pipelines start by themselves exactly once. It makes its own test home in `target/gpu-home`, linked to the models and engines of your real one (`NULL_REAL`, default `D:/AI-Lab`), runs its own core on port 5191, and never touches your library. The exit code is the number of failures; the files it made stay in `target/gpu-tests`. `python tools/bench/gpu.py clean` removes the test home.

`python tools/bench/gpu.py mic` also dictates a sentence that the computer's own voice says out loud, through the real microphone. It is not part of `all`, because it plays sound in the room.

After every release, [install-test.yml](../.github/workflows/install-test.yml) installs the published files on real macOS (Apple silicon and Intel), Linux (.deb on x64 and ARM, AppImage, .rpm on Fedora) and Windows on ARM machines, starts null, checks that its core answers, and keeps a screenshot of each. It can also be started by hand for any release.

If GitHub has no machine for a build, mostly for macOS, and cancels it, the release runs the cancelled builds again by itself, up to three times ([retry-release.yml](../.github/workflows/retry-release.yml)).

## Release

Once, the owner of the repository runs:

```sh
npm install --prefix apps/desktop
node scripts/setup-signing.mjs
```

This makes the key that signs updates, gives GitHub a copy, and writes the public half into the app. Keep a backup of both files it names. Without them, installed apps can never be updated again.

After that, every push to `main` with a `feat:`, `fix:` or `perf:` commit makes a release: version, tag, six builds, checksums, notes. Installed apps then update themselves. Other commits only run the tests.
