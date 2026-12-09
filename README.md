# 步步高（BBK）i518B 音乐手机 3D 桌面模拟器

[![Tauri v2](https://img.shields.io/badge/Tauri-v2-FFC131?logo=tauri&logoColor=white)](#技术架构与三仓库关系)
[![Three.js + R3F](https://img.shields.io/badge/3D-Three.js%20%2B%20R3F-000000?logo=threedotjs&logoColor=white)](#核心功能与实现特性)
[![Platform](https://img.shields.io/badge/Platform-Linux%20%7C%20macOS%20%7C%20Windows-14795e)](#前置环境)
[![License: GPL-3.0-or-later](https://img.shields.io/badge/License-GPL--3.0--or--later-blue.svg)](#开源许可证)
[![English README](https://img.shields.io/badge/README-English-blue)](README_en.md)

简体中文 | [English](README_en.md)

**bbk-cappuccino** 系列的跨平台 3D 桌面前端，基于 **Tauri v2 + React 19 + React Three Fiber + Three.js** 构建，原生支持 **Linux**、**macOS** 与 **Windows**。

本项目将独立维护的两个上游项目——[bbk-cappuccino-emulator](https://github.com/rainafter-labs/BBK-Cappuccino-Emulator)（MT6235B / ARM926EJ-S 指令级模拟器 sidecar）与 [bbk-cappuccino-blender](https://github.com/rainafter-labs/bbk-cappuccino-blender)（1:1 实测建模的 BBK i518 3D Web 资产包）——组合为一体：在 Blender 同源的高级棚拍 3D 舞台中实时驱动 240×320 非全贴合彩屏、水晶按键反馈、HRTF 3D 空间音效，并保留低开销的经典 2D 纯屏模式。

> **定位与合规声明**：本仓库仅提供桌面交互壳、3D 渲染舞台与空间音频引擎，**不包含、不提供、也不分发任何原厂固件二进制（`ROM`、`SECONDARY_ROM`、`DEMAND_PAGING_ROM0`）、符号表或受版权保护的商业资源**。运行时需通过内置固件导入向导自行提供合法持有的实机固件，详见[合规与版权声明](#合规与版权声明)。

## 技术架构与三仓库关系

`bbk-cappuccino` 系列坚持**三仓库物理与许可证解耦**原则，不合并 monorepo，也不使用 Git submodule，而是通过 [upstreams.toml](upstreams.toml) 中的版本、Tag、协议契约与 SHA256 摘要消费两个上游的 Release 制品（本地联调时可通过被忽略的 `upstreams.local.toml` 指向同级源码目录）：

```mermaid
flowchart LR
    EMU["bbk-cappuccino-emulator<br/>(GPL-2.0-only · Sidecar)"] -->|"stdio 二进制协议 v1<br/>RGB24 帧 / PCM / 按键 / 外设"| CORE["Tauri v2 Rust 中枢<br/>(R: tauri::Runtime · Wry / CEF)"]
    BLD["bbk-cappuccino-blender<br/>(CC-BY-SA-4.0 / GPL-2.0-or-later)"] -->|"i518.glb + manifest.json<br/>(meshopt 优化)"| SCENE["@bbk-cappuccino/scene<br/>(R3F + Three.js 棚拍舞台)"]
    CORE -->|"帧缓冲纹理 / 按键动画 / 音频"| SCENE
    CORE -->|"8 通道 PCM 流"| AUDIO["@bbk-cappuccino/audio<br/>(WebAudio HRTF + 卷积混响)"]
    SCENE --> UI["@bbk-cappuccino/desktop<br/>(菜单化外设 / 固件向导 / 经典 2D)"]
    AUDIO --> UI
```

| 仓库                                                                                 | 定位与职责                             | 协议 / 制品边界                                                                         | 开源许可证                                                                      |
| ------------------------------------------------------------------------------------ | -------------------------------------- | --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| [bbk-cappuccino-emulator](https://github.com/rainafter-labs/BBK-Cappuccino-Emulator) | MT6235B 硬件 + RTOS + 固件模拟器       | 独立 `mtk6235-sidecar` 子进程 + 大端 stdio 二进制协议 `v1`（当前锁定 `v0.2.0`）         | `GPL-2.0-only`                                                                  |
| [bbk-cappuccino-blender](https://github.com/rainafter-labs/bbk-cappuccino-blender)   | BBK i518 外观模型、贴图与 Lookdev      | 版本化 Web 资产包 `bbk-i518-web-<ver>.zip` 与 `manifestVersion: 1`（当前锁定 `v1.0.1`） | 脚本 `GPL-2.0-or-later`；资产 `CC-BY-SA-4.0 / GPL-2.0-or-later`；字体 `OFL-1.1` |
| **bbk-cappuccino-desktop**（本仓库）                                                 | 桌面壳、棚拍舞台、空间音频与前后端桥接 | `bbk-protocol` 双端编解码 + 20 组金标契约 + 资产优化管线                                | `GPL-3.0-or-later`                                                              |

## 核心功能与实现特性

| 子系统                       | 核心功能                                                                                                                           | 关键实现机制                                                                                                                                                                |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **高级棚拍 3D 舞台**         | Blender 同源双面框布光与无限延伸渐变无影墙地面；白色 / 黑色双机身变体秒切；多 GPU 自适应与手动选择器                               | `@bbk-cappuccino/scene`、`StudioBackdrop` 渐变舞台、`StudioLightingRig`（16 点 Vogel Disk PCF 软影）+ PMREM 环境贴图                                                        |
| **物理级机模与屏幕材质**     | 保留 `ScreenInnerBezel` 非全贴合黑色内腔，盖板玻璃低反射抗正面眩光，16 组按键双层水晶结构随按压动画与键盘背光联动                  | `i518Materials`、`LcdScreenMaterial`（RGB24 实时上传 + TFT-TN 视角对比度/子像素网格）、`keypadBacklight`、`AgX - Medium High Contrast` 色调映射与可选 `GTAO`/`SMAA`/`Bloom` |
| **多视图状态机与经典 2D**    | `Use`（正面可操作棚拍视角）/ `Inspect`（360° 自由环绕与 Front/Back/Side/Bottom 机位预设）/ `Classic2D`（纯粹 2D 液晶模式）无缝切换 | XState v5 `sceneStateMachine` + `PhoneCameraRig`（`F` 键与空白处双击回正）+ `Classic2DView`                                                                                 |
| **3D 空间音频引擎**          | 按键音、MIDI、MP3/MP4 与提示音实时播放；随模型转角与扬声器/听筒物理锚点动态变化声场方位与近场房间混响                              | `@bbk-cappuccino/audio` 8 通道 WebAudio 混音、PCM LRU 缓存、`PannerNode(HRTF)`、声学锚点定向遮挡衰减与 `ConvolverNode`                                                      |
| **菜单化外设与固件保险库**   | 顶部菜单集中控制充电器、有线耳机音频路由、虚拟电池电量、虚拟 TF/SD 卡、合成/硬件摄像头及 SIM/联网启动项；内置固件引导与磁盘复用    | `PeripheralsMenu`、`FirmwareWizardModal`、SHA256 本地固件校验、自动建仓与外设环境即时同步                                                                                   |
| **跨平台双运行时 Rust 中枢** | Linux 优先 Wry（`webkit2gtk`），同时预留 `runtime-cef` feature 边界以支持切换 CEF；TypeScript ↔ Rust 类型安全绑定                  | `R: tauri::Runtime` 全泛型 Tauri v2 架构、`tauri-specta` 自动生成绑定、`bbk-protocol` 双端协议帧校验                                                                        |

## 目录结构

本项目采用 **Turborepo + pnpm workspace + Rust Cargo workspace** 管理：

```text
.
├── apps/
│   └── desktop/                  # Tauri v2 + React 19 主桌面应用（@bbk-cappuccino/desktop）
│       ├── src/                  # 前端 UI、状态管理、键盘/手柄映射、设置与诊断面板
│       └── src-tauri/            # Rust 中枢、sidecar 监管、协议桥接与固件库管理
├── packages/
│   ├── assets-i518/              # 上游 blender Web 资产包导入、契约校验与 gltf-transform (meshopt) 优化
│   ├── audio/                    # WebAudio 8 通道混音器、PCM 缓存与 HRTF 空间音频引擎
│   ├── config/                   # 共享 tsconfig 基础配置
│   ├── devices/i518/             # manifest.json 解析、变体节点表与 KeyboardEvent.code / 预设键位映射
│   ├── emu-client/               # EmuTransport 抽象、TauriTransport 与无固件开发的 MockTransport
│   ├── protocol/                 # TypeScript 与 Rust (bbk-protocol) 双端二进制协议 v1 编解码与金标测试
│   ├── scene/                    # R3F 棚拍舞台、B6 校准材质、LCD/后处理着色器与交互命中检测
│   └── ui/                       # 设计 token 与通用 DOM 表单 / 菜单组件
├── tools/
│   └── upstreams/                # 上游 Release 拉取、SHA256 校验与本地覆盖解析 CLI
├── docs/                         # 架构设计、上游升级清单、B6 对比报告与版本兼容矩阵
├── upstreams.toml                # 正式锁定的上游版本、Tag 与 SHA256 摘要
├── upstreams.local.toml.example  # 本地三仓库联调覆盖配置模板
├── deny.toml                     # cargo-deny 许可证合规门禁（GPL-3.0-or-later 白名单）
├── AGENTS.md                     # 仓库级协作规范与验证门禁
└── LICENSE                       # GNU General Public License v3.0 or later
```

## 快速开始

### 前置环境

- **Node.js `>= 22.0.0`** 与 **pnpm `>= 10.0.0`**（推荐与 `package.json` 一致的 `pnpm@11.7.0`）
- **Rust 工具链**（`cargo`、`rustc`，以及可选的 `cargo-deny` 用于许可证门禁检查）
- **Tauri v2 系统构建依赖**（Linux 下需安装 `webkit2gtk-4.1`、`gtk3`、`libayatana-appindicator` 等 Tauri 依赖；macOS / Windows 对应 Xcode CLT / WebView2）
- 如需在没有真机 sidecar 的环境下运行，支持通过无本地真机固件的 Mock 模式启动前端调试

### 1. 安装依赖

```bash
pnpm install
```

### 2. 拉取与校验上游制品

默认从 [upstreams.toml](upstreams.toml) 锁定的 GitHub Release 下载 `mtk6235-sidecar`、`protocol` 金标样本与 `bbk-i518-web` 资产包并校验 SHA256：

```bash
pnpm upstreams:fetch && pnpm upstreams:verify
```

> **本地三仓库联动开发**：如果同时克隆了同级目录 `../qemu` 与 `../model/BBK-i518`，可复制模板 `upstreams.local.toml.example` 为 `upstreams.local.toml`（已被 `.gitignore` 忽略），再运行上述命令即可直接链接本地源码与本地导出制品；如需强制走远端 Release，可追加 `-- --remote`。

### 3. 优化 3D 手机资产

```bash
pnpm assets:optimize
```

执行 `gltf-transform`（meshopt 压缩与空洞/几何契约校验），生成桌面端消费的优化版 `i518.glb` 并验证双色变体、16 组按键 `node`/`baseNode`、屏幕与 5 个外部物理锚点完整留存。

### 4. 启动开发或构建

```bash
# 启动 Tauri v2 桌面开发环境
pnpm dev

# 全仓库构建与类型检查
pnpm build && pnpm typecheck
```

首次启动应用后，顶部栏提供 **固件导入向导**：完成合规确认后，选择用户自备的合法 BBK i518B 固件目录（或打包归档，内含 `ROM`、`SECONDARY_ROM`、`DEMAND_PAGING_ROM0` 与 `*.sym`），即可冷启动进入实机系统。若暂未配置固件，可在设置或向导中切换至 `Mock` 模式体验 3D 棚拍机模、键盘联动与空间音频预览。

## 操控与快捷键

### 视角与交互

- **相机操作**：默认处于 `Use` 正面工作视角；在背景或机身上拖拽进入 `Inspect` 360° 自由检视；**按 `F` 键**或**双击非按键空白区域**一键回到正面 `Use` 视角；顶部栏也可直接切换 **正面 / 背面 / 侧面 / 底部 / 经典 2D**。
- **按键交互**：支持直接鼠标点击 3D 水晶按键（含独立物理按键按压位移）、PC 键盘物理键码映射以及即插即用 **标准游戏手柄（Gamepad）**。
- **快捷键提示**：按住 `Alt` 键可在 3D 机模表面实时浮现各按键对应的 PC 键帽映射标签（方向键会自动展开为十字指示）。

### 键盘默认映射与预设方案

内置三套预设方案——**标准 PC（默认）**、**小键盘优先（Numpad Focus）**、**WASD 游戏手位**，并在设置弹窗提供可视化自定义键位编辑器与冲突检测：

| 物理按键（标准 PC 默认）           | 手机语义键                       | 说明          |
| ---------------------------------- | -------------------------------- | ------------- |
| `↑` `↓` `←` `→`                    | `UP` / `DOWN` / `LEFT` / `RIGHT` | 方向导航键    |
| `Enter` / `Space` / 小键盘 `Enter` | `OK`                             | 中心确认键    |
| `Q` / `F1`                         | `LSK`                            | 左软键        |
| `E` / `F2` / `Backspace`           | `RSK`                            | 右软键        |
| `0`–`9`（主键盘 / 小键盘）         | `0`–`9`                          | 数字键区      |
| `-` / 小键盘 `*`                   | `STAR`                           | `*` 星号键    |
| `=` / `/`                          | `HASH`                           | `#` 井号键    |
| `C` / `F3`                         | `SEND`                           | 拨号键        |
| `Esc` / `F4`                       | `POWER`                          | 电源 / 挂机键 |

## 测试、校验与开发协作

交付修改前请确保全量验证门禁通过：

```bash
# 静态检查与格式化（oxlint + oxfmt）
pnpm lint && pnpm fmt:check

# TS 构建、类型检查与全量单测
pnpm build && pnpm typecheck && pnpm test

# 协议双端契约测试（20 组金标样本）
cargo test -p bbk-protocol && pnpm --filter @bbk-cappuccino/protocol test

# 手机设备表与 GLB 优化契约测试
pnpm --filter @bbk-cappuccino/device-i518 test && pnpm --filter @bbk-cappuccino/assets-i518 test

# Rust 工作区测试与 GPL-3.0-or-later 许可证门禁
cargo test --workspace && cargo deny check licenses
```

参与协作前请先阅读 [AGENTS.md](AGENTS.md) 与 [docs/INDEX.md](docs/INDEX.md) 了解双端运行时约束、文件大小红线与中文提交信息规范（`type(scope): emoji 中文描述`）。

## 合规与版权声明

1. **不包含任何原厂固件与商业资源**：本仓库严格仅包含原创桌面壳源码、着色器、协议编解码与构建工具，**不包含、不提供、也不分发**任何步步高/BBK/vivo 原厂固件二进制文件、符号表、出厂资源包、词典课件或受版权保护的音视频内容。用户运行真实固件所需的全部文件均须自行从合法持有的实体设备提取，且仅限个人学习、教学研究与怀旧数字保存用途。
2. **商标与第三方知识产权声明**：文中及 3D 模型、软件界面中涉及的“步步高（BBK）”“vivo”“SRS”“WOW HD”及第三方内置软件名称与标识，其商标及著作权均归各自原权利人所有。本项目为独立非商业复原作品，与上述厂商及版权方不存在隶属、合作、授权或商业关联。
3. **非商业研究定位与禁止滥用**：严禁将本仓库用于闭源商业套壳、有偿打包贩卖固件或传播盗版资源；因违法使用导致的法律责任由行为人自行承担。

## 开源许可证

Copyright (C) 2026 IceTeacher

本仓库整体基于 **[GNU General Public License v3.0 or later（GPL-3.0-or-later）](LICENSE)** 开源发布（完整门禁策略见 [deny.toml](deny.toml)）。

- **上游与第三方资产许可说明**：
  - [bbk-cappuccino-emulator](https://github.com/rainafter-labs/BBK-Cappuccino-Emulator)（`GPL-2.0-only`）：与本桌面壳保持独立仓库、通过独立 sidecar 子进程 stdio 管道通信，不与本仓库代码进行静态链接；
  - [bbk-cappuccino-blender](https://github.com/rainafter-labs/bbk-cappuccino-blender) 导出的 3D Web 资产包（`i518.glb`、`manifest.json`、`previews/`）：模型与烘焙纹理以 `CC-BY-SA-4.0 OR GPL-2.0-or-later` 双重许可消费，内嵌烘培字形遵循各自上游 `OFL-1.1`（详见 [ATTRIBUTION.md](packages/assets-i518/dist/ATTRIBUTION.md)）；
  - Rust 及 Node 传递依赖经 `cargo-deny` 严格校验，仅允许与 `GPL-3.0-or-later` 兼容的开源许可（如 `MIT`、`Apache-2.0`、`BSD`、`ISC`、`MPL-2.0`、`GPL-*` 等），严禁引入闭源或非商用（NC/ND）组件。
