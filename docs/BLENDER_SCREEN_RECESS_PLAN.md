# BBK i518 非全贴合屏幕黑色内腔优化规划（B7）

> 立项日期：2026-12-08。本任务属于独立的上游资产仓库 **`bbk-cappuccino-blender`**（`../model/BBK-i518`）的增量升级项（编号 **B7**），依据三仓库隔离决策 D5（见 [UPSTREAM_UPGRADES.md](UPSTREAM_UPGRADES.md)），桌面壳仓库仅通过版本化资产包与 `manifestVersion: 1` 契约消费成果，不在桌面壳层打临时网格补丁。

## 1. 背景与现状排查

实机侧视与当前 3D 渲染对比发现：真机采用 **2009 年典型非全贴合 TFT 屏幕结构**——从斜侧视角观察时，在前玻璃保护层（`FrontGlass`）与下沉液晶显示层（`ScreenLCD`）之间存在一段**清晰可见的黑色空气层侧壁与显示屏四周窄黑边**；而当前白机渲染在倾斜视角下，液晶边缘直接贴着 **珍珠白色的 `FrontShell` 开窗切槽壁**，缺乏立体黑腔井深。

核查 `bbk-cappuccino-blender` 基线（`v1.0.0` / `f90cdda`）建模脚本 `../model/BBK-i518/scripts/build_i518.py` 的毫米坐标，确切根因如下：

| 参数 / 对象 | 文件位置 | 实测数值 | 问题影响 |
| --- | --- | --- | --- |
| `Y_FRONT` / `Y_GLASS_BACK` | `build_i518.py:41-42` | `-6.80 mm` / `-6.38 mm` | 前面板玻璃层厚 `0.42 mm`（连续透光） |
| `Y_SHELL_FRONT` | `build_i518.py:44` | `-6.34 mm` | 白色机模 `FrontShell` 材质为珍珠白（`M_i518_White_FrontLogo`） |
| `_tmp_s_scr` 屏幕开窗槽 | `build_i518.py:56,1413` | `38.00 × 50.00 mm`，开槽底 `-5.55 mm` | 槽壁继承了 `FrontShell` 的珍珠白材质，未被黑色遮光壁包覆 |
| `ScreenLCD`（`Y_LCD_FRONT`） | `build_i518.py:57-58,1427` | `37.98 × 49.98 mm`，`Y = -6.04 .. -5.60 mm` | 仅比 `FrontShell` 凹陷 **`0.30 mm`**，且 `build_i518.py:15` v3 移除 `ScreenInnerBezel` 后像素区紧贴开窗壁 |

## 2. 上游（`bbk-cappuccino-blender`）改造方案

> 以下所有改动均应在独立仓库 `../model/BBK-i518` 中实施并经过 Blender 5.3 实跑验证。

### 2.1 几何结构改造（`scripts/build_i518.py`）

1. **加深屏幕凹槽与液晶下沉深度（空气层高度）**：
   - 将 `FrontShell` 屏幕开窗布尔槽底 `_tmp_s_scr` 由 `-5.55 mm` 下移至 **`-5.15 mm`**（仅局部掏深，不穿透 `Y_SHELL_BACK = -2.28 mm`），为下沉 LCD 与黑色背衬留出安全结构余量。
   - 将 `Y_LCD_FRONT` 从 `-6.04 mm` 下移至 **`-5.64 mm`**（`ScreenLCD` 厚度 `Y = -5.64 .. -5.20 mm`）：
     - 相对白色/黑色 `FrontShell` 前表面（`-6.34 mm`）形成 **`0.70 mm` 实体内腔井深**；
     - 相对 `FrontGlass` 外表面（`-6.80 mm`）形成 **`1.16 mm` 非全贴合光学视差高度**（相对玻璃底面 `-6.38 mm` 为 **`0.74 mm` 空气间隙**），匹配真机侧视可见的黑色阶梯深度。
2. **在白/黑双变体恢复黑色内腔遮光框（`{prefix}_ScreenInnerBezel`）**：
   - 在 `FrontGlass` 底面（`Y = -6.38 mm`）至下沉后的 LCD 背面（`Y = -5.22 mm`）之间构建封闭环形内腔遮光壁 `{prefix}_ScreenInnerBezel`：
     - 外轮廓紧贴 `FrontShell` 开窗（`38.00 × 50.00 mm` 略微内缩 `0.02–0.03 mm` 避免与白色外壳侧壁发生 Z-fighting），内轮廓形成约 **`0.38–0.45 mm`** 宽的四边黑色窄框（内窗口约 `37.16 × 49.16 mm`，保持或严格微调 `3:4` QVGA 宽高比）；
     - 同时在黑色遮光框顶部（紧贴 `Y_GLASS_BACK = -6.38 mm` 下方 `0.02 mm`）形成窄黑垫片台阶或让 `ScreenLCD` 物理外框四周带窄黑边（BM 区），确保正视利落、斜视完全遮蔽白色 `FrontShell` 切槽壁。
   - 对 `{prefix}_ScreenInnerBezel` 设置 `ob.visible_shadow = False`（或在导出材质/几何阶段避免低精度 ShadowMap 在凹槽底部切出硬阴影锯齿条纹）。
3. **重配黑色内腔材质（`M_i518_{v}_ScreenBezel` / 复用极低反深黑哑光材质）**：
   - 采用深黑色高粗糙度吸光材质（如线性 BaseColor `~0.01–0.015`，Roughness `~0.75–0.85`，Metallic `0.0`），避免侧视时内腔壁泛灰反光。

### 2.2 贴图、烘焙与导出兼容性（`export_web.py` / `verify_web_export.py`）

1. **严格守住 `manifestVersion: 1` 公开 API 契约（契约三 C3.3–C3.5）**：
   - 保持现有全部 `16` 组按键节点、`5` 个外部锚点（`i518_{v}_Anchor_*`）、双变体根节点名（`Root_BBK_i518_{White,Black}`）、`i518_{v}_ScreenLCD` 及 `M_i518_{v}_Screen` 命名完全不变；
   - 确保 `project_planar_uv` 仅覆盖活跃显示区或配合桌面端 `lcdScreenMaterial.ts` 保持 `uvFlipY: false` 与 `240×320` 点阵边缘无黑边裁切异常。
2. **重跑离线烘焙与验证脚本**：
   - 在 Blender 5.3+ 下重跑 `build_i518.py`（重建 `i518.blend`）并重新烘焙 `UV2` 双半径（`1.5 mm + 6.0 mm`）缝隙 AO（确保加深槽壁不污染相邻白色前面板边界）；
   - 更新 `render_validation.py` 斜视近景对照图并用 Cycles 核验白机/黑机非全贴合黑色内腔高度；
   - 重新运行 `blender -b i518.blend --python-exit-code 1 --python scripts/export_web.py` 与 `python3 scripts/verify_web_export.py`（同步更新 `verify_web_export.py` 中新增 `{prefix}_ScreenInnerBezel` 后的单机三角面守恒校验基准）。

### 2.3 发布与桌面壳联动升级步骤

1. 在 `bbk-cappuccino-blender` 打包发布新版本 Web 资产包（如 `v1.0.1`：`bbk-i518-web-1.0.1.zip` 与对应 `SHA256SUMS`）；
2. 按 [UPSTREAM_UPGRADES.md](UPSTREAM_UPGRADES.md) §5.3 升级桌面壳：
   - 更新 [upstreams.toml](../upstreams.toml) 中 `[blender]` 的 `version`、`git_tag` 与 `artifact` SHA256；
   - 执行 `pnpm upstreams:fetch && pnpm upstreams:verify`；
   - 执行 `pnpm --filter @bbk-cappuccino/assets-i518 run optimize && pnpm --filter @bbk-cappuccino/assets-i518 test` 与 `pnpm --filter @bbk-cappuccino/device-i518 test`；
   - 若桌面壳需要为 `ScreenInnerBezel` 关闭阴影投射（防止方向光斜射凹槽条纹），可在 `packages/scene/src/materials/i518Materials.ts` 补加一条材质/节点名豁免规则（`objName.includes('ScreenInnerBezel')` → `obj.castShadow = false`）；
   - 在 [compat.md](compat.md) 追加新版本兼容记录。

## 3. 验收标准

- **视觉验收（Cycles + Three.js 同机位斜视对照）**：白色与黑色机型从正面小角度或大角度倾斜观察屏幕时，可清晰看到屏幕玻璃下方约 `0.70–1.16 mm` 纵深的**纯黑实体内腔侧壁与四周窄黑边**，白色前面板切槽壁完全被遮蔽、无漏白及 Z-fighting 闪烁；
- **像素完整性**：正面正视下 `240×320` 液晶显示区四边像素完整不被遮挡，Sharp-Bilinear 着色器无采样越界黑纹；
- **契约与仓库门禁**：`verify_web_export.py` 校验通过，桌面壳 `assets-i518` 优化后全部 16 按键、5 锚点、`ScreenLCD` 与材质绑定 100% 留存，全量单测与构建全绿。
