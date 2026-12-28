// 用 node tools/bake-fur.cjs 重新生成跑步图集。开发依赖 @napi-rs/canvas 1.0.5。
// 沿用应用裁剪逻辑。每格 112 个逻辑点，脚底原点在 (56, 100)，输出为双倍分辨率。
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");
const { createCanvas, loadImage, ImageData } = require("@napi-rs/canvas");
const root = path.join(__dirname, "../Resources");
const env = vm.createContext({ URL, document: { currentScript: { src: "file:///dog.js" } } });
vm.runInContext(fs.readFileSync(path.join(root, "dog.js"), "utf8"), env);

// 每行一个落脚相位。坐标以 100×104 预览格左上角为原点，脚底位于 (50,96)。
// 依次标注近眼、鼻尖、近耳、远耳、尾尖、臀、后爪、前爪和胸口。
const guides = [
  [
    [64, 36, 81, 38, 42, 14, 72, 11, 24, 56, 33, 71, 33, 89, 74, 83, 56, 63],
    [72, 45, 87, 46, 44, 25, 74, 20, 22, 64, 34, 71, 12, 85, 92, 81, 63, 68],
    [69, 40, 84, 43, 42, 17, 70, 10, 29, 56, 39, 68, 26, 84, 74, 89, 60, 66],
    [69, 50, 85, 52, 43, 27, 74, 22, 23, 62, 33, 72, 32, 89, 67, 87, 60, 71],
  ],
  [
    [64, 31, 80, 33, 45, 13, 72, 10, 24, 50, 32, 70, 36, 88, 75, 81, 58, 61],
    [73, 46, 88, 47, 47, 26, 74, 20, 21, 62, 34, 74, 13, 87, 92, 85, 60, 69],
    [68, 37, 85, 39, 44, 15, 72, 10, 25, 50, 38, 67, 25, 81, 75, 89, 59, 63],
    [68, 48, 85, 50, 44, 26, 73, 20, 24, 62, 35, 73, 33, 89, 68, 86, 60, 71],
  ],
  [
    [60, 31, 77, 32, 40, 21, 76, 16, 21, 53, 31, 72, 33, 88, 75, 84, 55, 61],
    [70, 45, 86, 46, 45, 35, 79, 31, 22, 65, 35, 75, 13, 87, 90, 84, 61, 70],
    [67, 36, 83, 39, 41, 25, 79, 20, 27, 52, 39, 70, 24, 81, 75, 89, 59, 65],
    [67, 52, 83, 54, 40, 37, 77, 33, 21, 65, 33, 75, 35, 89, 69, 86, 59, 73],
  ],
  [
    [60, 21, 78, 23, 40, 25, 79, 22, 23, 49, 34, 70, 36, 89, 75, 84, 56, 59],
    [70, 37, 86, 40, 47, 44, 86, 39, 18, 59, 35, 70, 14, 87, 91, 82, 62, 69],
    [67, 23, 83, 25, 46, 27, 85, 22, 28, 47, 38, 68, 26, 81, 75, 89, 60, 63],
    [67, 42, 84, 45, 46, 47, 87, 42, 25, 61, 34, 72, 33, 89, 68, 85, 60, 70],
  ],
];
const size = 224,
  steps = 6;
function keyFrame(breed, index) {
  const canvas = createCanvas(size, size),
    ctx = canvas.getContext("2d");
  ctx.translate(112, 200);
  ctx.scale(2, 2);
  env.drawSourcePose(ctx, breed, 8 + index);
  return ctx.getImageData(0, 0, size, size);
}

// 反向采样两张原图。局部位移由附近的关节按距离加权，透明边缘先乘 alpha 再混合。
function sample(frame, x, y, weight, rgba) {
  if (x < 0 || x >= size - 1 || y < 0 || y >= size - 1) return;
  const left = Math.floor(x),
    top = Math.floor(y);
  for (let j = 0; j < 2; j++)
    for (let i = 0; i < 2; i++) {
      const p = ((top + j) * size + left + i) * 4;
      const alpha =
        frame.data[p + 3] * weight * (i ? x - left : 1 - x + left) * (j ? y - top : 1 - y + top);
      for (let channel = 0; channel < 3; channel++)
        rgba[channel] += alpha * frame.data[p + channel];
      rgba[3] += alpha;
    }
}
function interpolate(first, last, start, end, t) {
  const output = new ImageData(size, size);
  const controls = [];
  for (let i = 0; i < start.length; i += 2) {
    const dx = 2 * (end[i] - start[i]),
      dy = 2 * (end[i + 1] - start[i + 1]);
    controls.push({ x: 2 * start[i] + 12 + t * dx, y: 2 * start[i + 1] + 8 + t * dy, dx, dy });
  }
  const rgba = new Float64Array(4);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      let dx = 0,
        dy = 0,
        sum = 0;
      for (const point of controls) {
        const weight = 1 / ((x - point.x) ** 2 + (y - point.y) ** 2 + 64) ** 2;
        dx += point.dx * weight;
        dy += point.dy * weight;
        sum += weight;
      }
      dx /= sum;
      dy /= sum;
      rgba.fill(0);
      const blend = t ** 3 / (t ** 3 + (1 - t) ** 3);
      sample(first, x - t * dx, y - t * dy, 1 - blend, rgba);
      sample(last, x + (1 - t) * dx, y + (1 - t) * dy, blend, rgba);
      const offset = (y * size + x) * 4;
      if (rgba[3] > 0) for (let c = 0; c < 3; c++) output.data[offset + c] = rgba[c] / rgba[3];
      // 只在两帧重合的区域保留完整毛发，减弱轮廓外的残影。
      const coverage = rgba[3] / 255;
      output.data[offset + 3] =
        rgba[3] +
        ((255 * coverage ** 3) / (coverage ** 3 + (1 - coverage) ** 3) - rgba[3]) * 4 * t * (1 - t);
    }
  return output;
}
async function bake() {
  for (const [breed, points] of guides.entries()) {
    const source = path.join(root, "fur", breed + "-run.webp");
    env.image = await loadImage(source);
    vm.runInContext("sheets=[null,null,image]", env);
    const keys = points.map((_, index) => keyFrame(breed, index));
    const atlas = createCanvas(size * steps, size * 4),
      ctx = atlas.getContext("2d");
    for (let i = 0; i < 4; i++)
      for (let j = 0; j < steps; j++) {
        const next = (i + 1) % 4;
        const frame = j
          ? interpolate(keys[i], keys[next], points[i], points[next], j / steps)
          : keys[i];
        ctx.putImageData(frame, j * size, i * size);
      }
    fs.writeFileSync(
      path.join(root, "fur", breed + "-stride.webp"),
      atlas.toBuffer("image/webp", 92),
    );
  }
}
bake().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
