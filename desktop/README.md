# Pixlim Desktop (Tauri)

Lightweight desktop wrapper for Pixlim using Tauri v2, bundling the static web build from `../../dist`.

## Structure

- `src-tauri/tauri.conf.json` — Tauri v2 app configuration (`Pixlim`, `com.pixlim.desktop`, `frontendDist: "../../dist"`).
- `src-tauri/Cargo.toml` — Rust crate manifest (`pixlim-desktop`).
- `context-menu.js` — Generates OS context menu integration artifacts (`"Comprimir com Pixlim"`) for Linux (`.desktop`), Windows (`.reg`), and macOS (Quick Action workflow metadata).
- `updater.js` — Validates signed update manifests (numeric semver comparison, HTTPS-only download URLs, and 64-char SHA-256 hex digests).

## Usage

1. Build the frontend bundle from the repository root:
   ```bash
   npm run build
   ```
2. Run or bundle the Tauri app from `desktop/src-tauri` using the Tauri CLI (`cargo tauri dev` / `cargo tauri build`).
