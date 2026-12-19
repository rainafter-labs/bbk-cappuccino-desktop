# BBK i518B Music Phone 3D Desktop

[![Tauri v2](https://img.shields.io/badge/Tauri-v2-FFC131?logo=tauri&logoColor=white)](#four-repo-boundary--protocol-contracts)
[![Three.js + R3F](https://img.shields.io/badge/3D-Three.js%20%2B%20R3F-000000?logo=threedotjs&logoColor=white)](#implementation-details--code-map)
[![Platform](https://img.shields.io/badge/Platform-Linux%20%7C%20macOS%20%7C%20Windows-14795e)](#prerequisites--build)
[![Releases](https://img.shields.io/github/v/release/rainafter-labs/bbk-cappuccino?label=Product%20Release)](https://github.com/rainafter-labs/bbk-cappuccino/releases)
[![License: GPL-3.0-or-later](https://img.shields.io/badge/License-GPL--3.0--or--later-blue.svg)](#license)
[![中文 README](https://img.shields.io/badge/README-%E4%B8%AD%E6%96%87-blue)](README.md)

[简体中文](README.md) | English · [Download Desktop Releases (Product Repository)](https://github.com/rainafter-labs/bbk-cappuccino/releases)

Cross-platform desktop application for the **bbk-cappuccino** project, built with **Tauri v2 + React 19 + React Three Fiber + Three.js**. It supervises the upstream MT6235B / ARM926EJ-S emulator as an isolated child process and maps the `240×320` framebuffer, 8-channel audio stream, and keypad/peripheral state onto a real-world measured 3D BBK i518 model and studio stage.

> **Scope & Legal Boundary**: This repository contains only the desktop shell source code, shaders, protocol codecs, and build tooling. It **contains, provides, and distributes zero retail firmware binaries (`ROM`, `SECONDARY_ROM`, `DEMAND_PAGING_ROM0`), `.sym` symbol tables, or copyrighted commercial assets**. Running real firmware requires supplying your own legally dumped files through the in-app Firmware Wizard; without firmware, you can switch to `Mock` transport mode to inspect the 3D hardware, keypad animations, and local audio preview.

## Screenshots

|                                                                             |                                                             |                                                                             |
| :-------------------------------------------------------------------------: | :---------------------------------------------------------: | :-------------------------------------------------------------------------: |
|                 ![Main View](docs/assets/app-main-use.png)                  |  ![White Reflection](docs/assets/app-white-reflection.png)  | ![Non-Laminated Screen Closeup](docs/assets/closeup-white-screen-bezel.png) |
| ![Keypad Backlight Closeup](docs/assets/closeup-black-keypad-backlight.png) | ![Rear Camera Closeup](docs/assets/closeup-back-camera.png) |          ![Battery Settings](docs/assets/app-settings-battery.png)          |

## Four-Repo Boundary & Protocol Contracts

All four repositories in `bbk-cappuccino` remain physically and license-decoupled (no monorepo merge, no Git submodules). [upstreams.toml](upstreams.toml) declares supported ranges; official product releases are resolved by the root workspace [bbk-cappuccino](https://github.com/rainafter-labs/bbk-cappuccino) into a single `release.lock.json`, while local co-development links sibling source checkouts via gitignored `upstreams.local.toml` (or root `just sync` / `just dev`). For UI, shader, or audio-only work, you can still clone this repository standalone and fetch published upstream releases.

```mermaid
flowchart LR
    EMU["bbk-cappuccino-emulator<br/>(GPL-2.0-only · Sidecar Process)"] -->|"Binary stdio protocol v1<br/>Framebuffer / WAV / Keys / Env"| CORE["apps/desktop/src-tauri<br/>(Tauri v2 · R: tauri::Runtime)"]
    BLD["bbk-cappuccino-blender<br/>(CC-BY-SA-4.0 / GPL-2.0-or-later)"] -->|"i518.glb + manifest.json<br/>(optimize.mjs -> meshopt)"| SCENE["packages/scene<br/>(R3F + Three.js Render Pipeline)"]
    ROOT["bbk-cappuccino<br/>(Workspace Hub · Integration CI · 5-OS Packaging)"] -.->|"just sync / resolve<br/>release.lock.json"| CORE
    CORE -->|"RGB24 frames / key state / LED"| SCENE
    CORE -->|"8-ch PCM/WAV commands"| AUDIO["packages/audio<br/>(WebAudio Mixer & Cache)"]
    SCENE --> UI["apps/desktop/src<br/>(React 19 · Settings / Keymap / Firmware)"]
    AUDIO --> UI
```

| Repository                                                                           | Responsibility                                     | Contract / Artifact Boundary (ranges in [upstreams.toml](upstreams.toml))        | License                                                                                |
| ------------------------------------------------------------------------------------ | -------------------------------------------------- | -------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| [bbk-cappuccino](https://github.com/rainafter-labs/bbk-cappuccino)                   | Multi-repo workspace, integration CI & releases    | `meta` + `just` orchestration, `release.lock.json` & 5-platform portable bundles | `GPL-3.0-or-later`                                                                     |
| [bbk-cappuccino-emulator](https://github.com/rainafter-labs/bbk-cappuccino-emulator) | MT6235B hardware, RTOS & firmware emulation        | Standalone `mtk6235-sidecar` subprocess + big-endian binary stdio protocol `v1`  | `GPL-2.0-only`                                                                         |
| [bbk-cappuccino-blender](https://github.com/rainafter-labs/bbk-cappuccino-blender)   | 1:1 measured BBK i518 3D geometry & baked textures | `bbk-i518-web-<ver>.zip` + `manifestVersion: 1`                                  | Scripts `GPL-2.0-or-later`; assets `CC-BY-SA-4.0 OR GPL-2.0-or-later`; fonts `OFL-1.1` |
| **bbk-cappuccino-desktop** (this repo)                                               | Desktop shell, 3D pipeline, audio & bridge         | Dual TS/Rust `bbk-protocol` + 20 golden fixtures + GLB optimization checks       | `GPL-3.0-or-later`                                                                     |

## Implementation Details & Code Map

### 1. 3D Render Pipeline & Materials (`packages/scene`)

- **Incremental Rendering & Static Stage Cache** ([SceneRenderPipeline.tsx](packages/scene/src/pipeline/SceneRenderPipeline.tsx)):
  - Disables automatic shadow updates (`gl.shadowMap.autoUpdate = false`) so shadow maps only re-render on pose, variant, or lighting changes (`1024²` on `high`, `1536²` on `ultra` in [StudioLightingRig.tsx](packages/scene/src/environment/StudioLightingRig.tsx)).
  - Once camera and chassis settle, caches the linear offscreen stage buffer and packed `DEPTH24_STENCIL8` buffer; 30–60 Hz emulator LCD updates enter `lcdFastPath.ts`, redrawing only `ScreenLCD + FrontGlass` inside a stencil-masked scissor rect followed by one composite pass.
  - Exposes independent post-processing toggles ([renderOptions.ts](packages/scene/src/renderOptions.ts)): `HalfFloatType` HDR offscreen target, up to 4× MSAA, half-resolution scissored `FastGtaoPass`, 1/4-res `DualKawaseBloom`, optional `SMAAPass`, `AgX` output tone mapping, and `auto` / `1×` / `1.25×` / `1.5×` supersampling (clamped at `2×` effective DPR).
- **Physical Materials & Screen Shader**:
  - [lcdScreenMaterial.ts](packages/scene/src/materials/lcdScreenMaterial.ts): injects Sharp-Bilinear texel filtering via `onBeforeCompile`, `fwidth`-gated pixel grid and RGB subpixel attenuation to prevent moiré, and TFT-TN viewing-angle contrast/color shift.
  - [i518Materials.ts](packages/scene/src/materials/i518Materials.ts) and [keypadBacklight.ts](packages/scene/src/materials/keypadBacklight.ts): `FrontGlass` uses `CustomBlending(One, OneMinusSrcAlpha)` with `ndotv` Fresnel falloff so the `240×320` LCD remains crisp while preserving angled reflections; crystal dome keycaps compute bevel highlights and shadow cavities from `length(objectNormal.xy)`; `keypadLed` drives glyph emissive intensity on `Black` and keycap backlight on both colorways.
- **Studio Lighting** ([StudioLightingRig.tsx](packages/scene/src/environment/StudioLightingRig.tsx)): combines a `sigma = 0` HDR PMREM environment map with one angled `RectAreaLight` and one shadow-casting `DirectionalLight` on `high`/`ultra` (disabled on `low` to reduce integrated-GPU load), with `studio` (neutral) and `warm` lighting presets.

### 2. Camera State Machine, Keyboard & Gamepad Input (`packages/scene`, `packages/devices/i518`, `apps/desktop`)

- **3-State Camera Machine** ([sceneStateMachine.ts](packages/scene/src/camera/sceneStateMachine.ts), [PhoneCameraRig.tsx](packages/scene/src/camera/PhoneCameraRig.tsx)): XState v5 manages `onboarding / use / inspect` (legacy `classic2d` / `desk` settings fields migrate back to 3D `use` view in [settings.rs](apps/desktop/src-tauri/src/settings.rs)). Opens in the front `use` view; dragging the phone or backdrop switches to 360° `inspect` orbit, while pressing `F` returns smoothly to `use`. Top bar offers **Front / Back / Side / Bottom** presets and **White / Black** switching.
- **Keyboard & `Alt` Keycap Overlay** ([useKeyboardMapping.ts](apps/desktop/src/hooks/useKeyboardMapping.ts), [KeyHintOverlay.tsx](packages/scene/src/components/KeyHintOverlay.tsx)): maps physical `KeyboardEvent.code` values (layout- and IME-independent) while automatically ignoring events when inputs or menus hold focus; holding `Alt` projects current PC keycap labels directly onto the 3D phone keys.
- **Plug-and-Play Gamepad** ([useGamepadMapping.ts](apps/desktop/src/hooks/useGamepadMapping.ts)): activates `requestAnimationFrame` polling only while at least one gamepad reports `connected === true` (zero polling overhead otherwise).

### 3. Audio Pipeline, Firmware Vault & Peripherals (`packages/audio`, `apps/desktop`)

- **8-Channel WebAudio Mixer** ([engine.ts](packages/audio/src/engine.ts)): handles `AudioHas` / `AudioLoad` / `AudioPlay` / `AudioPause` / `AudioResume` / `AudioStop` / `AudioVolume` / `AudioRoute` commands over 8 channel gain nodes summed into `deviceBus -> masterGain -> destination`, backed by an LRU `AudioBufferCache` and streaming WAV normalizer ([wav.ts](packages/audio/src/wav.ts)). _(Note: `deviceBus` reserves the graph boundary for future spatialization; currently only [diagnostics.ts](apps/desktop/src/diagnostics.ts) probes WebView `PannerNode(HRTF)` support, and no spatial panner or convolution reverb node is mounted in the live audio graph yet.)_
- **Firmware Folder Selection & Verification** ([FirmwareSettingsSection.tsx](apps/desktop/src/components/FirmwareSettingsSection.tsx), [probe.rs](apps/desktop/src-tauri/src/firmware/probe.rs)): single-folder picker matching the SD card folder workflow with an inline legal ownership acknowledgement; probes `ROM`, `SECONDARY_ROM`, `DEMAND_PAGING_ROM0`, `.sym` count, SHA-256 digests, and 4 boot milestones (`INT_Initialize`, `MMI_task`, `IdleTask`, `EntryIdleScreen`) via the upstream tool binary.
- **Boot Flags & Peripherals**: toggles boot animation skip, virtual SIM, network access, virtual SD `.img` mount/eject, wired headset routing, USB charger state, and `5%–100%` battery level.

### 4. Dual-Runtime Rust Hub & Protocol Boundary (`apps/desktop/src-tauri`, `packages/protocol`)

- **Binary Protocol v1** ([lib.rs](packages/protocol/rust/src/lib.rs), [wire.rs](packages/protocol/rust/src/wire.rs)): big-endian `[u32 be wire_len][u8 kind][u32 be seq][payload]` framing enforcing strict bounds (`MAX_CONTROL_PAYLOAD_BYTES = 1 MiB`, `MAX_AUDIO_PAYLOAD_BYTES = 16 MiB`, `MAX_SCREENSHOT_PAYLOAD_BYTES = 4 MiB`, `MSGPACK_MAX_DEPTH = 32`) and version negotiation (`1.0`). Both TS and Rust implementations pass roundtrip verification against all 20 golden fixtures in `vendor/emulator/fixtures/v1`.
- **Generic Tauri Runtime & Early GPU Injection**: commands and window wiring are generic over `R: tauri::Runtime` with `runtime-wry` (`webkit2gtk`) default and a `runtime-cef` feature boundary ([Cargo.toml](apps/desktop/src-tauri/Cargo.toml)); TS ↔ Rust bindings are generated via `tauri-specta` ([bindings.ts](apps/desktop/src/bindings.ts)). Before creating the WebView, [gpu/mod.rs](apps/desktop/src-tauri/src/gpu/mod.rs) reads `gpuPreference` from `settings.json` to inject driver variables (`DRI_PRIME`, `__NV_PRIME_RENDER_OFFLOAD`, `MESA_VK_DEVICE_SELECT`, `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS`, etc.) and supports smooth restart when switching adapters.

## Directory Layout

```text
.
├── apps/
│   └── desktop/                  # Tauri v2 + React 19 desktop app (@bbk-cappuccino/desktop)
│       ├── src/                  # Frontend UI, Zustand stores, input hooks, settings & diagnostics
│       └── src-tauri/            # Rust hub, sidecar supervisor, GPU pre-init, firmware vault & IPC
├── packages/
│   ├── assets-i518/              # Upstream bundle contract check & gltf-transform (meshopt) pipeline
│   ├── audio/                    # 8-channel WebAudio mixer, PCM LRU cache & WAV normalizer
│   ├── config/                   # Shared tsconfig presets
│   ├── devices/i518/             # manifest.json validator, variant node map & keymap presets
│   ├── emu-client/               # EmuTransport abstraction, TauriTransport & MockTransport
│   ├── protocol/                 # Dual TS + Rust (bbk-protocol) v1 codecs & 20 golden fixture tests
│   ├── scene/                    # R3F studio stage, calibrated materials, LCD/post passes & camera rig
│   └── ui/                       # Design tokens, Liquid Glass & panel controls
├── tools/
│   └── upstreams/                # CLI to fetch, SHA-256 verify & link upstream releases or local checkouts
├── docs/                         # Architecture docs, compat matrix, B6/B7 reports & README screenshots
├── upstreams.toml                # Upstream version ranges and protocol requirements
├── upstreams.local.toml.example  # Local three-repo co-development override template
├── deny.toml                     # cargo-deny license policy
├── AGENTS.md                     # Repository invariants and coding conventions
└── LICENSE                       # GNU General Public License v3.0 or later
```

## Prerequisites & Build

### Prerequisites

- **Node.js `>= 22.0.0`** and **pnpm `>= 10.0.0`** (`pnpm@11.7.0` specified in [package.json](package.json))
- **Rust toolchain** (`cargo`, `rustc`, plus `cargo-deny` for license checks)
- **Tauri v2 system dependencies** (Linux: `webkit2gtk-4.1`, `gtk3`, etc.; macOS: Xcode Command Line Tools; Windows: WebView2 / MSVC Build Tools)

Release downloads require Python 3.14 or, on Linux, Python 3.11+ with GNU tar and zstd. Set `BBK_RELEASE_LOCK` to an absolute lock file path to replay a release.

### 1. Install Dependencies & Fetch Upstreams

```bash
pnpm install --frozen-lockfile
pnpm upstreams:fetch && pnpm upstreams:verify
```

Fetches `mtk6235-sidecar`, protocol v1 golden fixtures, and the `bbk-i518-web` bundle declared in [upstreams.toml](upstreams.toml) and verifies SHA-256 digests.

> **Local Multi-Repo Co-Development**: Within the full [bbk-cappuccino](https://github.com/rainafter-labs/bbk-cappuccino) workspace, running `just sync` or `just dev` at the root generates and maintains `upstreams.local.toml` automatically. Otherwise, if sibling checkouts exist at `../emulator` and `../blender`, copy `upstreams.local.toml.example` to `upstreams.local.toml` (gitignored) and run the command above to link local artifacts; pass `-- --remote` to force remote GitHub Releases.

### 2. Optimize the 3D Phone Asset

```bash
pnpm assets:optimize
```

Runs [optimize.mjs](packages/assets-i518/scripts/optimize.mjs) using `gltf-transform` (meshopt compression + lossless PNG textures) to output `packages/assets-i518/dist/i518.optimized.glb` and `manifest.json` (on `v1.0.1`, reducing GLB size from `9,011,756 B` to `4,244,376 B`) while asserting both color variants, all 16 key `node`/`baseNode` pairs, LCD mesh, 5 variant anchors, and `TEXCOORD_1` CreviceAO remain intact.

### 3. Run Dev Mode or Build

```bash
# Start Tauri v2 desktop app in dev mode
pnpm dev

# Build all packages and run typechecks
pnpm build && pnpm typecheck
```

## Controls & Keymaps

- **Hold the End key for 2 seconds to power on** after selecting the firmware and accepting its license. Use the 3D keypad, the default `Esc` or `F4` key, or `Start` on a gamepad. Hold it again to shut down.
- **Camera**: Starts in front `Use` view; drag the phone or backdrop to enter 360° `Inspect` orbit; press **`F`** to return to `Use`; hold **`Alt`** to display PC keycap hints over the 3D keypad.
- **Keyboard & Gamepad**: Includes **Standard PC** (default), **Numpad Focus**, and **WASD Layout** presets ([keymapPresets.ts](packages/devices/i518/src/keymapPresets.ts)), plus per-key rebinding with conflict detection in Settings:

| Phone Key                        | Standard PC (Default)             | Numpad Focus                              | WASD Layout               | Gamepad (Xbox / PS)                         |
| -------------------------------- | --------------------------------- | ----------------------------------------- | ------------------------- | ------------------------------------------- |
| `UP` / `DOWN` / `LEFT` / `RIGHT` | `Arrow` keys                      | `Arrow` keys                              | `W` `S` `A` `D`           | D-pad / Left stick                          |
| `OK`                             | `Enter` / `Space` / `NumpadEnter` | `Enter` / `Space` / `NumpadEnter`         | `J`                       | `A` / `×` (`button 0`)                      |
| `LSK` / `RSK`                    | `Q` `F1` / `E` `F2` `Backspace`   | `Z` / `X`                                 | `U` / `I`                 | `X`/`□` (`button 2`) / `B`/`○` (`button 1`) |
| `SEND` / `POWER`                 | `C` `F3` / `Esc` `F4`             | `C` `F3` / `Esc` `F4`                     | `K` / `L`                 | `Y`/`△` (`button 3`) / `Start`/`Select`     |
| `0`–`9`                          | Main row / Numpad `0`–`9`         | Numpad `0`–`9` focus                      | Main row / Numpad `0`–`9` | —                                           |
| `STAR` (`*`) / `HASH` (`#`)      | `-` `Numpad*` / `=` `/`           | `Numpad.` `Numpad/` / `Numpad-` `Numpad+` | `-` `Numpad*` / `=` `/`   | `LB` (`button 4`) / `RB` (`button 5`)       |

## Verification Gates

Run the workspace verification suite before submitting changes (commands defined in [package.json](package.json) and [AGENTS.md](AGENTS.md)):

```bash
# Lint & formatting (oxlint + oxfmt)
pnpm lint && pnpm fmt:check

# Workspace build, typecheck & tests
pnpm build && pnpm typecheck && pnpm test

# Dual-stack protocol v1 contract (20 golden fixtures)
cargo test -p bbk-protocol && pnpm --filter @bbk-cappuccino/protocol test

# Device manifest & optimized GLB contract tests
pnpm --filter @bbk-cappuccino/device-i518 test && pnpm --filter @bbk-cappuccino/assets-i518 test

# Rust workspace tests & GPL-3.0-or-later license check
cargo test --workspace && pnpm license:check
```

For architectural decisions and version compatibility records, see [docs/INDEX.md](docs/INDEX.md), [docs/compat.md](docs/compat.md), and [AGENTS.md](AGENTS.md).

## Legal Notice & Disclaimer

1. **No Retail Firmware or Commercial Assets**: This repository ships only original desktop shell source code, shaders, protocol codecs, and build scripts. Any retail firmware binaries or resources loaded at runtime must be obtained by the user from legitimately owned hardware strictly for personal study, systems research, or preservation.
2. **Trademarks & Third-Party IP**: Brand marks such as "BBK", "步步高", "vivo", "SRS", "WOW HD", and third-party pre-installed software names belong to their respective owners. This project is an independent non-commercial reconstruction with no affiliation or endorsement.

## License

Copyright (C) 2026 IceTeacher

This repository is licensed under **[GNU General Public License v3.0 or later (`GPL-3.0-or-later`)](LICENSE)** (enforced via [deny.toml](deny.toml)):

- [bbk-cappuccino-emulator](https://github.com/rainafter-labs/bbk-cappuccino-emulator) (`GPL-2.0-only`): executed solely as an independent child process communicating over stdio, without static linking;
- [bbk-cappuccino-blender](https://github.com/rainafter-labs/bbk-cappuccino-blender) Web Asset Bundle: 3D geometry and baked textures are consumed under `CC-BY-SA-4.0 OR GPL-2.0-or-later`, while baked keypad/screen font artwork remains under `OFL-1.1` (`ATTRIBUTION.md` and `LICENSES/` are emitted by `pnpm assets:optimize`);
- `pnpm license:check` audits Rust dependencies with cargo-deny and checks the full license expressions of production Node dependencies with pnpm. Unknown and GPL-2.0-only licenses fail the checks.
