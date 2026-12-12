# BBK Cappuccino 3D 桌面模拟器：可行性分析与架构规划（v2）

> 历史规划中的手工锁版流程已由[自动解析与重放](UPSTREAM_UPGRADES.md#resolve)取代。

> **范围**：新建一个独立的**桌面壳仓库**（Tauri v2 + React Three Fiber + Turborepo）。它把两个现有的独立仓库组合成面向用户、可在 Linux / macOS / Windows 上运行的 3D 模拟器：
> - [`rainafter-labs/bbk-cappuccino-emulator`](https://github.com/rainafter-labs/bbk-cappuccino-emulator)：Python + Unicorn 的 MT6235B 模拟器（本地目录 `emulator/`）
> - [`rainafter-labs/bbk-cappuccino-blender`](https://github.com/rainafter-labs/bbk-cappuccino-blender)：BBK i518 的 Blender 脚本化资产（本地目录 `blender/`）
>
> 文中所有“现状”结论都来自对两个仓库源码的实际阅读。本文只做规划，尚未构建或运行任何代码，涉及帧率、延迟、体积的数字均为估算，需要在 P0 阶段验证。

## 修订记录

| 版本 | 日期 | 变更 |
| --- | --- | --- |
| v1 | 2026-12-03 | 初版：可行性、选型对比、总体架构、路线图 |
| v2 | 2026-12-04 | 纳入决策：接受 CEF 回退、确定 React、音频迁到 WebAudio 做空间化、场景定为“2009 年靠窗书桌 + 台灯”、**两个上游仓库保持独立**、不做网页版。新增：三仓库拓扑与跨仓库契约（§4）、场景美术设定（§7）、空间音频（§8）、CEF 切换方案（§11.2）、按仓库拆分的工作清单与路线图 |
| v2.1 | 2026-12-04 | 对齐 blender 上游实测落地：首个资产版本号定为 `1.0.0`；`manifest` v1 纳入 `sourceCommit`、`blendSha256`、`coordinateSystem`、`textures`、按键 `baseNode`、`SOFTKEY_L/R`（`rocker_v`）与实测 `uvFlipY: false`；变体前缀锚点 `i518_{V}_Anchor_*`（`+Z` 外法线）；由实机照确认 TF 卡槽在电池仓内，v1 暂不导出 `sd` 锚点；补充 B6 Three.js 对照实测结论与材质覆盖建议 |
| v2.2 | 2026-12-07 | 对齐 emulator 上游 E1–E10 本地落地：确认 `MachineRunner` 放 `core/runner.py`（`server/__init__.py` 重导出）、`boot` 前拒绝请求返回 `error(code="not_booted")`；因 PyPI `msgpack` 为 Apache-2.0 单许可与 `GPL-2.0-only` 冲突，采用内置零依赖 `_msgpack.py`（线协议兼容 Rust `rmp-serde` / TS `@msgpack/msgpack`）；实测 PyPI `av==19.0.2` 携带 `LGPL version 3 or later` (`--enable-version3`) FFmpeg，补入 fail-closed `probe_pyav_license()` 并在默认 `sidecar.spec` 排除；确认 `custom_cfg_gpio_set_level`（`device_state`）、`pmu_is_chr_det`/`bmt_set_chr_status`（`power_env`）与 E10 研究落点；Q10 定案为 emulator 仓库 5 平台 release CI 构建（`fail-fast: false`） |
| v2.3 | 2026-12-08 | 对齐 emulator 首个正式发布 **`v0.2.0`**（commit `3d6b809`，已上传 5 平台 sidecar 制品与 `SHA256SUMS`）；同步修正 §4.6、§4.7、§15 中原预估的 `0.3.0` 版本号 |
| v2.4 | 2026-12-08 | 实测 `cargo deny check licenses` 确认 Tauri v2 窗口生态强制传递依赖纯 `Apache-2.0` 的 `tao` / `sync_wrapper` 与 `Apache-2.0 AND MIT` 的 `dpi`；桌面壳仓库改用 `GPL-3.0-or-later`（兼容 `Apache-2.0` 与 blender `GPL-2.0-or-later` / `CC-BY-SA-4.0`，且与独立子进程 `bbk-cappuccino-emulator` 隔离） |
| v2.5 | 2026-12-09 | 取消原 P2 2009 书桌资产与 3D 亚克力立牌/充电线/耳机/台灯道具（删除 `packages/assets-scene` 与 `@react-three/uikit`），改用 Blender `setup_studio_and_cameras` 同源高反差棚拍 3D 舞台（6 盏 `RectAreaLight` + 阴影主光 + 渐变反射地面 `StudioBackdrop`），所有外设与控制开关统一迁入顶部菜单与设置弹窗 |

## 决策记录（ADR 摘要）

| # | 决策 | 状态 | 影响 |
| --- | --- | --- | --- |
| D1 | Linux 下 WebKitGTK 不达标时，回退到 **Tauri CEF 运行时** | ✅ 已确认 | Rust 代码按 `R: Runtime` 泛型编写，构建时用 feature 切换（§11.2） |
| D2 | 前端使用 **React + R3F** | ✅ 已确认 | 生态以 pmndrs 系为主 |
| D3 | 音频从 sidecar 转到前端 **WebAudio，实现空间音效** | ✅ 已确认 | emulator 仓库新增 `AudioSink` 抽象；协议增加音频指令流（§8） |
| D4 | 场景从原 2009 书桌取消并调整为 **Blender 同源高级棚拍效果场景** | ✅ 已确认（v2.5 修订） | 移除 `packages/assets-scene`，采用程序化 `RectAreaLight` + `PMREM` + 渐变反射底面（§6–§7） |
| D5 | **emulator 与 blender 仓库保持独立**，桌面壳是第三个仓库 | ✅ 已确认 | 通过“版本化制品 + 契约”集成，不使用 monorepo 合并，也不使用 submodule（§4） |
| D6 | **不做网页版** | ✅ 已确认 | 去掉 WASM 路线；Rust 重写核心降级为仅出于性能和体积考虑的可选项 |
| D7 | 模拟器以 **sidecar 子进程**形式集成，通信走 stdio 二进制协议 | ✅（v1 提出，无异议） | 崩溃隔离，不监听端口 |
| D8 | 取消 3D 亚克力立牌与桌面道具，外设与参数统一在 **2D 菜单 / 设置弹窗** 中打开 | ✅ 已确认（v2.5 修订） | 移除 `@react-three/uikit` 与 FLIP 交接，状态机收口为 `onboarding / use / inspect / classic2d` |

---

## 0. 结论速览

| 项 | 结论 |
| --- | --- |
| **可行性** | ✅ **可行**。难点集中在工程层面：Linux WebView 渲染（已有 CEF 回退）、Python sidecar 的打包与签名、Cycles 材质迁移、跨仓库版本协同。 |
| **技术栈** | Tauri v2（Rust 中枢；Linux 可切换到 CEF）+ React 19 + R3F + drei + `@react-three/uikit` + `@react-three/postprocessing` + WebAudio；Turborepo + pnpm + Cargo，三者都只在**桌面壳仓库内部**使用。 |
| **仓库关系** | 两个上游仓库各自发布**版本化制品**：emulator 发布 sidecar 二进制、协议规范和金标样本；blender 发布 Web 资产包和 manifest。桌面壳用 `upstreams.toml` 锁定版本与 SHA256；本地开发时可以通过 `upstreams.local.toml` 直接指向同级目录的源码。 |
| **上游需要做的改动** | emulator：新增 `mtk6235.server`、拆出 `MachineRunner`、`ExternalFrameSource`、`AudioSink`、外设 setter、打包与发布 CI。blender：新增 `export_web.py`（按键拆分、烘焙、锚点、manifest），**不改动 Cycles 渲染路径**。这些都在两个仓库已声明的职责范围之内。 |
| **主要风险** | ① WebKitGTK（已有 CEF 回退）；② macOS 签名与 JIT 授权、Windows 杀软误报；③ 书桌场景资产的制作量与许可证；④ 跨仓库协议版本漂移（用契约测试与版本协商兜底）。 |

---

## 1. 现状盘点

### 1.1 blender 仓库（`model/BBK-i518`）

| 事实 | 对实时 3D 的影响 |
| --- | --- |
| 全部由 `build_i518.py`（约 1600 行 bmesh）生成，`i518.blend` 是构建产物；README 声明“本仓库只维护手机外观资产” | ✅ `export_web.py` 产出的仍然是外观资产，**在仓库职责范围内**。书桌场景**不放进这个仓库**。 |
| 1:1 米制，机身 47×113×13.6 mm；两个根节点 `Root_BBK_i518_{White,Black}` | ✅ three.js 直接使用；相机 `near` 约 `0.002` |
| 白 / 黑两款**几何有差异**（`DPAD_WELL_D_B/W`、D-pad 外环） | ⚠️ 不能只用 `KHR_materials_variants`；在同一个 GLB 中放两个根节点，或按需加载 |
| 数字键合并为 `*_NumericKeys_{Base,CrystalCap}`，D-pad 为整环 `*_DpadRing_*` | ⚠️ `export_web.py` 需要拆成按键级网格；D-pad 按命中点角度判定方向，配合整体倾斜动画 |
| 材质是 Cycles 专用节点（`LightPath` 阴影旁路、Fresnel、Voronoi、Noise、`visible_shadow=False`） | ❌ 无法直接导出 glTF，需要烘焙并重建为实时材质层（§9.2） |
| `*_ScreenLCD` 已有平面 UV，38×50 mm，比例对应 240×320 | ✅ 可直接替换为帧纹理（需确认 UV 翻转方向） |
| 屏幕下沉 0.30 mm，与亚克力面板之间有 0.76 mm 空气层 | ✅ 实时渲染中自然出现视差，写实度加分 |
| 13 张纹理，最大 2048×4096 | ⚠️ 需要 KTX2 压缩并缩小分辨率 |
| 许可证：脚本 GPL-2.0-or-later；资产 CC-BY-SA-4.0 / GPL-2.0-or-later；字体 OFL-1.1 | ✅ 与 GPL-2.0-only 的整体分发兼容 |

### 1.2 emulator 仓库（`emulator/`，包名 `mtk6235-emu`）

| 事实 | 对集成的影响 |
| --- | --- |
| Python ≥ 3.13，依赖 `unicorn`、`pygame-ce`、`pillow`；约 1 万行；以 1.0x 实时节拍运行（TDMA 4.615 ms） | ✅ 性能够用 |
| `MT6235Machine(on_frame=...)` 已有帧回调，输出 240×320 RGB24 | ✅ 帧数据有现成接入点 |
| `KeypadDevice.press/release(name)` 使用语义键名 | ✅ 协议直接沿用这些键名 |
| 节拍逻辑写在 `ui/sdl_window.py::run_sdl_loop` 里，与 pygame 耦合 | 🔧 需要拆出 `MachineRunner` |
| `HostAudioBackend` 基于 `pygame.mixer` 的 8 通道（`play_pcm` / `play_media_bytes_async` / `pause/unpause/stop_channel`） | ✅ 接口粒度很适合直接映射为 WebAudio 指令流（§8） |
| `HostCameraSource` 通过 ffmpeg 采集，内部保存 `_latest_rgb` | ✅ 可以新增一个由外部喂帧的帧源 |
| 音频解码、MIDI、摄像头、`.rar` 解包依赖外部可执行文件 | ❌ 需要内置或替换（§10.4） |
| AUXADC 已模拟 VBAT（ch5）和 VCHARGER（ch6） | ✅ 电量与充电器功能有现成入口 |
| 后台线程只能经 `GuestIlmInjector` 投递消息 | ✅ 协议命令也只在切片边界执行 |
| 不含固件 | 🔧 桌面壳需要提供固件导入向导 |
| GitHub 仓库名为 `bbk-cappuccino-emulator`（GitHub 不区分大小写） | 文档统一写作 `bbk-cappuccino-emulator` |

---

## 2. 逐项可行性

| 需求 | 可行性 | 实现要点 | 主要风险 |
| --- | --- | --- | --- |
| 三平台 | ✅ 高 | Tauri bundler；sidecar 由 emulator 仓库的 CI 按平台构建 | WebKitGTK（已有 CEF 回退）、签名 |
| 3D 机模、自由旋转 | ✅ 高 | arcball 四元数旋转 + 阻尼；“拿起手机”动画 | 低 |
| 高质量光照 | ✅ 中高 | 窗外天光 + 太阳穿过窗框的投影 + 台灯；AgX、PCSS、N8AO、Bloom、烘焙 AO | 需要分档降级 |
| 日 / 夜（台灯） | ✅ 高 | 时间轴驱动太阳和天空，夜间切换为台灯与窗外城市夜光（§7.3） | 低 |
| 按键映射 | ✅ 高 | 点击 3D 按键、键盘方案、Gamepad | 低 |
| 模拟 SD 卡 | ✅ 中 | 冷切换镜像；创建、导入、导出复用 emulator 已有的 FAT16 代码 | 热插拔需要逆向研究 |
| 模拟摄像头 | ✅ 中高 | `getUserMedia` 采集后喂给 sidecar，**只在固件请求时开启** | WebKitGTK 依赖 GStreamer；CEF 下支持更好 |
| 控制面板融入 3D、丝滑过渡 | ✅ 中高 | uikit 亚克力展示牌 + 镜头状态机 + FLIP 交接 | IME 与复杂表单回退到 DOM |
| 空间音效 | ✅ 中高 | 音频指令流 → WebAudio `PannerNode(HRTF)` + 遮挡低通（§8） | 自动播放策略、长音频的时钟漂移 |
| 联网 / 虚拟 SIM | ✅ 高 | 保留现有功能，面板提供开关 | 低 |

---

## 3. 方案对比（保留结论）

### 3.1 外壳与渲染

| 方案 | 包体积 | Linux 一致性 | 光照上限 | 3D 内嵌 UI | 开发效率 | 结论 |
| --- | --- | --- | --- | --- | --- | --- |
| **Tauri v2（wry）+ R3F** | 小 | 中（WebKitGTK） | 高 | 高 | 高 | **macOS / Windows 主方案**，Linux 默认 |
| **Tauri v2（CEF）+ R3F** | 增加 150 MB 以上 | 高 | 高（可用 WebGPU） | 高 | 高 | **Linux 回退方案（D1）**，代码与 wry 版共用 |
| Electron + R3F | 约 100 MB 以上 | 高 | 高 | 高 | 高 | 不再需要（CEF 已覆盖这一需求） |
| Godot 4 | 中 | 高 | 很高 | 高 | 中（表单与 IME 弱） | 备选，不采用 |
| Bevy / Unity / Unreal | — | — | — | — | — | 排除（UI 不成熟或许可证冲突） |

### 3.2 模拟器集成

| 方式 | 结论 |
| --- | --- |
| **A. Python sidecar 子进程** | ✅ 采用（D7） |
| B. PyO3 嵌入 | ❌ 打包难，崩溃不隔离 |
| C. Rust 重写核心 | ⏸ 可选长期项，只在 sidecar 体积或性能成为瓶颈时考虑（D6 之后不再承担 WASM 目标） |

---

## 4. 三仓库拓扑与跨仓库契约（v2 新增）

### 4.1 拓扑

```mermaid
flowchart LR
    subgraph EMU["bbk-cappuccino-emulator（Python，GPL-2.0-only）"]
        E1["mtk6235 核心"]
        E2["mtk6235.server：sidecar 模式"]
        E3["docs/protocol 规范与 fixtures 金标样本"]
        E4["Release：sidecar 制品（按目标三元组）"]
        E1 --> E2
        E2 --> E4
        E3 --> E4
    end

    subgraph BLD["bbk-cappuccino-blender（Blender，GPL / CC-BY-SA）"]
        B1["build_i518.py：Cycles 路径不变"]
        B2["export_web.py：新增"]
        B3["Release：i518 Web 资产包与 manifest"]
        B1 --> B2
        B2 --> B3
    end

    subgraph DSK["bbk-cappuccino-desktop（新仓库，Tauri + Turborepo）"]
        U["upstreams.toml：版本、SHA256、兼容范围"]
        F["tools/upstreams：拉取、校验、链接"]
        P["packages/protocol：TS 与 Rust 类型、契约测试"]
        A["packages/assets-i518：gltf-transform 优化"]
        APP["apps/desktop：Tauri 应用"]
        U --> F
        F --> P
        F --> A
        P --> APP
        A --> APP
    end

    E4 -- "制品与协议样本" --> F
    B3 -- "原始 GLB、贴图、manifest" --> F
```

### 4.2 为什么用“制品 + 契约”，而不是 submodule

| 方案 | 优点 | 缺点 | 结论 |
| --- | --- | --- | --- |
| **版本化制品 + `upstreams.toml`** | 两个上游仓库完全独立；桌面壳的 CI 不需要 Python 打包环境或 Blender；可复现（SHA256 锁定）；升级可以通过机器人 PR 完成 | 上游需要维护发布 CI | ✅ 采用 |
| git submodule | 锁定到源码提交 | 桌面壳 CI 要自己打包 Python、运行 Blender；submodule 使用体验差；容易让人误以为是 monorepo | ❌ |
| npm / PyPI 包 | 生态标准 | sidecar 是平台相关的二进制，GLB 资产不适合发布到 PyPI 或 npm | ❌ |

### 4.3 契约一：sidecar 协议（emulator 拥有，桌面壳消费）

- **真源**：emulator 仓库的 `docs/protocol/README.md`（规范）、`src/mtk6235/server/protocol.py`（实现）、`src/mtk6235/server/_msgpack.py`（零依赖严格 MessagePack 编解码器）和 `tests/fixtures/protocol/v1/`（`20` 个金标消息样本 + `manifest.json` + `generate_fixtures.py`）。
- **版本**：`protocol_version = "MAJOR.MINOR"`（当前 `"1.0"`）。MINOR 只做向后兼容的新增（新增消息或可选字段）；MAJOR 表示不兼容。
- **协商**：`hello` 交换双方的版本范围；不匹配时 sidecar 返回 `error(code="incompatible_protocol", fatal=true)` 并退出。桌面壳在 `upstreams.toml` 中声明 `protocol = "^1.0"`，不匹配时拒绝启动，并提示用户更新。
- **序列化与 GPL-2.0-only 合规**：PyPI `msgpack` 为 Apache-2.0 单许可（与 `GPL-2.0-only` 存在冲突风险），emulator 改用内置纯 Python `_msgpack.py`，线格式严格遵循标准 MessagePack，与 Rust 端 `rmp-serde`（MIT）及 TS 端 `@msgpack/msgpack`（ISC）完全互通；将来若用 Rust 重构 sidecar 或更换 MIT/BSD 许可库，线协议无需改动。
- **契约测试**：桌面壳的 `packages/protocol` 在 CI 中拉取对应版本的 `tests/fixtures/protocol/v1/*.bin` 样本，Rust 编解码器和 TS 类型都必须能**往返**（roundtrip）解析；emulator 仓库 `tests/test_protocol.py` 已使用同组样本并通过校验。

### 4.4 契约二：sidecar 制品（emulator 发布）

| 项 | 约定 |
| --- | --- |
| 资产名 | `mtk6235-sidecar-<ver>-<target-triple>.tar.zst`（onedir 结构），附带 `SHA256SUMS` 与 `<stem>.sidecar.json` |
| 目标 | `x86_64-unknown-linux-gnu`、`aarch64-unknown-linux-gnu`、`x86_64-apple-darwin`、`aarch64-apple-darwin`、`x86_64-pc-windows-msvc`（`.github/workflows/release.yml` 五平台矩阵，`fail-fast: false`） |
| 入口 | `mtk6235-sidecar[.exe] --protocol stdio`，另有工具子命令 `sd create\|export\|import`、`firmware probe` |
| 签名与许可 | **上游不签名**，由桌面壳在打包时用自己的证书统一签名并公证（macOS 上需对 `_internal` 下每个 `.dylib`/`.so` 签名）。默认制品采用 `GPL-2.0-only`，打包脚本强制审计并排除 PyAV（`av` / `av.libs`）与固件/配置/镜像资产 |
| 元数据 | `sidecar.json`：`{version, protocol, target_triple, unicorn_archs, python, built_at, git_sha}` |

### 4.5 契约三：Web 资产包（blender 发布）

| 项 | 约定 |
| --- | --- |
| 资产名 | `bbk-i518-web-<ver>.zip` + `SHA256SUMS` |
| 内容 | `i518.glb`（未压缩的原始版本，保留 PNG 贴图，便于桌面壳二次优化）、`manifest.json`、`LICENSE`、`LICENSES/`、`ATTRIBUTION.md`、`previews/` 预览图 |
| manifest 版本 | `manifestVersion: 1`；节点命名规则（`i518_{V}_Key_<id>_*`、`i518_{V}_Anchor_*`）视为**公开 API**，改名必须升 MAJOR |
| 压缩 | 由桌面壳的 `packages/assets-i518` 用 gltf-transform 完成（meshopt + KTX2）。blender 仓库保持纯 Python / Blender，不引入 Node 工具链 |

### 4.6 `upstreams.toml`（桌面壳仓库根目录）

```toml
[emulator]
repo     = "rainafter-labs/bbk-cappuccino-emulator"
version  = "0.2.0"
protocol = "^1.0"

[emulator.artifacts]
"x86_64-unknown-linux-gnu"  = "sha256:…"
"aarch64-apple-darwin"      = "sha256:…"
"x86_64-pc-windows-msvc"    = "sha256:…"

[blender]
repo     = "rainafter-labs/bbk-cappuccino-blender"
version  = "1.0.0"
manifest = "^1"
artifact = "sha256:…"
```

`upstreams.local.toml`（已加入 gitignore）用于本地开发覆盖，直接使用同级目录的源码：

```toml
[emulator]
path = "../emulator"               # dev 模式改为执行 uv run --directory ../emulator python -m mtk6235.server
[blender]
path = "../blender"     # 直接读取本地 export_web.py 的输出目录 dist/web/
```

> 这与当前的本地目录布局 `bbk-cappuccino/{model/BBK-i518, qemu, web}` 完全吻合：`web/` 初始化为桌面壳仓库后，开箱即可联调。

### 4.7 发布联动

```mermaid
sequenceDiagram
    participant EM as emulator 仓库
    participant BL as blender 仓库
    participant BOT as 升级机器人（GitHub Action）
    participant DS as desktop 仓库
    EM->>EM: 打 tag v0.2.0，CI 五平台构建 sidecar 并上传 Release
    EM->>BOT: repository_dispatch（版本、SHA256SUMS）
    BL->>BL: 维护者本地运行 Blender 导出，打 tag v1.0.0 并上传 Release
    BL->>BOT: repository_dispatch
    BOT->>DS: 自动开 PR，更新 upstreams.toml
    DS->>DS: CI：契约测试、资产优化、构建、冒烟测试
    DS->>DS: 合并后打 tag，签名与公证，发布并生成 updater JSON
```

**协议变更流程**：先在 emulator 仓库提 PR（同时修改规范、fixtures 和实现）并发布，再在桌面壳中升级。期间桌面壳可以先用 `upstreams.local.toml` 指向 emulator 的开发分支，或使用 `mock` 传输并行开发。

---

## 5. 总体架构（桌面壳运行时）

### 5.1 进程拓扑

```mermaid
flowchart LR
    subgraph WV["WebView：wry 或 CEF"]
        UI["App Shell / zustand / xstate"]
        SCENE["packages/scene：书桌、机模、灯光、面板"]
        AUD["packages/audio：WebAudio 引擎"]
        CLIENT["packages/emu-client：EmuTransport"]
        CAMJS["getUserMedia 下采样"]
        UI --> SCENE
        SCENE --> CLIENT
        AUD --> CLIENT
        CAMJS --> CLIENT
    end
    subgraph RS["Tauri Rust 中枢"]
        CMD["Commands（tauri-specta）"]
        SUP["SidecarSupervisor"]
        BR["FrameBridge / AudioBridge"]
        VAULT["FirmwareVault"]
        PROF["Profiles / Settings / Updater"]
        CMD --> SUP
        CMD --> VAULT
        CMD --> PROF
        SUP --> BR
    end
    subgraph PY["sidecar：来自 emulator 制品"]
        TR["StdioTransport"]
        RUN["MachineRunner"]
        MACH["MT6235Machine"]
        TR --> RUN
        RUN --> MACH
    end
    CLIENT -- "invoke 与 Channel（ArrayBuffer）" --> CMD
    BR -- "帧、音频、事件" --> CLIENT
    SUP -- "stdin / stdout 二进制帧" --> TR
```

- WebView 不接触文件系统和子进程，所有能力经 Tauri capability 白名单授予。
- Rust 是唯一与 sidecar 通信的一方，从而避开 CSP、端口和防火墙问题。
- sidecar 只负责模拟。emulator 仓库原有的 CLI 和 pygame 窗口照常可用。

### 5.2 按键到画面的延迟（估算 50–100 ms）

```mermaid
sequenceDiagram
    participant W as WebView
    participant R as Rust
    participant P as sidecar
    participant F as 固件
    W->>W: 按键下沉动画立即开始
    W->>R: invoke key_down（约 1 ms）
    R->>P: KEY 帧（不到 1 ms）
    P->>F: 下一个切片边界执行 press（最多约 14 ms）
    F->>F: 扫描与重绘（20–60 ms）
    F->>P: on_frame
    P->>R: FRAME 帧（230 KB）
    R->>W: Channel 发送 ArrayBuffer，下一个 rAF 上传纹理
```

### 5.3 协议 v1

**传输**：stdio。sidecar 启动时执行 `StdioTransport.claim_stdio()`（`os.dup(0/1)` 保留协议句柄，再 `os.dup2(2, 1)` 并重定向 `sys.stdout` 到 `sys.stderr`；Windows 下设置 `msvcrt.setmode(..., os.O_BINARY)`），并将 `PYGAME_HIDE_SUPPORT_PROMPT=1` 与 `mtk6235/__init__.py` 延迟导入结合，杜绝 `pygame-ce` 横幅及 `print` 污染二进制帧。
**帧格式**：`[u32 BE len][u8 kind][u32 BE seq][payload]`（`len = 5 + len(payload)`）。控制消息使用标准 MessagePack（内置 `_msgpack.py`，与 Rust `rmp-serde` 互通）；`frame` / `camera_frame` / `screenshot_data` / `audio_load` 使用定长头 + 原始字节；单包超限或载荷非法时**显式返回错误，不静默截断**。

| 方向 | 消息 | 说明 |
| --- | --- | --- |
| 壳 → 模拟器 | `hello` (`0x01`) | `{min_version, max_version, client?, capabilities?}` 版本范围与能力协商 |
| | `boot` (`0x02`) | 固件目录、NAND/SD 镜像、`config_path`/`no_config`、net、virtual_sim、skip_boot_anim、`audio_sink`（`"protocol"\|"pygame"\|"none"`）、`camera_mode`（`"external"\|"host"\|"synthetic"\|"none"`） |
| | `key` (`0x03`) / `key_release_all` (`0x04`) | `{code, down}`；窗口失焦时发送全部释放，防止粘键 |
| | `run_control` (`0x05`) | `{op: "pause"\|"resume"\|"reset"\|"speed", cold?, speed?}`（`speed` 范围为 `(0, 20]`） |
| | `sd` (`0x06`) | `{op: "insert"\|"eject", image?}`（冷切换，更新 `pending_sd_image` 并触发 `storage(requires_reset=true)`，下次 `reset` 生效） |
| | `camera_frame` (`0x07`) | Binary `>HHB`（`w, h, fmt=0`）+ `rgb24`，仅建议在收到 `camera_request.active=true` 后发送 |
| | `power_env` (`0x08`) | `{battery_pct?: int, charger?: bool, headset?: bool}`（驱动 AUXADC、PMU CHRDET、BMT ILM 与耳机音频路由） |
| | `screenshot` (`0x09`) / `shutdown` (`0x0A`) | `{format?: "png"\|"rgb24"}`；`shutdown` 触发幂等 `machine.close()` 并刷盘 |
| | `audio_has_reply` (`0x0B`) / `ping` (`0x0C`) | 回复 `audio_has` 缓存探测（读线程快速分发免死锁）；`ping{ts?}` 心跳探测 |
| 模拟器 → 壳 | `hello_ack` (`0x81`) / `ready` (`0x82`) | 协商版本、能力集及就绪后的 `width`/`height`/`symbols_count`/`sd_mounted` 等 |
| | `stats` (`0x83`) / `log` (`0x84`) / `milestone` (`0x87`) | 运行速率、结构化日志、启动里程碑 |
| | `error` (`0x85`) / `fatal` (`0x86`) | `{code, message, ref_seq?, fatal}`（`boot` 完成前收到 `key`/`run_control` 等直接拒绝并返回 `code="not_booted"`）；`fatal` 为不可恢复故障 |
| | `frame` (`0x88`) / `screenshot_data` (`0x8C`) | `frame` Binary `>HHHHB` + pixels；`screenshot_data` Binary `>HHB`（`rgb24\|png`）+ bytes |
| | `camera_request` (`0x89`) / `storage` (`0x8A`) | 固件相机开关/尺寸变化；当前与待生效 SD 状态 |
| | `device_state` (`0x8B`) | `{backlight, backlight_level, keypad_led, vibrator}`（经 `custom_cfg_gpio_set_level` 观测变化时推送） |
| | `pong` (`0x8D`) / `shutdown_ack` (`0x8E`) | 心跳应答；`{flushed: true}` 刷盘确认 |
| | `audio_*` (`0x90`–`0x97`) | 音频缓存询问与指令流，见 §8.2 |

**冷启动瞬态与背压**：协商前除 `hello`/`ping`/`shutdown` 外返回 `error(code="not_negotiated")`；`boot` 完成前收到运行时控制指令显式拒绝并返回 `error(code="not_booted", ref_seq=...)`。`frame` 只保留最新一帧；控制与 `audio_*` 队列有序可靠传输不丢弃。

---

## 6. 前端 3D 架构

### 6.1 技术选型

| 领域 | 选型 |
| --- | --- |
| 框架 | React 19 + Vite + TypeScript |
| 3D | three.js + `@react-three/fiber` + `@react-three/drei` |
| 后期处理 | `@react-three/postprocessing`：N8AO、Bloom、SMAA、DOF、AgX |
| 3D UI | `@react-three/uikit` |
| 相机 | drei `CameraControls` |
| 状态 | `zustand`（数据）+ `xstate`（镜头与场景状态机） |
| 动画 | `maath/easing`、`@react-spring/three` |
| 质量分档 | drei `PerformanceMonitor` + Ultra / High / Low / Classic2D |
| 帧循环 | `frameloop="demand"`；有新 LCD 帧、交互、动画，或太阳在移动时才重绘 |

### 6.2 镜头状态机

```mermaid
stateDiagram-v2
    [*] --> Onboarding: 未导入固件
    Onboarding --> Desk: 导入完成
    [*] --> Desk: 已有固件
    Desk --> Use: 点击手机，播放拿起动画
    Use --> Desk: 放下（Esc 或双击桌面）
    Use --> Inspect: 拖拽机身
    Inspect --> Use: 双击或按 F
    Desk --> Panel: 点击展示牌或道具
    Use --> Panel: 快捷键
    Panel --> Form2D: 进入复杂表单
    Form2D --> Panel: 关闭
    Panel --> Desk: 返回
    Desk --> Classic2D: 低端 GPU 或用户选择
    Classic2D --> Desk
```

| 镜头 | 构图 | 用途 |
| --- | --- | --- |
| **Desk（建立镜头）** | 斜俯视书桌，窗户、台灯、手机、道具同时入画 | 环境展示、切换日夜、拖拽道具 |
| **Use（主要使用）** | 手机从桌面被“拿起”，正对镜头，屏幕约占视口高度 70%；书桌和窗外做景深虚化 | 日常操作，体验等同传统模拟器 |
| **Inspect** | 围绕手机自由环绕，环境反射随角度流动 | 查看背面、接口、细节 |
| **Panel** | 镜头平移到亚克力展示牌，手机仍然在运行并留在画面中 | 设置与外设 |
| **Form2D** | 展示牌放大到铺满视口后，交接给 DOM | 键位、路径、SD 文件浏览、IME |
| **Classic2D** | 不渲染 3D | 兜底 |

> 第一次启动默认进入 Desk。用户点击手机进入 Use 之后，下次启动会**记住上次的镜头**（偏好使用的用户会直接进入 Use）。

### 6.3 控制面板：亚克力展示牌（呼应机身的亚克力面板）

- **载体**：书桌右后方一块 2009 年数码卖场风格的**磨砂亚克力立牌**，正面用 uikit 渲染内容（受台灯和窗光影响，可以景深虚化）。
- **内容分页**：运行（暂停 / 重启 / 速度）· 存储（SD 卡）· 摄像头 · 电源（电量、充电器）· 网络 / SIM · 场景（时间、天气、画质）· 键位。
- **拟物道具**与面板功能等价：
  - SD 卡卡套：每张卡对应一个镜像，拖到手机上即插入。
  - 台灯开关：点击切换开关，拖动灯臂改变照射方向。
  - USB 线：插入 Micro-USB 口等于接上充电器。
  - 耳机：插入耳机孔等于 headset，并切换音频路由（§8）。
  - 摄像头道具（2009 年款 USB 摄像头）：显示当前源和指示灯。
- **FLIP 交接**：展示牌与相机补间到像素对齐 → DOM 浮层淡入（约 120 ms）→ 3D 展示牌隐藏；关闭时反向播放。

### 6.4 屏幕渲染

- 帧纹理使用 `DataTexture` 240×320、`NearestFilter`；可选 `R16UI` 直传 RGB565，在着色器中解码。
- **LCD 着色器**：近距离时显示像素栅格与子像素条纹；TN 面板的视角色偏与灰阶反转；自发光强度跟随 `device_state.backlight`。
- 非全贴合结构带来的分层视差天然存在；面板玻璃用 Fresnel 材质反射窗户和台灯。
- 背光熄灭后显示深色漆面；夜间屏幕本身成为一个光源（向桌面投射一点 RectAreaLight 溢光，Ultra 档）。

### 6.5 交互与按键映射

- Raycast 命中按键级碰撞网格；D-pad 按角度映射方向。按住、移出、失焦三种情况都有对应处理。
- 键帽下沉 0.2 mm 的弹簧动画；D-pad 倾斜 2–3°。
- 键位方案默认沿用 emulator 的 `PC_KEY_MAP`，支持多方案、冲突检测和 Gamepad；系统修饰键组合不下发。
- 按住 `Alt` 时，在 3D 按键上显示对应的主机按键名。

### 6.6 性能预算（Intel 核显 1080p，High 档目标 60 fps）

| 项 | 预算 |
| --- | --- |
| Draw calls | ≤ 250（书桌场景约 100，手机约 100，面板约 50） |
| 三角面 | ≤ 500k（手机约 100k，书桌场景 ≤ 350k） |
| 纹理显存 | ≤ 256 MB（KTX2） |
| 首屏 | 手机资产 ≤ 15 MB，场景 ≤ 40 MB；先显示手机和桌面，道具渐进加载 |
| 空闲 | 只在 LCD 刷新时重绘 |

---

## 7. 场景美术设定：2009 年的靠窗书桌（v2 新增）

### 7.1 情绪与叙事

> 2009 年的一个学生书桌。下午的阳光斜照进来，窗框的影子落在桌面上。英语课本摊开着，旁边放着刚充好电的步步高 i518、一副白色耳机，和一杯快凉了的卡布奇诺。
>
> 天黑以后，城市的灯光从窗外透进来，台灯亮起暖黄的光，屏幕的背光映在课本上。

这样设定有几个理由：i518 是“音乐 + 英语学习”手机，学生书桌与英语学堂、词典功能的叙事一致；卡布奇诺杯是对项目名 *cappuccino* 的彩蛋。

### 7.2 布局（俯视）

```text
                ┌──────────────── 窗（铝合金推拉窗 + 半拉的浅色窗帘）──────────────┐
                │      窗外：居民楼 / 城市天际线背景板（随时间切换日、黄昏、夜）     │
                └─────────────────────────────────────────────────────────────────┘
   绿萝盆栽 ▪                                                         ▪ 折臂台灯（灯座）
            ┌──────────────────────────── 书桌（浅色木纹，有磨损）──────────────────────┐
            │  台历（2009）   英语课本（摊开）+ 新英汉词典                ╲ 灯臂     │
            │                                                     亚克力展示牌（面板） │
            │       白色耳机（缠绕）    ┏━━━━━━━┓                                      │
            │                          ┃ i518  ┃  ← 桌垫（深色皮质）                   │
            │  卡布奇诺杯 ◯             ┗━━━━━━━┛     SD 卡卡套 ×3   USB 线 + 充电头    │
            │       笔筒 ▯     便利贴                      2009 款 USB 摄像头           │
            └──────────────────────────────────────────────────────────────────────────┘
                                         ↑ 默认相机位置（Desk 建立镜头）
```

### 7.3 时间与光照

| 时段 | 太阳 / 天空 | 窗外 | 室内主光 | 屏幕与背光 | 后期 |
| --- | --- | --- | --- | --- | --- |
| 上午 | 高角度冷白日光，窗框投影短而清晰 | 晴天背景板 | 天光为主 | 背光几乎不可察觉 | 轻微 Bloom |
| 下午（默认） | 低角度暖光，窗框投影斜长，**丁达尔光束 + 灰尘粒子** | 晴天偏暖 | 太阳为主 | 屏幕略微可见 | 光束、轻微眩光 |
| 黄昏 | 橙红低角度，强度下降 | 晚霞背景板 | 太阳与天光交接 | 屏幕开始明显 | 暖色调 |
| 夜间 | 无太阳，冷蓝环境光 | 城市夜景（窗户灯光、远处霓虹） | **台灯 2700K**（开关可控） | 屏幕和键盘灯成为主要光源 | Bloom 增强，暗部 AO 加强 |

- **时间来源**：手动滑杆，或**跟随系统时钟**（可选；日出日落按固定 06:00 / 18:00，或由用户填写纬度后计算）。
- **太阳实现**：`DirectionalLight`，阴影视锥只覆盖书桌（2048² 阴影贴图 + PCSS）。窗框投影由几何直接产生；Low 档改用 cookie 贴图。
- **丁达尔光束**：半透明锥体网格 + 噪声着色器做出伪体积光，再配合 GPU 粒子灰尘（Ultra / High 档）。
- **天空与窗外**：三套 HDRI（日 / 黄昏 / 夜）插值，加上窗外背景板（2.5D 卡片，带视差和 DOF）。
- **台灯**：`SpotLight` + cookie 纹理（灯罩边缘），PCSS 软阴影；灯头放一个自发光网格，并加 Bloom。
- **光照烘焙**：桌面、墙面等静态物体在 Blender 中**分别烘焙日、黄昏、夜三套 lightmap**，运行时按时间插值（Ultra / High）；手机和道具保持实时光照。
- **天气（P4 可选）**：雨天，包括窗户玻璃上的雨滴法线动画、雨声环境音和更暗的天空。

### 7.4 场景资产来源与许可证

| 来源 | 用途 | 许可证要求 |
| --- | --- | --- |
| Poly Haven | 木纹、墙面、皮革 PBR 贴图，HDRI，部分道具模型 | CC0 ✅ |
| 自制（`packages/assets-scene/src/*.blend` + 脚本，沿用 blender 仓库“脚本即真源”的风格） | 书桌、窗框、台灯、亚克力展示牌、2009 年台历、SD 卡卡套、USB 线、耳机 | 随桌面壳仓库使用 GPL / CC-BY-SA |
| Sketchfab | 只作补充，**仅限 CC0 或 CC-BY** | ❌ 禁止 CC-BY-NC / ND（与 GPL 分发冲突） |
| 文字内容（课本、台历） | 自绘的仿古排版，**不使用真实教材扫描** | 避免版权风险 |

> [!NOTE]
> 书桌场景放在桌面壳仓库的 `packages/assets-scene` 中，**不进入 blender 仓库**，以保持 blender 仓库“只维护手机外观”的定位。

---

## 8. 空间音频（v2 新增，对应 D3）

### 8.1 思路：转发“音频指令”，而不是“混音后的音频流”

emulator 现有的 `HostAudioBackend` 已经是“通道 + 声音对象”的模型（`play_pcm`、`play_media_bytes_async`、`pause/unpause/stop_channel`）。直接把这些调用**转换为协议指令**，交给 WebAudio 混音，好处有三点：

1. 带宽很低：声音只传输一次，之后只发指令。
2. 混音和空间化完全在前端进行，延迟最低。
3. emulator 侧改动最小：新增 `AudioSink` 抽象，`PygameSink`（现有行为，供 CLI 使用）和 `ProtocolSink`（供 sidecar 使用）作为两个实现。

### 8.2 音频指令

| 消息 | 载荷 | 说明 |
| --- | --- | --- |
| `audio_has` / `audio_has_reply` | `{id}` / `{id, has}` | 下发 WAV 前按 SHA-256 `id` 查询前端 LRU 缓存是否命中；`StdioTransport.set_fast_handler` 在读线程即时唤醒发送线程，避免阻塞切片循环 |
| `audio_load` | Binary `>32sB`（`digest32`, `fmt=0`）+ `wav_bytes` | 下发解码后的 WAV（`id = digest32.hex()`）。前端按 LRU 缓存 `AudioBuffer`，按键音等重复声音不会重复传输 |
| `audio_play` | `{ch, id, volume, loops, offset_ms}` | `offset_ms` 用于跳转和恢复播放 |
| `audio_pause` / `audio_resume` / `audio_stop` | `{ch}` | WebAudio 的 `AudioBufferSourceNode` 无法暂停，需要记录 offset 后重新创建节点 |
| `audio_volume` | `{ch, volume}` | 运行中调整指定通道音量 |
| `audio_route` | `{route: "speaker"\|"earpiece"\|"headset"}` | 由 `power_env.headset`（及后续 E10 扩展固件状态）驱动 |

**时钟**：播放进度仍以 emulator 的 TDMA 时钟为准（固件钩子 `media_aud_get/set_progress_time` 对应 Python 侧 `hle/audio/controller.py` 的 `get_media_progress_ms` / `set_media_progress_ms`，逻辑保持不变）。模拟器暂停时发送 `audio_pause`；跳转时用 `stop` + `play(offset)` 重新同步，长音频的漂移控制在 ±50 ms 以内。

### 8.3 WebAudio 处理图

```mermaid
flowchart LR
    CH["8 个通道：BufferSource + Gain"] --> BUS["设备总线"]
    BUS --> R{"route"}
    R -- "speaker" --> OCC["遮挡低通：BiquadFilter"]
    OCC --> PAN["PannerNode HRTF，位于背面扬声器锚点"]
    R -- "earpiece" --> EAR["高通加小音量，位于听筒锚点"]
    R -- "headset" --> HS["直通立体声，不做空间化"]
    PAN --> ROOM["房间混响：ConvolverNode，书桌小房间 IR"]
    EAR --> ROOM
    ROOM --> MASTER["主音量与限幅"]
    HS --> MASTER
    MASTER --> OUT["AudioContext.destination"]
```

- **声源位置**：扬声器锚点位于机身背面（`SPK_CX/SPK_CZ`，由 blender 资产的 `Anchor_Speaker` 提供），listener 绑定到相机。
- **遮挡**：低通截止频率由扬声器法线与指向听者方向的夹角决定。手机正面朝上平放在桌上时（扬声器朝向桌面）约 1.5 kHz，声音发闷并带一点桌面共振；拿在手里背对用户时略闷；转到背面朝向用户时清晰。
- **插上耳机**：切换为 headset 路由，直接输出立体声，并显示耳机图标。
- **环境声（可选）**：白天窗外鸟鸣和远处车流，夜间虫鸣，雨天雨声。可在设置中关闭；手机发声时环境声自动降低（ducking）。
- **自动播放策略**：`AudioContext` 在用户第一次交互时（固件向导或点击手机）`resume()`；在此之前收到的指令先排队。
- **麦克风（P3 可选）**：固件录音功能可以经 `getUserMedia(audio)` 将 PCM 回传给 sidecar（需要 emulator 侧支持 DSP PCM 录音输入）。

---

## 9. 手机资产管线（blender 仓库 → 桌面壳）

### 9.1 流程

```mermaid
flowchart LR
    subgraph BLD["blender 仓库"]
        A["generate_textures.py"] --> B["build_i518.py"]
        B --> C["i518.blend"]
        C --> D["export_web.py（新增）"]
        D --> Z["bbk-i518-web.zip：raw GLB、PNG、manifest"]
    end
    subgraph DSK["desktop 仓库"]
        Z --> F["upstreams fetch 与 SHA256 校验"]
        F --> G["assets-i518#optimize：gltf-transform、meshopt、KTX2"]
        G --> H["运行时：材质注册表覆盖"]
    end
```

`export_web.py` 的职责：

1. 按键级拆分与枢轴置中：在导出副本中按拓扑连通岛拆出 12 个数字键，命名为 `i518_{V}_Key_<id>_{Base,CrystalCap}`，并置中全部可交互按键（12 数字键、`DpadRing`、`DpadOK`、`SoftkeyL/R`）的 `Base`/`CrystalCap` 共用枢轴，同时将 `Root_BBK_i518_Black` 归零至 `(0, 0, 0)`。
2. 烘焙：Noise 粗糙度、Voronoi 冲孔网、字印与底色混合，以及机身缝隙 AO（第二套 UV `UVMap_AO`）。
3. 把材质替换为 Principled BSDF，加上 KHR 扩展（transmission / ior / volume / clearcoat / emissive_strength / unlit）。
4. **锚点**：导入 `build_i518.py` 中的常量（`USB_X/Y`、`JACK_X/Y`、`SPK_CX/CZ`、`EAR_CX/CZ`、`CAM_CX/CZ`）生成 5 个带变体前缀的 `i518_{V}_Anchor_*` 空物体（约定局部 `+Z` 轴为外法线方向），**不修改构建脚本**；`sd` 锚点延后至可拆卸后盖/电池仓版本。
5. 生成 `manifest.json`（按键、屏幕、锚点、变体、坐标系、溯源摘要与烘焙贴图清单）。

> [!IMPORTANT]
> `export_web.py` 只读取 `i518.blend`，在导出用的副本中修改，**不影响 `build_i518.py` 与 `render_validation.py` 的 Cycles 路径**，已经过实机对照的渲染结果保持不变。

### 9.2 材质迁移对照

| Cycles 材质 | 实时策略 |
| --- | --- |
| 机身漆面（coat） | `MeshPhysicalMaterial` clearcoat（配合 `sigma = 0` 高反差环境贴图 + `2× SSAA` / 高 DPI 线性 HDR 后置 `AgX - Medium High Contrast` + 直接光微缝 AO） |
| 铜色 / 橙色中框（Noise 粗糙度） | metalness 1 + 烘焙后的粗糙度平铺贴图 + `16×` 各向异性过滤 |
| `graphic_overlay`（字印、Logo、背图） | 烘焙为高分辨率 baseColor（`DpadOK` 含 `1024²` Roughness）+ `16×` 各向异性过滤 |
| `optical_acrylic`（面板） | 上游保持单层菲涅耳无清漆、`roughness = 0`；运行时覆写为 `CustomBlending` 薄层 Fresnel 半透明材质（线性 HDR 下混合），`castShadow=false` 且在实时 AO G-buffer Pass 中隐藏 |
| `crystal_keycap` | 上游去除多余清漆；Ultra：transmission（thickness 0.5 mm，IOR 1.49，**`lod = 0.0` 去模糊补丁**）；High / Low：Fresnel 半透明 |
| `perforated_mesh` | `1024²` 紧凑 UV 烘焙 baseColor（2D Voronoi 冲孔）+ 法线贴图 + `16×` 各向异性 |
| `lens_glass` | 透射，或 env 反射 + 暗色底（实时 AO G-buffer Pass 中隐藏） |
| `screen` | 运行时替换为 `LcdScreenMaterial` |
| 内衬遮光体 | 纯黑 unlit |

### 9.3 manifest 示例

```json
{
  "manifestVersion": 1,
  "device": "bbk-i518",
  "assetVersion": "1.0.0",
  "sourceCommit": "f90cdda9706a6fcd11fc4c586e7f75dfbdd6f65d",
  "blendSha256": "9faccbf86e2b6b31e6d0caca96e15b2430d42f535644ba08619eb629494b3224",
  "coordinateSystem": {
    "units": "meters",
    "up": "+Y",
    "front": "+Z",
    "anchorOutwardAxis": "+Z",
    "scale": 1.0
  },
  "variants": { "White": "Root_BBK_i518_White", "Black": "Root_BBK_i518_Black" },
  "keys": {
    "OK":        { "node": "i518_{v}_DpadOK_CrystalCap", "baseNode": "i518_{v}_DpadOK_Base" },
    "DPAD":      { "node": "i518_{v}_DpadRing_CrystalCap", "baseNode": "i518_{v}_DpadRing_Base", "mode": "angular", "map": ["RIGHT", "UP", "LEFT", "DOWN"] },
    "SOFTKEY_L": { "node": "i518_{v}_SoftkeyL_CrystalCap", "baseNode": "i518_{v}_SoftkeyL_Base", "mode": "rocker_v", "map": ["LSK", "SEND"] },
    "SOFTKEY_R": { "node": "i518_{v}_SoftkeyR_CrystalCap", "baseNode": "i518_{v}_SoftkeyR_Base", "mode": "rocker_v", "map": ["RSK", "POWER"] },
    "1":         { "node": "i518_{v}_Key_1_CrystalCap", "baseNode": "i518_{v}_Key_1_Base" }
  },
  "screen": { "node": "i518_{v}_ScreenLCD", "material": "M_i518_{v}_Screen", "pixels": [240, 320], "uvFlipY": false },
  "anchors": {
    "usb": "i518_{v}_Anchor_USB", "jack": "i518_{v}_Anchor_Jack", "speaker": "i518_{v}_Anchor_Speaker",
    "earpiece": "i518_{v}_Anchor_Earpiece", "camera": "i518_{v}_Anchor_Camera"
  },
  "textures": [
    { "name": "T_Web_White_CreviceAO", "mimeType": "image/png", "size": [2048, 2048], "bytes": 521373 }
  ]
}
```

> [!NOTE]
> 已对照实机照片（`assets/references/details/10.jpg`）确认 TF / SD 卡槽位于后盖内的电池仓右下方（无侧边外露槽）。v1 暂不导出 `sd` 锚点，将在后续补齐可拆卸后盖与电池仓结构时一并纳入；届时桌面壳插卡动画采用“打开后盖”演出。

---

## 10. emulator 仓库的上游改动

全部遵守该仓库 `AGENTS.md` 的不变量：不注册全局 `UC_HOOK_CODE`；后台线程只通过 ILM 注入；外部工具缺失时优雅降级；维持现有的提交规范与测试门禁。

### 10.1 已落地模块与文件结构（E1–E10 本地完成）

```text
src/mtk6235/
├── core/
│   └── runner.py               # MachineRunner：从 run_sdl_loop 拆出的节拍、积压重置与切片边界队列
├── server/
│   ├── __init__.py             # 重导出 MachineRunner、ProtocolError、SidecarSession、StdioTransport
│   ├── __main__.py             # python -m mtk6235.server / mtk6235-sidecar 入口
│   ├── _msgpack.py             # 零依赖纯 Python 严格 MessagePack 编解码器（GPL-2.0-only 合规）
│   ├── protocol.py             # v1 消息定义（实现真源）
│   ├── transport.py            # StdioTransport（fd 复制、stdin 读线程、AUDIO_HAS_REPLY 快速分发）
│   ├── bridges.py              # SidecarSession 状态机与帧/相机/存储/状态桥接
│   └── tools.py                # sd create/export/import、firmware probe 离线子命令
├── hle/audio/sinks.py          # AudioSink 协议：PygameSink（延迟导入）/ ProtocolSink / NullAudioSink
├── hle/camera/external.py      # ExternalFrameSource
docs/protocol/README.md         # 协议规范 v1
docs/research/peripherals_and_savestate.md  # E10 逆向研究报告
tests/fixtures/protocol/v1/     # 20 个金标样本 + manifest.json + generate_fixtures.py
packaging/
├── sidecar_entry.py            # PyInstaller 入口脚本（屏蔽 pygame 横幅，headless SDL）
├── sidecar.spec                # PyInstaller onedir（显式排除 av / pytest / tests）
└── build_sidecar.py            # 打包、sidecar.json 生成、黑名单审计、冷启动冒烟与 tar.zst/SHA256SUMS
.github/workflows/release.yml   # 无固件纯单测门禁 + 5 平台发布矩阵（fail-fast: false）
```

- `MachineRunner` 复用现有节拍逻辑（墙钟锚点、22 tick 积压上限、`had_key_event`、14 ms 帧预算、`speed` 与 `pause`/`resume`）；`ui/sdl_window.py` 已改为调用 runner，两种模式行为一致（`IdleTask` 钩子保留在 `MT6235Machine` 内部）。
- 命令通过 `queue.Queue` 传入，**只在切片之间（或暂停循环中）执行**。

### 10.2 工作项（本地完成情况）

| # | 工作项 | 优先级 | 状态 | 实测落点与验证说明 |
| --- | --- | --- | --- | --- |
| E1 | 拆出 `MachineRunner` 并补测试 | P0 | ✅ | `core/runner.py`（`server/__init__.py` 重导出）与 `ui/sdl_window.py`；`tests/test_runner.py` 6 项单测通过 |
| E2 | `server` 包、协议 v1、fixtures | P0 | ✅ | `docs/protocol/README.md` + `server/*` + 20 组金标样本；`tests/test_protocol.py` + real firmware `tests/test_sidecar_integration.py` 通过 |
| E3 | `AudioSink` 抽象 + `ProtocolSink` | P1 | ✅ | `hle/audio/sinks.py`（含 `set_channel_volume` / `set_route`），`PygameSink` 默认且延迟导入；`tests/test_audio_sinks.py` 通过 |
| E4 | `ExternalFrameSource` + `camera_request` 事件 | P1 | ✅ | `hle/camera/external.py` + `imaging.py` + `controller.py`；`tests/test_camera_external.py` 通过 |
| E5 | `power_env` setter（AUXADC + PMU + BMT ILM） | P2 | ✅ | 逆向确认 `pmu_is_chr_det`（`0x83010814` bit 11）与 `bmt_set_chr_status`（`0xF14755D4/5` + ILM `0x1EBB`）；`tests/test_power_and_device_state.py` 含真实固件插拔通过 |
| E6 | `tools` 子命令（SD 镜像与固件探测） | P2 | ✅ | `storage/fat16.py` 几何探测/路径穿越防护导出 + `server/tools.py`；`tests/test_server_tools.py` 通过 |
| E7 | 打包 spec 与 5 平台 release CI | P0 | 🔧 | `packaging/*` + `.github/workflows/release.yml` 已落地；Linux `x86_64` 已在本机完成 PyInstaller 打包、审计与 stdio 冷启动冒烟（29.17 MB `.tar.zst`）；5 平台远端 CI 待推 tag `v*` 实跑 |
| E8 | PyAV 可选音频解码与 GPL 合规探测 | P2 | ✅ | `pyproject.toml` `[project.optional-dependencies].pyav` + `_decode_pyav_to_wav`（回退 ffmpeg）+ fail-closed `probe_pyav_license()`；已实测官方 `av==19.0.2` wheel 与 GPL-2.0-only 不兼容并排除出默认制品 |
| E9 | `device_state` 事件（背光、键盘灯、振动） | P2 | ✅ | 在 `custom_cfg_gpio_set_level`（`0x001cd518`）挂载透传钩子观测 `dev_type=0/5/6`；单测与 stdio 真机集成已验证收到正背光事件 |
| E10 | 研究：SD 热插拔、耳机检测、存档 | P3 | ✅ | 已完成固件符号与反汇编核查，写入 `docs/research/peripherals_and_savestate.md` |

### 10.3 pygame 解耦

| 阶段 | LCD 合成 | 音频 / 图像导入隔离 |
| --- | --- | --- |
| P1 | 保留 `pygame.Surface`（`SDL_VIDEODRIVER=dummy`） | ✅ `mtk6235/__init__.py`、`core/__init__.py` 改为 PEP 562 延迟导入，`PygameSink` 与 `camera/imaging.py` 改为方法内延迟 `import pygame`；`import mtk6235.server` 与 `ProtocolSink` 运行不再加载 `pygame` |
| P3 | 改用 numpy / Pillow 合成（可选，用于缩小制品体积） | — |

### 10.4 外部依赖处理

| 依赖 | 处理（实测结论） |
| --- | --- |
| PyAV / ffmpeg（解码） | ⚠️ **实测合规限制**：PyPI 官方 `av==19.0.2` wheel 的 `av._core.library_meta` 显示内置 7 个 FFmpeg 动态库均为 `LGPL version 3 or later`（`--enable-version3`），**与 `GPL-2.0-only` 不兼容**。已采用方案：`pyav` 作为 `[project.optional-dependencies]` 可选组、运行时通过 fail-closed `probe_pyav_license()` 检测、`sidecar.spec` 强制排除 `av`，默认 sidecar 仍保留系统 `ffmpeg` 优雅降级；仅当自编 LGPLv2.1 无 v3 FFmpeg 时才建议启用 PyAV |
| ffmpeg（摄像头） | 主路径改为桌面壳 `getUserMedia` → `camera_frame`；外部 `ffmpeg` 采集及合成图仍保留为后备 |
| fluidsynth | 保持系统工具探测 + 缺失时优雅降级（不影响 sidecar 启动） |
| unrar / 7z | 固件向导优先接受 `.zip` 或已解压目录；`.rar` 依赖系统工具并给出提示（不内置 UnRAR） |

---

## 11. Rust 中枢（桌面壳 `apps/desktop/src-tauri`）

### 11.1 模块

| 模块 | 职责 |
| --- | --- |
| `upstream` | 解析 `upstreams.toml` 与本地覆盖文件；dev 模式用 `uv run` 启动 sidecar，release 模式启动内置制品 |
| `sidecar::supervisor` | 启动、`hello` 协商、2 s 心跳、指数退避重启、崩溃报告、优雅关闭（保证刷盘） |
| `sidecar::codec` | `tokio` + `bytes` + `rmp-serde` |
| `bridge::{frame, audio}` | 帧只保留最新一帧；音频有序可靠；都通过 `Channel<InvokeResponseBody>` 发送 |
| `firmware::vault` | 导入、校验、按哈希识别；调用 `firmware probe`；从不联网下载固件 |
| `profiles` / `settings` | 设备、镜像、键位方案、场景偏好（`tauri-plugin-store`） |
| 插件 | `dialog`、`fs`（限定作用域）、`updater`、`log`、`window-state`、`single-instance` |
| 类型 | `tauri-specta` 生成 TS 绑定 |

### 11.2 wry / CEF 双运行时（对应 D1）

- 所有 Tauri 相关代码写成 `fn build<R: tauri::Runtime>(…)` 泛型；`main.rs` 按 Cargo feature 选择 `tauri::Wry` 或 `tauri_runtime_cef` 运行时。
- Cargo features：`runtime-wry`（默认）和 `runtime-cef`。启用 CEF 时，`main()` 开头需要调用 CEF 的 helper 子进程入口。
- **构建矩阵**：macOS / Windows 只构建 wry 版。Linux 在 P0 结束时决定：若 WebKitGTK 达标，就以 wry 为主、CEF 作为可选下载；若不达标，就以 CEF 为主（AppImage 体积增加 150 MB 以上）。
- **平台差异封装**：
  - 摄像头与媒体权限：wry 在 Linux 上需要开启 WebKitGTK 的 `enable-media-stream` 并处理权限请求；CEF 用它自己的权限回调。
  - 渲染：CEF 下可以尝试 three.js 的 `WebGPURenderer`，但 WebGL2 始终是基线。
- **风险控制**：CEF 运行时目前仍处于实验阶段，需要锁定版本；CI 缓存约 1 GB 的 CEF 分发包；需要 CMake 和 Ninja。

---

## 12. 桌面壳仓库结构（Turborepo，仅限本仓库内部）

### 12.1 目录

```text
bbk-cappuccino-desktop/            # 即现在的 web/ 目录
├── apps/
│   └── desktop/
│       ├── src/                   # React 外壳：路由、DOM 表单、固件向导
│       └── src-tauri/             # Rust 中枢（wry / CEF features）
├── packages/
│   ├── scene/                     # R3F：Desk、Phone、Window、Lamp、Props、Panel、LCD 材质
│   ├── audio/                     # WebAudio 引擎（通道、路由、遮挡、混响、环境声）
│   ├── ui/                        # 设计 token、uikit 主题、DOM 组件
│   ├── emu-client/                # EmuTransport：tauri / mock（回放录制的帧与音频）
│   ├── protocol/                  # TS 与 Rust 类型、契约测试（拉取 emulator fixtures）
│   ├── devices/i518/              # 设备描述：默认键位、镜头参数、音频锚点映射
│   ├── assets-i518/               # 拉取 blender 制品 → gltf-transform 优化
│   ├── assets-scene/              # 书桌场景：src/*.blend + 构建脚本 + Poly Haven 拉取清单
│   └── config/                    # tsconfig、eslint
├── tools/upstreams/               # fetch、verify、link（Node 脚本）
├── upstreams.toml
├── upstreams.local.toml.example
├── turbo.json  pnpm-workspace.yaml  Cargo.toml  deny.toml
├── docs/                          # 本文档、compat.md（版本兼容矩阵）、贡献指南
├── AGENTS.md                      # 沿用两个上游仓库的规范风格
└── LICENSE                        # GPL-2.0-only
```

> `mock` 传输可以回放预先录制的帧与音频，让没有固件的贡献者也能开发场景、面板和音频（录制样本**不得包含固件内容**，只能使用合成测试画面）。

### 12.2 任务图

```mermaid
flowchart LR
    UF["upstreams#fetch"] --> PT["protocol#test"]
    UF --> AO["assets-i518#optimize"]
    AS["assets-scene#build"] --> SC["scene#build"]
    AO --> SC
    PT --> EC["emu-client#build"]
    EC --> SC
    AU["audio#build"] --> DB["desktop#build"]
    SC --> DB
    UF --> DB
    DB --> BW["desktop#bundle（wry）"]
    DB --> BC["desktop#bundle:cef（Linux）"]
```

```jsonc
// turbo.json（节选）
{
  "tasks": {
    "upstreams#fetch": {
      "inputs": ["$TURBO_ROOT$/upstreams.toml", "$TURBO_ROOT$/upstreams.local.toml"],
      "outputs": ["vendor/**"]
    },
    "assets-i518#optimize": { "dependsOn": ["upstreams#fetch"], "outputs": ["dist/**"] },
    "assets-scene#build":   { "inputs": ["src/**", "scripts/**"], "outputs": ["dist/**"], "env": ["BLENDER_BIN"] },
    "build":                { "dependsOn": ["^build"], "outputs": ["dist/**"] },
    "desktop#bundle":       { "dependsOn": ["build"], "outputs": ["src-tauri/target/release/bundle/**"] }
  }
}
```

### 12.3 本地开发流程

```bash
# 目录布局：bbk-cappuccino/{qemu, model/BBK-i518, web}
cd web
cp upstreams.local.toml.example upstreams.local.toml   # 指向 ../emulator 与 ../blender
pnpm install
pnpm dev            # Tauri dev：前端热更新；sidecar 通过 uv run 从 ../emulator 源码启动
# 修改 Python 后：在开发面板点击“重启 sidecar”，无需重新打包
```

---

## 13. 构建、打包与发布

| 平台 | 安装包 | sidecar 来源 | 签名 | 注意事项 |
| --- | --- | --- | --- | --- |
| Linux x64 / arm64 | AppImage、deb、rpm | emulator 制品 | 可选 GPG | wry 版依赖 `webkit2gtk-4.1` 和 GStreamer；CEF 版体积更大，但不依赖系统 WebView |
| macOS arm64 / x64 | dmg（分架构） | emulator 制品 | 桌面壳统一完成 Developer ID 签名与公证，**sidecar 中每个 dylib 都要签** | sidecar 授权 `com.apple.security.cs.allow-jit`（必要时加 `allow-unsigned-executable-memory`）；`NSCameraUsageDescription`、`NSMicrophoneUsageDescription` |
| Windows x64 | NSIS / MSI | emulator 制品 | Azure Trusted Signing 或 OV/EV | onedir 结构；签名后再分发，降低杀软误报 |

- **体积估算**：wry 版 50–70 MB；Linux CEF 版 200–250 MB。
- **更新**：`tauri-plugin-updater`。sidecar 跟随桌面壳版本一起发布；`hello` 协商失败时提示用户更新。
- **兼容矩阵**：`docs/compat.md` 记录“desktop 版本 ↔ emulator 版本 / 协议版本 ↔ 资产版本”的对应关系。

---

## 14. 许可证与合规

> [!NOTE]
> 桌面壳仓库（`bbk-cappuccino-desktop`）采用 **`GPL-3.0-or-later`**。`bbk-cappuccino-emulator` 因直接链接 Unicorn（QEMU TCG）维持 **`GPL-2.0-only`**，两者保持独立仓库与独立子进程 stdio 通信（D5 / D7），在整体分发包中各自随附完整许可证与源码说明。

- **为什么桌面壳选用 `GPL-3.0-or-later`**：2026-12-08 在 `apps/desktop/src-tauri` 实测 `cargo deny check licenses` 证实，Tauri v2 自身虽为 `Apache-2.0 OR MIT`，但其底层窗口库 `tao v0.38.0`（以及 CEF 运行时依赖的 `winit`/`tauri-winit`）与 HTTP 底层 `sync_wrapper v1.0.3` 为纯 `Apache-2.0`，`dpi v0.1.2` 为 `Apache-2.0 AND MIT`。`GPL-3.0-or-later` 与 `Apache-2.0`、MIT/BSD/ISC 及 blender 资产（`GPL-2.0-or-later`、`CC-BY-SA-4.0`、`OFL-1.1`）均完全兼容。
- `cargo-deny` 与 JS 许可检查在 CI 中强制执行开源白名单，严禁专有、未知、`NC`/`ND` 依赖。桌面壳协议层 Rust 选用 `rmp-serde`（MIT）、TS 选用 `@msgpack/msgpack`（ISC），与 emulator 内置零依赖 `_msgpack.py`（`GPL-2.0-only`）线协议直接互通。
- **资产与编码策略实测**：`packages/assets-i518` 默认采用 MIT 许可的 `meshopt` + 34 张去重无损 PNG（`4.17 MiB`，比实验 UASTC+Zstd KTX2 的 `4.81 MiB` 更小且无需额外 `basis_transcoder.wasm`）。
- **emulator 上游实测避坑结论**（便于后续 Rust 重构或更换依赖时避雷）：
  1. PyPI `msgpack` 为 Apache-2.0 单许可（与 `GPL-2.0-only` 冲突），已禁止进入 emulator 默认依赖与 sidecar 制品；
  2. 官方 PyPI `av==19.0.2` wheel 的 FFmpeg 构建启用了 `--enable-version3`（`LGPL version 3 or later`），与 `GPL-2.0-only` 不兼容，已从默认 `sidecar.spec` 排除并接入 fail-closed `probe_pyav_license()`。
- 手机资产：CC-BY-SA-4.0 / GPL-2.0-or-later，在“关于”页面署名，并链接回 blender 仓库。
- 场景资产：只用 CC0 或自制；Sketchfab 资源仅限 CC0 / CC-BY 并署名；**禁止 NC / ND**。课本和台历使用自绘内容。
- 固件：不内置、不下载；向导中保留与 emulator README 一致的合规声明。

---

## 15. 路线图（按仓库拆分，按 1 名全职开发者估算）

| 阶段 | 周期 | desktop 仓库 | emulator 仓库 | blender 仓库 | 验收标准 |
| --- | --- | --- | --- | --- | --- |
| **P0 技术验证** | 1–2 周 | Tauri 骨架（wry + CEF 两个 feature）；GLB 渲染基准测试；`getUserMedia` 与 WebAudio 冒烟 | E1、E2 原型（分支）；E7 在 macOS 上签名测试 | `export_web.py` 原型（拆键 + 粗略材质） | High 档 ≥ 45 fps（Intel 核显 1080p）；按键到画面 ≤ 120 ms；三平台 sidecar 可运行；**确定 Linux 用 wry 还是 CEF** |
| **P1 可玩 MVP** | 3–4 周 | 仓库初始化、upstreams 工具链、固件向导、Use / Inspect 镜头、可点击按键、LCD 纹理、基础光照 | E1、E2、E7 正式发布 v0.2.0 | 资产包 v1.0.0（manifest v1 + 5 锚点） | 从冷启动到待机桌面，菜单和游戏可以正常操作 |
| **P2 棚拍与外设菜单** | 5–7 周 | Blender 同源高级棚拍（6×`RectAreaLight` + `StudioBackdrop`）、4 态状态机、顶部外设菜单（充电器/耳机/电量/SD 卡）、键位方案、多 GPU、画质分档、Classic2D | E3（ProtocolSink）、E4 | 烘焙质量打磨 | 镜头过渡稳定在 60 fps；菜单操作期间模拟器不中断 |
| **P3 外设与音频** | 4–6 周 | WebAudio 空间化与路由、环境声、SD 管理、摄像头、电源、截图与录屏 | E5、E6、E8、E9 | — | 平放与拿起时遮挡音效明显不同；拍照能写入相册；切换 SD 镜像后音乐播放器能读到新曲目 |
| **P4 发布** | 2–3 周 | 签名、公证、updater、中英文 i18n、文档、兼容矩阵、可选雨天 | 协议 v1 冻结 | — | 在全新系统上安装并通过冒烟测试 |
| **P5 长期** | 持续 | 更多 bbk-cappuccino 机型（新增 `devices/<id>` + 资产包） | E10 研究项；视需要渐进移植 Rust 核心 | 新机型资产 | — |

---

## 16. 风险登记表

| # | 风险 | 概率 | 影响 | 缓解措施 |
| --- | --- | --- | --- | --- |
| R1 | WebKitGTK 性能或驱动问题 | 中高 | 高 | P0 验证；**CEF 回退（D1）**；画质分档；Classic2D |
| R2 | Tauri CEF 运行时仍是实验性质，API 变动 | 中 | 中 | 锁定版本；只在 Linux 使用；把运行时差异封装在 `R: Runtime` 泛型之后 |
| R3 | sidecar 签名、JIT 授权、杀软误报 | 中 | 高 | P0 尽早验证；onedir；桌面壳统一签名 |
| R4 | 跨仓库协议漂移或版本错配 | 中 | 中 | `hello` 协商、金标 fixtures 契约测试、机器人升级 PR、兼容矩阵 |
| R5 | 书桌场景资产制作量大 | 中高 | 中 | 分批交付：先做桌面、窗户、台灯和手机，道具渐进加入；优先使用 Poly Haven CC0；脚本化建模 |
| R6 | 实时材质与 Cycles 渲染差距 | 中 | 中 | ✅ B6 已闭环（[B6_THREEJS_COMPARISON.md](B6_THREEJS_COMPARISON.md)）：上游升级 `2048²` 双半径 `CreviceAO` + `1024²` `AcousticMesh` 并去除透明件多余清漆，Three.js 端验证线性 HDR 后置 `AgX-MHC` + `16×` 各向异性 + 零 LOD 水晶键帽透射 + 直接光微缝 AO + `GTAOPass` |
| R7 | WebAudio 自动播放限制与长音频漂移 | 低中 | 低 | 首次交互后 `resume`；按 TDMA 进度重新同步 |
| R8 | SD 热插拔、耳机检测、充电依赖固件行为 | 中 | 中 | 先实现冷切换；作为研究项单独推进（E10） |
| R9 | 依赖的许可证不兼容 GPL | 中 | 高 | CI 强制白名单检查 |
| R10 | 上游发布 CI 的维护负担（尤其是 Blender 导出） | 中 | 低 | blender 资产包由维护者本地导出后手动发布；只有 emulator 走全自动 CI |

---

## 17. 剩余待决问题

1. **桌面壳仓库名**：建议使用 `rainafter-labs/bbk-cappuccino-desktop`，与两个上游仓库的命名一致，并直接用本地的 `web/` 目录初始化。
2. **sidecar 制品由谁构建**：✅ **已定案**：由 emulator 仓库 `.github/workflows/release.yml` 构建并发布（五平台矩阵，`fail-fast: false`，附 `SHA256SUMS` 与 `sidecar.json`）。
3. **最低系统版本**：建议 Windows 10 22H2 及以上、macOS 12 及以上、Ubuntu 22.04 / Fedora 38 及以上（glibc 2.35 / webkit2gtk-4.1）。
4. **实机 TF 卡槽位置**：✅ 已确认位于后盖内电池仓右下方（`details/10.jpg`），v1 暂不导出 `sd` 锚点，后期连同可拆卸后盖与电池仓结构一并补齐（§9.3）。
5. **默认语言**：中文优先，同时提供英文。是否需要繁体中文？
