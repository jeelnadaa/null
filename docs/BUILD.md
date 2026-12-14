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
```

## Release

Once, the owner of the repository runs:

```sh
npm install --prefix apps/desktop
node scripts/setup-signing.mjs
```

This makes the key that signs updates, gives GitHub a copy, and writes the public half into the app. Keep a backup of both files it names. Without them, installed apps can never be updated again.

After that, every push to `main` with a `feat:`, `fix:` or `perf:` commit makes a release: version, tag, six builds, checksums, notes. Installed apps then update themselves. Other commits only run the tests.
