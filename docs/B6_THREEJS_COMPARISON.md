# BBK i518 B6 对照验证报告（Cycles vs Three.js）

> 核对日期：2026-12-04。对应工作项：[UPSTREAM_UPGRADES.md](UPSTREAM_UPGRADES.md) B6 与 [architecture-plan.md](architecture-plan.md) §9.2、风险 R6。

## 1. 验证环境与测试资产

| 项 | 实测信息 |
| --- | --- |
| 上游提交 | `bbk-cappuccino-blender` @ `f90cdda9706a6fcd11fc4c586e7f75dfbdd6f65d`（含高精度 `2048²` 双尺度 AO 与 `1024²` 紧凑声学网升级） |
| 源 `.blend` SHA256 | `9faccbf86e2b6b31e6d0caca96e15b2430d42f535644ba08619eb629494b3224` |
| 被测 GLB | `i518.glb`（`8,952,520` bytes / 约 `8.54 MB`，36 张嵌入 PNG，`2×55,996` 三角面：`CreviceAO` 升级为 `2048×2048` 双尺度合成、`AcousticMesh` 升级为 `1024×1024` 紧凑 UV、`DpadOK` Roughness 恢复 `1024×1024`） |
| 资产发布包 | `bbk-i518-web-1.0.0.zip`（`12,130,028` bytes，SHA256 `6a1c721f803dc9b9592ed4eee5f647ae9e87969b4b38f930807b39bcd60d3df5`） |
| Three.js 运行时 | `three@0.187.0`（`GLTFLoader` + `RectAreaLightUniformsLib` + 自定义 `PMREMGenerator` 暗场棚拍 + `GTAOPass`） |
| 渲染与色管链 | 无头 Chromium（WebGL2 / ANGLE SwiftShader），`2× SSAA`（`HalfFloatType` HDR 靶）+ 全屏后置 `CustomToneMapping`（精确拟合 Blender 5.3 **`AgX - Medium High Contrast`** 9 阶 Horner 多项式，`MAE = 0.74 sRGB`）+ `SRGBColorSpace` 输出 |
| 贴图与 AO 链路 | 全材质贴图 `16×` 各向异性过滤；`CrystalKeycap` Ultra 透射零 LOD（`lod = 0.0`, `transmissionResolutionScale = 1.0`）；§9.2 `FrontGlass` `CustomBlending` 菲涅耳覆写；`aoMap` 直接光微缝遮蔽 + 毫米尺度实时 `GTAOPass`（`uGtaoIntensity = 0.45`，隐藏玻璃后采样深度与法线） |
| 棚拍光源与环境复现 | 暗场棚拍自定义 PMREM（`size = 512, sigma = 0`, `environmentIntensity = 1.0`，世界背景 `(0.24, 0.245, 0.255) × 0.55`，含随距离渐亮的 `Studio_Backdrop` 反射地板且**不与 `RectAreaLight` 重复置灯**）+ 6 盏对应 `build_i518.py` 坐标/面积的 `RectAreaLight` + 轻量化地板接触柔影贴花 |
| 对照输出目录 | `../model/BBK-i518/validation/b6/`（位于 `.gitignore` 忽略目录，不入库） |

> 本次验证脚本与 `three` 依赖全部运行在临时 scratch 目录，未在 `BBK-i518` 仓库引入任何 `package.json` 或 `node_modules`（符合契约三 C3.7）。

## 2. 瓷釉发灰与贴图锐度 / AO 综合校准（Before vs After vs Cycles）

### 2.1 亮度与瓷釉反差对比（sRGB `0–255` 灰度区间）

| 视角 | 指标项 | Cycles（真值） | 第一轮（`RoomEnvironment` + Base AgX） | 终版（暗场 + 线性 HDR `AgX-MHC` + 双层 AO + `2×SSAA`） |
| --- | --- | --- | --- | --- |
| **背景基准** | 左上角 RGB | `[98, 100, 102]` | `[134, 136, 138]`（+36） | **`[99, 100, 102]`（±1）** |
| **`White Front`** | `p05 / p25 / p50 / p95 / max`（`std`） | `39.1 / 64.2 / 226.1 / 234.9 / 238.2`（`81.2`） | `80.1 / 135.9 / 227.9 / 238.1 / 239.9`（`57.6`） | **`41.9 / 76.1 / 230.1 / 237.9 / 239.9`（`79.7`）** |
| **`Black Front`** | `p05 / p25 / p50 / p95 / max`（`std`） | `39.8 / 65.0 / 90.0 / 190.3 / 231.6`（`43.5`） | `64.8 / 98.9 / 128.8 / 212.6 / 229.6`（`45.3`） | **`38.9 / 48.8 / 99.6 / 191.2 / 232.6`（`47.2`）** |
| **`White Back`** | `p05 / p25 / p50 / p95 / max`（`std`） | `201.9 / 215.2 / 216.2 / 225.9 / 255.0`（`25.5`） | `203.1 / 215.1 / 216.9 / 227.2 / 249.0`（`20.5`） | **`206.1 / 219.9 / 221.2 / 231.2 / 255.0`（`25.4`）** |
| **`Black Back`** | `p05 / p25 / p50 / p95 / max`（`std`） | `30.9 / 31.8 / 35.1 / 195.9 / 251.0`（`48.5`） | `46.9 / 51.1 / 56.1 / 196.1 / 245.9`（`44.5`） | **`27.8 / 31.8 / 32.8 / 202.1 / 250.9`（`53.1`）** |
| **`White Bottom`** | 全图 `p05 / p25 / p50 / p95 / max`（`std`） | `45.1 / 101.8 / 218.1 / 233.9 / 254.0`（`69.6`） | `79.0 / 156.1 / 217.1 / 244.0 / 255.0`（`49.0`） | **`52.7 / 143.9 / 222.1 / 243.0 / 253.0`（`65.0`）** |

### 2.2 贴图清晰度改善对比（RMS 拉普拉斯锐度 & Cycles 比值）

此前虽已拥有 `2048×4096` 背图与 `2232×1314` 键盘原图，但因 `CrystalKeycap` 透射 Mip-1/2 模糊、默认 `anisotropy = 1` 以及 `AcousticMesh`（`512²` 留白过多）导致 Three.js 锐度显著落后 Cycles（`0.77×–0.89×`）。经本次贴图升级与 `16×` 各向异性 + 零 LOD 透射 + `2× SSAA` 后：

| 局部区域 | Cycles 锐度 | 优化前 Three.js（比值） | 优化后 Three.js（比值） | 改善幅度 |
| --- | ---: | --- | --- | --- |
| **`white_front_screen`**（时钟文字） | `20.96` | `20.30` (`0.97×`) | **`26.56` (`1.27×`)** | +31% |
| **`white_front_keypad`**（白键盘字印） | `20.25` | `18.06` (`0.89×`) | **`30.95` (`1.53×`)** | **+71%** |
| **`black_front_keypad`**（黑键盘字印） | `38.45` | `30.95` (`0.81×`) | **`46.20` (`1.20×`)** | **+49%** |
| **`white_back_text`**（背壳文字 Logo） | `10.86` | `8.50` (`0.78×`) | **`15.02` (`1.38×`)** | **+77%** |
| **`black_back_text`**（黑背壳文字） | `36.26` | `30.48` (`0.84×`) | **`44.79` (`1.24×`)** | **+47%** |
| **`white_back_spk`**（2D 冲孔声学网） | `38.97` | `30.13` (`0.77×`) | **`54.77` (`1.41×`)** | **+82%** |
| **`white_macro_keys`**（白键微距） | `12.60` | `9.83` (`0.78×`) | **`16.39` (`1.30×`)** | **+67%** |
| **`black_macro_keys`**（黑键微距） | `22.97` | `22.33` (`0.97×`) | **`28.50` (`1.24×`)** | +28% |
| **`hero_dual_back_txt`**（双机斜视背图） | `15.99` | `13.70` (`0.86×`) | **`20.50` (`1.28×`)** | **+50%** |

## 3. 同机位对照与 1:1 放大核验（10 组视角 + 6 张拼板）

对照板位于 `../model/BBK-i518/validation/b6/`：
- `b6_compare_front.png`（白/黑正面：`white_front`、`black_front`）
- `b6_compare_back.png`（白/黑背面：`white_back`、`black_back`）
- `b6_compare_keypad.png`（白/黑键盘微距：`white_keypad_macro`、`black_keypad_macro`）
- `b6_compare_hero_bottom.png`（双机正/背主视觉与白色底部：`hero_dual_front`、`hero_dual_back`、`white_bottom`）
- **`b6_compare_detail_zoom.png`**（2× 最近邻放大细节核验：正/背面文字、DpadOK 虚线圈、冲孔声学网与键缝 AO）

### 3.1 一致性与提升要点
- **键盘字印与键缝立体感**：取消 `CrystalKeycap` 透射 Mipmap 降采后，数字键 `1–9` 字母、白机 `DpadOK` 橙色虚线圈与软键图标恢复 100% 锐利；配合 `2048²` 双半径 `CreviceAO` + 直接光微缝遮蔽 + 实时 `GTAOPass`，白机按键、方向键环与机壳之间的细微暗边（`1.5 mm` 尺度）清晰自然，无平面灰晕。
- **背面丝印、金属 C 环与 2D Voronoi 冲孔网**：`1024²` 紧凑 UV 声学网配 `16×` 各向异性过滤彻底消除高频模糊，`2.0 MEGAPIXEL srs WOW HD` 与 `BBK` 字体边缘锐利。
- **瓷釉机身与前盖面板**：`Linear HDR + 后置 AgX-MHC` 完全消除 `FrontGlass` sRGB 二次累加 255 过曝，`White/Black Back` 的釉面高光层次、玫瑰铜中框与地面接地软影高度对齐 Cycles。

### 3.2 WebGL2 与 Cycles 的残余边界差异

| 区域 / 材质 | 现象 | 物理与渲染机制原因 |
| --- | --- | --- |
| **`CrystalKeycap` 黑色斜视反射面** | 字印已彻底锐利，但斜角微距透明键帽顶面反射略浅（约 `110–130` vs Cycles `60–90`） | Three.js 内置 PBR 对电介质镜面高光粗糙度钳制在 `max(roughness, 0.045) + geometryRoughness`（Cycles 为 `0.012`），且 `_ValBotFill` 面光无阴影 |
| **深孔洞底部（`BackSpeakerMesh` / `AudioJack`）** | 经直接光微缝遮蔽与 `GTAOPass` 已从 `165.6` 显著压暗回 `143.9`，但仍略亮于 Cycles | Three.js `RectAreaLight` 不投射硬件阴影，深腔垂直壁仍会接到直接斜射面光 |

## 4. 实时契约与交互专项验证（`b6_contract_interactive.png`）

| 验证项 | 实测方式 | 结果 |
| --- | --- | --- |
| **变体根节点归零** | 加载 GLB 直接读取 `Root_BBK_i518_{White,Black}.position` | ✅ 两者均为 `[0, 0, 0]` |
| **屏幕 `DataTexture` 方向** | `240×320` 测试图以 `NearestFilter` + `flipY=manifest.screen.uvFlipY`（`false`）渲染 | ✅ 四角与棋盘格朝向端正 |
| **按键枢轴与刚体联动** | `5` 键沿局部 `-Z` 下沉 `0.35 mm`、`DPAD` 与 `SOFTKEY_L` 绕 X 倾斜 `0.09 rad` | ✅ 键帽与衬底严格同步运动 |
| **5 个变体锚点位置与 `+Z` 朝向** | 挂载坐标轴并读取世界空间 `+Z` | ✅ `usb`/`jack` `(0, -1, 0)`，`speaker`/`camera` `(0, 0, -1)`，`earpiece` `(0, 0, +1)` |

## 5. 桌面壳 `packages/scene` 可直接复用的校准配方

1. **线性 HDR 后置 `AgX - Medium High Contrast`（配合 `2× SSAA` / 高 DPI 与 `SMAA`）**：
   - 将主场景渲染到 `HalfFloatType` HDR 目标（此时 `toneMapping` 自动关闭），最后由后处理统一完成超采样下采样、实时 AO 叠加与 `CustomToneMapping`（9 阶 `AgX - Medium High Contrast` 多项式，对比 Blender 5.3 OCIO `MAE = 0.74 sRGB`）+ sRGB 输出。
   ```glsl
   vec3 agxMediumHighContrastApprox(vec3 v) {
     vec3 y = vec3(-445.193945);
     y = y * v + 1613.515563;
     y = y * v - 2208.637453;
     y = y * v + 1343.793322;
     y = y * v - 262.428303;
     y = y * v - 78.712582;
     y = y * v + 44.558713;
     y = y * v - 6.201739;
     y = y * v + 0.295901;
     y = y * v - 0.002867;
     return clamp(y, 0.0, 1.0);
   }
   ```
2. **全贴图开启 `16×` 各向异性过滤**：
   - 加载 GLB 后遍历所有 `map` / `normalMap` / `roughnessMap` / `metalnessMap` / `aoMap` / `emissiveMap`，统一设 `tex.anisotropy = Math.min(16, renderer.capabilities.getMaxAnisotropy())`，是提升斜视角文字、Logo 与声学网锐度的零成本必选项。
3. **`FrontGlass` 薄层菲涅耳覆写 + `CrystalKeycap` Ultra 零 LOD 透射**：
   - **`FrontGlass`**：覆写为单面 `MeshPhysicalMaterial`（`color: 0x000000`, `roughness: 0.015`, `ior: 1.49`, `transmission: 0`, `clearcoat: 0`, `transparent: true`, `depthWrite: false`, `CustomBlending(OneFactor, OneMinusSrcAlphaFactor)` + 菲涅耳 alpha，`castShadow = false`），彻底解放屏幕与前壳清晰度。
   - **`CrystalKeycap`**：Ultra 档保持 GLB `KHR_materials_transmission` 并在 `ShaderChunk.transmission_pars_fragment` 将 `getTransmissionSample` 的 `lod` 钳回 `0.0`（`transmissionResolutionScale = 1.0`），兼具真折射与 100% 锐利键字；High / Low 档改用薄层菲涅耳。
4. **双层 AO（`CreviceAO` 直接光微缝遮蔽 + 毫米级实时 `GTAO`/`N8AO`）**：
   - **静态微缝**：上游已烘焙 `2048²` 双半径（`1.5 mm + 6.0 mm`）`CreviceAO` 至 `TEXCOORD_1`。因 Three.js 默认只将 `aoMap` 应用于间接光，建议在材质注册表中为带 `aoMap` 的机身/按键材质通过 `onBeforeCompile` 补充轻度直接光微缝衰减：
     ```glsl
     float cavityDirect = smoothstep(0.05, 0.88, ambientOcclusion);
     reflectedLight.directDiffuse *= mix(0.35, 1.0, cavityDirect);
     reflectedLight.directSpecular *= mix(0.25, 1.0, cavityDirect);
     ```
   - **动态接触**：桌面壳的 `N8AO` / `GTAOPass` 在渲染深度/法线 G-buffer 前隐藏 `_FrontGlass` 与 `_CamLensGlass`，使用毫米尺度半径（`~0.006 m`）与深度拒绝阈值（`~0.004 m`），既能渲染手机与桌垫、动态按键的接触影，又不会在平面壳体产生黑晕。
5. **高反差环境 `PMREMGenerator(..., sigma = 0)`**：
   - 保持 `sigma = 0` 与非全白真实室内环境贴图，保证 `clearcoatRoughness = 0.035` 瓷釉清漆的锐利高光轮廓。
