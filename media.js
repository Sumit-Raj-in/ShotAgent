import { execFile } from 'node:child_process';
import { readFile, writeFile, rm } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { promisify } from 'node:util';
import ffmpeg from '@ffmpeg-installer/ffmpeg';
import { renderAsync } from '@resvg/resvg-js';
import { evaluateShirt } from './evals.js';

const run = promisify(execFile);
const fps = 12;
const xml = value => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
const svg = (content, w = 960, h = 540) =>
  `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${content}</svg>`;
const image = (png, x = 0, y = 0, w = 960, h = 540) =>
  `<image x="${x}" y="${y}" width="${w}" height="${h}" xlink:href="data:image/png;base64,${png.toString('base64')}"/>`;
const png = async source => (await renderAsync(source, { font: { defaultFontFamily: 'Arial' } })).asPng();
const encode = (args, cwd) => run(ffmpeg.path, ['-hide_banner', '-loglevel', 'error', '-nostdin', ...args],
  { cwd, encoding: 'buffer', windowsHide: true, timeout: 60_000, maxBuffer: 5_000_000 });

// No likenesses: locations, equipment and a flat wardrobe swatch stand in for actors.
export function landscape(color, park) {
  const row = (count, draw) => Array.from({ length: count }, (_, i) => draw(i)).join('');
  const tree = (x, y, size) => `<g transform="translate(${x} ${y}) scale(${size})">
    <path d="M-7 0L-3 -95H4L7 0Z" fill="#283d36"/>
    <path d="M-60 -65Q-66 -110 -40 -121Q-18 -180 16 -152Q37 -156 41 -124Q80 -99 53 -58Q-13 -39 -60 -65" fill="#214f42"/>
    <path d="M-49 -112Q-32 -136 -25 -124Q-20 -158 12 -154Q45 -150 38 -127Q-9 -131 -49 -112" fill="${color}"/>
    <path d="M0 -30V-105M0 -58L-28 -87M0 -72L22 -96" fill="none" stroke="#183c34" stroke-width="5"/></g>`;
  return svg(`<defs>
    <linearGradient id="sky" x2="0" y2="1"><stop stop-color="#8bc9c4"/><stop offset=".8" stop-color="#ffdda4"/></linearGradient>
    <linearGradient id="field" x2=".2" y2="1"><stop stop-color="#dce78c"/><stop offset="1" stop-color="${color}"/></linearGradient>
  </defs>
  <rect width="960" height="540" fill="url(#sky)"/>
  <circle cx="650" cy="136" r="84" fill="#fff5c6"/>
  <path fill="#fffadd" opacity=".73" d="M165 91Q180 61 214 79Q246 25 298 82Q340 74 360 91ZM740 149Q769 131 783 138Q817 112 865 149Z"/>
  <path d="M380 95q10 -9 20 0q6 -13 18 -9M448 64q7 -9 17 0q6 -12 17 -9M428 122q7 -7 15 0q4 -10 11 -8" fill="none" stroke="#265452" stroke-width="3"/>
  <path fill="#8ab2a0" d="M0 290L200 140L400 252L580 177L700 228L960 130V360H0Z"/>
  <g fill="#688f84">${row(35, i => `<rect x="${i * 29}" y="${266 - i * 31 % 88}" width="${15 + i % 4 * 5}" height="128"/>`)}</g>
  <path d="M0 282Q230 208 480 277T960 263V360H0Z" fill="${color}"/>
  <path d="M0 300Q420 248 960 295V540H0Z" fill="url(#field)"/>
  <path d="M0 417L960 304V328L0 482M0 530L960 356V398L230 540" fill="#fbefac" opacity=".35"/>
  ${tree(255, 302, .75)}${tree(158, 319, 1.5)}${tree(30, 330, 2.4)}${tree(906, 316, 1.8)}
  ${park ? `<path d="M660 316L772 316L945 486L480 486Z" fill="#efc182"/>
    <path d="M624 365H822M554 442H899" fill="none" stroke="#fff3bd" stroke-width="6"/>
    <g stroke="#284e43" fill="none"><path stroke-width="6" d="M588 365V191H849V365M650 316V230H784V316M588 191L650 230M849 191L784 230"/>
    <g opacity=".55">${row(14, i => `<path d="M${650 + i * 10} 230v86"/>`)}${row(9, i => `<path d="M650 ${230 + i * 10}h134"/>`)}</g></g>
    <g transform="translate(70 368)"><ellipse cx="107" cy="52" rx="136" ry="13" fill="#285d43" opacity=".5"/>
    <path d="M17 -58V50M178 -58V50M38 12V56M202 12V56" stroke="#173832" stroke-width="10"/>
    <path fill="#995233" d="M0 -55H200V-35H0ZM0 -30H200V-10H0ZM0 0H200L221 15H14Z"/>
    <path fill="#f8a653" d="M0 -55H200V-50H0ZM0 -30H200V-25H0ZM0 0H200L213 8H11Z"/></g>` :
    '<path fill="#efd094" d="M160 540Q770 384 470 295Q874 396 484 540Z"/>'}
  <path fill="#173f35" d="M0 540V452L42 499L31 443L87 507L143 484L117 517L224 499L171 540ZM960 540V414L919 491L900 453L881 500L810 475L840 519L728 505L776 540Z"/>`);
}

function token(key, color, park) {
  const shapes = {
    lead: `<path d="M77 32L27 53L3 108L45 129L58 108V202H182V108L195 129L237 108L213 53L163 32Q120 94 77 32Z" fill="${color}" stroke="#fbf9e7" stroke-width="6"/>
      <path d="M35 60L75 45M31 72L77 55M205 60L165 45M209 72L163 55" stroke="#fff" stroke-width="5"/>
      <path d="M138 98h24v20l-12 9-12-9Z" fill="#fff4bc"/>`,
    guide: `<circle cx="120" cy="120" r="77" fill="${color}" stroke="#fff9e2" stroke-width="6"/>
      <path d="M43 124Q124 162 196 104M43 114Q124 152 196 94" fill="none" stroke="white" stroke-width="5" transform="rotate(-35 120 120)"/>`,
    prop: park ? `<g transform="rotate(24 120 120)"><rect x="107" y="11" width="26" height="112" rx="9" fill="#193732"/>
      <rect x="89" y="84" width="62" height="144" rx="10" fill="${color}" stroke="#fff4cb" stroke-width="5"/>
      <path d="M99 102h42v35l-21 14-21-14Z" fill="#276556"/></g>` :
      `<circle cx="120" cy="120" r="91" fill="${color}" stroke="#fff4cb" stroke-width="8"/><path d="M164 49L133 135L76 191L107 105Z" fill="#193732"/>`,
  };
  return svg(shapes[key], 240, 240);
}

const layout = [
  { lead: [274, 240, 132], guide: [659, 242, 90], prop: [469, 244, 126] },
  { lead: [375, 190, 204], guide: [620, 228, 135], prop: [566, 198, 184] },
  { lead: [240, 117, 307], guide: [690, 200, 156], prop: [495, 156, 244] },
];

function placeToken(buffer, position) {
  const [x, y, size] = position;
  return image(buffer, x, y, size, size);
}

// Sample a solid patch below the shirt emblem on the synthetic cards.
async function shirtSamples(file, number, count) {
  const [x, y, size] = layout[number - 1].lead;
  const crop = `crop=12:12:${Math.round(x + size / 2) - 6}:${Math.round(y + size * 0.62) - 6}`;
  const { stdout } = await encode(['-threads', '1', '-i', file, '-vf', crop, '-vsync', '0',
    '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-']);
  const pixels = 12 * 12;
  if (stdout.length !== count * pixels * 3) throw new Error(`Visual eval expected ${count} frame(s).`);
  return Array.from({ length: count }, (_, index) => {
    const sum = [0, 0, 0];
    const offset = index * pixels * 3;
    for (let i = 0; i < pixels * 3; i++) sum[i % 3] += stdout[offset + i];
    return sum.map(value => Math.round(value / pixels));
  });
}

export function mediaStore(root) {
  const path = (project, id, kind) => join(root, project, `${id}.${['clip', 'export'].includes(kind) ? 'mp4' : 'png'}`);
  const asset = (key, color, park) => png(key === 'place' ? landscape(color, park) : token(key, color, park));

  async function evaluateFrame(file, number, color) {
    const expected = [...Buffer.from(color.slice(1), 'hex')];
    return evaluateShirt(expected, await shirtSamples(file, number, 1), fps);
  }

  async function evaluateClip(file, project, frameId, plan) {
    const [expected] = await shirtSamples(path(project, frameId, 'frame'), plan.number, 1);
    return evaluateShirt(expected, await shirtSamples(file, plan.number, fps * plan.duration), fps);
  }

  async function frame(project, episode, plan, refs, carry) {
    const layers = await Promise.all(refs.map(async ref => {
      const key = ref.slot.split(':')[1];
      const buffer = await readFile(path(project, ref.id, 'asset'));
      return key === 'place' ? image(buffer) : placeToken(buffer, layout[plan.number - 1][key]);
    }));
    if (carry) {
      const { stdout } = await encode(['-i', path(project, carry.id, 'clip'), '-vf',
        `select=eq(n\\,${carry.body.duration * fps - 1})`, '-frames:v', '1', '-f', 'image2pipe', '-vcodec', 'png', '-']);
      if (!stdout.length) throw new Error('Missing previous final frame.');
      layers.push('<rect x="24" y="238" width="232" height="134" fill="white"/>', image(stdout, 28, 242, 224, 126));
    }
    return png(svg(`${layers.join('')}
      <rect x="24" y="24" width="252" height="38" rx="8" fill="#102f29"/>
      <rect y="402" width="960" height="138" fill="#102f29" opacity=".94"/>
      <g font-family="Arial" fill="#fff" font-weight="bold">
        <text x="40" y="50" font-size="20">SYNTHETIC • E${episode} / S${plan.number}</text>
        <text x="35" y="449" font-size="24" fill="#cef684">${xml(`${plan.camera}  /  ${plan.location}`.slice(0, 54))}</text>
        <text x="35" y="500" font-size="28">${xml(plan.action.length > 51 ? plan.action.slice(0, 49) + '…' : plan.action)}</text>
      </g>`));
  }

  async function clip(project, frameId, plan, defect, file) {
    const args = ['-loop', '1', '-framerate', String(fps), '-i', path(project, frameId, 'frame')];
    let filter = '[0:v]null[card];';
    const drift = `${file}.png`;
    try {
      if (defect) {
        const jersey = await asset('lead', '#ff42b8', true);
        await writeFile(drift, await png(svg(placeToken(jersey, layout[plan.number - 1].lead))));
        args.push('-loop', '1', '-framerate', String(fps), '-i', drift);
        filter = `[0:v][1:v]overlay=enable='gte(t,${plan.duration / 2})'[card];`;
      }
      filter += `color=c=0xcafb78:s=960x6:r=${fps}[bar];[card][bar]overlay=x='-W+W*(t+1/${fps})/${plan.duration}':y=H-h`;
      await encode([...args, '-filter_complex_threads', '1', '-filter_complex', filter, '-frames:v',
        String(plan.duration * fps), '-c:v', 'libx264', '-threads', '1', '-preset', 'ultrafast',
        '-pix_fmt', 'yuv420p', '-movflags', '+faststart', file]);
    } finally {
      if (defect) await rm(drift, { force: true });
    }
  }

  async function assemble(clips, file) {
    const list = `${file}.txt`;
    try {
      await writeFile(list, clips.map(id => `file '${id}.mp4'\n`).join(''));
      await encode(['-f', 'concat', '-i', basename(list), '-c', 'copy', '-movflags', '+faststart', basename(file)], dirname(file));
    } finally {
      await rm(list, { force: true });
    }
  }
  return { path, asset, frame, clip, assemble, evaluateFrame, evaluateClip };
}
