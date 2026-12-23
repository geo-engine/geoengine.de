# geoengine.de

Website about the Geo Engine company.

## Commands

All commands are run from the root of the project, from a terminal:

| Command                   | Action                                                   |
| :------------------------ | :------------------------------------------------------- |
| `npm install`             | Installs dependencies                                    |
| `npm run dev`             | Starts local dev server at `localhost:4321`              |
| `npm run build`           | Build your production site to `./dist/`                  |
| `npm run build:wasm`      | Rebuilds the WebAssembly module (see below)              |
| `npm run preview`         | Preview your build locally, before deploying             |
| `npm run astro ...`       | Run CLI commands like `astro add`, `astro check`         |
| `npm run astro -- --help` | Get help using the Astro CLI                             |
| `npm run check`           | Check formatting and lints                               |
| `npm run fix`             | Tries to automatically fix formatting and linting issues |

## Notes

### Search index

In order for the static search to work during development (`npm run dev`), it is required to run `npm run build` first.

### WebAssembly

The game logic of the 2026 retrospective is written in Rust and lives in `wasm/retro-2026`.
The built module in `src/wasm/retro-2026` is checked in, so neither the CI nor a normal build needs a Rust toolchain.
After changing the Rust code, run `cargo test` in `wasm/retro-2026` and `npm run build:wasm`, and commit the result.
This requires Rust and [wasm-pack](https://github.com/rustwasm/wasm-pack).
