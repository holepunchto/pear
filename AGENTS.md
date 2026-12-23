# AGENTS.md

Repository for `pear` CLI and its sidecar. Runs on [Bare](https://github.com/holepunchto/bare), not Node.js, use npm `bare-*` modules. Exceptions: `scripts/make.js` and `scripts/build-hyperdb.js` run on Node.js.

## Commands

- `./pear.dev <cmd>`: run from source, data and `pear.log` found at `pear/`
- `npm run lint`: check, fix with `npm run format`
- `npm test`: run all tests
- `npm run make`: standalone build into `out/make`

## Architecture

- **CLI** (`cmd/`): one process per command, calls the sidecar over IPC
- **Sidecar** (`sidecar/`): shared background process, owns the corestore and swarm

## Adding a new command

1. Method in [`pear-ipc`](https://github.com/holepunchto/pear-ipc) `methods.js`, then publish a release and update this repository's dependency and lockfile to that release
2. Op implementation in `sidecar/ops/`, handler with the same name as the method in `sidecar/index.js`
3. `cmd/<name>.js`, defined in `cmd/index.js`
4. `test/<name>.test.js`, loaded in `test/all.mjs`

## Database schema

- Change `scripts/build-hyperdb.js`, then run `npm run hyperdb:build`
- Fields are append-only, never modify existing fields
- Never edit or delete `spec/` files

## Debugging tests

Full suite is slow, run only what you need during development.

- Run one test: `test.solo()`
- Skip a test: `test.skip()`
- One file: comment out other `test.load()` lines in `test/all.mjs` (`npm test -- file.js` does not filter)
- Flaky test: change `'-j', '4'` to `'-j', '1'` in `scripts/test.mjs`. If it passes, suspect another test file
- Top-level code in all test files runs at startup. Keep side effects in tests or `test.hook()`
- Tests use the `out/make` build if it exists, not the source. Delete or rebuild after changes

## Before finishing

1. Revert test debugging changes
2. Run `npm run lint`
3. Run `npm test`
4. Run `./pear.dev sidecar shutdown` (a running sidecar may have old code or use the test network)
5. Manually test all affected commands by running the standalone build
