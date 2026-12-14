# Liquid Glass 源码更新

本目录选取自 [bilalgursen/liquid-glass](https://github.com/bilalgursen/liquid-glass)，保留上游 MIT 许可。最初通过 [组件注册表](https://liquidglass.onemorethink.dev/r/liquid-glass.json) 引入。组件源码随本仓库管理，`pnpm update` 只会更新包管理器记录的依赖。

## 已移植的修复

首次单独移植了 `controls/glass/runtime.ts` 的片元着色器修复，后续同步上游时保留了这些改动。

- [14c0898](https://github.com/bilalgursen/liquid-glass/commit/14c08987bd0d63d33588ed8ad078aef2a3303838) 在距离场斜率为零时跳过归一化。
- [aeddf18](https://github.com/bilalgursen/liquid-glass/blob/aeddf18a67a599ca8ecaf390aa125fbd529ce38d/src/components/liquid-glass/controls/glass/runtime.ts) 对内阴影和边缘光的平方项先取绝对值，避免 GLSL 在负底数上产生未定义结果。此前 macOS 的开关、复选框和滑块会出现大面积黑块。

## 日常更新

在 Desktop 仓库根目录运行。需要 Git 和已安装的工作区依赖。默认读取上游默认分支的 HEAD。检查后可将输出中的完整提交 SHA 传给 `--ref`，让预览和写入使用同一个版本。

```sh
pnpm glass:check
pnpm glass:update --dry-run
pnpm glass:update --ref "$SHA"  # 将 SHA 设为上面检查得到的 40 位提交号
```

直接运行 `pnpm glass:update` 会重新获取最新提交。两个命令都支持 `--ref`、`--json` 和可重复的 `--add`。例如 `pnpm glass:update --dry-run --add glass-carousel.tsx` 预览额外引入轮播组件。已选文件引用的必要相对模块会一并列出和引入，其他可选组件保持原样。按需在 UI 包入口单独导出新组件。

在 CI 中使用 `pnpm --silent glass:check --json`。检查和预览正常完成时返回 0，通过 `blockers` 判断是否可写入。`changes` 列出计划写入的文件，`applied` 表示是否已写入。实际更新遇到阻塞项时返回 2，网络、参数、校验或写入错误返回 1。工具不会安装 npm 依赖或暂存 Git 文件。

## 基线与冲突

[glass.lock.json](../../../../../glass.lock.json) 记录了上游来源、整体基线和逐文件基线。首次比对以 [476bd84](https://github.com/bilalgursen/liquid-glass/tree/476bd84cf60d344ce76c76625bfde2ece43bfe4b) 为基础，包含尚未引入单边边框改动的 `dom-snapshot.ts`。`controls/glass/runtime.ts` 单独以 `aeddf18` 为基础，已移植的两处修复无需重复合并。目标必须包含所有已锁定的提交。

- `sha256` 校验上游原始文件，`localSha256` 记录上次同步后的本地内容（按 LF 计算）。本地修改会参与三方合并。只改本地时保留内容，双方改动不重叠时使用 `git merge-file` 合并。
- `localOnly` 保护本地说明，`exclude` 排除上游统一入口。未登记的本地文件也不会被覆盖。遇到同名文件、删除、许可变化或未声明的依赖，先核对报告并手动处理。版本要求变化会列在 `dependencies`。
- 冲突时整批停止，报告显示本地和上游片段。可先把本地适配移动到不冲突的位置，再用相同的 `--ref` 预览。若需要完整重写某个文件，先手动整合目标源码和本地逻辑，确认结果后再单独对齐该文件的上游提交和两项摘要。不要只改全局版本。
- 写入前重新检查输入，最后更新锁文件。普通写入异常会尝试回滚。更新后一起审查源码和锁文件的 Git 差异。

首次整体同步到 [ce60ac1](https://github.com/bilalgursen/liquid-glass/commit/ce60ac1563d41a28db965233eeb793e6608b7774) 时，`RangeSlider` 引入了 `glass-counter.tsx`。`engine.ts` 中的 `lifetime` 和 `signal` 声明与上游滚动监听的插入位置重叠，已将声明移到 `invalidateAll` 之前。滚动监听与其他窗口监听共用 `signal`，WebGL 上下文丢失时同时取消滚动和镜面刷新计时器。后续合并时需保留这些清理逻辑。

## 验证

执行 `pnpm build`、`pnpm typecheck`、`pnpm test`、`pnpm lint`、`pnpm fmt:check` 和 `git diff --check`。组件目录在 Oxc 排除列表中，需另行核对源码差异。

用 macOS WKWebView 检查开关双态、复选框勾选与取消、滑块移动和松开后的画面。出现黑块时，对比 WebGL 的 `readPixels` 与最终 2D Canvas 的 `getImageData`，再用 Windows 和 Linux 的运行时复测。
