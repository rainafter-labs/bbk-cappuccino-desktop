# bbk-cappuccino-desktop 协作规范

本文件是桌面壳仓库的仓库级规则、架构不变量与工作流路由的唯一入口。回答、注释、文档与提交说明使用中文；代码标识符、配置键名、协议字段与日志 tag 使用英文。

## 工程拓扑与模块路由

项目采用 Turborepo + pnpm + Rust Cargo workspace 管理，核心技术栈为 Tauri v2 + React 19 + React Three Fiber + Three.js，桌面壳仓库许可证统一为 **`GPL-3.0-or-later`**。

| 范围 / 模块            | 目录入口                                                                                      | 核心职责                                                                        |
| ---------------------- | --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| **桌面壳与 Rust 中枢** | [apps/desktop/](apps/desktop/) · [apps/desktop/src-tauri/](apps/desktop/src-tauri/)           | Tauri v2 应用壳、wry/CEF 双运行时泛型封装、sidecar 监控、帧/音频桥接与基准壳    |
| **3D 场景与材质**      | [packages/scene/](packages/scene/)                                                            | R3F 场景、B6 校准材质与后置 AgX-MHC、LCD 着色器、按键交互                       |
| **空间音频引擎**       | [packages/audio/](packages/audio/)                                                            | WebAudio 8 通道混音、LRU 缓存、`PannerNode(HRTF)` 与房间混响                    |
| **UI 与主题**          | [packages/ui/](packages/ui/)                                                                  | 设计 token、`@react-three/uikit` 主题与 DOM 表单组件                            |
| **前端传输层**         | [packages/emu-client/](packages/emu-client/)                                                  | `EmuTransport` 抽象、`TauriTransport` 与 `MockTransport`                        |
| **二进制协议契约**     | [packages/protocol/](packages/protocol/) · [packages/protocol/rust/](packages/protocol/rust/) | TypeScript 与 Rust 双端协议 v1 编解码、版本协商与 20 个金标样本契约测试         |
| **设备描述**           | [packages/devices/i518/](packages/devices/i518/)                                              | `manifest.json` 校验、变体节点解析与 `KeyboardEvent.code` 键位映射              |
| **手机资产管线**       | [packages/assets-i518/](packages/assets-i518/)                                                | 拉取 blender Web 资产包、契约校验与 `gltf-transform`（meshopt / 可选 KTX2）优化 |
| **书桌场景资产**       | [packages/assets-scene/](packages/assets-scene/)                                              | 2009 靠窗书桌 Blender 脚本真源与 Poly Haven CC0 素材（P2）                      |
| **共享工程配置**       | [packages/config/](packages/config/)                                                          | 共享 `tsconfig` 与基础工程配置                                                  |
| **上游同步工具链**     | [tools/upstreams/](tools/upstreams/) · [upstreams.toml](upstreams.toml)                       | 上游 Release / 本地源码拉取、SHA256 校验与 `vendor/` 解析                       |
| **架构与契约文档**     | [docs/](docs/)                                                                                | 规划、上游升级清单、B6 渲染对比报告与版本兼容矩阵                               |

## 核心架构不变量与避坑准则

1. **三仓库独立与制品契约（D5）**：
   - `bbk-cappuccino-emulator`（`../qemu`）与 `bbk-cappuccino-blender`（`../model/BBK-i518`）保持完全独立，不使用 Git submodule，也不合并源码。
   - 正式发布与 CI 消费 `upstreams.toml` 锁定的版本化制品与 SHA256；本地联调仅通过已忽略的 `upstreams.local.toml` 指向同级目录。
   - 禁止在仓库源码、配置或测试中硬编码个人绝对路径；严禁提交固件二进制、NAND/SD 镜像、`vendor/` 与 `upstreams.local.toml`。

2. **`GPL-3.0-or-later` 许可证合规红线**：
   - 整个桌面壳仓库采用 `GPL-3.0-or-later`（兼容 Tauri 传递依赖中的 `Apache-2.0` 与 blender 上游资产的 `GPL-2.0-or-later` / `CC-BY-SA-4.0`）。
   - 与 `bbk-cappuccino-emulator`（`GPL-2.0-only`）保持独立仓库与独立子进程 stdio 通信边界，不直接静态链接 emulator 源码。
   - **严禁**引入专有、闭源、`NC`/`ND`（非商用/禁止演绎）或未知许可的依赖或运行时资产；Rust 侧使用 `deny.toml` 与 `cargo deny check licenses` 门禁。

3. **Tauri 双运行时泛型约束（D1）**：
   - 所有 Tauri 构造、命令绑定与窗口逻辑必须编写在 `R: tauri::Runtime` 泛型之下；Wry 与 CEF 差异仅在平台/Feature 边界隔离。

4. **协议与资产契约严格校验**：
   - Rust 与 TS 协议层必须严格执行 `docs/protocol/README.md` 的大端线帧、长度上限（如 `MAX_CONTROL_PAYLOAD_BYTES`、`MAX_AUDIO_PAYLOAD_BYTES`、`MSGPACK_MAX_DEPTH = 32`）及版本协商规则，超限或畸形输入必须显式报错，严禁静默截断。
   - 资产优化管线必须校验双变体根节点、16 组按键 `node`/`baseNode`、屏幕节点与 5 个外部锚点（`i518_{v}_Anchor_*`）完整留存，不得被图元优化误清理。

## 代码结构与编码规范

1. **大文件拆分红线**：
   - 单个手写源码文件行数超过 **500 行** 视为大文件，必须按组件、职责或领域拆分为独立模块（`tauri-specta` 自动生成的 `bindings.ts` 等生成产物除外）。

2. **三处复用抽离原则**：
   - 同一逻辑、校验或工具函数在 **3 处及以上** 使用时，必须抽离为共享工具函数或模块复用，禁止复制粘贴。

3. **中文注释与 `Why:` 规范**：
   - 代码注释统一使用**中文**（标识符、配置键、协议字段与日志 tag 保持英文）。
   - 关键架构决策、协议边界、平台兼容性处理及非显而易见的实现，必须使用 `// Why: ...` 清晰标注原因，便于人工审查。

4. **TypeScript 路径别名规范**：
   - TS/TSX 源码与测试统一使用 `@/*`（映射至当前包的 `src/*`）引用内部模块，禁止使用 `../`、`../../` 相对父路径。
   - 共享库包在 `tsc` 编译后通过 `tsc-alias --resolve-full-paths` 重写 `dist/` 中的导入路径，以兼容 Node.js ESM 与 Vite 解析。

5. **代码检查与格式化**：
   - 统一使用 Oxc 的 `oxlint`（`.oxlintrc.json`）与 `oxfmt`（`.oxfmtrc.json`），代码风格固定为 **120 行宽、单引号**。

6. **工作区包命名**：
   - 所有前端包与工作区工具统一使用 `@bbk-cappuccino/*` 命名空间。

## 提交信息规范

遵循与两个上游仓库一致的中文提交格式：

- 标题格式：`type(scope): emoji 中文描述`，`scope` 必填，emoji 与中文描述之间保留一个空格。
- 描述结构：动词开头（如“新增”“修复”“优化”“重构”“补充”“同步”）。

### 允许的 `type` 与 `emoji`

| type       | emoji | 适用场景                   |
| ---------- | ----- | -------------------------- |
| `feat`     | `✨`  | 新增功能                   |
| `fix`      | `🐛`  | 修复缺陷                   |
| `docs`     | `📝`  | 文档更新                   |
| `style`    | `🎨`  | 格式调整（不影响逻辑）     |
| `refactor` | `♻️`  | 代码重构                   |
| `perf`     | `⚡️`  | 性能提升                   |
| `test`     | `✅`  | 测试相关                   |
| `chore`    | `🔨`  | 开发工具、工作流与构建配置 |

### 允许的 `scope`

`desktop`、`scene`、`audio`、`ui`、`emu-client`、`protocol`、`devices`、`assets-i518`、`assets-scene`、`upstreams`、`docs`、`dev-workflow`

## 验证门禁

- 上游同步：`pnpm upstreams:fetch && pnpm upstreams:verify`
- 静态检查与格式：`pnpm lint && pnpm fmt:check`
- 协议契约双端测试：`cargo test -p bbk-protocol && pnpm --filter @bbk-cappuccino/protocol test`
- 资产与设备校验：`pnpm --filter @bbk-cappuccino/device-i518 test && pnpm --filter @bbk-cappuccino/assets-i518 run optimize && pnpm --filter @bbk-cappuccino/assets-i518 test`
- Rust 中枢与许可证检查：`cargo test --workspace && cargo deny check licenses`
- 全图构建与类型检查：`pnpm build && pnpm typecheck && pnpm test`
- 交付前执行 `git diff --check`，最终报告严格区分已验证项、未执行项及原因、剩余风险。
