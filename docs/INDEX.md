# BBK Cappuccino 3D 桌面模拟器 · 文档索引

> 历史规划中的手工锁版流程已由[自动解析与重放](UPSTREAM_UPGRADES.md#resolve)取代。

> 核对日期：2026-12-09。设计依据只有一份：[architecture-plan.md](architecture-plan.md)（v2.5）。本索引与 [UPSTREAM_UPGRADES.md](UPSTREAM_UPGRADES.md) 都由它派生，并已对照两个上游仓库的实际源码与落地提交；若与方案冲突，以方案为准，差异登记在升级清单 §6。

## 1. 项目与三个仓库

在本目录（将来的桌面壳仓库）里用 Tauri v2 + React Three Fiber 做一个 3D 桌面模拟器，把两个**保持独立**的上游仓库组合起来，支持 Linux / macOS / Windows。

| 仓库 | 本地目录 | 角色 | 桌面壳消费的内容 |
| --- | --- | --- | --- |
| [bbk-cappuccino-emulator](https://github.com/rainafter-labs/bbk-cappuccino-emulator) | `../emulator` | MT6235B 模拟器（Python + Unicorn） | sidecar 制品、协议规范、金标样本 |
| [bbk-cappuccino-blender](https://github.com/rainafter-labs/bbk-cappuccino-blender) | `../blender` | BBK i518 外观资产（Blender 脚本） | Web 资产包、manifest |
| bbk-cappuccino-desktop（建议名） | `.`（即 `web/`） | 桌面壳、高级棚拍 3D 舞台、空间音频 | — |

两个上游通过「版本化制品 + 契约」集成，不用 submodule，也不合并成 monorepo（D5）。

## 2. 文档地图

| 文档 | 内容 | 何时读 |
| --- | --- | --- |
| [architecture-plan.md](architecture-plan.md) | 可行性、决策、三仓库契约、运行时架构、场景、音频、路线图、风险 | 动手前先读；设计问题以它为准 |
| [UPSTREAM_UPGRADES.md](UPSTREAM_UPGRADES.md) | 两个上游各自要做的改动、验收标准、提交范围、发布顺序、方案与现状的差异 | 在上游仓库开工、或升级 `upstreams.toml` 版本之前 |
| [B6_THREEJS_COMPARISON.md](B6_THREEJS_COMPARISON.md) | `i518.glb` 在 Three.js 中的同机位对比、交互契约验证与运行时材质覆写建议 | 在桌面壳 `packages/scene` 实现手机材质与交互前 |
| [BLENDER_SCREEN_RECESS_PLAN.md](BLENDER_SCREEN_RECESS_PLAN.md) | 非全贴合屏幕黑色内腔高度与四周窄黑边的 Blender 上游独立改造规划（B7） | 在 `../blender` 处理屏幕内腔深度与发布 `v1.0.1` 资产包前 |
| [compat.md](compat.md) | 桌面壳 ↔ emulator / 协议 ↔ blender 资产版本兼容矩阵 | 升级 `upstreams.toml` 或发版时 |

## 3. 按任务找入口

| 我要…… | 先读 |
| --- | --- |
| 搭桌面壳骨架，决定 Linux 用 wry 还是 CEF | 方案 §3、§11、§12 |
| 给 emulator 加 sidecar 模式 | 升级清单 §2（E1、E2、E7）；方案 §4.3–4.4、§5.3、§10 |
| 做空间音频 | 方案 §8；升级清单 E3 |
| 导出手机 Web 资产 | 升级清单 §3；方案 §9；[B6_THREEJS_COMPARISON.md](B6_THREEJS_COMPARISON.md)；[BLENDER_SCREEN_RECESS_PLAN.md](BLENDER_SCREEN_RECESS_PLAN.md) |
| 升级 `upstreams.toml` 里的版本 | 升级清单 §5；方案 §4.6–4.7 |
| 做书桌场景与光照 | 方案 §6–§7 |
| 判断某个依赖或素材的许可证能否使用 | 方案 §14 |

## 4. 方案章节速查

| § | 主题 |
| --- | --- |
| 0–2 | 结论速览、现状盘点、逐项可行性 |
| 3 | 外壳与模拟器集成方式选型 |
| 4 | 三仓库拓扑与三项契约（协议、sidecar 制品、Web 资产包） |
| 5 | 进程拓扑、按键延迟、协议 v1 |
| 6 | 前端 3D 架构、镜头状态机、控制面板 |
| 7 | 场景美术：2009 年的靠窗书桌 |
| 8 | 空间音频 |
| 9 | 手机资产管线、材质迁移、manifest |
| 10 | emulator 上游改动（E1–E10） |
| 11 | Rust 中枢、wry / CEF 双运行时 |
| 12 | 桌面壳目录与任务图 |
| 13–14 | 构建打包发布、许可证与合规 |
| 15–17 | 路线图、风险登记、待决问题 |

## 5. 决策速查

| # | 决策 |
| --- | --- |
| D1 | Linux 下 WebKitGTK 不达标时，回退 Tauri CEF 运行时 |
| D2 | 前端使用 React + R3F |
| D3 | 音频转到前端 WebAudio，做空间音效 |
| D4 | 场景取消 2009 书桌，改为 Blender 同源高级棚拍舞台 |
| D5 | emulator 与 blender 仓库保持独立 |
| D6 | 不做网页版 |
| D7 | 模拟器以 sidecar 子进程集成，走 stdio 二进制协议 |
| D8 | 取消 3D 立牌与桌面外设道具，统一改为在 2D 菜单中打开 |

## 6. 上游基线快照（2026-12-08 实测）

| 项 | emulator | blender |
| --- | --- | --- |
| 远程 | `rainafter-labs/bbk-cappuccino-emulator` | `rainafter-labs/bbk-cappuccino-blender` |
| 分支 / HEAD | `main` / `3d6b809`（已与 `origin/main` 同步并打 tag `v0.2.0`） | `main` / `f90cdda`（已与 `origin/main` 同步） |
| 版本 | `0.2.0` | `1.0.0` |
| tag | `v0.2.0`（GitHub Release 已发布 5 平台制品） | `v1.0.0`（GitHub Release 已发布） |
| 工作区 | 干净 | 干净 |
| 许可证 | GPL-2.0-only（内置 `_msgpack.py` 并排除 GPLv3/LGPLv3 PyAV） | 脚本 GPL-2.0-or-later；资产 CC-BY-SA-4.0 / GPL-2.0-or-later；字体 OFL-1.1 |
| 落地情况 | E1–E10 全部完成并随 `v0.2.0` 发布 5 平台 `mtk6235-sidecar` 制品与 `SHA256SUMS` | B1–B6 已随 `v1.0.0` 发布；**B7 与回退 B8 已随 `v1.0.1`（`39550c9`）发布并锁定至 `upstreams.toml`** |

## 7. 维护约定

- 文档用中文，代码标识符与路径用英文。
- 改动设计决策时，先改 architecture-plan.md 的修订记录与决策表，再同步升级清单和本索引。
- 升级清单里的 `文件:行号` 以 §6 的基线提交为准；上游提交变化后需要复核。
