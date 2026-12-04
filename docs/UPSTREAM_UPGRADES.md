# 上游仓库升级清单

> 核对日期：2026-12-04，依据 [architecture-plan.md](architecture-plan.md)（v2）。本文只列两个上游仓库**各自要做的改动**；桌面壳自身的工作见方案 §11–§15。文中的 `文件:行号` 均取自 §1 的基线提交。

## 0. 总览

| 仓库 | 当前状态 | 方案中的目标版本¹ | 工作项 | 阻塞桌面壳 P1 的最小集合 |
| --- | --- | --- | --- | --- |
| emulator | `0.2.0`，无 tag，无 CI | `0.3.0` | E1–E10（方案 §10.2） | E1、E2、E7 |
| blender | 无版本号，无 tag，无 CI | `1.1.0` | B1–B6（本文 §3.2 展开） | B1–B5 |

¹ 来自方案 §4.6 的 `upstreams.toml` 示例，不是已发布版本。blender 仓库至今没有任何 tag，首个版本号待定（§7）。

三条原则：

1. **只加不改**。emulator 的 CLI 与 pygame 窗口、blender 的 Cycles 渲染路径，行为都保持不变；新能力走新模块、新脚本。
2. **先契约后实现**。协议规范、金标样本、manifest 格式随各自仓库的 PR 一起提交，桌面壳只依赖已发布的版本。
3. **改动落在上游已声明的职责内**。emulator 本来就是模拟器，blender 本来就只维护手机外观；书桌场景不进 blender 仓库（方案 §7.4）。

## 1. 基线（2026-12-04 实测）

### 1.1 emulator

| 项 | 实测 |
| --- | --- |
| 远程 | `https://github.com/rainafter-labs/BBK-Cappuccino-Emulator.git` |
| 分支 / HEAD | `main` / `dd6f360`（工作区干净） |
| 版本 | `pyproject.toml`：`mtk6235-emu 0.2.0`，`requires-python >=3.13` |
| tag / CI | 都没有（无 `.github/`） |
| 测试 | `tests/` 下 10 个 `test_*.py` 加 `conftest.py`，没有 `fixtures/` 目录。AGENTS.md 记载全量 73 项约 2 分钟，且需要本地固件 |
| 不入库 | `emulator.toml`、`/data/`、`dist/`（`.gitignore`） |
| 最近相关提交 | `b29aa4a` 新增基于 TDMA 时钟的媒体播放进度追踪；`33e8b3b` 优化 ILM 跳板调度并接入主循环时钟同步 |
| 尚不存在 | `src/mtk6235/server/`、`docs/protocol/`、`tests/fixtures/protocol/`、`packaging/`、`hle/audio/sinks.py`、`hle/camera/external.py` |

### 1.2 blender

| 项 | 实测 |
| --- | --- |
| 远程 | `https://github.com/rainafter-labs/bbk-cappuccino-blender.git` |
| 分支 / HEAD | `main` / `dbc224d` |
| 工作区 | **不干净**：`README.md`（+2 行）、`i518.blend`（2 767 722 → 2 820 720 字节）有未提交改动 |
| 版本 / tag / CI | 都没有 |
| 脚本 | `scripts/build_i518.py`（约 1600 行）、`generate_textures.py`、`render_validation.py` |
| 运行环境 | Blender ≥ 5.3（README） |
| gitignore | 已忽略 `*.blend1`、`scratch/`、`validation/`、`assets/references/`；**未忽略 `dist/`** |
| 许可证 | 脚本 GPL-2.0-or-later；资产 CC-BY-SA-4.0 / GPL-2.0-or-later；字体 OFL-1.1；`LICENSES/` 含三份全文 |
| 尚不存在 | `scripts/export_web.py`、manifest、发布流程 |

> 当前 `i518.blend` 有未提交改动，且它是构建产物。导出前必须先确认这份 `.blend` 就是要发布的版本（见 §3.4 与 §7）。

## 2. emulator 仓库（`../qemu`）

### 2.1 必须遵守的仓库约束

出自 emulator 仓库 `AGENTS.md`，新增的 `server` 代码同样受约束：

| # | 约束 | 对 sidecar 工作的影响 |
| --- | --- | --- |
| 1 | 禁止注册全局 `UC_HOOK_CODE`；Python 回调复用单个 `UC_HOOK_INTR` + `BKPT` | 音频指令、`camera_request` 等事件都从现有 HLE handler 里触发，不新增 code hook |
| 2 | 后台线程只能经 `GuestIlmInjector`（`hle/ilm.py:53`）入队，不得直接读写 `Uc` | stdin 读线程只往 `queue.Queue` 放命令，由 runner 在切片之间取出执行（方案 §10.1） |
| 3 | 退出路径调用幂等的 `machine.close()`，保证网络、摄像头、音频有序关闭并刷盘 | `shutdown` 消息、stdin EOF、父进程退出都要走 `close()`；`run_sdl_loop` 的 `finally` 块是现成参照 |
| 4 | 外部可执行文件探测统一走 `platform.py`，缺失时优雅降级 | sidecar 制品里没有 ffmpeg 时仍须能启动（对应 E8） |
| 5 | 配置优先级：默认值 < `emulator.toml` < 7 个 `MTK6235_*` 路径变量 < CLI；禁止硬编码个人路径 | `boot` 消息传入的路径要汇入 `EmulatorConfig`，不绕开加载链，也不新增第 8 个环境变量 |
| 6 | 保留 `run.py` 与 `mtk6235.{machine,symbols,diagnostics}` 的向后兼容导出 | E1 拆分时不得移动这些导出 |
| 7 | 不提交 `emulator.toml`、固件、`data/` 下的镜像与抓帧 | 协议 fixtures 只用合成画面和合成音频，不含固件内容 |

提交与门禁：

- 提交标题格式 `type(scope): emoji 中文描述`。现有 scope 白名单**没有** `server`、`packaging`、`ci`：新包建议先在 AGENTS.md 增补 `server`（用 `docs` scope 单独提交），打包与 CI 暂用 `chore(dev-workflow)`。登记在 §7。
- 纯单元门禁：`uv run pytest tests/test_config.py tests/test_firmware_loader.py tests/test_cross_platform.py tests/test_storage.py -v`；全量 73 项约 2 分钟且需要本地固件。协议编解码与 runner 命令队列的测试**应写成不依赖固件的纯单元测试**。
- 交付前执行 `git diff --check`，报告区分已验证项、未执行项及原因、剩余风险。


### 2.2 工作项

编号、优先级沿用方案 §10.2。「落点」列的 `文件:行号` 取自 `dd6f360`，是改动的起点，不是改动范围的上限。

| # | 工作项 | 优先级 | 落点（现状） | 依赖 | 验收标准 |
| --- | --- | --- | --- | --- | --- |
| E1 | 拆出 `MachineRunner` | P0 | `ui/sdl_window.py:110` `run_sdl_loop`：墙钟锚点 `wall_anchor` / `tick_anchor`，积压上限 `target_ticks - machine.tdma_ticks > 22` 后重置锚点，`had_key_event` 时不等待，每帧预留 14 ms，`machine._rtos_started` 之前不限速。键盘事件处理在 `process_sdl_event(ev, machine.keypad, pressed_keys)` | 无 | SDL 窗口改为调用 runner，行为与拆分前一致；runner 不 import pygame；节拍与积压逻辑有不依赖固件的单元测试 |
| E2 | `server` 包、协议 v1、fixtures | P0 | 新增（§2.3）。帧输入用 `MT6235Machine(on_frame=...)`（`core/machine.py:91`），回调收到 `bytes(self.framebuffer)`（`mmio/lcd.py:347`）；按键用 `KeypadDevice.press/release/release_all`（`mmio/keypad.py:81/88/95`） | E1 | `hello` 协商成功；`boot` 后能收到 `ready` 与持续的 `frame`；`key` 往返；命令只在切片之间执行；协议规范、实现、fixtures 同一 PR |
| E3 | `AudioSink` 抽象 + `ProtocolSink` | P1 | `hle/audio/backend.py:15` `HostAudioBackend`：`play_pcm`(55)、`play_media_bytes_async`(68)、`pause_channel`(110)、`unpause_channel`(119)、`stop_channel`(128) | E2 | `PygameSink` 仍是默认，CLI 无变化；`ProtocolSink` 不依赖 `pygame.mixer`；八个通道的指令流与方案 §8.2 一致 |
| E4 | `ExternalFrameSource` + `camera_request` | P1 | `hle/camera/capture.py:209` `HostCameraSource`，内部 `_latest_rgb`（`:230`，在 `:432` 赋值） | E2 | 固件打开 / 关闭相机时发出 `camera_request`；收到 `camera_frame` 后固件能取到画面；ffmpeg 采集保留为后备 |
| E5 | `power_env` setter | P2 | `mmio/system.py:69` `AuxAdcDevice`：ch5 `0x0024 = 0x02DA`（VBAT 约 4.0 V），ch6 `0x0028 = 0x0000`（VCHARGER 未接） | E2 | 运行中改电量与充电器，固件显示随之变化；充电检测中断是否需要另行处理，先做研究 |
| E6 | `tools` 子命令 | P2 | `storage/fat16.py`、`storage/mkdisk.py`、`storage/images.py`、`storage/disks.py` | 无 | `sd create / export / import` 可脱离固件运行；桌面壳不重复实现 FAT |
| E7 | 打包 spec 与三平台 release CI | P0 | 仓库没有 `.github/`、`packaging/`；`.gitignore` 已含 `dist/` | E2 | 按方案 §4.4 产出 `mtk6235-sidecar-<ver>-<triple>.tar.zst`、`SHA256SUMS`、`sidecar.json`；`--protocol stdio` 可启动；各平台冷启动冒烟通过 |
| E8 | 用 PyAV 替代外部 ffmpeg 解码 | P2 | `hle/audio/decoders.py`；探测走 `platform.py` | E7 | 制品内不依赖系统 ffmpeg；可选依赖组不影响默认安装 |
| E9 | `device_state` 事件 | P2 | 现状没有背光、键盘灯、振动的观测点，需先找到对应的 PWM / GPIO 写入 | E2 | 背光亮度变化能在协议里观测到 |
| E10 | 研究：SD 热插拔、耳机检测、存档 | P3 | — | E5、E6 | 结论写进文档，不要求实现 |

### 2.2.1 E1 要点：哪些要进 runner，哪些留在 SDL

| 进 `MachineRunner` | 留在 `ui/sdl_window.py` |
| --- | --- |
| 墙钟与 TDMA 锚点、`target_ticks`、积压上限（22 tick）、`had_key_event` 加速 | `pygame.display` / 事件循环 / `clock.tick(60)` |
| 每帧 14 ms 预算与「RTOS 未启动时不限速」分支 | `fb_surface` 缩放与 blit，标题栏的 `speed / FPS` 显示 |
| `step_slice(slice_size)` 与 `on_step` 回调、失败退出码 | `process_sdl_event`、`PC_KEY_MAP`、粘键释放 |
| 速度统计（`speed`、`fps`）的计算，供 `stats` 消息复用 | `machine.close()` 之后的 `pygame.quit()` |

`slice_size` 取自 `config.runtime.slice_size`，默认 250 000，runner 沿用同一个配置项。

### 2.2.2 E3 要点：音频指令与现有接口的对应

| 协议消息（方案 §8.2） | 现有调用 | 差异 |
| --- | --- | --- |
| `audio_load` / `audio_play` | `play_pcm(channel_idx, pcm_bytes, *, volume, loops)`；`play_media_bytes_async(...)` | 需要对 PCM 内容取哈希作为 `id`；`play_media_bytes_async` 的参数在落地时复核 |
| `audio_pause` / `audio_resume` | `pause_channel` / `unpause_channel` | 一对一 |
| `audio_stop` | `stop_channel` | 一对一 |
| `audio_volume` | 现有接口只有播放时的 `volume` 参数 | **缺口**：运行中改音量需要新增方法 |
| `audio_route` | 无 | **缺口**：路由由 `power_env.headset` 或固件状态驱动，现状没有来源（对应 E10） |

播放进度仍以 TDMA 时钟为准：`hle/audio/controller.py:87` `get_media_progress_ms`、`:96` `set_media_progress_ms`，对应固件钩子 `media_aud_get_progress_time`（`:454` 附近注册）。方案 §8.2 把这套逻辑写成「不变」，ProtocolSink 不得绕开它。


### 2.3 新增文件与目录

清单取自方案 §10.1。当前这些路径全部不存在。

| 路径 | 作用 | 对应工作项 |
| --- | --- | --- |
| `src/mtk6235/server/__main__.py` | `python -m mtk6235.server` 与 `mtk6235-sidecar` 入口 | E2 |
| `src/mtk6235/server/transport.py` | `StdioTransport`：复制 fd、长度前缀帧、读线程 | E2 |
| `src/mtk6235/server/protocol.py` | v1 消息定义（实现层的真源） | E2 |
| `src/mtk6235/server/runner.py` | `MachineRunner`：从 `run_sdl_loop` 拆出的节拍逻辑 | E1 |
| `src/mtk6235/server/bridges.py` | 帧、相机、存储、状态事件 | E2、E4 |
| `src/mtk6235/server/tools.py` | `sd create / export / import`、`firmware probe` | E6 |
| `src/mtk6235/hle/audio/sinks.py` | `AudioSink` 协议：`PygameSink`（默认）/ `ProtocolSink` | E3 |
| `src/mtk6235/hle/camera/external.py` | `ExternalFrameSource` | E4 |
| `docs/protocol/README.md` | 协议规范（契约一的真源） | E2 |
| `tests/fixtures/protocol/*.bin` | 金标消息样本 | E2 |
| `packaging/sidecar.spec` | PyInstaller onedir | E7 |
| `.github/workflows/release.yml` | 三平台构建与发布 | E7 |

注意：

- emulator 仓库的 `docs/` 下目前只有 `assets/`（README 配图），没有 `docs/protocol/`。
- `MachineRunner` 放在 `server/` 下，但 `ui/sdl_window.py` 也要依赖它。包依赖方向是 `ui → server.runner`，因此 `runner.py` 不能 import 同包里依赖 pygame 的模块。如果评审时觉得不合适，可以改放 `core/runner.py`，对协议没有影响。登记在 §7。
- stdout 重定向：sidecar 启动时用 `os.dup(1)` 保留协议通道，再 `os.dup2(2, 1)`，使任何 `print` 都转到 stderr（方案 §5.3）。`platform.py` 里对子进程和控制台的处理不应往 stdout 写内容，需要在 E2 中过一遍。

### 2.4 测试与门禁

分层沿用 AGENTS.md：

| 层 | 内容 | 是否需要固件 |
| --- | --- | --- |
| 纯单元 | 协议编解码往返（fixtures）、帧格式、`hello` 版本协商、命令队列「只在切片之间执行」、`MachineRunner` 的锚点与积压逻辑（用假的 machine） | 否 |
| 纯单元 | `AudioSink` 的指令序列（假的后端）、哈希去重、`audio_has` 查询 | 否 |
| 纯单元 | `sd create / export / import` 的往返 | 否 |
| 集成 | 子进程方式启动 sidecar，走 stdio 完成 `hello → boot → frame → key → shutdown` | 是 |
| 回归 | `uv run pytest -v` 全量 73 项不得变红；`run_sdl_loop` 改为调用 runner 后，行为不变 | 是 |

测试设计要求（来自维护者的既有测试规则）：

1. **协议往返要用最大边界状态**：帧用满 240×320 RGB24（230 400 字节），音频用允许的最大块，长度字段取上限；编码后再解码并逐字节比较。不能只喂小样本，也不能只测 decode。超过上限必须**显式拒绝**，不得静默截断。
2. **冷启动瞬态**：`boot` 完成前收到 `key` / `run_control` 的行为要有测试（排队、拒绝或忽略，三选一并写进规范）。
3. **取消安全**：`shutdown` 与 stdin EOF 发生在 IO 进行中（比如正在写帧、正在 `audio_load`）时，要验证 `machine.close()` 被调用且虚拟磁盘已刷盘。用真实的 runner 装配，不用单线程假执行器抹平时间窗。
4. **协议版本漂移**：fixtures 带版本号；桌面壳 CI 拉取同版本样本跑往返（方案 §4.3）。
5. **跨模块影响**：改了 `run_sdl_loop` 就跑全量；改了 `pyproject.toml` 的版本号，要确认没有测试或文档引用旧版本。

### 2.5 提交范围

一件事一个提交。以下是建议的切分，顺序即依赖顺序：

| 序 | 提交（草案） | 说明 |
| --- | --- | --- |
| 1 | `refactor(ui): ♻️ 拆出 MachineRunner 复用 SDL 主循环节拍逻辑` | E1，只搬代码不改行为 |
| 2 | `test(test): ✅ 补充 MachineRunner 节拍与积压上限单元测试` | E1 |
| 3 | `docs(docs): 📝 新增 sidecar 协议 v1 规范` | E2，规范先于实现 |
| 4 | `test(test): ✅ 新增协议金标样本与往返测试` | E2，边界状态往返 |
| 5 | `feat(cli): ✨ 新增 stdio sidecar 入口与协议传输层` | E2 |
| 6 | `feat(hle): ✨ 接入帧回调与按键命令到 sidecar` | E2 |
| 7 | `chore(dev-workflow): 🔨 新增 sidecar 打包 spec 与发布工作流` | E7 |
| 8 | `feat(audio): ✨ 新增 AudioSink 抽象与 ProtocolSink` | E3 |
| 9 | `feat(camera): ✨ 新增 ExternalFrameSource 与 camera_request 事件` | E4 |

`feat(cli)` 里的 `server` 暂用 `cli` scope，待 AGENTS.md 增补 `server` 后再改。`pyproject.toml` 版本号升到 `0.3.0` 单独一个 `chore(deps)` 提交，放在发布前最后。

## 3. blender 仓库（`../model/BBK-i518`）

### 3.1 必须遵守的仓库约束

出自 blender 仓库 `AGENTS.md` 与 README：

| # | 约束 | 对 `export_web.py` 的影响 |
| --- | --- | --- |
| 1 | 回答、注释、文档、提交说明用中文；代码标识符、配置键名、脚本日志用英文 | 脚本日志与 manifest 键名全部英文 |
| 2 | 修改 Blender 脚本后，用对应的 Blender 后台脚本验证 | 导出要能以 `blender -b i518.blend --python scripts/export_web.py -- <args>` 方式运行，不依赖 GUI |
| 3 | 仓库只维护手机外观资产（README 声明） | 书桌场景、课本、台历等不放这里（方案 §7.4） |
| 4 | Cycles 渲染路径已对照实机，结果保持不变（方案 §9.1） | `export_web.py` 只读 `i518.blend`，在内存或副本里改，**不回写** `.blend`，不改 `build_i518.py` 与 `render_validation.py` 的行为 |
| 5 | 提交格式 `type(scope): emoji 中文描述`；scope 白名单为 `model`、`scripts`、`assets`、`docs`、`dev-workflow` | 新脚本用 `scripts`；导出的 GLB 若入库用 `assets` |
| 6 | 交付前 `git diff --check`；报告区分已验证项、未执行项与剩余风险 | 没有在真实 Blender 里跑过的导出，不得报告为通过 |
| 7 | 许可证分层：脚本 GPL-2.0-or-later；资产 CC-BY-SA-4.0 / GPL-2.0-or-later；字体 OFL-1.1 | 资产包要带 `LICENSE`、`ATTRIBUTION.md`，字体若烘焙进贴图须保留 OFL 声明 |
| 8 | `validation/`、`assets/references/` 不入库 | 导出产物放 `dist/web/`，**需要先把 `dist/` 加入 `.gitignore`**（现状未忽略） |

### 3.2 工作项

方案 §9.1 把 `export_web.py` 的职责分成五条，这里再加一条验证。B 编号是本文新增，方案里没有。

| # | 工作项 | 阶段 | 落点（现状） | 验收标准 |
| --- | --- | --- | --- | --- |
| B1 | 数字键按键级拆分 | P0 原型 → P1 | `build_i518.py:744` / `:747` 把 12 个数字键合并为 `{prefix}_NumericKeys_Base` 与 `_NumericKeys_CrystalCap`；`:704-705` 的 `col_bounds`、`row_bounds` 从缩进看是函数内局部变量，**模块外取不到**（见 §6 差异 D1） | 产出 12 个独立节点 `i518_{V}_Key_<id>_{Base,CrystalCap}`；与合并网格的三角面总数一致；每个节点枢轴在键中心 |
| B2 | 烘焙 | P0 粗略 → P2 打磨 | 方案 §9.1：Noise 粗糙度、Voronoi 冲孔网、字印与底色混合、缝隙 AO（第二套 UV） | 烘焙结果为 PNG，贴图尺寸写进 manifest；不进入 `build_i518.py` 的节点图 |
| B3 | 材质重建为 Principled BSDF + KHR 扩展 | P1 | 方案 §9.2 对照表；现有材质为 Cycles 专用节点（`LightPath` 旁路、Fresnel、Voronoi、Noise） | GLB 在 three.js 中材质不缺失；`screen` 材质保留占位，由桌面壳运行时替换；`crystal_cap` 带 transmission / ior |
| B4 | `Anchor_*` 空物体 | P1 | 已有常量：`SPK_CX, SPK_CZ`（`:89`）、`USB_X…`（`:107`）、`JACK_X…`（`:108`）、`CAM_CX, CAM_CZ`（`:80`）。**听筒和 SD 卡槽没有位置常量**（见 §6 差异 D2） | 六个锚点齐全：`usb`、`jack`、`speaker`、`earpiece`、`camera`、`sd`；坐标取自常量，不在导出脚本里另写一份数值 |
| B5 | `manifest.json` 与打包 | P1 | 无。格式见方案 §9.3 与契约三（§4.5） | 产出 `bbk-i518-web-<ver>.zip` 与 `SHA256SUMS`；内含 `i518.glb`（原始版，PNG 贴图）、`manifest.json`、`LICENSE`、`ATTRIBUTION.md`、预览图 |
| B6 | 对照验证 | P2 | 仓库已有 `docs/assets/` 渲染图与 `scripts/render_validation.py` | 在 three.js 里用同一机位渲染，与 Cycles 图并排对比；差异写入文档（方案风险 R6） |

### 3.2.1 坐标细节（B4、B1 开工前确认）

| 项 | 现状 | 要确认的事 |
| --- | --- | --- |
| 单位 | `build_i518.py:30` `MM = 0.001`，常量按毫米乘 `MM` 写成米（如 `SPK_CX = -13.40 * MM`），与方案的 1:1 米制一致 | glTF 导出缩放保持 1 |
| 轴向 | 脚本里 `Y_BACK_BASE` 等名字说明 Y 是厚度方向，`CAM_CZ`、`SPK_CZ` 是机身长度方向 | Blender 是 Z 向上，glTF 是 Y 向上，导出器默认会转换；`Anchor_*` 与屏幕 UV 翻转（`uvFlipY`）要在转换后复核 |


### 3.3 公开 API：节点命名与 manifest

方案 §4.5 规定：节点命名规则（`i518_{Variant}_Key_<id>_*`、`Anchor_*`）视为**公开 API**，改名必须升 MAJOR（`manifestVersion`）。下表对照现状与目标，现状取自 `build_i518.py`（`prefix = f"i518_{variant}"`，第 1364 行；根节点 `Root_{col_name}`，第 1368 行）。

| 对象 | 现状节点名 | 导出目标（公开 API） | 备注 |
| --- | --- | --- | --- |
| 变体根 | `Root_{col_name}`，`col_name = f"BBK_i518_{variant}"`（第 1363 行），即 `Root_BBK_i518_{White,Black}` | 不变 | 与方案一致 |
| 数字键 | `{prefix}_NumericKeys_Base`、`{prefix}_NumericKeys_CrystalCap`（合并网格） | `i518_{V}_Key_<id>_Base`、`i518_{V}_Key_<id>_CrystalCap`，12 个 | B1；`<id>` 取 `0`–`9`、`STAR`、`HASH`，命名在 manifest 中固定 |
| 软键 | `{prefix}_Softkey{side}_CrystalCap` | 不变 | 方案示例写作 `SoftkeyL`，`side` 的实际取值落地时确认 |
| 方向环 | `{prefix}_DpadRing_Base`、`{prefix}_DpadRing_CrystalCap` | 不变，manifest 用 `mode: "angular"` | 整环一个节点，方向由命中点角度判定 |
| 确认键 | `{prefix}_DpadOK_CrystalCap` | 不变 | 是否另有 `_Base` 落地时确认 |
| 屏幕 | `{prefix}_ScreenLCD`（第 1421 行） | 不变 | 38×50 mm；`uvFlipY` 需在 glTF 轴向转换后复核 |
| 听筒 | `{prefix}_EarpieceCollar`、`{prefix}_EarpieceMesh`（第 1429、1431 行） | `Anchor_Earpiece` | 锚点位置可从这两个网格的包围盒推出，见 §6 D2 |
| 锚点 | 无 | `Anchor_USB`、`Anchor_Jack`、`Anchor_Speaker`、`Anchor_Earpiece`、`Anchor_Camera`、`Anchor_SD` | 空物体；变体共用时是否带 `{V}` 前缀，落地时定并写进 manifest |

约定：

1. **只增不改**。已有节点名保持原样，新增的名字写进 manifest；确需改名时升 `manifestVersion` 并在发布说明里列出对照表。
2. manifest 的每个 `node` 字段只写节点名，不写索引。桌面壳按名字查找，找不到要在启动时报错，不静默跳过。
3. 方案 §9.3 示例里的 `{v}` 占位符由桌面壳按所选变体替换，导出器不展开。
4. `manifest.json` 至少包含：`manifestVersion`、`device`、`assetVersion`、`variants`、`keys`、`screen`（`node`、`pixels`、`uvFlipY`）、`anchors`，另加 `sourceCommit`（导出所用 `build_i518.py` 的提交）和 `blendSha256`（所用 `i518.blend` 的哈希），便于追溯「当前 `.blend` 有未提交改动」这类情况。后两项是本文新增，方案里没有，登记在 §7。

### 3.4 验证与提交范围

#### 验证

| 层 | 做法 | 能否在无 Blender 的环境完成 |
| --- | --- | --- |
| 脚本可运行 | `blender -b i518.blend --python scripts/export_web.py -- --out dist/web` 退出码为 0 | 否，需要 Blender ≥ 5.3 |
| 结构检查 | 导出后用小脚本核对：12 个数字键、方向环、屏幕、六个锚点齐全；manifest 中每个 `node` 都能在 GLB 里找到 | 是（读 GLB 与 JSON 即可） |
| 几何一致 | 拆分后的数字键三角面总数与合并网格一致 | 否 |
| 渲染对照 | three.js 同一机位渲染，与 `docs/assets/` 的 Cycles 图并排 | 否，需要浏览器 |
| 不影响原路径 | 跑一次 `render_validation.py`，输出与导出前一致；`git status` 显示 `i518.blend` 没有因导出而变化 | 否 |
| 格式 | `git diff --check` | 是 |

没有在真实 Blender 里执行过的项，报告时必须写进「未执行项及原因」，不得记为通过（仓库 AGENTS.md 要求）。

#### 开工前的两件事

1. **先处理工作区**。`README.md` 与 `i518.blend` 有未提交改动，而 `.blend` 是导出的输入。要么先提交这次改动，要么确认它不该进入发布版并还原，二选一，不要在脏工作区上打首个 tag。
2. **先忽略 `dist/`**。现有 `.gitignore` 没有 `dist/`，导出目录要先加入，避免 GLB 与贴图误入库。

#### 提交范围（草案）

| 序 | 提交 | 说明 |
| --- | --- | --- |
| 1 | `chore(dev-workflow): 🔨 忽略 dist 导出目录` | 前置 |
| 2 | `feat(scripts): ✨ 新增 export_web.py 骨架与数字键按键级拆分` | B1，只读 `.blend`，不改 `build_i518.py` |
| 3 | `feat(scripts): ✨ 导出锚点空物体与 manifest` | B4、B5 |
| 4 | `feat(scripts): ✨ 重建实时材质并烘焙贴图` | B2、B3 |
| 5 | `docs(docs): 📝 补充 Web 资产包契约与节点命名说明` | 中英文 README 各补一节 |

如果 B4 需要的听筒、SD 位置常量要写进 `build_i518.py`，那是对构建脚本的改动，要单独成提交，并重跑 Cycles 验证，确认外观不变（登记在 §7）。资产包本身（zip、GLB）不入库，作为 GitHub Release 的附件发布。


## 4. 契约落地检查表

三项契约（方案 §4.3–§4.5）在上游全部尚未落地。✗ 表示 2026-12-04 的基线里还不存在。每一项都要有可核对的证据（文件、测试或制品），才能在 `upstreams.toml` 里引用对应版本。

### 4.1 契约一：sidecar 协议（emulator 拥有）

| # | 检查项 | 责任方 | 现状 | 证据 |
| --- | --- | --- | --- | --- |
| C1.1 | `docs/protocol/README.md`：版本号、消息表、背压规则、`boot` 前收到命令的处理方式 | emulator | ✗ | 文件存在且与实现同一 PR |
| C1.2 | `protocol.py` 常量 `protocol_version = "1.0"`，MAJOR.MINOR 语义写入规范 | emulator | ✗ | 规范与代码一致 |
| C1.3 | `hello` 交换双方版本范围；不匹配时 sidecar 返回明确错误并退出 | emulator | ✗ | 单元测试覆盖匹配、MINOR 差异、MAJOR 不兼容 |
| C1.4 | `tests/fixtures/protocol/*.bin` 金标样本，只含合成画面与合成音频，不含固件内容 | emulator | ✗ | 样本进 git，附生成脚本 |
| C1.5 | 往返测试用最大边界状态（满帧 230 400 字节、音频块上限、长度字段上限），超限显式拒绝 | emulator | ✗ | 见 §2.4 第 1 条 |
| C1.6 | 桌面壳 `packages/protocol` 拉取同版本 fixtures，Rust 与 TS 两端都往返解析 | desktop | 仓库尚未建立 | 桌面壳 CI |
| C1.7 | `upstreams.toml` 声明 `protocol = "^1.0"`，启动时校验 | desktop | 仓库尚未建立 | 启动日志 |

### 4.2 契约二：sidecar 制品（emulator 发布）

| # | 检查项 | 现状 | 证据 |
| --- | --- | --- | --- |
| C2.1 | 资产名 `mtk6235-sidecar-<ver>-<target-triple>.tar.zst`，onedir 结构 | ✗ | GitHub Release 附件 |
| C2.2 | 五个目标：`x86_64-unknown-linux-gnu`、`aarch64-unknown-linux-gnu`、`x86_64-apple-darwin`、`aarch64-apple-darwin`、`x86_64-pc-windows-msvc` | ✗ | release 工作流矩阵；P0 至少先通过三个桌面主平台 |
| C2.3 | 每个发布附 `SHA256SUMS` | ✗ | 桌面壳按它填 `upstreams.toml` |
| C2.4 | `sidecar.json`：`version`、`protocol`、`unicorn_archs`、`python`、`built_at`、`git_sha` | ✗ | 解包后可读 |
| C2.5 | 入口 `mtk6235-sidecar[.exe] --protocol stdio`；工具子命令 `sd create|export|import`、`firmware probe` | ✗ | 冒烟测试：执行 `hello` 并收到应答 |
| C2.6 | 上游**不签名**；桌面壳统一签名并公证，macOS 上 sidecar 内每个 dylib 都要签 | 由 desktop 负责 | 方案 §13 |
| C2.7 | 制品不含固件、不含 `emulator.toml`、不含 `data/` 下的内容 | ✗ | 打包后解包检查文件清单 |

### 4.3 契约三：Web 资产包（blender 发布）

| # | 检查项 | 现状 | 证据 |
| --- | --- | --- | --- |
| C3.1 | 资产名 `bbk-i518-web-<ver>.zip` 加 `SHA256SUMS` | ✗ | GitHub Release 附件 |
| C3.2 | 内含 `i518.glb`（原始版、PNG 贴图）、`manifest.json`、`LICENSE`、`ATTRIBUTION.md`、预览图 | ✗ | 解包检查 |
| C3.3 | `manifestVersion: 1`；`keys`、`screen`、`anchors` 字段齐全（§3.3） | ✗ | 结构检查脚本（§3.4） |
| C3.4 | manifest 里每个 `node` 都能在 GLB 中找到 | ✗ | 同上 |
| C3.5 | 节点命名规则视为公开 API，改名必须升 MAJOR | 规则已定，尚无发布版 | 发布说明列出对照表 |
| C3.6 | 许可证与署名：CC-BY-SA-4.0 / GPL-2.0-or-later 及字体 OFL-1.1 的声明随包发布 | 仓库内已有 `LICENSES/` | `ATTRIBUTION.md` 含上游链接 |
| C3.7 | 压缩（meshopt、KTX2）**不在**上游做，由桌面壳 `packages/assets-i518` 完成 | 由 desktop 负责 | blender 仓库不引入 Node 工具链 |

## 5. 发布顺序与版本规划

### 5.1 顺序

桌面壳只依赖**已发布**的版本；上游未发布前，桌面壳用 `upstreams.local.toml` 指向同级目录源码联调（方案 §4.6）。

| 步 | 动作 | 前置 | 产出 |
| --- | --- | --- | --- |
| 1 | emulator：E1 重构合入，全量 73 项测试不变红 | 无 | 窗口行为不变的 runner |
| 2 | emulator：协议规范、fixtures、`server` 包（E2）合入 | 步 1 | 可在本地 `uv run` 启动的 sidecar |
| 3 | blender：处理脏工作区，忽略 `dist/`，`export_web.py` 原型（B1） | 无，可与步 1–2 并行 | 本地可导出的 `dist/web/` |
| 4 | desktop：用 `upstreams.local.toml` 联调两个上游，完成 P0 技术验证 | 步 2、3 的分支版 | 方案 §15 的 P0 验收 |
| 5 | emulator：E7 打包与 release CI，打首个 tag | 步 2 | 制品 + `SHA256SUMS` + `sidecar.json` |
| 6 | blender：B4、B5 完成，打首个 tag，上传 zip | 步 3 | 资产包 + `SHA256SUMS` |
| 7 | desktop：填写 `upstreams.toml` 的版本与 SHA256，契约测试通过后进入 P1 | 步 5、6 | 方案 §15 的 P1 起点 |
| 8 | emulator：E3、E4；blender：B2、B3 打磨 | 步 7 | P2 所需的音频与相机 |

### 5.2 版本规划

| 仓库 | 当前 | 首个发布 | 之后 | 说明 |
| --- | --- | --- | --- | --- |
| emulator 包 | `0.2.0` | `0.3.0`（E1、E2、E7） | E3、E4 → `0.4.0`（暂定） | 包版本与协议版本**分开**：包 `0.3.0` 对应协议 `1.0` |
| sidecar 协议 | 无 | `1.0` | 只加字段、加消息升 MINOR；不兼容升 MAJOR | P4 前冻结 v1（方案 §15） |
| blender 资产 | 无 tag | 方案示例为 `1.1.0` | 节点改名或 manifest 不兼容变更升 MAJOR | blender 从未打过 tag，是否直接用 `1.0.0` 见 §7 |
| manifest | 无 | `manifestVersion: 1` | 同上 | 与 `assetVersion` 分开 |

### 5.3 在桌面壳里升级 `upstreams.toml`

不论由机器人开 PR 还是手工升级，步骤相同：

1. 读上游发布说明，确认协议或 `manifestVersion` 的 MAJOR 是否变化；变了就先改桌面壳代码，再升级。
2. 更新 `version` 与各平台 SHA256；手工升级时重新下载并核对，不信任旧哈希。
3. 跑契约测试（协议往返、manifest 节点存在性）、资产优化、构建和冒烟测试。
4. 在 `docs/compat.md` 追加一行「desktop 版本 ↔ emulator 版本 / 协议版本 ↔ 资产版本」。
5. 协议有不兼容变更时：先在 emulator 提 PR（规范、fixtures、实现同一 PR）并发布，再升级桌面壳；期间用 `upstreams.local.toml` 或 `mock` 传输并行开发（方案 §4.7）。

方案 §4.7 的升级机器人（`repository_dispatch` 触发开 PR）要等两个上游各有一次正式发布后再接入；首轮升级手工完成。

## 6. 方案与现状的差异

核对 2026-12-04 基线时发现的不一致。方案的设计不变，这里只记录落地时要绕开的坑；若需要改方案，先改 architecture-plan.md 再回来更新本节。

| # | 方案中的说法 | 实测 | 处理建议 |
| --- | --- | --- | --- |
| D1 | `export_web.py` 按 `row_bounds × col_bounds` 拆数字键（§9.1） | `build_i518.py:704-705` 的 `col_bounds`、`row_bounds` 是函数内局部变量，`import` 后取不到 | 首选：在导出副本里按网格连通岛拆分，按位置排序成 `1 2 3 / 4 5 6 / 7 8 9 / * 0 #`，构建脚本不动。若键帽之间网格相连（第 749 行附近有横条开槽的布尔运算），退回按边界切分：把边界提为模块级常量（属于构建脚本改动，需重跑 Cycles 验证） |
| D2 | 锚点从 `build_i518.py` 常量导入，包括听筒（§9.1） | 有 `SPK_CX/SPK_CZ`、`USB_*`、`JACK_*`、`CAM_CX/CAM_CZ`；**听筒没有常量**，只有 `EarpieceCollar` / `EarpieceMesh` 网格；**SD 卡槽既无常量也无几何** | 听筒取网格包围盒中心；SD 等实机照片确认位置（方案 §17 第 4 问），确认前 manifest 省略 `sd` 或标注为临时值。`build_i518.py` 有 `if __name__ == "__main__"` 保护（第 1599 行），在 Blender 内 import 不会触发重建 |
| D3 | 键位默认沿用 emulator 的 `PC_KEY_MAP`（§6.5） | `PC_KEY_MAP: dict[int, str]` 以 `pygame.K_*` 为键（`ui/sdl_window.py:15`），WebView 里无法直接使用 | 桌面壳在 `packages/devices/i518` 里用 `KeyboardEvent.code` 重写一份同义表，用测试比对两边的语义键名集合。上游无需改动 |
| D4 | `MachineRunner` 复用「`IdleTask` 快进」（§10.1） | `run_sdl_loop` 里没有 IdleTask 逻辑；`IdleTask.yield` 钩子和 `_yielded_in_idle` 在 `core/machine.py:376-394` | 快进随 machine 走，runner 不用搬；E1 只搬 §2.2.1 列出的部分 |
| D5 | 协议有 `audio_volume`（§8.2） | `HostAudioBackend` 只有播放时传 `volume`，没有运行中改音量的方法 | E3 新增方法，`PygameSink` 也要实现 |
| D6 | 进度逻辑写作 `media_aud_get/set_progress_time`（§8.2） | 这是固件钩子名；Python 侧方法是 `get_media_progress_ms` / `set_media_progress_ms`（`hle/audio/controller.py:87/96`） | 协议规范里两种名字都写，避免混淆 |
| D7 | P1 只保留 LCD 的 `pygame.Surface`（§10.3） | 实际 import pygame 的有 4 个文件：`mmio/lcd.py`、`hle/audio/backend.py`、`hle/camera/imaging.py`、`ui/sdl_window.py` | P1 的 sidecar 制品仍然打包 pygame-ce，并设 `SDL_VIDEODRIVER=dummy`。要让 `ProtocolSink` 真正不依赖 mixer，`backend.py` 的 pygame import 要改为延迟导入或可选导入；相机路径同理 |
| D8 | 本地覆盖读取 blender 的 `dist/web/`（§4.6） | blender `.gitignore` 没有 `dist/` | §3.4 的前置提交 |
| D9 | `upstreams.toml` 示例版本为 emulator `0.3.0`、blender `1.1.0`（§4.6） | emulator 为 `0.2.0`；两个仓库都没有 tag | 示例值是目标，不是现状；blender 首个版本号见 §7 |
| D10 | 仓库名统一写作 `bbk-cappuccino-emulator`（§1.2） | 远程地址为 `BBK-Cappuccino-Emulator` | GitHub 不区分大小写，`upstreams.toml` 用小写即可；Release 下载地址落地时实测一次 |

## 7. 待决事项

| # | 事项 | 由谁定 | 建议 |
| --- | --- | --- | --- |
| Q1 | emulator AGENTS.md 的 scope 白名单是否增补 `server`（以及 `packaging` / `ci`） | emulator 维护者 | 增补 `server`；打包与 CI 继续用 `dev-workflow` |
| Q2 | `MachineRunner` 放 `server/runner.py` 还是 `core/runner.py` | emulator 维护者 | `core/runner.py`，避免 `ui` 反向依赖 `server` 包 |
| Q3 | `boot` 完成前收到 `key` / `run_control` 怎么处理：排队、拒绝还是忽略 | emulator 维护者 | 拒绝并返回错误码，语义最清楚，也便于测试 |
| Q4 | blender 工作区里 `README.md`、`i518.blend` 的未提交改动是否属于首个发布版 | blender 维护者 | 开工前先定，提交或还原，二选一 |
| Q5 | blender 首个 tag 用 `1.0.0` 还是方案示例的 `1.1.0` | blender 维护者 | `1.0.0`，同时把方案 §4.6 的示例改掉 |
| Q6 | 听筒、SD 位置是否作为常量写进 `build_i518.py` | blender 维护者 | 听筒先用包围盒推算，不改构建脚本；SD 等实机确认后再定 |
| Q7 | 数字键拆分走连通岛还是边界（§6 D1） | blender 维护者 | 先试连通岛；B1 原型阶段就能看出结果 |
| Q8 | `Anchor_*` 是否带变体前缀 | blender 与 desktop 共同决定 | 两款机型几何有差异，锚点可能不同，建议带前缀：`i518_{V}_Anchor_*` |
| Q9 | manifest 新增 `sourceCommit`、`blendSha256` 是否纳入 v1 | blender 与 desktop 共同决定 | 纳入，并回写方案 §9.3 示例 |
| Q10 | sidecar 制品由 emulator CI 构建，还是由桌面壳 CI 从锁定的提交构建（方案 §17 第 2 问） | 三个仓库共同决定 | 按方案建议，由 emulator CI 构建 |
