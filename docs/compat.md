# 版本兼容矩阵（`compat.md`）

> 依据 [architecture-plan.md](architecture-plan.md) §13 与 [UPSTREAM_UPGRADES.md](UPSTREAM_UPGRADES.md) §5.3 维护。每次更新 [upstreams.toml](../upstreams.toml) 后须在此追加或核对记录。

| Desktop 版本 | Emulator 版本（Tag / Commit） | Sidecar 协议版本 | Blender 资产包版本（Tag / Commit） | Asset Manifest 版本 | 状态与说明 |
| --- | --- | --- | --- | --- | --- |
| `0.1.0-dev`（P0 基线，`GPL-3.0-or-later`） | `0.2.0`（`v0.2.0` / `3d6b809`，`GPL-2.0-only`） | `1.0`（兼容 `^1.0`） | `1.0.0`（`v1.0.0` / `f90cdda`） | `1`（兼容 `^1`） | 首个跨仓库契约锁定基线；含 5 平台 sidecar Release 与 20 组 v1 金标样本 |
| `0.1.0-dev`（P1 可玩 3D MVP，`GPL-3.0-or-later`） | `0.2.0`（`v0.2.0` / `3d6b809`，`GPL-2.0-only`） | `1.0`（兼容 `^1.0`） | `1.0.0`（`v1.0.0` / `f90cdda`） | `1`（兼容 `^1`） | 新增固件导入向导与保险库、持久化偏好、`@bbk-cappuccino/audio` 基础 8 通道引擎、`Use/Inspect` 镜头状态机与 TFT-TN LCD 着色器 |
| `0.1.0-dev`（P2 高级棚拍与多 GPU，本地联调） | `0.2.0`（`v0.2.0` / `3d6b809`，`GPL-2.0-only`） | `1.0`（兼容 `^1.0`） | `1.0.0`（远端 `upstreams.toml`）/ `1.0.1`（本地 B7 通过 `upstreams.local.toml` 消费） | `1`（兼容 `^1`） | 保留 B7 非全贴合屏幕黑色内腔并回退 B8 恢复金属 `TrimRim` 边框（单机 56,156 tris，34 PNG）；采用无限延伸棚拍舞台与菜单化外设控制 |
