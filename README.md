# 步步高（BBK）i518B 音乐手机 3D 桌面模拟器

[![Tauri v2](https://img.shields.io/badge/Tauri-v2-FFC131?logo=tauri&logoColor=white)](#四仓库边界与协议契约)
[![Three.js + R3F](https://img.shields.io/badge/3D-Three.js%20%2B%20R3F-000000?logo=threedotjs&logoColor=white)](#实现机制与代码索引)
[![Platform](https://img.shields.io/badge/Platform-Linux%20%7C%20macOS%20%7C%20Windows-14795e)](#前置环境与构建)
[![Releases](https://img.shields.io/github/v/release/rainafter-labs/bbk-cappuccino?label=Product%20Release)](https://github.com/rainafter-labs/bbk-cappuccino/releases)
[![License: GPL-3.0-or-later](https://img.shields.io/badge/License-GPL--3.0--or--later-blue.svg)](#开源许可证)
[![English README](https://img.shields.io/badge/README-English-blue)](README_en.md)

简体中文 | [English](README_en.md) · [下载完整桌面发行版（主仓库 Releases）](https://github.com/rainafter-labs/bbk-cappuccino/releases)

**bbk-cappuccino** 系列的跨平台桌面端应用，基于 **Tauri v2 + React 19 + React Three Fiber + Three.js** 构建。应用以独立子进程形式拉起上游 ARM9/MT6235B 模拟器，将 `240×320` 帧缓冲、8 通道音频与按键/外设状态映射至同源 Blender 实测 3D 机模与棚拍舞台中。

> **仓库范围与合规边界**：本仓库仅包含桌面壳源码、着色器、协议编解码与构建脚本，**不包含、也不分发任何原厂固件镜像（`ROM`、`SECONDARY_ROM`、`DEMAND_PAGING_ROM0`）、`.sym` 符号表或受版权保护的商业资源**。运行真实系统需在设置中通过固件导入向导提供用户自行提取的合法固件；无固件时可切换至 `Mock` 传输模式预览 3D 机模、按键反馈与本地音频。

## 实机截图

|                                                                 |                                                       |                                                                 |
| :-------------------------------------------------------------: | :---------------------------------------------------: | :-------------------------------------------------------------: |
|             ![主界面](docs/assets/app-main-use.png)             | ![白色机身反光](docs/assets/app-white-reflection.png) | ![非全贴合屏幕特写](docs/assets/closeup-white-screen-bezel.png) |
| ![键盘背光特写](docs/assets/closeup-black-keypad-backlight.png) | ![背面镜头特写](docs/assets/closeup-back-camera.png)  |        ![电池设置](docs/assets/app-settings-battery.png)        |

## 四仓库边界与协议契约

`bbk-cappuccino` 采用四仓库物理与许可证解耦结构，不使用 Git submodule，也不合并 monorepo。[upstreams.toml](upstreams.toml) 声明兼容范围，正式产品构建由根工作区 [bbk-cappuccino](https://github.com/rainafter-labs/bbk-cappuccino) 解析生成统一 `release.lock.json`；本地全栈联调可通过被 `.gitignore` 忽略的 `upstreams.local.toml`（或根工作区的 `just sync` / `just dev`）指向同级源码目录。仅修改桌面界面、材质或音频时，也可单独克隆本仓库直接消费上游 GitHub Releases 制品。

```mermaid
flowchart LR
    EMU["bbk-cappuccino-emulator<br/>(GPL-2.0-only · 独立子进程)"] -->|"stdio 二进制协议 v1<br/>帧缓冲 / WAV / 按键 / 外设"| CORE["apps/desktop/src-tauri<br/>(Tauri v2 · R: tauri::Runtime)"]
    BLD["bbk-cappuccino-blender<br/>(CC-BY-SA-4.0 / GPL-2.0-or-later)"] -->|"i518.glb + manifest.json<br/>(optimize.mjs -> meshopt)"| SCENE["packages/scene<br/>(R3F + Three.js 渲染管线)"]
    ROOT["bbk-cappuccino<br/>(工作区编排 · 联合验证 · 五平台打包)"] -.->|"just sync / resolve<br/>release.lock.json"| CORE
    CORE -->|"RGB24 帧 / 按键状态 / 背光"| SCENE
    CORE -->|"8 通道 PCM/WAV 指令"| AUDIO["packages/audio<br/>(WebAudio 混音与缓存)"]
    SCENE --> UI["apps/desktop/src<br/>(React 19 · 设置 / 键位 / 固件)"]
    AUDIO --> UI
```

| 仓库                                                                                 | 职责                                 | 契约与制品边界（兼容范围见 [upstreams.toml](upstreams.toml)）    | 许可证                                                                               |
| ------------------------------------------------------------------------------------ | ------------------------------------ | ---------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| [bbk-cappuccino](https://github.com/rainafter-labs/bbk-cappuccino)                   | 多仓库工作区编排、联合验证与产品发版 | `meta` + `just` 调度、`release.lock.json` 锁定与五平台便携包打包 | `GPL-3.0-or-later`                                                                   |
| [bbk-cappuccino-emulator](https://github.com/rainafter-labs/bbk-cappuccino-emulator) | MT6235B 硬件 + RTOS + 固件模拟       | `mtk6235-sidecar` 独立进程 + 大端 stdio 二进制协议 `v1`          | `GPL-2.0-only`                                                                       |
| [bbk-cappuccino-blender](https://github.com/rainafter-labs/bbk-cappuccino-blender)   | 1:1 实测 BBK i518 3D 资产与贴图      | `bbk-i518-web-<ver>.zip` + `manifestVersion: 1`                  | 脚本 `GPL-2.0-or-later`；模型纹理 `CC-BY-SA-4.0 OR GPL-2.0-or-later`；字体 `OFL-1.1` |
| **bbk-cappuccino-desktop**（本仓库）                                                 | 桌面壳、3D 渲染管线、音频与协议桥    | TS/Rust 双端 `bbk-protocol` + 20 组金标契约样本 + GLB 优化校验   | `GPL-3.0-or-later`                                                                   |

## 实现机制与代码索引

### 1. 3D 渲染管线与材质（`packages/scene`）

- **增量渲染与静态舞台缓存**（[SceneRenderPipeline.tsx](packages/scene/src/pipeline/SceneRenderPipeline.tsx)）：
  - `gl.shadowMap.autoUpdate = false`，仅当机模位姿、配色变体或灯光变更时按需重绘阴影贴图（`StudioLightingRig.tsx` 中 `high` 为 `1024²`，`ultra` 为 `1536²`）。
  - 相机与机身停稳后缓存线性离屏底图与 `DEPTH24_STENCIL8` 缓冲；模拟器以 30–60 Hz 推送新帧时进入 `lcdFastPath.ts`，仅重绘 `ScreenLCD + FrontGlass`（借助 Stencil 遮罩隔离屏幕外区域）并执行单次合并输出。
  - 动态帧后处理支持独立开关（[renderOptions.ts](packages/scene/src/renderOptions.ts)）：`HalfFloatType` HDR 离屏缓冲、最高 4× MSAA、半分辨率裁剪 `FastGtaoPass`、1/4 分辨率起跳的 `DualKawaseBloom`、可选 `SMAAPass` 及 `AgX` 色调映射输出；超采样倍率支持 `auto` / `1×` / `1.25×` / `1.5×`（最终 DPR 上限 `2×`）。
- **物理材质与屏幕着色器**：
  - [lcdScreenMaterial.ts](packages/scene/src/materials/lcdScreenMaterial.ts)：通过 `onBeforeCompile` 注入 Sharp-Bilinear 采样、基于 `fwidth` 奈奎斯特阈值平滑淡出的像素栅格与 RGB 子像素条纹、以及 TFT-TN 视角色偏与对比度衰减。
  - [i518Materials.ts](packages/scene/src/materials/i518Materials.ts) 与 [keypadBacklight.ts](packages/scene/src/materials/keypadBacklight.ts)：`FrontGlass` 使用 `CustomBlending(One, OneMinusSrcAlpha)` 与 `ndotv` 菲涅尔公式在透明透出下层 LCD 的同时保留斜角反射；水晶键帽基于局部法线坡度 `length(objectNormal.xy)` 渲染迎光亮棱与背光暗槽；`Black` 变体随 `keypadLed` 驱动字形自发光贴图。
- **棚拍照明**（[StudioLightingRig.tsx](packages/scene/src/environment/StudioLightingRig.tsx)）：以 `sigma = 0` 的线性 HDR PMREM 环境贴图为主，`high`/`ultra` 保留 1 盏偏侧高位 `RectAreaLight` 与 1 盏主投影方向光，`low` 档关闭 `RectAreaLight` 与阴影以降低核显负载；支持 `studio`（自然白光）与 `warm`（暖光）两组环境预设。

### 2. 视角状态机、键位与手柄输入（`packages/scene` · `packages/devices/i518` · `apps/desktop`）

- **三态视角机**（[sceneStateMachine.ts](packages/scene/src/camera/sceneStateMachine.ts) · [PhoneCameraRig.tsx](packages/scene/src/camera/PhoneCameraRig.tsx)）：使用 XState v5 管理 `onboarding / use / inspect` 三态（旧版配置中的 `classic2d` / `desk` 字段会在启动加载 [settings.rs](apps/desktop/src-tauri/src/settings.rs) 时自动迁移回 3D `use` 视角）。默认处于正面可操作的 `use` 视角，拖拽机模或背景切入 `inspect` 360° 自由环绕，按 `F` 键平滑回正，右上角菜单提供 **正面 / 背面 / 侧面 / 底部** 预设跳转与 **白 / 黑** 变体切换。
- **键盘与 `Alt` 提示浮层**（[useKeyboardMapping.ts](apps/desktop/src/hooks/useKeyboardMapping.ts) · [KeyHintOverlay.tsx](packages/scene/src/components/KeyHintOverlay.tsx)）：基于 `KeyboardEvent.code` 绑定物理键位（规避中文输入法或非美式布局干扰），在输入框/菜单打开时自动隔离不拦截；按住 `Alt` 会在 3D 按键上方实时投影当前绑定的 PC 键帽标签。
- **即插即用游戏手柄**（[useGamepadMapping.ts](apps/desktop/src/hooks/useGamepadMapping.ts)）：仅在检测到真实手柄连接时激活 `requestAnimationFrame` 轮询，无手柄时零轮询开销。

### 3. 音频管线、固件保险库与外设控制（`packages/audio` · `apps/desktop`）

- **8 通道 WebAudio 混音器**（[engine.ts](packages/audio/src/engine.ts)）：消费 sidecar 下发的 `AudioHas` / `AudioLoad` / `AudioPlay` / `AudioPause` / `AudioResume` / `AudioStop` / `AudioVolume` / `AudioRoute` 指令，通过 8 路独立增益通道汇入 `deviceBus -> masterGain -> destination`，配合 LRU `AudioBufferCache` 与流式 WAV 归一化解码（[wav.ts](packages/audio/src/wav.ts)）。（注：`deviceBus` 为后续空间化节点预留了图边界，当前版本仅在 [diagnostics.ts](apps/desktop/src/diagnostics.ts) 的硬件自检中探测 WebView 的 `PannerNode(HRTF)` 支持情况，尚未在音频图中挂载空间声像与混响节点。）
- **固件目录选择与校验**（[FirmwareSettingsSection.tsx](apps/desktop/src/components/FirmwareSettingsSection.tsx) · [probe.rs](apps/desktop/src-tauri/src/firmware/probe.rs)）：与 SD 卡目录一致的单目录选择交互，内置合规声明与合法持有确认；调用上游工具校验 `ROM`、`SECONDARY_ROM`、`DEMAND_PAGING_ROM0` 与 `.sym` 的文件大小、SHA-256 及 4 个内核启动里程碑（`INT_Initialize`、`MMI_task`、`IdleTask`、`EntryIdleScreen`）。
- **开机选项与外设状态**：可在设置中配置跳过开机动画、虚拟 SIM 卡、允许联网、挂载/弹出虚拟 SD 卡镜像（`.img`），以及实时同步有线耳机（音频路由切换）、USB 充电开关与 `5%–100%` 电池电量。

### 4. 双运行时 Rust 中枢与协议边界（`apps/desktop/src-tauri` · `packages/protocol`）

- **双端协议 v1**（[lib.rs](packages/protocol/rust/src/lib.rs) · [wire.rs](packages/protocol/rust/src/wire.rs)）：采用 `[u32 be wire_len][u8 kind][u32 be seq][payload]` 大端线帧，强制执行负载上限（`MAX_CONTROL_PAYLOAD_BYTES = 1 MiB`、`MAX_AUDIO_PAYLOAD_BYTES = 16 MiB`、`MAX_SCREENSHOT_PAYLOAD_BYTES = 4 MiB`、`MSGPACK_MAX_DEPTH = 32`）与协议版本兼容协商（`1.0`），双端共同通过 `vendor/emulator/fixtures/v1` 中的 20 组金标样本往返测试。
- **Tauri 双运行时泛型与显卡预注入**：Rust 命令与窗口逻辑编写在 `R: tauri::Runtime` 泛型下，默认启用 `runtime-wry`（Linux 下使用 `webkit2gtk`），并保留 `runtime-cef` Cargo feature 边界（[Cargo.toml](apps/desktop/src-tauri/Cargo.toml)）；TS ↔ Rust IPC 通过 `tauri-specta` 自动生成类型绑定（[bindings.ts](apps/desktop/src/bindings.ts)）。[gpu/mod.rs](apps/desktop/src-tauri/src/gpu/mod.rs) 会在 WebView 创建前读取 `settings.json` 中的 `gpuPreference`，按需注入 `DRI_PRIME`、`__NV_PRIME_RENDER_OFFLOAD`、`MESA_VK_DEVICE_SELECT`、`WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS` 等环境变量并在切卡后触发平滑重启。

## 目录结构

```text
.
├── apps/
│   └── desktop/                  # Tauri v2 + React 19 桌面应用（@bbk-cappuccino/desktop）
│       ├── src/                  # 前端视图、Zustand 状态、键盘/手柄 Hook、设置与诊断面板
│       └── src-tauri/            # Rust 中枢、sidecar 监控、GPU 预注入、固件库与协议桥接
├── packages/
│   ├── assets-i518/              # 上游 Web 资产包导出校验与 gltf-transform (meshopt) 优化管线
│   ├── audio/                    # 8 通道 WebAudio 混音器、PCM LRU 缓存与 WAV 归一化
│   ├── config/                   # 共享 tsconfig 配置
│   ├── devices/i518/             # manifest.json 校验、变体节点表与键位预设方案
│   ├── emu-client/               # EmuTransport 抽象、TauriTransport 与 MockTransport
│   ├── protocol/                 # TS 与 Rust (bbk-protocol) 协议 v1 编解码及 20 组金标测试
│   ├── scene/                    # R3F 棚拍舞台、材质覆写、LCD/后处理管线与相机控制
│   └── ui/                       # 设计 token 与 Liquid Glass / 面板表单组件
├── tools/
│   └── upstreams/                # 上游 Release 下载、SHA-256 校验与本地覆盖解析 CLI
├── docs/                         # 架构文档、版本兼容矩阵、B6/B7 报告与 README 实机截图
├── upstreams.toml                # 上游版本范围与协议约束
├── upstreams.local.toml.example  # 本地三仓库联调覆盖模板
├── deny.toml                     # cargo-deny 许可证门禁策略
├── AGENTS.md                     # 仓库级架构不变量与代码规范
└── LICENSE                       # GNU General Public License v3.0 or later
```

## 前置环境与构建

### 前置依赖

- **Node.js `>= 22.0.0`** 与 **pnpm `>= 10.0.0`**（[package.json](package.json) 锁定 `pnpm@11.7.0`）
- **Rust 工具链**（`cargo`、`rustc`，许可证门禁另需 `cargo-deny`）
- **Tauri v2 系统依赖**（Linux 需 `webkit2gtk-4.1`、`gtk3` 等；macOS 需 Xcode Command Line Tools；Windows 需 WebView2 与 MSVC Build Tools）

正式制品同步需要 Python 3.14（Linux 也可用 Python 3.11+ 与 GNU tar、zstd）。详见[发行版解析与重放](docs/UPSTREAM_UPGRADES.md#resolve)。

### 1. 安装依赖并拉取上游制品

```bash
pnpm install --frozen-lockfile
pnpm upstreams:fetch && pnpm upstreams:verify
```

命令将按 [upstreams.toml](upstreams.toml) 下载 `mtk6235-sidecar`、protocol v1 金标样本与 `bbk-i518-web` 资产包并校验 SHA-256。

> **本地多仓库联调**：若通过 [bbk-cappuccino](https://github.com/rainafter-labs/bbk-cappuccino) 完整工作区开发，在根目录运行 `just sync` 或 `just dev` 会自动生成并维护 `upstreams.local.toml`；在独立目录中也可手动复制 `upstreams.local.toml.example` 为 `upstreams.local.toml`（已被 `.gitignore` 忽略）指向同级 `../emulator` 与 `../blender` 后执行上述命令；追加 `-- --remote` 可强制拉取远端 Release。

### 2. 优化 3D 机模资产

```bash
pnpm assets:optimize
```

执行 [optimize.mjs](packages/assets-i518/scripts/optimize.mjs)，使用 `gltf-transform`（meshopt 压缩、无损 PNG 贴图）生成 `packages/assets-i518/dist/i518.optimized.glb` 与 `manifest.json`（以 `v1.0.1` 实测为例，GLB 体积由 `9,011,756 B` 降至 `4,244,376 B`），并校验 `White`/`Black` 双变体、16 组按键 `node`/`baseNode`、屏幕节点、5 个外设锚点与 `TEXCOORD_1` CreviceAO 完整留存。

### 3. 启动开发环境或构建

```bash
# 启动 Tauri v2 桌面端开发模式
pnpm dev

# 全工作区构建与类型检查
pnpm build && pnpm typecheck
```

## 操控与键位预设

- **长按挂机键 2 秒开机**。首次使用需选择固件并同意许可声明。可以按住 3D 机身上的挂机键，也可以使用默认键位 `Esc`、`F4` 或手柄的 `Start`。开机后再次长按挂机键即可关机。
- **视角操控**：默认正面 `Use` 视角；拖拽机身或背景进入 `Inspect` 360° 自由检视；按 **`F`** 回到正面 `Use` 视角；按住 **`Alt`** 显示 3D 键帽提示浮层。
- **键盘映射**：内置 **标准 PC（默认）**、**小键盘优先**、**WASD 游戏手位** 三套预设（[keymapPresets.ts](packages/devices/i518/src/keymapPresets.ts)），设置「键位」页签支持逐键覆写与冲突检测：

| 手机语义键                       | 标准 PC（默认）                   | 小键盘优先                                | WASD 游戏手位           | 手柄（Xbox / PS 映射）                      |
| -------------------------------- | --------------------------------- | ----------------------------------------- | ----------------------- | ------------------------------------------- |
| `UP` / `DOWN` / `LEFT` / `RIGHT` | `↑` `↓` `←` `→`                   | `↑` `↓` `←` `→`                           | `W` `S` `A` `D`         | 十字键 / 左摇杆                             |
| `OK`                             | `Enter` / `Space` / `NumpadEnter` | `Enter` / `Space` / `NumpadEnter`         | `J`                     | `A` / `×` (`button 0`)                      |
| `LSK` / `RSK`                    | `Q` `F1` / `E` `F2` `Backspace`   | `Z` / `X`                                 | `U` / `I`               | `X`/`□` (`button 2`) / `B`/`○` (`button 1`) |
| `SEND` / `POWER`                 | `C` `F3` / `Esc` `F4`             | `C` `F3` / `Esc` `F4`                     | `K` / `L`               | `Y`/`△` (`button 3`) / `Start`/`Select`     |
| `0`–`9`                          | 主键盘 / 小键盘 `0`–`9`           | 强化右侧小键盘 `0`–`9`                    | 主键盘 / 小键盘 `0`–`9` | —                                           |
| `STAR` (`*`) / `HASH` (`#`)      | `-` `Numpad*` / `=` `/`           | `Numpad.` `Numpad/` / `Numpad-` `Numpad+` | `-` `Numpad*` / `=` `/` | `LB` (`button 4`) / `RB` (`button 5`)       |

## 验证门禁

提交变更前可执行仓库级验证命令（来源见 [package.json](package.json) 与 [AGENTS.md](AGENTS.md)）：

```bash
# 代码检查与格式校验（oxlint + oxfmt）
pnpm lint && pnpm fmt:check

# 全工作区构建、类型检查与前端测试
pnpm build && pnpm typecheck && pnpm test

# 协议双端契约测试（20 组 v1 金标样本）
cargo test -p bbk-protocol && pnpm --filter @bbk-cappuccino/protocol test

# 设备定义与优化后 GLB 契约测试
pnpm --filter @bbk-cappuccino/device-i518 test && pnpm --filter @bbk-cappuccino/assets-i518 test

# Rust 工作区测试与 GPL-3.0-or-later 许可证检查
cargo test --workspace && pnpm license:check
```

更多设计细节与版本矩阵请参阅 [docs/INDEX.md](docs/INDEX.md)、[docs/compat.md](docs/compat.md) 与 [AGENTS.md](AGENTS.md)。

## 合规与版权声明

1. **不含原厂固件与商业资源**：本仓库仅提供桌面壳源码、着色器、协议实现与工具链。运行真实系统所需的原厂固件二进制与资源文件须由用户从合法持有的实体设备自行提取，且仅限个人学习、系统研究与数字保存用途。
2. **商标与第三方知识产权**：文中及机模/界面中出现的“步步高（BBK）”“vivo”“SRS”“WOW HD”及固件内置第三方软件名称与标识归各自原权利人所有。本项目为独立非商业技术复原，与上述权利人不存在隶属、授权或商业关联。

## 开源许可证

Copyright (C) 2026 IceTeacher

本仓库基于 **[GNU General Public License v3.0 or later（GPL-3.0-or-later）](LICENSE)** 开源发布（依赖门禁见 [deny.toml](deny.toml)）：

- [bbk-cappuccino-emulator](https://github.com/rainafter-labs/bbk-cappuccino-emulator)（`GPL-2.0-only`）：独立进程通过 stdio 管道通信，不与本仓库代码静态链接；
- [bbk-cappuccino-blender](https://github.com/rainafter-labs/bbk-cappuccino-blender) Web 资产包：模型与烘焙纹理以 `CC-BY-SA-4.0 OR GPL-2.0-or-later` 消费，内嵌烘焙字形保留上游 `OFL-1.1`（随 `pnpm assets:optimize` 生成 `ATTRIBUTION.md` 与 `LICENSES/`）；
- `pnpm license:check` 分别通过 cargo-deny 检查 Rust 依赖、通过 pnpm 检查 Node 生产依赖的完整许可表达式。未知许可和仅授权 GPLv2 的依赖会阻止构建。
