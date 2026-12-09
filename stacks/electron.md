# Electron

Seed guide: `adopt` copies it to `docs/agents/electron.md` and prunes it against the project (its Electron version, its build tool, what it already does). Each section is a hazard an agent walks into; keep the ones the project can hit.

## Processes and the boundary
- **Main** (Node, one per app) owns windows, the filesystem, native modules, the network to anything privileged. **Renderer** (one per window) is a web page and is treated as untrusted. **Preload** is the only bridge.
- Every window: `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`, `webSecurity: true`. Flipping one of these to make something work is a security change: ask first.
- The renderer reaches main only through `contextBridge.exposeInMainWorld` in preload, exposing **named functions** (`api.openFile()`), never `ipcRenderer` itself or a generic `send(channel, …)`.
- Every `ipcMain.handle` validates its arguments (types, ranges, paths inside the allowed roots) as if they came from the internet, and checks `event.senderFrame` belongs to the app.
- IPC channel names live in one shared module both sides import; a rename is a one-place edit and a typecheck error elsewhere.

## Content and navigation
- Load only the app's own bundle (`file://` or a custom protocol). Remote content, if any, goes in a separate sandboxed view with no preload.
- Set a Content-Security-Policy; block `will-navigate` and `setWindowOpenHandler` to anything not on an allow list; open external links with `shell.openExternal` after checking the scheme is `https:`.

## Work off the main thread
- Main's event loop drives every window: a long synchronous call (hashing, parsing a big file, model inference) freezes the whole app. Heavy work goes to a `utilityProcess`, a worker thread, or the renderer's Web Worker, with progress over a message port.

## Native modules and packaging
- A native module is built against Electron's Node ABI, not the system Node: rebuild with `@electron/rebuild` (Forge does it) after install and after an Electron upgrade. "was compiled against a different Node.js version" means exactly this.
- Packaged apps read resources from `process.resourcesPath` and `app.getPath(...)`, never from paths relative to the source tree; test the packaged build, not only `electron .`.
- Native binaries and large assets go in `extraResources` / `asarUnpack`, since code inside the asar archive cannot be executed or memory-mapped.
- Signing and notarisation (macOS), code signing (Windows) and auto-update are release steps with secrets: name them in the deploy guide, never improvise them.

## State and data
- User data under `app.getPath("userData")`; never write next to the executable. Migrations for any stored format, versioned.
- Secrets (tokens, keys) in the OS keychain via `safeStorage`, not in a JSON file.

## Testing
- Pure logic outside Electron imports, tested with the project's unit runner.
- End-to-end with Playwright's `_electron.launch`, against the packaged app in CI at least for smoke tests; testIDs on every interactive element.
- An IPC handler is tested by calling it with hostile input (wrong types, `../` paths), not only the happy path.

## Upgrades
- Electron majors move Chromium and Node: read the breaking-changes page for every major you cross, upgrade one major at a time, rebuild native modules, run the packaged smoke test.
