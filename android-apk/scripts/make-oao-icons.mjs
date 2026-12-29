// Generates the Outdoor Adventure Oz launcher icons + splash screens (variants/oao/res) from variants/oao/assets/*.svg
// with rsvg-convert + Pillow. Run locally when the icon changes; the PNGs are committed and copied in by apply-variant.mjs.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const res = path.join(root, 'variants/oao/res');
const A = f => path.join(root, 'variants/oao/assets', f);
const png = (src, out, w, h = w) => { fs.mkdirSync(path.dirname(out), { recursive: true }); execFileSync('rsvg-convert', ['-w', String(w), '-h', String(h), '-o', out, src]); };
const dens = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
for (const [d, s] of Object.entries(dens)) {
  const legacy = Math.round(48 * s), fg = Math.round(108 * s);
  png(A('icon.svg'), path.join(res, 'mipmap-' + d + '/ic_launcher.png'), legacy);
  png(A('icon.svg'), path.join(res, 'mipmap-' + d + '/ic_launcher_round.png'), legacy);
  png(A('icon-foreground.svg'), path.join(res, 'mipmap-' + d + '/ic_launcher_foreground.png'), fg);
}
const splash = {
  'drawable': [480, 320],
  'drawable-port-mdpi': [320, 480], 'drawable-port-hdpi': [480, 800], 'drawable-port-xhdpi': [720, 1280], 'drawable-port-xxhdpi': [960, 1600], 'drawable-port-xxxhdpi': [1280, 1920],
  'drawable-land-mdpi': [480, 320], 'drawable-land-hdpi': [800, 480], 'drawable-land-xhdpi': [1280, 720], 'drawable-land-xxhdpi': [1600, 960], 'drawable-land-xxxhdpi': [1920, 1280],
};
for (const [dir, [w, h]] of Object.entries(splash)) {
  const icon = Math.round(Math.min(w, h) * 0.34);
  const tmp = path.join(root, 'variants/oao/.icon-tmp.png');
  png(A('icon.svg'), tmp, icon);
  const out = path.join(res, dir, 'splash.png'); fs.mkdirSync(path.dirname(out), { recursive: true });
  execFileSync('python3', ['-c', 'from PIL import Image\nbg = Image.new("RGB", (' + w + ', ' + h + '), (0x0b, 0x4a, 0x43))\nic = Image.open("' + tmp + '").convert("RGBA")\nbg.paste(ic, ((' + w + ' - ic.width)//2, (' + h + ' - ic.height)//2), ic)\nbg.save("' + out + '")\n']);
  fs.rmSync(tmp, { force: true });
}
console.log('Outdoor Adventure Oz icons + splash generated in variants/oao/res');
