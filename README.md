# 狗狗光标 0.4.1

![Q版，从左到右为柯基、哈士奇、边牧和金毛](directions.png)

适用于 macOS 14 及以上。Apple 芯片的 Mac 可从 GitHub Releases 下载 `DogCursor-macOS-arm64.zip`。解压后将「狗狗光标.app」拖到「应用程序」。先退出旧版或猫猫光标，再双击打开。此版本使用本地签名，未经 Apple 公证。点击菜单栏狗头图标切换皮肤、犬种和大小，也可以暂停或退出。

- **Q版** 默认使用多方向骨骼动画。小狗会转头追逐、歪头、眨眼和摆尾。中号下小狗中心到骨头约 74 点，到狗粮碗约 65 点。旧白边皮肤的设置会自动切换到 Q版。
- **毛绒写实** 使用分帧动画，配象牙色骨头和陶瓷碗。仅加载当前犬种的三张 WebP 图集，暂停或切回 Q版时清除图集引用。

两款都支持柯基、哈士奇、边牧和金毛。按住左键移动至少 3 点后骨头换成碗，松开恢复。点击位置始终在图标中央。勾选「始终保留系统指针」时，骨头和狗粮碗都会隐藏，小狗仍会跟随移动和拖动。

## 开发

安装 Xcode Command Line Tools 和 Python 3 后运行 `./build.sh`，生成当前架构的本地签名应用和 ZIP。运行 `node test.cjs` 检查跟随、拖动、边界间距和动作。浏览器打开 directions.html 和 poses.html 可查看两款皮肤。

## 来源与许可

本项目基于 [CatCursor](https://github.com/SpaceX-Vision/CatCursor) 修改，保留原作者版权声明和 [MIT 许可证](LICENSE)。Resources/cat.js 为上游动画库，rig.js 适配犬类骨架与毛色。motion.js 处理手势和毛绒动作，dog.js 加载并绘制图集，desktop.js 管理帧循环。main.swift 管理透明面板、输入和菜单，Pointer.swift 绘制指针。
