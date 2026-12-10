# Liquid Glass UI

源码来自 [Liquid Glass UI registry](https://liquidglass.onemorethink.dev/r/liquid-glass.json)，
原型使用的响应 SHA-256 为 `6440b358f605d3d9c13c10f1fd2dfdb907efa56458b76cd829659e7c13ff2ef0`。
仅引入桌面壳所用组件及其依赖。许可见 `liquid-glass/LICENSE`。

宿主集成补丁限制 WebGL 上下文的创建与释放，并为无法创建上下文的控件保留 CSS 呈现。
应用布局和交互适配在上游目录之外维护，着色器和物理参数沿用上游源码。
