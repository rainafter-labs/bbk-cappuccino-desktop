# BBK i518B Music Phone 3D Desktop

[![Tauri v2](https://img.shields.io/badge/Tauri-v2-FFC131?logo=tauri&logoColor=white)](#architecture--three-repo-contract)
[![Three.js + R3F](https://img.shields.io/badge/3D-Three.js%20%2B%20R3F-000000?logo=threedotjs&logoColor=white)](#core-features--capabilities)
[![Platform](https://img.shields.io/badge/Platform-Linux%20%7C%20macOS%20%7C%20Windows-14795e)](#prerequisites)
[![License: GPL-3.0-or-later](https://img.shields.io/badge/License-GPL--3.0--or--later-blue.svg)](#license)
[![中文 README](https://img.shields.io/badge/README-%E4%B8%AD%E6%96%87-blue)](README.md)

[简体中文](README.md) | English

Cross-platform 3D desktop shell for the **bbk-cappuccino** series, built with **Tauri v2 + React 19 + React Three Fiber + Three.js** and supporting **Linux**, **macOS**, and **Windows**.

This repository brings together two independently maintained upstream projects—[bbk-cappuccino-emulator](https://github.com/rainafter-labs/BBK-Cappuccino-Emulator) (instruction-level `MT6235B` / `ARM926EJ-S` emulator sidecar) and [bbk-cappuccino-blender](https://github.com/rainafter-labs/bbk-cappuccino-blender) (1:1 real-world measured Blender asset bundle for the BBK i518)—inside a Blender-matched studio lighting stage. It drives a live `240×320` non-laminated LCD display, physical two-layer crystal keypad animations, HRTF 3D spatial audio, and an optional lightweight **Classic 2D** screen mode.

> **Project Scope**: This repository provides the desktop shell, 3D studio stage, and spatial audio engine only. It **contains, provides, and distributes zero retail firmware binaries (`ROM`, `SECONDARY_ROM`, `DEMAND_PAGING_ROM0`), `.sym` symbol tables, or copyrighted commercial assets**. Users supply legally obtained firmware from their own hardware via the built-in Firmware Wizard; see [Legal Notice & Disclaimer](#legal-notice--disclaimer).

## Architecture & Three-Repo Contract

The **bbk-cappuccino** ecosystem keeps all three repositories strictly independent—without merging into a monorepo or using Git submodules. Instead, the desktop shell consumes versioned GitHub Release artifacts locked by tag, protocol version, and SHA256 digest in [upstreams.toml](upstreams.toml) (or local sibling checkouts via the gitignored `upstreams.local.toml` during co-development):

```mermaid
flowchart LR
    EMU["bbk-cappuccino-emulator<br/>(GPL-2.0-only · Sidecar)"] -->|"Binary stdio protocol v1<br/>RGB24 frames / PCM / keys / env"| CORE["Tauri v2 Rust Hub<br/>(R: tauri::Runtime · Wry / CEF)"]
    BLD["bbk-cappuccino-blender<br/>(CC-BY-SA-4.0 / GPL-2.0-or-later)"] -->|"i518.glb + manifest.json<br/>(meshopt optimized)"| SCENE["@bbk-cappuccino/scene<br/>(R3F + Three.js Studio Stage)"]
    CORE -->|"LCD framebuffer / key animations / audio"| SCENE
    CORE -->|"8-channel PCM stream"| AUDIO["@bbk-cappuccino/audio<br/>(WebAudio HRTF + Convolution Reverb)"]
    SCENE --> UI["@bbk-cappuccino/desktop<br/>(Peripheral Menu / Firmware Wizard / Classic 2D)"]
    AUDIO --> UI
```

| Repository                                                                           | Role                                                   | Contract / Artifact Boundary                                                                                      | License                                                                                |
| ------------------------------------------------------------------------------------ | ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| [bbk-cappuccino-emulator](https://github.com/rainafter-labs/BBK-Cappuccino-Emulator) | MT6235B SoC, RTOS & firmware emulation                 | Standalone `mtk6235-sidecar` subprocess over big-endian binary stdio protocol `v1` (currently locked at `v0.2.0`) | `GPL-2.0-only`                                                                         |
| [bbk-cappuccino-blender](https://github.com/rainafter-labs/bbk-cappuccino-blender)   | 1:1 BBK i518 model, materials & lookdev                | Versioned `bbk-i518-web-<ver>.zip` + `manifestVersion: 1` (currently locked at `v1.0.1`)                          | Scripts `GPL-2.0-or-later`; assets `CC-BY-SA-4.0 OR GPL-2.0-or-later`; fonts `OFL-1.1` |
| **bbk-cappuccino-desktop** (this repo)                                               | Desktop shell, 3D studio stage, spatial audio & bridge | Dual TS/Rust `bbk-protocol` + 20 golden fixtures + GLB optimization pipeline                                      | `GPL-3.0-or-later`                                                                     |

## Core Features & Capabilities

| Subsystem                                    | Capabilities                                                                                                                                                                                          | Key Mechanisms                                                                                                                                                                                           |
| -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Studio 3D Stage**                          | Blender-matched softbox lighting, infinite seamless studio cyclorama floor, instant **White / Black** colorway switching, and multi-GPU adapter selection                                             | `@bbk-cappuccino/scene`, `StudioBackdrop`, `StudioLightingRig` (16-sample Vogel Disk PCF soft shadows) + PMREM environment lighting                                                                      |
| **Physical Hardware & LCD Materials**        | Preserves the `ScreenInnerBezel` matte black non-laminated cavity, low-glare acrylic cover glass, and 16 dual-layer crystal keycaps synchronized with key presses and backlight                       | `i518Materials`, `LcdScreenMaterial` (live RGB24 upload + TFT-TN viewing-angle contrast & subpixel grid), `keypadBacklight`, `AgX - Medium High Contrast` output, and optional `GTAO` / `SMAA` / `Bloom` |
| **Multi-View State Machine & Classic 2D**    | Smooth transitions between `Use` (front interactive studio view), `Inspect` (360° orbit + Front/Back/Side/Bottom camera presets), and `Classic2D` (pure 2D LCD view)                                  | XState v5 `sceneStateMachine`, `PhoneCameraRig` (drag to inspect, `F` or double-click background to reset), and `Classic2DView`                                                                          |
| **3D Spatial Audio Engine**                  | Real-time keytones, MIDI, MP3/MP4, and system chimes with dynamic directional pan and room ambience anchored to the phone's physical speaker and earpiece nodes                                       | `@bbk-cappuccino/audio` 8-channel WebAudio mixer, PCM LRU cache, `PannerNode(HRTF)`, anchor-normal occlusion attenuation, and `ConvolverNode` reverb                                                     |
| **Menu-Driven Peripherals & Firmware Vault** | Top control menu manages USB charger, wired headset routing, virtual battery %, virtual TF/SD card, synthetic/hardware camera, and SIM/network boot flags; built-in Firmware Wizard with SHA256 vault | `PeripheralsMenu`, `FirmwareWizardModal`, local SHA256 verification, firmware profiles, and live `set_power_env` sync                                                                                    |
| **Dual-Runtime Cross-Platform Rust Hub**     | Generic over `R: tauri::Runtime` with default Wry (`webkit2gtk`) on Linux and an isolated `runtime-cef` feature boundary; type-safe TS ↔ Rust bindings                                                | Tauri v2, `tauri-specta` generated bindings, sidecar lifecycle supervisor, and strictly bounded `bbk-protocol` framing                                                                                   |

## Project Layout

Managed as a **Turborepo + pnpm workspace + Rust Cargo workspace**:

```text
.
├── apps/
│   └── desktop/                  # Tauri v2 + React 19 desktop app (@bbk-cappuccino/desktop)
│       ├── src/                  # Frontend UI, Zustand stores, keyboard/gamepad hooks, settings & diagnostics
│       └── src-tauri/            # Rust hub, sidecar supervisor, protocol bridge & firmware vault
├── packages/
│   ├── assets-i518/              # Upstream blender bundle ingestion, contract check & gltf-transform (meshopt) pipeline
│   ├── audio/                    # WebAudio 8-channel mixer, PCM cache & HRTF spatial audio engine
│   ├── config/                   # Shared base tsconfig presets
│   ├── devices/i518/             # manifest.json validation, variant node lookup & keymap presets
│   ├── emu-client/               # EmuTransport abstraction, TauriTransport & MockTransport
│   ├── protocol/                 # Dual TypeScript + Rust (bbk-protocol) v1 codecs & 20 golden fixture tests
│   ├── scene/                    # R3F studio stage, calibrated materials, LCD/post-processing shaders & hit-testing
│   └── ui/                       # Design tokens and shared DOM controls / modals
├── tools/
│   └── upstreams/                # CLI for fetching, SHA256-verifying & linking upstream releases or local checkouts
├── docs/                         # Architecture plan, upstream upgrade checklist, B6 comparison & compat matrix
├── upstreams.toml                # Pinned upstream versions, git tags & SHA256 digests
├── upstreams.local.toml.example  # Template for co-developing against ../qemu and ../model/BBK-i518
├── deny.toml                     # cargo-deny license allow-list (GPL-3.0-or-later compliance gate)
├── AGENTS.md                     # Repository conventions and verification gates
└── LICENSE                       # GNU General Public License v3.0 or later
```

## Quick Start

### Prerequisites

- **Node.js `>= 22.0.0`** and **pnpm `>= 10.0.0`** (`pnpm@11.7.0` configured in `package.json`)
- **Rust toolchain** (`cargo`, `rustc`, plus optional `cargo-deny` for license verification)
- **Tauri v2 system prerequisites** (on Linux: `webkit2gtk-4.1`, `gtk3`, etc.; Xcode Command Line Tools on macOS; WebView2 / MSVC Build Tools on Windows)

### 1. Install Workspace Dependencies

```bash
pnpm install
```

### 2. Fetch & Verify Upstream Artifacts

Downloads the pinned `mtk6235-sidecar`, protocol golden fixtures, and `bbk-i518-web` release bundle declared in [upstreams.toml](upstreams.toml) and verifies their SHA256 digests:

```bash
pnpm upstreams:fetch && pnpm upstreams:verify
```

> **Local Three-Repo Co-Development**: If you have sibling checkouts at `../qemu` and `../model/BBK-i518`, copy `upstreams.local.toml.example` to `upstreams.local.toml` (gitignored) and run the command above to resolve against local builds instead. Pass `-- --remote` to force fetching remote GitHub Releases.

### 3. Optimize the 3D Phone Asset Bundle

```bash
pnpm assets:optimize
```

Runs `gltf-transform` (meshopt compression) and verifies that both color variants, all 16 key `node`/`baseNode` groups, the LCD screen mesh, and all 5 variant anchors remain intact.

### 4. Run in Dev Mode or Build

```bash
# Start Tauri v2 desktop app in development mode
pnpm dev

# Build all packages and run typechecks
pnpm build && pnpm typecheck
```

Once open, use the **Firmware Wizard** in the top bar: after confirming the compliance notice, import your own legally obtained BBK i518B firmware directory or archive (`ROM`, `SECONDARY_ROM`, `DEMAND_PAGING_ROM0`, `*.sym`) to cold-boot the phone. Without firmware configured, you can still use **Mock** mode to explore the 3D studio scene, keypad feedback, and spatial audio.

## Controls & Shortcuts

### Camera & Input

- **Camera**: Opens in the front `Use` studio view. Drag on the phone or backdrop to enter 360° `Inspect` orbit; **press `F`** or **double-click empty space** to snap smoothly back to `Use`. The top bar also offers **Front / Back / Side / Bottom / Classic 2D** switches.
- **Input Methods**: Supports clicking 3D translucent keys directly (with physical keycap travel), hardware keyboard code mapping (`KeyboardEvent.code`), and plug-and-play **standard Gamepad** controls.
- **Key Hints**: Hold `Alt` to project PC keycap labels directly over the 3D phone keys (splitting the D-pad ring into four directional arrows around `OK`).

### Default Keymap & Presets

Includes three presets—**Standard PC** (default), **Numpad Focus**, and **WASD Layout**—plus a visual custom keymap editor with conflict detection inside Settings:

| Host Key (`Standard PC`)                             | Phone Key                        | Function               |
| ---------------------------------------------------- | -------------------------------- | ---------------------- |
| `ArrowUp` / `ArrowDown` / `ArrowLeft` / `ArrowRight` | `UP` / `DOWN` / `LEFT` / `RIGHT` | 4-way D-pad navigation |
| `Enter` / `Space` / `NumpadEnter`                    | `OK`                             | Center confirm key     |
| `Q` / `F1`                                           | `LSK`                            | Left softkey           |
| `E` / `F2` / `Backspace`                             | `RSK`                            | Right softkey          |
| `0`–`9` (Main row / Numpad)                          | `0`–`9`                          | Numeric keypad         |
| `-` / `Numpad*`                                      | `STAR`                           | `*` key                |
| `=` / `/`                                            | `HASH`                           | `#` key                |
| `C` / `F3`                                           | `SEND`                           | Call / Send            |
| `Esc` / `F4`                                         | `POWER`                          | Power / End call       |

## Testing & Verification Gates

Run the full verification suite before submitting changes:

```bash
# Linting & formatting (oxlint + oxfmt)
pnpm lint && pnpm fmt:check

# TypeScript build, typecheck & test suites
pnpm build && pnpm typecheck && pnpm test

# Dual-stack binary protocol v1 contract (20 golden fixtures)
cargo test -p bbk-protocol && pnpm --filter @bbk-cappuccino/protocol test

# Device manifest & optimized GLB contract tests
pnpm --filter @bbk-cappuccino/device-i518 test && pnpm --filter @bbk-cappuccino/assets-i518 test

# Rust workspace tests & GPL-3.0-or-later license check
cargo test --workspace && cargo deny check licenses
```

Before contributing, please read [AGENTS.md](AGENTS.md) and [docs/INDEX.md](docs/INDEX.md) for architectural invariants, file-size limits, and commit message rules (`type(scope): emoji summary`).

## Legal Notice & Disclaimer

1. **No Retail Firmware or Commercial Assets Included**: This repository contains only original desktop shell source code, shaders, protocol codecs, and build tooling. It **never includes, ships, or distributes** any BBK / vivo retail firmware binaries, symbol tables, factory resource packs, dictionaries, courseware, or copyrighted media files. Any firmware loaded into the emulator must be dumped by the user from legitimately owned hardware for personal study, computer systems research, or historical preservation.
2. **Trademarks & Third-Party IP**: Brand marks such as "BBK", "步步高", "vivo", "SRS", "WOW HD", and names or UI elements of pre-installed third-party software belong exclusively to their respective owners. This is an independent non-commercial restoration project with no affiliation, sponsorship, or endorsement from those rightsholders.
3. **Non-Commercial Scope**: Closed-source commercial repackaging, paid firmware distribution, or copyright infringement is strictly against project intent; users bear sole responsibility for compliance with applicable local laws.

## License

Copyright (C) 2026 IceTeacher

This repository is licensed under the **[GNU General Public License v3.0 or later (`GPL-3.0-or-later`)](LICENSE)** (enforced by [deny.toml](deny.toml)).

- **Upstream & Third-Party Licensing Notes**:
  - [bbk-cappuccino-emulator](https://github.com/rainafter-labs/BBK-Cappuccino-Emulator) (`GPL-2.0-only`): Maintained in an independent repository and executed solely as a separate child process communicating over stdio, without static linking into this codebase.
  - [bbk-cappuccino-blender](https://github.com/rainafter-labs/bbk-cappuccino-blender) Web Asset Bundle (`i518.glb`, `manifest.json`, `previews/`): 3D geometry and baked textures are consumed under `CC-BY-SA-4.0 OR GPL-2.0-or-later`, while baked keypad/screen font glyph artwork remains governed by `OFL-1.1` (see [ATTRIBUTION.md](packages/assets-i518/dist/ATTRIBUTION.md)).
  - All Rust and Node transitive dependencies are audited with `cargo deny check licenses` against `GPL-3.0-or-later`-compatible open-source licenses (`MIT`, `Apache-2.0`, `BSD`, `ISC`, `MPL-2.0`, `GPL-*`, etc.); proprietary or `NC`/`ND` assets are strictly forbidden.
