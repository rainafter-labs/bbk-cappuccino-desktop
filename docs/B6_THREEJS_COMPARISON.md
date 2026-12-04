# BBK i518 B6 对照验证报告（Cycles vs Three.js）

> 核对日期：2026-12-04。对应工作项：[UPSTREAM_UPGRADES.md](UPSTREAM_UPGRADES.md) B6 与 [architecture-plan.md](architecture-plan.md) §9.2、风险 R6。

## 1. 验证环境与测试资产

| 项 | 实测信息 |
| --- | --- |
| 上游提交 | `bbk-cappuccino-blender` @ `6e957484ddf9580197ab4c821e2b16a5e972b86f` |
| 源 `.blend` SHA256 | `9faccbf86e2b6b31e6d0caca96e15b2430d42f535644ba08619eb629494b3224` |
| 被测 GLB | `i518.glb`（`7,814,828` bytes，36 张嵌入 PNG，`2×55,996` 三角面，`FrontGlass`/`CrystalKeycap` 无多余清漆） |
| 资产发布包 | `bbk-i518-web-1.0.0.zip`（`11,007,061` bytes，SHA256 `6b37dbd690d78b4f15ae00e9d1db3bd8f52e36146074ca1427281f3d1bfb1a8f`） |
| Three.js 运行时 | `three@0.187.0`（`GLTFLoader` + `RectAreaLightUniformsLib` + 自定义 `PMREMGenerator` 暗场棚拍） |
| 渲染与色管链 | 无头 Chromium（WebGL2 / ANGLE SwiftShader），主场景渲染至 `HalfFloatType` MSAA（`samples = 4`）线性 HDR 靶 → 全屏后置 Pass 执行 `CustomToneMapping`（精确拟合 Blender 5.3 **`AgX - Medium High Contrast`** 9 阶 Horner 多项式，`MAE = 0.74 sRGB`）+ `SRGBColorSpace` 输出 |
| 棚拍光源与环境复现 | 暗场棚拍自定义 PMREM（`size = 512, sigma = 0`, `environmentIntensity = 1.0`，世界背景 `(0.24, 0.245, 0.255) × 0.55`，含随距离渐亮的 `Studio_Backdrop` 反射地板且**不与 `RectAreaLight` 重复置灯**）+ 6 盏对应 `build_i518.py` 坐标/面积的 `RectAreaLight` + 轻量化地板接触柔影贴花 + §9.2 `FrontGlass` `CustomBlending` 菲涅耳覆写 |
| 对照输出目录 | `../model/BBK-i518/validation/b6/`（位于 `.gitignore` 忽略目录，不入库） |

> 本次验证脚本与 `three` 依赖全部运行在临时 scratch 目录，未在 `BBK-i518` 仓库引入任何 `package.json` 或 `node_modules`（符合契约三 C3.7）。

## 2. 瓷釉发灰排查与双端校准结果（Before vs After vs Cycles）

首轮 B6 验证曾使用 Three.js 默认 `RoomEnvironment`（全白 360° 发光箱 + `sigma = 0.04` 预滤波模糊 + 遗漏世界背景 `0.55` 强度）、内置 Base `AgXToneMapping`（缺失 `Medium High Contrast` 暗部压实曲线），且导出的 `FrontGlass`/`CrystalKeycap` 在 `IOR = 1.49` 透射之上多余叠加了 `clearcoat` 并带 `FrontGlass` `roughness = 0.015` 引发 Mip-1 模糊，导致整体发灰并失去瓷釉质感。

修复上述资产缺陷并在 Three.js 端校准为**暗场棚拍 + 线性 HDR 后置 `AgX - Medium High Contrast` + `FrontGlass` 菲涅耳覆写**后，5 组主视角与 Cycles 的量化亮度统计对比如下（sRGB `0–255` 灰度区间统计）：

| 视角 | 指标项 | Cycles（真值） | Three.js 修复前（`RoomEnvironment` + Base AgX） | Three.js 修复后（暗场 + 线性 HDR `AgX-MHC` + 菲涅耳） |
| --- | --- | --- | --- | --- |
| **背景基准** | 左上角 RGB | `[98, 100, 102]` | `[134, 136, 138]`（+36） | **`[99, 100, 102]`（±1）** |
| **`White Front`** | `p05 / p25 / p50 / p95 / max` | `39.1 / 64.2 / 226.1 / 234.9 / 238.2` | `80.1 / 135.9 / 227.9 / 238.1 / 239.9` | **`41.9 / 77.1 / 230.1 / 237.9 / 240.9`** |
| **`White Front`** | 对比度 `std` | `81.2` | `57.6`（-29%） | **`79.6`** |
| **`White Front`** | 左上框高光 / 听筒区 / Logo 下巴 | `236 / 174 / 228` | — | **`238 / 167 / 232`** |
| **`Black Front`** | `p05 / p25 / p50 / p95 / max` | `39.8 / 65.0 / 90.0 / 190.3 / 231.6` | `64.8 / 98.9 / 128.8 / 212.6 / 229.6` | **`40.8 / 50.8 / 100.6 / 191.7 / 230.9`** |
| **`Black Front`** | 左上框高光 / 听筒区 / Logo 下巴 | `188 / 177 / 41` | — | **`189 / 184 / 43`** |
| **`White Back`** | `p05 / p25 / p50 / p95 / max`（`std`） | `201.9 / 215.2 / 216.2 / 225.9 / 255.0`（`25.5`） | `203.1 / 215.1 / 216.9 / 227.2 / 249.0`（`20.5`） | **`206.9 / 219.9 / 221.2 / 231.0 / 255.0`（`24.5`）** |
| **`Black Back`** | `p05 / p25 / p50 / p95 / max`（`std`） | `30.9 / 31.8 / 35.1 / 195.9 / 251.0`（`48.5`） | `46.9 / 51.1 / 56.1 / 196.1 / 245.9`（`44.5`） | **`27.8 / 31.8 / 32.8 / 202.1 / 251.0`（`53.3`）** |
| **`White Bottom`** | 瓷釉上下壳体 `p25`（全图 `p05/max`） | `216.1 / 216.9`（`45.1 / 254.0`） | 全图 `p25 = 156.1`（`79.0 / 255.0`） | **上下壳 `221.1 / 221.1`（`55.1 / 253.0`）** |

> [!NOTE]
> 实测关键发现：`FrontGlass` 使用 `CustomBlending(OneFactor, OneMinusSrcAlphaFactor)` 叠加到自带清漆的 `FrontShell` 之上时，若直接渲染至 sRGB 默认帧缓冲，WebGL 会在伽马编码后的 sRGB 空间执行 `sRGB(FrontGlass) + (1 - F) · sRGB(FrontShell)`，导致黑/白机身顶部与键盘边框直接过曝裁切到 `255`。改为先渲染到 `HalfFloatType` 线性 HDR 靶、再由后置 Pass 执行 `AgX - Medium High Contrast` + sRGB 编码后，黑机顶部高光从 `[255, 255, 255]` 精确回落到 **`[189, 189, 189]`**（与 Cycles `[188, 188, 188]` 相差 1 灰阶）。

## 3. 同机位对照结果（9 组视图）

对照板位于 `../model/BBK-i518/validation/b6/`：
- `b6_compare_front.png`（白/黑正面：`white_front`、`black_front`）
- `b6_compare_back.png`（白/黑背面：`white_back`、`black_back`）
- `b6_compare_keypad.png`（白/黑键盘微距：`white_keypad_macro`、`black_keypad_macro`）
- `b6_compare_hero_bottom.png`（双机正/背主视觉与白色底部：`hero_dual_front`、`hero_dual_back`、`white_bottom`）

### 3.1 一致性良好项
- **瓷釉机身与钢琴漆质感**：校准后 `Black Back` 中位亮度从 `56.1` 回落至 `32.8`（Cycles `35.1`），`White Back` 对比度 `std` 从 `20.5` 恢复至 `24.5`（Cycles `25.5`），机身肩部与侧边的清漆高光条带、金属玫瑰铜中框、底板缝隙 AO（`TEXCOORD_1`）和地面接触柔影均呈现通透的瓷釉立体感。
- **前盖玻璃清晰度与黑机正面深邃度**：移除 GLB 中 `FrontGlass` 的多余清漆并将粗糙度归零，同时在运行时采用 `CustomBlending` 薄层菲涅耳玻璃覆写后，白色机 `00:08` 待机时钟与日期字体彻底摆脱透射 Mip-1 模糊，黑色机屏幕边框与下巴还原为深黑漆面（`chin_bbk` `41–46` vs Cycles `39–44`），非全贴合空气视差自然。
- **字印、丝印、2D Voronoi 冲孔网与机位**：12 组 `graphic_overlay`、2D Voronoi `AcousticMesh` 与 9 组机位完全重合。

### 3.2 WebGL2 与 Cycles 的合理残余边界差异

| 区域 / 材质 | 现象 | 物理与渲染机制原因 |
| --- | --- | --- |
| **`CrystalKeycap` 黑色水晶键帽微距** | 去掉多余清漆后字印与反差显著改善，但斜角微距下透明键帽仍比 Cycles 略显灰亮（约 `110–130` vs Cycles `60–90`） | Three.js `lights_physical_fragment.glsl.js` 强制执行 `roughness = max(roughnessFactor, 0.045) + geometryRoughness`（Cycles 为 `0.012`），使曲率较大的枕形倒角反射更宽；且 `_ValBotFill` / `Light_Spec_Crystal` 面光源无遮挡阴影 |
| **凹陷声学网与底面接口内壁** | 黑色 `BackSpeakerMesh` 与白色底面 `MicroUSB` / `AudioJack` 孔洞内部略亮于 Cycles（`midband_ports` 均值 `99.6` vs Cycles `82.4`） | Three.js `RectAreaLight` 不支持阴影投射，凹槽底面会直接受斜向面光照明，而 `CreviceAO` 按标准仅衰减间接 IBL（`aomap_fragment.glsl.js`） |

## 4. 实时契约与交互专项验证（`b6_contract_interactive.png`）

| 验证项 | 实测方式 | 结果 |
| --- | --- | --- |
| **变体根节点归零** | 加载 GLB 直接读取 `Root_BBK_i518_{White,Black}.position` | ✅ 两者均为 `[0, 0, 0]`，切换配色无需位移补偿 |
| **屏幕 `DataTexture` 方向** | 用 `240×320` 合成测试图（含 `TL/TR/BL/BR` 与棋盘格）以 `NearestFilter` + `flipY=manifest.screen.uvFlipY`（`false`）替换 `i518_White_ScreenLCD` | ✅ 四角字母与棋盘格朝向完全端正，无上下/左右翻转或拉伸 |
| **按键枢轴与刚体联动** | 依 `manifest.keys` 同步变换 `node` + `baseNode`：数字键 `5` 沿局部 `-Z` 下沉 `0.35 mm`、`DPAD` 绕 X 倾斜 `0.09 rad`、`SOFTKEY_L`（`rocker_v`）绕 X 倾斜 `0.09 rad` | ✅ 透明键帽与底印衬底严格同步运动，枢轴在各自中心，无穿模或相对漂移 |
| **5 个变体锚点位置与 `+Z` 朝向** | 遍历 `manifest.anchors` 在每个 `i518_White_Anchor_*` 挂载坐标轴箭头并输出世界空间 `+Z` 向量 | ✅ 位置精准对齐接口/声学孔/镜头中心：`usb`、`jack` `+Z = (0, -1, 0)`；`speaker`、`camera` `+Z = (0, 0, -1)`；`earpiece` `+Z = (0, 0, +1)` |

## 5. 桌面壳 `packages/scene` 可直接复用的校准配方

在桌面壳落地时，推荐直接沿用本次 B6 实测验证的以下配置以还原瓷釉与钢琴漆质感：

1. **必须使用线性 HDR 后处理管线再统一 ToneMapping（对应 [architecture-plan.md](architecture-plan.md) §6.1 `@react-three/postprocessing`）**：
   - 将主场景渲染到 `HalfFloatType` MSAA `WebGLRenderTarget`（此时 `toneMapping` 自动关闭、帧缓冲保留线性 HDR 辐射度），最后由后处理统一执行 ToneMapping + sRGB 编码。切勿让开启 `CustomBlending` 的透明件直接在 sRGB 默认帧缓冲中做线性加法混合。
2. **Blender 5.3 `AgX - Medium High Contrast` 精确拟合**：
   - Three.js 内置 `AgXToneMapping` 注释掉了 `agxLook`，仅相当于扁平的 Base AgX。桌面壳可在后处理 ToneMapping 中在 `[-12.47393 .. +4.026069]` EV 归一化对数空间直接替换如下 9 阶 Horner Sigmoid 拟合曲线（实测对比 Blender 5.3 OCIO `MAE = 0.74 sRGB`）：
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
3. **高反差环境贴图与 `PMREMGenerator` 零模糊（`sigma = 0`）**：
   - 不要使用全白 `RoomEnvironment` 或 `sigma = 0.04` 预模糊；书桌场景从 HDRI 或程序化室内环境生成 PMREM 时保持 `sigma = 0`（如分辨率 `512`），使 `clearcoatRoughness = 0.035` 瓷釉清漆能够反射出窗户、台灯与深色桌面的锐利明暗边界。
4. **`FrontGlass`（`M_i518_{v}_FrontGlass`）薄层菲涅耳覆写（§9.2）**：
   - 上游 `i518.glb` 已移除多余 `clearcoat` 并将 `roughnessFactor` 设为 `0.0`，但 Three.js 内置透射路径仍会把采样粗糙度钳制在 `>= 0.045` 并模糊屏幕，且多一次全屏透射 Pass。
   - 运行时统一覆写为单面 `MeshPhysicalMaterial`（`color: 0x000000`, `roughness: 0.015`, `ior: 1.49`, `transmission: 0`, `clearcoat: 0`, `transparent: true`, `depthWrite: false`, `side: THREE.FrontSide`, `CustomBlending(OneFactor, OneMinusSrcAlphaFactor)`，片段注入 `diffuseColor.a = 0.039 + 0.961 * pow(1.0 - saturate(dot(geometryNormal, geometryViewDir)), 5.0)`，`castShadow = false`），配合线性 HDR 后置 ToneMapping，即可零模糊还原屏幕与玻璃高光。
5. **`CrystalKeycap`（`M_i518_{v}_CrystalKeycap`）分档策略**：
   - **Ultra 档**：直接沿用已去除多余 `clearcoat` 的 GLB `KHR_materials_transmission`；若桌面书桌光线下斜角仍略灰，可适度微调 `envMapIntensity`（如 `0.7–0.85`）。
   - **High / Low 档**：替换为与 `FrontGlass` 同理的薄层菲涅耳半透明材质，在保住黑色键底高反差白字的同时省去 `transmission` RenderTarget 开销。
6. **地面与道具真实阴影**：
   - 桌面壳利用书桌 `DirectionalLight`（太阳 PCSS）与台灯 `SpotLight` 投影弥补 `RectAreaLight` 无阴影的局限，小缝隙继续交由已烘焙的 `CreviceAO`（`TEXCOORD_1`）。
