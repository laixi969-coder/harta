import sharp from 'sharp';
import { execFile, spawnSync } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';

const execute = promisify(execFile);
const fontfile = fileURLToPath(new URL('../fonts/wqy-microhei.ttc', import.meta.url));
const decode = (bytes) => sharp(bytes, { limitInputPixels: 25000000, failOn: 'error' });
export async function photo(bytes, studio = false) {
  if (!bytes.length || bytes.length > 8 * 1024 * 1024) throw new Error('原图须小于 8 MB');
  const meta = await decode(bytes).metadata();
  if (!['jpeg', 'png', 'webp'].includes(meta.format) || meta.pages > 1) throw new Error('仅支持单张 JPG、PNG 或 WebP');
  if (studio && (meta.width !== 900 || meta.height !== 1200)) throw new Error('送回图片须为 900 × 1200');
  const { data, info } = await decode(bytes).rotate().png().toBuffer({ resolveWithObject: true });
  if (data.length > 32 * 1024 * 1024) throw new Error('图片过大，请缩小尺寸');
  return { data, width: info.width, height: info.height };
}
export async function analysePhoto(bytes) {
  const { width, height } = await decode(bytes).metadata();
  const raw = await decode(bytes).resize(32, 32, { fit: 'fill' }).greyscale().raw().toBuffer();
  const light = [0, 0, 0, 0];
  for (let i = 0; i < 1024; i++) {
    light[i % 32 < 16 ? 0 : 1] += raw[i];
    light[i < 512 ? 2 : 3] += raw[i];
  }
  const peak = Math.max(...light),
    side =
      peak - Math.min(...light) < 5000
        ? '亮度均匀'
        : ['左侧较亮', '右侧较亮', '上方较亮', '下方较亮'][light.indexOf(peak)];
  return {
    composition: (width === height ? '方形' : width < height ? '竖幅' : '横幅') + '，主体居中留白',
    light: side,
    camera: '沿用实拍机位',
    pose: '不增减人物或改变动作',
    relation: '主体完整，标题区留白',
  };
}
const escape = (s) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
async function titleLayer(text, size) {
  return sharp({
    text: {
      text: '<span foreground="white" weight="bold">' + escape(text) + '</span>',
      font: 'WenQuanYi Micro Hei ' + size,
      fontfile,
      rgba: true,
      spacing: 18,
    },
  })
    .resize(780, 396, { fit: 'inside', withoutEnlargement: true })
    .png()
    .toBuffer({ resolveWithObject: true });
}
const scenes = [
  ['#e5dfd4', '#bcb2a1'],
  ['#bcd3d0', '#567570'],
  ['#f0cfad', '#af6244'],
  ['#c6cde1', '#707e9a'],
];
export async function thumbnail(bytes) {
  const raw = await decode(bytes).resize(10, 12, { fit: 'fill' }).removeAlpha().toColourspace('srgb').raw().toBuffer();
  return raw.toString('base64');
}
export function similar(left, right) {
  if (!left || !right) return false;
  const a = Buffer.from(left, 'base64'),
    b = Buffer.from(right, 'base64');
  return a.length === b.length && a.reduce((n, x, i) => n + Math.abs(x - b[i]), 0) / a.length < 4;
}
export async function composeCover(v, read, background) {
  const c = v.config,
    i = v.variant;
  const scene = c.background === '保持' ? 0 : i;
  const [a, b] = scenes[scene];
  const offset = c.background === '低' ? 0 : scene * 28;
  const svg = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="1200"><defs><linearGradient id="g" x2="1" y2="0.8"><stop stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="900" height="1200" fill="url(#g)"/><path fill="#fff" opacity=".20" d="M0 0H${530 - offset}L${310 - offset} 740H0Z"/><path fill="${b}" d="M0 615L900 ${600 - offset}V1200H0Z"/></svg>`,
  );
  const layers = [];
  if (background) layers.push({ input: background, left: 0, top: 0 });
  else if (c.scenes[scene])
    layers.push({ input: await decode(read(c.scenes[scene])).resize(900, 1200).png().toBuffer(), left: 0, top: 0 });
  if (c.subject) {
    const scale = 1 - (c.display === '保持' ? 0 : i * { 低: 0.055, 中: 0.105, 高: 0.16 }[c.display]);
    let original = decode(read(c.subject)).rotate(c.rotate);
    if (c.crop) {
      const rotated = await original.png().toBuffer({ resolveWithObject: true }),
        { width, height } = rotated.info;
      const w = Math.floor(width * (1 - c.crop / 100)),
        h = Math.floor(height * (1 - c.crop / 100));
      original = decode(rotated.data).extract({
        width: w,
        height: h,
        left: Math.round(((width - w) * c.x) / 100),
        top: Math.round(((height - h) * c.y) / 100),
      });
    }
    const { data, info } = await original
      .resize(Math.round(840 * scale), Math.round(690 * scale), { fit: 'inside' })
      .png()
      .toBuffer({ resolveWithObject: true });
    layers.push({ input: data, left: Math.round((900 - info.width) / 2), top: Math.round((740 - info.height) / 2) });
  }
  layers.push({
    input: { create: { width: 900, height: 460, channels: 4, background: 'rgba(0,0,0,.74)' } },
    top: 740,
    left: 0,
  });
  const title = await titleLayer(
    Array.from(v.line)
      .join('')
      .match(/.{1,7}/gu)
      .join('\n'),
    70,
  );
  layers.push({ input: title.data, left: 60, top: Math.round(960 - title.info.height / 2) });
  const tag = await titleLayer(
    background ? 'AI 背景 · 合成示意' : c.kind === '实景' ? '授权图片 · 合成排版' : '合成示意',
    23,
  );
  layers.push({ input: tag.data, left: 60, top: 1150 });
  return sharp(svg).composite(layers).png().toBuffer();
}
let available;
export function motionAvailable() {
  return (available ??=
    spawnSync('ffmpeg', ['-hide_banner', '-encoders'], { encoding: 'utf8', timeout: 3000 }).stdout?.includes(
      'libx264',
    ) === true && spawnSync('ffprobe', ['-version'], { timeout: 3000 }).status === 0);
}
export async function makeMotion(input, dir, config, signal) {
  const size = config.size;
  if (![480, 720, 1080].includes(size) || !motionAvailable()) throw new Error('本机未启用该清晰度');
  const { width, height } = await sharp(input).metadata();
  if (Math.min(width, height) < size) throw new Error('原图短边不足，不支持放大交付');
  const w = width <= height ? size : Math.round(((width / height) * size) / 2) * 2,
    h = height <= width ? size : Math.round(((height / width) * size) / 2) * 2;
  if (Math.max(w, h) > 2400) throw new Error('请使用常规比例的图片');
  const output = path.join(dir, randomUUID() + '.mp4');
  try {
    const hand = config.preset === '手持手机' || (config.preset === '自定义' && /轻晃|手持/.test(config.prompt));
    const pan = hand ? 'sin(on*PI/36)*iw*0.004' : '0';
    const filter = `scale=${w * 3}:${h * 3},zoompan=z='1.02+0.018*(1-cos(on*PI/36))':x='iw/2-iw/zoom/2+${pan}':y='ih/2-ih/zoom/2':d=72:s=${w}x${h}:fps=24,format=yuv420p`;
    await execute(
      'ffmpeg',
      [
        '-v',
        'error',
        '-i',
        input,
        '-vf',
        filter,
        '-an',
        '-frames:v',
        '72',
        '-threads',
        '2',
        '-c:v',
        'libx264',
        '-preset',
        'veryfast',
        '-movflags',
        '+faststart',
        output,
      ],
      { timeout: 90000, signal },
    );
    const { stdout } = await execute('ffprobe', ['-v', 'error', '-show_streams', '-of', 'json', output], {
      timeout: 5000,
    });
    const { streams } = JSON.parse(stdout),
      s = streams[0];
    if (
      streams.length !== 1 ||
      s.codec_name !== 'h264' ||
      s.width !== w ||
      s.height !== h ||
      s.avg_frame_rate !== '24/1' ||
      Number(s.nb_frames) !== 72 ||
      Number(s.duration) !== 3
    )
      throw new Error('微动文件校验失败');
    return { bytes: fs.readFileSync(output), metadata: { width: w, height: h, fps: 24, seconds: 3 } };
  } finally {
    fs.rmSync(output, { force: true });
  }
}
