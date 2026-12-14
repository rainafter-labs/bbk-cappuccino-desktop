# 上游仓库升级清单

> 历史规划中的手工锁版流程已由[自动解析与重放](UPSTREAM_UPGRADES.md#resolve)取代。

> 核对日期：2026-12-08，依据 [architecture-plan.md](architecture-plan.md)（v2.3）。本文只列两个上游仓库**各自要做的改动**；桌面壳自身的工作见方案 §11–§15。文中的 `文件:行号` 在未另行注明时取自各仓库对应基线（`qemu` 基线起点 `dd6f360`、E1–E10 落地 `8e11c0b`、正式发版 `3d6b809`；`BBK-i518` 为 `f90cdda`）。

## 0. 总览

| 仓库 | 当前状态 | 方案中的目标版本¹ | 工作项 | 阻塞桌面壳 P1 的最小集合 |
| --- | --- | --- | --- | --- |
| emulator | 已发布 `v0.2.0`（`3d6b809`，含 E1–E10 及后续 4 项修复；已上传 5 平台 sidecar `.tar.zst` 与 `SHA256SUMS`） | `0.2.0` | E1–E10（✅ 全部落地并随 `v0.2.0` 完成 5 平台 CI 发布） | E1、E2、E7（✅ 已发布 `v0.2.0`） |
| blender | 已发布 `v1.0.0`（无 CI）；本地已基于新提交落地 **B7+B8（`1.0.1` 本地包）**：非全贴合屏幕黑色内腔与四周窄黑边、透明亚克力前盖边框统一，唯一 PNG 34→32，单机三角面 `56156` | `1.0.0`（远端）/ `1.0.1`（本地联调） | B1–B8（本文 §3.2 展开） | B1–B5（已发布 `v1.0.0`），B7–B8（本地 `1.0.1` 已验证） |

¹ 来自方案 §4.6 的 `upstreams.toml`（已同步为 `1.0.0`）。blender 仓库首个版本号已确认为 `1.0.0`（§7 Q5）。

三条原则：

1. **只加不改**。emulator 的 CLI 与 pygame 窗口、blender 的 Cycles 渲染路径，行为都保持不变；新能力走新模块、新脚本。
2. **先契约后实现**。协议规范、金标样本、manifest 格式随各自仓库的 PR 一起提交，桌面壳只依赖已发布的版本。
3. **改动落在上游已声明的职责内**。emulator 本来就是模拟器，blender 本来就只维护手机外观；书桌场景不进 blender 仓库（方案 §7.4）。

## 1. 基线（2026-12-07 实测）

### 1.1 emulator

| 项 | 实测 |
| --- | --- |
| 远程 | `https://github.com/rainafter-labs/bbk-cappuccino-emulator.git` |
| 分支 / HEAD | `main` / `3d6b809`（工作区干净；已同步 `origin/main` 并打 tag `v0.2.0`） |
| 版本 | `pyproject.toml`：`mtk6235-emu 0.2.0`，`requires-python >=3.13`，新增 `[project.optional-dependencies]`（`pyav` / `packaging`） |
| tag / CI | 已打 `v0.2.0` 并通过 `.github/workflows/release.yml` 完成 5 平台构建与 Release 发布 |
| 测试 | `tests/` 下共 19 个 `test_*.py` 与 `tests/fixtures/protocol/v1/`（20 个 `.bin` + `manifest.json` + `generate_fixtures.py`）。2026-12-07 实测：无固件门禁 **57 passed**（`4.55 s`），全量 **115 passed**（`136.39 s`，含既有 73 项与新增真实固件集成） |
| 不入库 | `emulator.toml`、`/data/`、`dist/`、`build/`（`.gitignore`） |
| 本地落地模块 | `src/mtk6235/core/runner.py`、`src/mtk6235/server/`（`__init__.py`、`__main__.py`、`_msgpack.py`、`protocol.py`、`transport.py`、`bridges.py`、`tools.py`）、`src/mtk6235/hle/audio/sinks.py`、`src/mtk6235/hle/camera/external.py`、`docs/protocol/README.md`、`docs/research/peripherals_and_savestate.md`、`packaging/` |

### 1.2 blender

| 项 | 实测 |
| --- | --- |
| 远程 | `https://github.com/rainafter-labs/bbk-cappuccino-blender.git` |
| 分支 / HEAD | `main` / `f90cdda`（已与 `origin/main` 同步并打 tag `v1.0.0`，工作区干净） |
| 版本 / tag / CI | 已发布 `v1.0.0`（tag `v1.0.0`），尚无 CI（本地导出后手工上传 Release） |
| 脚本 | `scripts/build_i518.py`（1607 行，含 2D Voronoi 冲孔修复）、`generate_textures.py`、`render_validation.py`、`export_web.py`、`verify_web_export.py` |
| 运行环境 | Blender ≥ 5.3（实测 `5.3.0`） |
| gitignore | 已忽略 `*.blend1`、`scratch/`、`validation/`、`assets/references/`、`dist/` |
| 许可证 | 脚本 GPL-2.0-or-later；资产 CC-BY-SA-4.0 / GPL-2.0-or-later；字体 OFL-1.1；`LICENSES/` 含三份全文 |
| 尚不存在 | 自动化 Release CI（`v1.0.0` 正式 GitHub Release 已基于 `f90cdda` 手工发布，包含 `bbk-i518-web-1.0.0.zip` 与 `SHA256SUMS`） |

## 2. emulator 仓库（`../emulator`）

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

- 提交标题格式 `type(scope): emoji 中文描述`。已在 `AGENTS.md`（提交 `8f1aaa1`）增补 `server` scope 与模块路由表；打包与 CI 继续沿用 `chore(dev-workflow)`（Q1 已闭环）。
- 无固件纯单元门禁：`MTK6235_FIRMWARE_DIR=/nonexistent uv run --frozen pytest tests/test_config.py tests/test_firmware_loader.py tests/test_cross_platform.py tests/test_storage.py tests/test_runner.py tests/test_protocol.py tests/test_audio_sinks.py tests/test_audio_pyav.py tests/test_camera_external.py tests/test_power_and_device_state.py tests/test_server_tools.py tests/test_packaging.py -k "not test_build_nand_fat_image_and_virtual_disk and not real_firmware" -v`（2026-12-07 实测 **57 passed** in `4.55 s`）；全量含真实固件共 **115 passed** in `136.39 s`。
- 交付前执行 `git diff --check`，报告区分已验证项、未执行项及原因、剩余风险。


### 2.2 工作项

编号、优先级沿用方案 §10.2。下表汇总基于 `8e11c0b` 的实际落点、状态与实测验证。

| # | 工作项 | 优先级 | 落点与状态（2026-12-07） | 依赖 | 验收标准与实测结果 |
| --- | --- | --- | --- | --- | --- |
| E1 | 拆出 `MachineRunner` | P0 ✅ | `src/mtk6235/core/runner.py`（`server/__init__.py` 重导出）；`ui/sdl_window.py` 委托 `MachineRunner` 执行墙钟锚点、22-tick 积压重置、`had_key_event`、14 ms 预算与切片边界命令队列 | 无 | SDL 窗口行为不变；runner 不 import pygame；`tests/test_runner.py` 6 项单测通过 |
| E2 | `server` 包、协议 v1、fixtures | P0 ✅ | `docs/protocol/README.md`、`src/mtk6235/server/{_msgpack,protocol,transport,bridges,__main__}.py`、`tests/fixtures/protocol/v1/`（20 个 `.bin` + `manifest.json`） | E1 | `hello` 协商、`not_booted` 拒绝、240×320 RGB24 / 16 MiB 边界往返、IO 取消安全与真实固件 stdio 子进程全链路（`test_sidecar_integration.py`）均通过 |
| E3 | `AudioSink` 抽象 + `ProtocolSink` | P1 ✅ | `hle/audio/sinks.py`（`PygameSink` / `ProtocolSink` / `NullAudioSink`）、`backend.py`、`controller.py`（新增 `set_channel_volume`/`set_route`，保留 TDMA 进度跟踪） | E2 | `PygameSink` 保持默认且延迟导入 pygame；`ProtocolSink` 零 pygame 依赖，8 通道、`audio_has` 快速分发、SHA-256 去重与音量/路由在 `test_audio_sinks.py` 通过 |
| E4 | `ExternalFrameSource` + `camera_request` | P1 ✅ | `hle/camera/external.py`、`imaging.py`、`capture.py`、`controller.py`、`bridges.py` | E2 | 相机开关与分辨率变更发出 `camera_request`；收到 `camera_frame` 后转 RGB565 写入帧存；`test_camera_external.py` 3 项通过 |
| E5 | `power_env` setter | P2 ✅ | `mmio/system.py`（`AuxAdcDevice` setter + 新增 `PmuDevice @ 0x83010000` bit 11 `CHRDET`）与 `machine.py:set_power_env`（同步 `0xF14755D4/5` 并投递 `MOD_BMT` ILM `0x1EBB`） | E2 | 真实固件测试验证充电插拔可触发 `MOD_BMT` 并清零防抖位，且切换 `headset`/`speaker` 路由（`test_power_and_device_state.py` 5 项全绿） |
| E6 | `tools` 子命令 | P2 ✅ | `storage/fat16.py`（`Fat16Geometry`、`detect_fat16_geometry`、`choose_fat16_spc`、`list_fat16_entries`、`export_fat16_tree` 含路径穿越校验）与 `server/tools.py` | 无 | 脱离固件运行 `sd create/export/import`（含中文 LFN 与原地更新）及 `firmware probe`；`test_server_tools.py` 5 项全绿 |
| E7 | 打包 spec 与五平台 release CI | P0 🔧 | `packaging/{sidecar_entry.py,sidecar.spec,build_sidecar.py}`、`.github/workflows/release.yml` | E2 | 本机 Linux `x86_64` 已实跑 PyInstaller 打包、黑名单审计与 stdio 冷启动冒烟（29.17 MB `.tar.zst`）；五平台远端 Actions CI 待推 tag `v*` 实跑 |
| E8 | PyAV 可选音频解码与合规探测 | P2 ✅ | `pyproject.toml` `[project.optional-dependencies].pyav`、`hle/audio/decoders.py`（`_decode_pyav_to_wav` 回退 ffmpeg + fail-closed `probe_pyav_license()`） | E7 | 单测通过；实测官方 PyPI `av==19.0.2` 的 `av._core.library_meta` 显示 7 个 FFmpeg 库均启用 `--enable-version3`（`LGPL version 3 or later`），确与 `GPL-2.0-only` 不兼容，已从默认 `sidecar.spec` 排除 |
| E9 | `device_state` 事件 | P2 ✅ | `machine.py` 对 `custom_cfg_gpio_set_level @ 0x001cd518` 挂载透传钩子观测 `dev_type=0/5/6`（背光/键盘灯/振动）并去重推送 | E2 | 单测与真实固件 stdio 子进程均实测观测到 `backlight > 0` 的 `DEVICE_STATE` 事件 |
| E10 | 研究：SD 热插拔、耳机检测、存档 | P3 ✅ | `docs/research/peripherals_and_savestate.md` | E5、E6 | 已完成固件符号与反汇编核查并形成设计文档 |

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


### 2.3 已落地新增文件与目录

| 路径 | 作用 | 对应工作项 |
| --- | --- | --- |
| `src/mtk6235/core/runner.py` | `MachineRunner`：从 `run_sdl_loop` 拆出的节拍逻辑（`server/__init__.py` 重导出） | E1 |
| `src/mtk6235/server/__init__.py` | 包导出（`MachineRunner`、`SidecarSession`、`StdioTransport`、`ProtocolError`） | E1、E2 |
| `src/mtk6235/server/__main__.py` | `python -m mtk6235.server` 与 `mtk6235-sidecar` 入口 | E2、E6 |
| `src/mtk6235/server/_msgpack.py` | 零依赖纯 Python 严格 MessagePack 编解码器（`GPL-2.0-only` 合规） | E2 |
| `src/mtk6235/server/protocol.py` | v1 消息定义与严格边界检查（实现层的真源） | E2 |
| `src/mtk6235/server/transport.py` | `StdioTransport`：复制 fd、长度前缀帧、读线程与快速回调分发 | E2、E3 |
| `src/mtk6235/server/bridges.py` | `SidecarSession` 状态机：帧、音频、相机、存储、电源、状态事件 | E2、E4、E5、E9 |
| `src/mtk6235/server/tools.py` | `sd create / export / import`、`firmware probe` 离线命令 | E6 |
| `src/mtk6235/hle/audio/sinks.py` | `AudioSink` 协议：`PygameSink`（默认）/ `ProtocolSink` / `NullAudioSink` | E3 |
| `src/mtk6235/hle/camera/external.py` | `ExternalFrameSource`（`imaging.py` 复用合成图生成并延迟导入 pygame） | E4 |
| `docs/protocol/README.md` | 协议规范 v1（契约一的真源） | E2 |
| `docs/research/peripherals_and_savestate.md` | SD 热插拔、耳机检测与存档机制研究报告 | E10 |
| `tests/fixtures/protocol/v1/` | 20 个合成金标 `.bin` 样本 + `manifest.json` + `generate_fixtures.py` | E2 |
| `packaging/sidecar_entry.py`、`packaging/sidecar.spec`、`packaging/build_sidecar.py` | PyInstaller onedir 打包入口、排除配置、审计/冒烟与 `.tar.zst` 生成 | E7 |
| `.github/workflows/release.yml` | 无固件纯单测门禁 + 五平台构建矩阵（`fail-fast: false`）与 Release 发布 | E7 |

注：

- 原 Q2 已确定将 `MachineRunner` 置于 `src/mtk6235/core/runner.py` 并在 `server/__init__.py` 重导出，彻底避免 `ui → server` 反向依赖。
- 为防止 `pygame-ce` 在 `import` 时向 stdout 打印版本横幅污染协议帧，`mtk6235/__init__.py`、`core/__init__.py` 已改为 PEP 562 延迟导入，`PygameSink` 与 `camera/imaging.py` 改为延迟 `import pygame`，并在 `server/__main__.py` 与 `packaging/sidecar_entry.py` 顶部设置 `PYGAME_HIDE_SUPPORT_PROMPT=1` 及调用 `StdioTransport.claim_stdio()`。

### 2.4 测试与门禁

分层与 2026-12-07 实测结果：

| 层 | 内容 | 是否需要固件 | 2026-12-07 实测结果 |
| --- | --- | --- | --- |
| 无固件纯单测门禁 | runner、`server/protocol`（20 个 v1 金标样本与 240×320 RGB24 / 16 MiB 音频边界往返、超限拒绝、`not_booted`、`shutdown`/EOF IO 取消安全）、`AudioSink` 8 通道与去重、`PyAV` 解码与许可探测、`ExternalFrameSource`、`sd create/export/import` 与 `firmware probe`、`sidecar.json`/审计/`tar.zst` | 否 | ✅ `MTK6235_FIRMWARE_DIR=/nonexistent` 下 **57 passed**（`4.55 s`） |
| 集成测试 | 子进程 `python -m mtk6235.server --protocol stdio` 真实固件跑通 `hello → boot → ready → milestone → frame(240×320 RGB24) → device_state(backlight>0) → key → screenshot(png) → shutdown_ack`；真实固件下 `power_env` 触发 `MOD_BMT` ILM | 是 | ✅ `test_sidecar_integration.py` + `test_power_and_device_state.py` 全部通过 |
| 全量回归 | `uv run --frozen pytest -v`（原 73 项 + 新增 42 项） | 是 | ✅ **115 passed in 136.39 s** |

### 2.5 实际本地提交记录（`emulator` `main`，领先 `origin/main` `dd6f360` 共 16 个提交）

| 序 | 提交 SHA | 提交信息 | 对应项 |
| --- | --- | --- | --- |
| 1 | `8f1aaa1` | `docs(docs): 📝 在 AGENTS.md 中增补 server 模块路由与提交 scope 白名单` | Q1 |
| 2 | `9e5fd5f` | `refactor(core): ♻️ 拆出 MachineRunner 复用 SDL 主循环节拍与切片边界调度` | E1 |
| 3 | `4805755` | `test(test): ✅ 补充 MachineRunner 节拍锚点、积压上限与命令队列单元测试` | E1 |
| 4 | `1e60249` | `docs(docs): 📝 新增 sidecar 二进制协议 v1 规范` | E2 契约 |
| 5 | `f5f6637` | `feat(server): ✨ 新增内置 MessagePack 编解码、协议 v1 与 stdio 传输层` | E2 |
| 6 | `9aad3a5` | `feat(server): ✨ 接入 sidecar 桥接、生命周期控制与入口命令` | E2 |
| 7 | `dfe1761` | `feat(server): ✨ 为 StdioTransport 补充读线程快速分发回调` | E2/E3 |
| 8 | `31e6252` | `test(test): ✅ 新增协议 v1 金标样本、边界往返与 sidecar 集成测试` | E2 |
| 9 | `dc62006` | `feat(audio): ✨ 新增 AudioSink 抽象、ProtocolSink 与运行中音量控制` | E3 |
| 10 | `d367cbd` | `feat(camera): ✨ 新增 ExternalFrameSource 与 camera_request 协议事件` | E4 |
| 11 | `848cf01` | `feat(mmio): ✨ 新增电源环境 setter 与 PMU 充电检测寄存器模拟` | E5 |
| 12 | `e7bfe63` | `feat(hle): ✨ 完善并验证背光、键盘灯与振动设备状态观测事件` | E9 |
| 13 | `1a65523` | `feat(storage): ✨ 新增 SD 镜像管理与固件探测 tools 子命令` | E6 |
| 14 | `546cc47` | `feat(audio): ✨ 新增 PyAV 可选音频解码后端与 GPL-2.0-only 合规探测` | E8 |
| 15 | `fb3119c` | `chore(dev-workflow): 🔨 新增 sidecar PyInstaller 打包配置与五平台发布工作流` | E7 |
| 16 | `8e11c0b` | `docs(docs): 📝 新增 SD 热插拔、耳机检测与存档机制固件逆向研究报告` | E10 |

注：`v0.2.0`（`3d6b809`）已在此基础上合入 4 项修复提交（`4e04fb5`、`de0162c`、`f41a6dd`、`3d6b809`）并完成 5 平台 Release 发布。

## 3. blender 仓库（`../blender`）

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
| 8 | `validation/`、`assets/references/` 不入库 | 导出产物放 `dist/web/`，已将 `dist/` 加入 `.gitignore` |

### 3.2 工作项

方案 §9.1 把 `export_web.py` 的职责分成五条，这里再加一条验证。B 编号是本文新增，方案里没有。

| # | 工作项 | 阶段 | 落点（现状） | 验收标准 |
| --- | --- | --- | --- | --- |
| B1 | 数字键按键级拆分与枢轴置中 | P0 → P1 ✅ | `build_i518.py:744` / `:747` 合并网格在内存中按 12 个拓扑连通岛拆分；同步置中 `DpadRing` / `DpadOK` / `SoftkeyL` / `SoftkeyR` 枢轴，并归零 `Root_BBK_i518_Black` | 产出 12 个独立节点 `i518_{V}_Key_<id>_{Base,CrystalCap}`；三角面严格守恒（Base=752, Cap=3296, 单机=55996）；`Base` 与 `CrystalCap` 共用枢轴 |
| B2 | 烘焙 | P0 → P2 ✅ | `export_web.py`（B2）：12 组字印/背图线性合成 BaseColor+Roughness（含 `1024²` `DpadOK` Roughness）、Noise 4D 环面无缝平铺 Roughness（256²）、AcousticMesh 2D Voronoi Diffuse+Normal（**`1024²` 紧凑 UV**）、UV2 整机双半径（`1.5 mm + 6.0 mm`）缝隙 AO（**`2048²`，压缩内面像素、白底防渗漏**） | 烘焙结果嵌入 `i518.glb` 为 36 张 PNG，像素尺寸全部写入 `manifest.json` 的 `textures`；`CreviceAO`/`AcousticMesh` 分辨率、冲孔对比度与法线梯度纳入 `verify_web_export.py` 防回归断言 |
| B3 | 材质重建为 Principled BSDF + KHR 扩展 | P1 ✅ | `export_web.py`（B3）：替换 `LightPath` 节点组，经 `glTF Material Output` 绑定 UV2 `Occlusion`、`Thickness` 与 `Iridescence Factor`；`DarkMatte` 用 `Background` 触发 `KHR_materials_unlit`；**已去除 `FrontGlass`/`CrystalKeycap` 多余 `clearcoat` 并将 `FrontGlass` 粗糙度归零** | `extensionsUsed` 含 `clearcoat` / `transmission` / `ior` / `volume` / `emissive_strength` / `unlit`；`FrontGlass`/`CrystalKeycap` 无多余清漆且 `FrontGlass` `roughness=0` 已入 `verify_web_export.py` 防回归断言 |
| B4 | `Anchor_*` 空物体 | P1 ✅ | 从 `build_i518.py` 直接导入 `USB_X/Y`、`JACK_X/Y`、`SPK_CX/CZ`、`EAR_CX/CZ`、`CAM_CX/CZ` 与 `back_surface_y`（`export_yup` 相似变换下校正直至 glTF 局部 `+Z` 朝外） | 每变体 5 个带前缀锚点 `i518_{V}_Anchor_{USB,Jack,Speaker,Earpiece,Camera}`，本地 `+Z` 轴朝外；`sd` 延后至可拆卸后盖/电池仓版本 |
| B5 | `manifest.json` 与打包 | P1 ✅ | `export_web.py`（B5）：实测 `ScreenLCD` UV 方向与 PNG 尺寸，生成 `manifest.json`、署名与许可全文并打包 | 产出 `dist/bbk-i518-web-1.0.0.zip`（12 130 028 B，SHA256 `6a1c721f...d3df5`）与 `dist/SHA256SUMS`；内含 `i518.glb`（8 952 520 B）、`manifest.json`、`LICENSE`、`LICENSES/`、`ATTRIBUTION.md`、`previews/` |
| B6 | 对照验证 | P2 ✅ | 已用 Playwright + Chromium + `three@0.187.0`（`2×SSAA` 线性 HDR 靶 + 后置 `AgX - Medium High Contrast` + `16×` 各向异性 + 零 LOD 水晶键帽 + 直接光微缝 AO + `GTAOPass` + 暗场 PMREM + `FrontGlass` 菲涅耳覆写）完成 10 组对照与 3 项契约验证 | 锐度与微缝对比度反超或对齐 Cycles（含 2× 细节放大板 `b6_compare_detail_zoom.png`），量化前后对比与可复用配方写入 [B6_THREEJS_COMPARISON.md](B6_THREEJS_COMPARISON.md)（闭环风险 R6） |
| B7 | 非全贴合屏幕黑色内腔与四周窄黑边 | 已落地本地 `1.0.1` ✅ | 见 [BLENDER_SCREEN_RECESS_PLAN.md](BLENDER_SCREEN_RECESS_PLAN.md)（`../blender/scripts/build_i518.py`） | 已将 `Y_LCD_FRONT` 下沉至 `-5.64 mm`，新增 `{prefix}_ScreenInnerBezel` 哑光深黑内腔壁（`M_i518_{v}_ScreenBezel`），斜视可见真实黑色非全贴合空气层侧壁且保持 `manifestVersion: 1` 不变 |
| B8 | 前盖整圈边框统一为光学透明亚克力 | 已落地本地 `1.0.1` ✅ | 方案 A：`../blender/scripts/build_i518.py` 与 `export_web.py` | 保留 `{prefix}_FrontTrimRim` 0.18 mm 倒角几何，材质改为 `M_i518_{v}_FrontGlass` 透明亚克力并禁用自阴影；移除多余 `TrimRim_Roughness`（唯一 PNG 34→32），单机三角面 `56156` 通过校验 |

### 3.2.1 坐标细节（已实测确认）

| 项 | 现状 | 实测结果 |
| --- | --- | --- |
| 单位 | `build_i518.py:30` `MM = 0.001`，常量按毫米乘 `MM` 写成米（如 `SPK_CX = -13.40 * MM`） | glTF 导出缩放保持 `1.0`，双变体根节点位置均归零 `(0, 0, 0)` |
| 轴向 | Blender Z 向上、-Y 为正面；glTF 导出 `export_yup=True` 转为 Y 向上、+Z 为正面 | `ScreenLCD` 顶部 `v=0.0010`、底部 `v=0.9990`，实测 `uvFlipY = false`；空物体受相似变换影响，已校准为 glTF 局部 `+Z` 指向外法线 |


### 3.3 公开 API：节点命名与 manifest

方案 §4.5 规定：节点命名规则（`i518_{V}_Key_<id>_*`、`i518_{V}_Anchor_*`）视为**公开 API**，改名必须升 MAJOR（`manifestVersion`）。下表对照现状与目标，现状取自 `build_i518.py`（`prefix = f"i518_{variant}"`，第 1364 行；根节点 `Root_{col_name}`，第 1368 行）。

| 对象 | 现状节点名 | 导出目标（公开 API） | 备注 |
| --- | --- | --- | --- |
| 变体根 | `Root_{col_name}`，`col_name = f"BBK_i518_{variant}"`（第 1363 行） | `Root_BBK_i518_{White,Black}` | 导出时均归零 `(0, 0, 0)` |
| 数字键 | `{prefix}_NumericKeys_Base`、`{prefix}_NumericKeys_CrystalCap`（合并网格） | `i518_{v}_Key_<id>_Base`、`i518_{v}_Key_<id>_CrystalCap`，12 个 | B1；`<id>` 取 `0`–`9`、`STAR`、`HASH`，共用键中心枢轴 |
| 软键 | `{prefix}_Softkey{side}_Base` / `_CrystalCap`（一体双键翘板） | `i518_{v}_Softkey{L,R}_{Base,CrystalCap}` | manifest 中以 `SOFTKEY_L`（`mode: "rocker_v"`, `["LSK", "SEND"]`）与 `SOFTKEY_R`（`["RSK", "POWER"]`）表达，枢轴置中 |
| 方向环 | `{prefix}_DpadRing_Base`、`{prefix}_DpadRing_CrystalCap` | 不变，枢轴置中 | manifest 用 `mode: "angular"`，含 `node` 与 `baseNode` |
| 确认键 | `{prefix}_DpadOK_Base`、`{prefix}_DpadOK_CrystalCap` | 不变，枢轴置中 | manifest `OK` 同时记录 `node` 与 `baseNode` |
| 屏幕 | `{prefix}_ScreenLCD`（第 1421 行） | 不变，材质 `M_i518_{v}_Screen` | 38×50 mm；glTF 实测 `uvFlipY: false` |
| 锚点 | 无 | `i518_{v}_Anchor_{USB,Jack,Speaker,Earpiece,Camera}` | 变体前缀空物体，本地 `+Z` 轴为外法线；`sd` 延后至电池仓/后盖版本 |

约定：

1. **只增不改**。已有节点名保持原样，新增的名字写进 manifest；确需改名时升 `manifestVersion` 并在发布说明里列出对照表。
2. manifest 的每个 `node` / `baseNode` / `material` 字段只写名称，不写索引。桌面壳按名字查找，找不到要在启动时报错，不静默跳过。
3. 方案 §9.3 示例里的 `{v}` 占位符由桌面壳按所选变体（`White` / `Black`）替换，导出器不展开。
4. `manifest.json` 纳入：`manifestVersion`、`device`、`assetVersion`、`sourceCommit`、`blendSha256`、`coordinateSystem`、`variants`、`keys`（全部条目带 `node` 与 `baseNode`）、`screen`（`node`、`material`、`pixels`、`uvFlipY`）、`anchors`、`textures`（36 张嵌入 PNG 清单与尺寸）。

### 3.4 验证与提交范围

#### 验证

| 层 | 做法 | 实测状态（2026-12-04） |
| --- | --- | --- |
| 脚本可运行 | `blender -b i518.blend --python-exit-code 1 --python scripts/export_web.py -- --out dist/web --version 1.0.0` | ✅ 已通过（Blender 5.3.0 实跑退出码 0，耗时约 81 s） |
| 结构检查 | `python3 scripts/verify_web_export.py --dir dist/web --zip dist/bbk-i518-web-1.0.0.zip --sums dist/SHA256SUMS --blend i518.blend` | ✅ 已通过（36 PNG、16 按键条目、5 锚点/`+Z`、KHR 扩展、UV2 AO、zip 与 SHA256 全部校验） |
| 几何一致 | 拆分后数字键三角面之和与原合并网格一致（Base=752, Cap=3296, 单机=55996） | ✅ 已通过（导出与校验双重断言） |
| 渲染对照 | three.js 同一机位渲染，与 `docs/assets/` 的 Cycles 图并排 | ✅ 已完成（10 组对照含 2× 细节放大板 + 3 项契约验证；已完成贴图锐度、双层 AO 与瓷釉校准，见 [B6_THREEJS_COMPARISON.md](B6_THREEJS_COMPARISON.md)） |
| 不影响原路径 | `render_validation.py` 17 机位 Cycles GPU 全量渲染与 `docs/assets/` 同步；`git status` 洁净 | ✅ 已在 `build_i518.py` 2D Voronoi 修复后完整重跑通过 |
| 格式 | `git diff --check` | ✅ 已通过 |

没有在真实 Blender 里执行过的项，报告时必须写进「未执行项及原因」，不得记为通过（仓库 AGENTS.md 要求）。

#### 开工前的两件事（已完成）

1. **工作区状态**：`i518.blend` 与 `README.md` 基线干净，`i518.blend` 在导出过程中未产生任何写入变化。
2. **忽略 `dist/`**：已在 `.gitignore` 补入 `dist/`，避免 GLB、贴图与 zip 误入库。

#### 提交范围（本地待审查拆分建议）

| 序 | 提交（草案） | 说明 |
| --- | --- | --- |
| 1 | `chore(dev-workflow): 🔨 忽略 dist 导出目录` | `.gitignore` |
| 2 | `feat(scripts): ✨ 新增 Web 资产导出脚本与结构校验工具` | `scripts/export_web.py`（B1–B5）与 `scripts/verify_web_export.py` |
| 3 | `docs(docs): 📝 补充 Web 资产包导出命令与公开节点契约` | `README.md` 与 `README_en.md` |


## 4. 契约落地检查表

三项契约（方案 §4.3–§4.5）在上游全部尚未落地。✗ 表示 2026-12-04 的基线里还不存在。每一项都要有可核对的证据（文件、测试或制品），才能在 `upstreams.toml` 里引用对应版本。

### 4.1 契约一：sidecar 协议（emulator 拥有）

| # | 检查项 | 责任方 | 现状 | 证据 |
| --- | --- | --- | --- | --- |
| C1.1 | `docs/protocol/README.md`：版本号、消息表、背压规则、`boot` 前收到命令的处理方式 | emulator | ✅ 已落地（`1e60249`） | 规范、`_msgpack.py`、`protocol.py` 与 `bridges.py`（`not_booted` 拒绝）严格一致 |
| C1.2 | `protocol.py` 常量 `protocol_version = "1.0"`，MAJOR.MINOR 语义写入规范 | emulator | ✅ 已落地（`f5f6637`） | `PROTOCOL_VERSION = "1.0"` 与规范及测试一致 |
| C1.3 | `hello` 交换双方版本范围；不匹配时 sidecar 返回明确错误并退出 | emulator | ✅ 已落地并验证 | `test_protocol.py::test_hello_version_negotiation_and_rejection` 与 `test_session_incompatible_hello_and_cold_start_not_booted` 通过 |
| C1.4 | `tests/fixtures/protocol/v1/*.bin` 金标样本，只含合成画面与合成音频，不含固件内容 | emulator | ✅ 已落地（`31e6252`） | 20 个 `.bin` + `manifest.json` + `generate_fixtures.py` 入库，逐字节往返通过 |
| C1.5 | 往返测试用最大边界状态（满帧 230 400 字节、16 MiB 音频块上限、长度上限），超限显式拒绝 | emulator | ✅ 已落地并验证 | `test_protocol.py` 边界与取消安全全部通过 |
| C1.6 | 桌面壳 `packages/protocol` 拉取同版本 fixtures，Rust 与 TS 两端都往返解析 | desktop | 仓库尚未建立 | 桌面壳 CI |
| C1.7 | `upstreams.toml` 声明 `protocol = "^1.0"`，启动时校验 | desktop | 仓库尚未建立 | 启动日志 |

### 4.2 契约二：sidecar 制品（emulator 发布）

| # | 检查项 | 现状 | 证据 |
| --- | --- | --- | --- |
| C2.1 | 资产名 `mtk6235-sidecar-<ver>-<target-triple>.tar.zst`，onedir 结构 | 🔧 脚本/配置已落地；Linux `x86_64` 已本机实测产出 | `packaging/build_sidecar.py` 本机打包实测产出 `29,172,826 B`（`SHA256: 1dc9053b7881cfa723d2431826c5ef5c800205ff7bb22706544911f677f226b8`）；待打 tag `v*` 生成正式 Release 附件 |
| C2.2 | 五个目标：`x86_64-unknown-linux-gnu`、`aarch64-unknown-linux-gnu`、`x86_64-apple-darwin`、`aarch64-apple-darwin`、`x86_64-pc-windows-msvc` | 🔧 已写入 CI 矩阵（`fb3119c`） | `.github/workflows/release.yml` 五平台矩阵（`fail-fast: false`）；`test_packaging.py` 校验通过，待远端 Actions 实跑 |
| C2.3 | 每个发布附 `SHA256SUMS` | 🔧 已落地 | `build_sidecar.py` 生成单平台 `SHA256SUMS`，`release` job 合并生成总 `SHA256SUMS` |
| C2.4 | `sidecar.json`：`version`、`protocol`、`target_triple`、`unicorn_archs`、`python`、`built_at`、`git_sha` | ✅ 已落地并实测 | 本机 Linux 构建产物内含且解包可读，字段齐全 |
| C2.5 | 入口 `mtk6235-sidecar[.exe] --protocol stdio`；工具子命令 `sd create\|export\|import`、`firmware probe` | ✅ 本机已验证 | 本机打包二进制实跑 `--protocol stdio`（`HELLO_ACK` + `SHUTDOWN_ACK`）及 `sd --help` / `firmware probe --help` 通过 |
| C2.6 | 上游**不签名**；桌面壳统一签名并公证，macOS 上 sidecar 内每个 dylib 都要签 | 由 desktop 负责 | 方案 §13；CI 发布说明明确标注 unsigned |
| C2.7 | 制品不含固件、不含 `emulator.toml`、不含 `data/` 下的内容，且不含 `av` | ✅ 已落地并实测 | `packaging/sidecar.spec` 显式排除 `av`/`pytest`/`tests`；`audit_bundle_dir` 在打包前自动递归拦截，`test_packaging.py` + 本机真包解包验证通过 |

### 4.3 契约三：Web 资产包（blender 发布）

| # | 检查项 | 现状 | 证据 |
| --- | --- | --- | --- |
| C3.1 | 资产名 `bbk-i518-web-<ver>.zip` 加 `SHA256SUMS` | ✅ 已发布 `v1.0.0` | GitHub Release `v1.0.0` 已上传 `bbk-i518-web-1.0.0.zip` 与 `SHA256SUMS`（SHA256 `6a1c721f...d3df5`） |
| C3.2 | 内含 `i518.glb`（原始版、PNG 贴图）、`manifest.json`、`LICENSE`、`LICENSES/`、`ATTRIBUTION.md`、`previews/` | 🔧 本地已生成并通过校验 | `verify_web_export.py` 解包与目录完整性校验 |
| C3.3 | `manifestVersion: 1`；`keys`、`screen`、`anchors`（5 项）、`sourceCommit`、`blendSha256`、`textures` 齐全（§3.3） | ✅ 已落地并校验 | `dist/web/manifest.json` 与 `verify_web_export.py` |
| C3.4 | manifest 里每个 `node` / `baseNode` / `material` 都能在 GLB 中找到 | ✅ 已通过校验 | `verify_web_export.py`（含三角面与 `+Z` 朝向） |
| C3.5 | 节点命名规则视为公开 API，改名必须升 MAJOR | ✅ 已定案并写入双语 README | 见 `BBK-i518/README.md` 与 `README_en.md` |
| C3.6 | 许可证与署名：CC-BY-SA-4.0 / GPL-2.0-or-later 及字体 OFL-1.1 的声明随包发布 | ✅ 已生成 `ATTRIBUTION.md` 并附 `LICENSES/` 全文 | `verify_web_export.py` 检查包内许可与署名文件 |
| C3.7 | 压缩（meshopt、KTX2）**不在**上游做，由桌面壳 `packages/assets-i518` 完成 | 由 desktop 负责 | blender 仓库未引入 Node 工具链 |

## 5. 发布顺序与版本规划

### 5.1 顺序

桌面壳只依赖**已发布**的版本；上游未发布前，桌面壳用 `upstreams.local.toml` 指向同级目录源码联调（方案 §4.6）。

| 步 | 动作 | 前置 | 产出 |
| --- | --- | --- | --- |
| 1 | emulator：E1 重构本地合入并验证（✅ 已提交至 `4805755`） | 无 | 窗口行为不变的 `MachineRunner` |
| 2 | emulator：协议规范、fixtures、`server` 包（E2）及 E3–E6、E8–E10 本地合入并验证（✅ 已提交至 `8e11c0b`） | 步 1 | 本地 `uv run` 与单测/真机集成全绿（115/115） |
| 3 | blender：忽略 `dist/`，`export_web.py`（B1–B5）与 B6 对照（✅ 本地已提交至 `f90cdda`） | 无，可与步 1–2 并行 | 本地可导出的 `dist/web/`、`1.0.0` 包与 B6 对照配方报告 |
| 4 | desktop：用 `upstreams.local.toml` 联调两个上游，完成 P0 技术验证 | 步 2、3 的分支版 | 方案 §15 的 P0 验收 |
| 5 | emulator：E7 打包配置与修复合入并打 tag `v0.2.0`（✅ `3d6b809` 已发布） | 步 2 | 五平台 Release 制品 + `SHA256SUMS` + `sidecar.json` |
| 6 | blender：推送 `f90cdda`、打首个 tag `v1.0.0` 并上传 `bbk-i518-web-1.0.0.zip` 与 `SHA256SUMS`（✅ 已发布） | 步 3 | Release 资产包 + `SHA256SUMS` |
| 7 | desktop：解析兼容发行版并校验 SHA256，契约测试通过后进入 P1 | 步 5、6 | 方案 §15 的 P1 起点 |
| 8 | emulator：E3–E6、E8–E10 已随本地主分支提前落地（仅剩桌面壳侧消费联调）；blender：按需微调 | 步 7 | P2/P3 外设与音频闭环 |

### 5.2 版本规划

| 仓库 | 当前 | 首个发布 | 之后 | 说明 |
| --- | --- | --- | --- | --- |
| emulator 包 | `0.2.0`（已随 `v0.2.0` 发布） | `0.2.0`（含 E1–E10 全部能力与 E7 5 平台制品） | 增量修补 → `0.3.0`（暂定） | 包版本与协议版本**分开**：`0.2.0` 对应协议 `1.0` |
| sidecar 协议 | 无 | `1.0` | 只加字段、加消息升 MINOR；不兼容升 MAJOR | P4 前冻结 v1（方案 §15） |
| blender 资产 | `v1.0.0` | `1.0.0` | 节点改名或 manifest 不兼容变更升 MAJOR | 已确定首个版本用 `1.0.0`（Q5） |
| manifest | 无 | `manifestVersion: 1` | 同上 | 与 `assetVersion` 分开 |

<a id="resolve"></a>
### 5.3 解析与重放上游发行版

`upstreams.toml` 只维护 npm SemVer 兼容范围、协议与 Manifest 约束。产品工作区用 `just resolve` 刷新清单。单独克隆 Desktop 时可在本仓库根目录执行以下命令。

```sh
pnpm install --frozen-lockfile
node tools/upstreams/src/cli.mjs resolve /tmp/release.lock.json
BBK_RELEASE_LOCK=/tmp/release.lock.json pnpm upstreams:fetch
pnpm upstreams:verify
pnpm build
```

解析器按语义版本降序查找稳定版，要求五个平台制品完整，并检查 GitHub 提供的摘要、协议金标清单和模型 Manifest。用 `BBK_EMULATOR_VERSION`、`BBK_BLENDER_VERSION` 指定不带 v 的版本。解析命令拒绝覆盖已有文件。

重建历史发行版时，先检出清单里的 Desktop 提交，再指定已有锁文件执行 fetch。锁文件优先于本地路径。未指定锁文件时，`node tools/upstreams/src/cli.mjs fetch --remote` 重新解析。开发模式下重新执行 `pnpm upstreams:fetch` 恢复本地配置。同步工具将本机解析结果写入 `vendor/targets/<target-triple>/upstreams.resolved.json`。旧开发副本在首次重新同步前仍可读取根级清单。打包工具将目标清单复制到发行目录的 `vendor/upstreams.resolved.json`。

桌面窗口可以在缺少本机 Sidecar 时打开。诊断页显示目标或依赖错误，修复制品后可在原窗口重新连接。握手期间可停止连接。日志分别记录进程创建、HELLO_ACK、READY 和首帧耗时，内核提前退出时显示最后阶段及退出状态。

## 6. 方案与现状的差异

核对 2026-12-04 基线时发现的不一致。方案的设计不变，这里只记录落地时要绕开的坑；若需要改方案，先改 architecture-plan.md 再回来更新本节。

| # | 方案中的说法 | 实测 | 处理建议 |
| --- | --- | --- | --- |
| D1 | `export_web.py` 按 `row_bounds × col_bounds` 拆数字键（§9.1） | `build_i518.py:704-705` 的 `col_bounds`、`row_bounds` 是函数内局部变量，`import` 后取不到 | ✅ 已落地：在导出副本里按拓扑连通岛拆分，实测保持精确 12 个独立岛，按位置排序为 `1..9, *, 0, #`，三角面总数严格守恒（Base=752, Cap=3296），构建脚本不动 |
| D2 | 锚点从 `build_i518.py` 常量导入，包括听筒与 SD（§9.1） | `build_i518.py:52` 已有 `EAR_CX/EAR_CZ`，连同 `USB_*`、`JACK_*`、`SPK_*`、`CAM_*` 均可直接导入；**SD 卡槽既无常量也无几何**，已由 `details/10.jpg` 确认在电池仓右下方 | ✅ 已落地：全部 5 个外部锚点（`usb`、`jack`、`speaker`、`earpiece`、`camera`）直接导入常量生成且校准为 glTF `+Z` 朝外；v1 暂不导出 `sd`，延后至电池仓与可拆卸后盖版本 |
| D3 | 键位默认沿用 emulator 的 `PC_KEY_MAP`（§6.5） | `PC_KEY_MAP: dict[int, str]` 以 `pygame.K_*` 为键（`ui/sdl_window.py:15`），WebView 里无法直接使用 | 桌面壳在 `packages/devices/i518` 里用 `KeyboardEvent.code` 重写一份同义表，用测试比对两边的语义键名集合。上游无需改动 |
| D4 | `MachineRunner` 复用「`IdleTask` 快进」（§10.1） | `run_sdl_loop` 里没有 IdleTask 逻辑；`IdleTask.yield` 钩子和 `_yielded_in_idle` 在 `core/machine.py:376-394` | 快进随 machine 走，runner 不用搬；E1 只搬 §2.2.1 列出的部分 |
| D5 | 协议有 `audio_volume`（§8.2） | `HostAudioBackend` 只有播放时传 `volume`，没有运行中改音量的方法 | E3 新增方法，`PygameSink` 也要实现 |
| D6 | 进度逻辑写作 `media_aud_get/set_progress_time`（§8.2） | 这是固件钩子名；Python 侧方法是 `get_media_progress_ms` / `set_media_progress_ms`（`hle/audio/controller.py:87/96`） | 协议规范里两种名字都写，避免混淆 |
| D7 | P1 只保留 LCD 的 `pygame.Surface`（§10.3） | 实际 import pygame 的有 4 个文件：`mmio/lcd.py`、`hle/audio/backend.py`、`hle/camera/imaging.py`、`ui/sdl_window.py` | P1 的 sidecar 制品仍然打包 pygame-ce，并设 `SDL_VIDEODRIVER=dummy`。要让 `ProtocolSink` 真正不依赖 mixer，`backend.py` 的 pygame import 要改为延迟导入或可选导入；相机路径同理 |
| D8 | 本地覆盖读取 blender 的 `dist/web/`（§4.6） | blender 原 `.gitignore` 没有 `dist/` | ✅ 已将 `dist/` 加入 `.gitignore` |
| D9 | `upstreams.toml` 示例版本为 emulator `0.3.0`、blender `1.1.0`（§4.6） | 上游实际首版为 emulator `0.2.0`、blender `1.0.0` | ✅ 已同步为 emulator `0.2.0`、blender `1.0.0` 并更新方案 §4.6 / §4.7 / §15 |
| D10 | 仓库名统一写作 `bbk-cappuccino-emulator`（§1.2） | 远程地址为 `bbk-cappuccino-emulator` | GitHub 不区分大小写，`upstreams.toml` 用小写即可；Release 下载地址落地时实测一次 |
| D11 | P1 假设通过 `PYGAME_HIDE_SUPPORT_PROMPT=1` + `os.dup2` 即可避免污染 stdout（§5.3、§10.3） | 实测 `import mtk6235` 时原顶层 `__init__.py` 会直接导入 `core/machine.py → mmio/lcd.py → pygame`，使 `pygame-ce` 打印横幅并在导入阶段占用资源 | ✅ 已落地：`mtk6235/__init__.py`、`core/__init__.py` 改为 PEP 562 延迟导入，`hle/audio/sinks.py` 与 `hle/camera/imaging.py` 延迟 `import pygame`，配合 `StdioTransport.claim_stdio()` 保持 stdio 零污染 |
| D12 | 方案默认在 Python sidecar 选用常用 MessagePack 库（§5.3） | PyPI `msgpack` 采用 Apache-2.0 单许可，与 emulator `GPL-2.0-only` 存在许可证冲突 | ✅ 已落地：新增内置零依赖纯 Python 严格编解码器 `src/mtk6235/server/_msgpack.py`；其线格式与 Rust `rmp-serde`（MIT）及 TS `@msgpack/msgpack`（ISC）完全互通，后续 Rust 重构可直接替换 |
| D13 | 方案假设 PyAV 内置 FFmpeg 在 GPL/LGPL 下均可直接打入 sidecar（§10.4） | 2026-12-07 实测 PyPI `av==19.0.2` wheel 的 `av._core.library_meta` 显示 7 个 FFmpeg 库均启用 `--enable-version3`（`LGPL version 3 or later`），与 `GPL-2.0-only` 不兼容 | ✅ 已落地：`av` 放入 `[project.optional-dependencies].pyav`，新增 fail-closed `probe_pyav_license()` 探测，并在 `packaging/sidecar.spec` 與 `audit_bundle_dir` 中强行排除 `av`，默认仍由系统 `ffmpeg` 优雅降级 |
| D14 | E5 与 E9 需调研充电中断与背光/键盘灯/振动 GPIO 观测点（§10.2） | 本地固件实测反汇编证实：`pmu_is_chr_det @ 0x002b8604` 读 `0x83010814` bit 11，`bmt_set_chr_status @ 0x001bac2c` 写 `0xF14755D4/5` 并向 `MOD_BMT` 发送 ILM `0x1EBB`；`custom_cfg_gpio_set_level @ 0x001cd518` 统一分派 `dev_type=0/5/6` | ✅ 已落地：新增 `PmuDevice`、`set_power_env` 与透传观测钩子 `_install_device_state_hooks`，真机验证全部通过 |

## 7. 待决事项

| # | 事项 | 由谁定 | 建议与状态 |
| --- | --- | --- | --- |
| Q1 | emulator AGENTS.md 的 scope 白名单是否增补 `server`（以及 `packaging` / `ci`） | emulator 维护者 | ✅ 已定案：在 `AGENTS.md`（提交 `8f1aaa1`）增补 `server`，打包与 CI 继续沿用 `dev-workflow` |
| Q2 | `MachineRunner` 放 `server/runner.py` 还是 `core/runner.py` | emulator 维护者 | ✅ 已定案：放在 `src/mtk6235/core/runner.py` 并在 `server/__init__.py` 重导出，避免 `ui` 反向依赖 `server` |
| Q3 | `boot` 完成前收到 `key` / `run_control` 怎么处理：排队、拒绝还是忽略 | emulator 维护者 | ✅ 已定案：显式拒绝并返回 `error(code="not_booted", ref_seq=...)`，已写入 `docs/protocol/README.md` 与 `test_protocol.py` |
| Q4 | blender 工作区里 `README.md`、`i518.blend` 的未提交改动是否属于首个发布版 | blender 维护者 | ✅ 已闭环：开工前基线已干净，导出只读 `.blend` |
| Q5 | blender 首个 tag 用 `1.0.0` 还是方案示例的 `1.1.0` | blender 维护者 | ✅ 已定案：`1.0.0`，已回写方案 §4.6 / §9.3 / §15 |
| Q6 | 听筒、SD 位置是否作为常量写进 `build_i518.py` | blender 维护者 | ✅ 已定案：`EAR_CX/CZ` 已在 `build_i518.py:52` 存在，无需改动构建脚本；SD 卡槽已确认在后盖内电池仓，v1 暂不导出 `sd`，延后至电池仓/后盖版本 |
| Q7 | 数字键拆分走连通岛还是边界（§6 D1） | blender 维护者 | ✅ 已定案：按连通岛拆分已在 Blender 5.3.0 实测通过 |
| Q8 | `Anchor_*` 是否带变体前缀 | blender 与 desktop 共同决定 | ✅ 已定案：`i518_{v}_Anchor_*`（5 个），且统一约定局部 `+Z` 轴为外法线方向 |
| Q9 | manifest 新增 `sourceCommit`、`blendSha256` 是否纳入 v1 | blender 与 desktop 共同决定 | ✅ 已定案：纳入 `sourceCommit`、`blendSha256`、`coordinateSystem` 与 `textures` 清单，并已回写方案 §9.3 |
| Q10 | sidecar 制品由 emulator CI 构建，还是由桌面壳 CI 从锁定的提交构建（方案 §17 第 2 问） | 三个仓库共同决定 | ✅ 已定案：由 emulator 仓库 `.github/workflows/release.yml` 五平台矩阵构建发布（`fail-fast: false`） |
