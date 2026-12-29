# 狗狗光标 2.0.0

![Q 版从左到右为柯基、哈士奇、边牧和金毛](directions.png)

适用于 macOS 14 及以上。Apple 芯片的 Mac 可使用 `DogCursor-macOS-arm64.zip`。解压后将「狗狗光标.app」拖到「应用程序」。先退出旧版或猫猫光标，再双击打开。此版本使用本地签名，未经 Apple 公证。点击菜单栏狗头图标切换皮肤、犬种和大小，也可以暂停或退出。

- **Q版** 采用多方向骨骼动画，四个犬种各有不同的耳形、脸部花纹和尾巴。小狗会转头追逐、歪头、眨眼和摆尾。中号下小狗中心到骨头约 74 点，到狗粮碗约 65 点。旧白边皮肤的设置会自动切换到 Q版。
- **Q版 · 新年贺岁** 基于 Q版打造的新年庆祝皮肤：四只小狗佩戴 3D 喜庆小红帽（鎏金帽檐、金菱饰与金顶珠）与 3D 针织红围巾（金色滚边与随风微摆的小金流苏）；常规指针替换为**金元宝**，拖动时切换为**竹竿串小红鞭炮**（带闪烁火星引线）。
- **毛绒写实 · 原贴图** 跑步每周期使用 24 帧贴图并按时间混合相邻帧，配象牙色骨头和陶瓷碗。仅加载当前犬种的三张 WebP 图集，暂停或切回 Q版时清除图集引用。

所有皮肤都可切换柯基、哈士奇、边牧和金毛。按住左键移动至少 3 点后指针切换为拖动样式（狗粮碗 / 竹竿小红鞭炮），松开恢复。点击位置始终在图标中央。勾选「始终保留系统指针」时，替换指针隐藏，小狗仍会跟随移动和拖动。

## Windows 极简原生版

位于 [win](win/) 目录，打包产物为单文件绿色版 `dist/DogCursor-Windows-x64.exe`（约 **189 KB**，压缩包 `dist/DogCursor-Windows-x64.zip` 约 **103 KB**），支持 Windows 10 / 11 (x64)，开箱即用、无需安装 WebView2 / Electron / .NET 运行库：

- **极低内存占用（约 4–6 MB）**：纯 C99 Win32 + 系统内置 `gdiplus.dll`，使用局部 `300×300` 透明分层窗口（`UpdateLayeredWindow`）而非全屏画布，内部 SDF/椭球缓冲静态复用、每帧零堆分配。
- **零延迟硬件光标**：通过 `CreateIconIndirect` + `SetSystemCursor` 直接替换系统指针（金元宝 / 竹竿小红鞭炮 / 骨头 / 狗粮碗），暂停、退出、注销或异常时自动调用 `SystemParametersInfoW(SPI_SETCURSORS)` 恢复原系统指针。
- **完整功能**：包含「Q版」与「Q版 · 新年贺岁」两套皮肤、四大犬种、三档大小、60 帧低占用模式、托盘中文右键菜单与注册表持久化（`HKCU\Software\DogCursor`）。
- **编译方式**：Windows 本机运行 [win/build-win.bat](win/build-win.bat)（支持 MSVC / MinGW-w64），macOS 交叉编译运行 [win/build-mac.sh](win/build-mac.sh)（支持 Zig / MinGW-w64）。

## 开发

安装 Xcode Command Line Tools 和 Python 3 后运行 `./build.sh`，生成当前架构的本地签名应用和 ZIP。再运行 `./tools/package.sh` 生成带版本号的 PKG、DMG、ZIP 和 SHA256SUMS.txt。运行 `node test.cjs` 检查跟随、拖动、边界间距和动作。打开 directions.html 和 poses.html 可分别查看 Q 版和原贴图。

## 毛绒贴图跑步动画

四个犬种的 `Resources/fur/*-stride.webp` 已预先生成，应用直接加载，无需额外安装依赖。更换原始 `*-run.webp` 后，按 [补帧脚本](tools/bake-fur.cjs) 中的说明调整眼睛、耳朵和爪子控制点，在可用 `@napi-rs/canvas@1.0.5` 的 Node 环境中执行 `node tools/bake-fur.cjs`。每行包含一个原始姿势和五个过渡姿势。

## 修改 Q 版小狗

先打开 [directions.html](directions.html) 对比四个犬种。修改源码后刷新页面即可查看静态造型。应用和预览页都直接加载 [animal](Resources/animal/) 下的脚本，无需合并或压缩。

| 想改什么 | 从哪里开始 |
| --- | --- |
| 注视、歪头、眨眼、指针间距 | [桌面交互](Resources/rig.js) 中的 `applyPointerExpression` 和 `applyPointerClearance` |
| 脸型、耳朵、眼睛和花纹 | [Q 版模型](Resources/animal/four-dogs.js) 中的 `BREEDS`、`drawEyes` 和 `paintDogMarkings` |
| 摇尾和歪头 | [犬类动作](Resources/animal/canine.js) 中的 `Clips.own.dog`。例如把 idle 里的 `wagTail(pose, phase, 9, 24 * radiansPerDegree)` 最后一项改为 `12 * radiansPerDegree`，待机摇尾幅度就会减半 |
| 默认关节、表情和角度插值 | [姿态](Resources/animal/pose.js) 的 `rest` 和 `lerp` |
| 步幅和四爪落地顺序 | [通用动作](Resources/animal/clips.js) 的 `walkSettings`、`walkOffsets`、`runSettings` 和 `runOffsets` |
| 转身、跟随和动作切换 | [控制器](Resources/animal/controller.js) 的 `pointerMove`、`switchAction`、`update`，以及项目层的 `DogRig` |
| 屈膝、投影和遮挡 | [Q 版骨架](Resources/animal/four-dogs.js) 的 `solveTwoBoneIK`、`project` 和 `depthAt` |

四个犬种共用 [canine.js](Resources/animal/canine.js) 的动作。Q 版从 four_dogs.html 移植，入口为 `drawFourDogs`，按犬种名称选择模型。`earShape` 调整耳形，`legs` 调整腿长与站高，`tail` 调整尾长和卷曲，`pattern` 控制花纹。

沿用上游的全局接口 `CatPose`、`CatRig`、`CatClips`、`CatController`。调整加载顺序时请同步检查 [应用入口](Resources/index.html) 和预览页。运行 `node test.cjs` 验证运动和指针间距。

## 来源与许可

本项目基于 [CatCursor](https://github.com/SpaceX-Vision/CatCursor) 修改，保留原作者版权声明和 [MIT 许可证](LICENSE)。Resources/animal/ 由上游 cat.js 拆分而来，rig.js 适配犬种造型并处理桌面交互。motion.js 处理手势和毛绒动作，dog.js 加载并绘制图集，desktop.js 管理帧循环。main.swift 管理透明面板、输入和菜单，Pointer.swift 绘制指针。
