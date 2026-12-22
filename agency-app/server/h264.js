/* Chromium on a server often records VP9, which Instagram does not take. When ffmpeg is there, the video becomes a normal H.264 MP4. */
import { execFile } from 'node:child_process';
import { existsSync, renameSync, statSync, unlinkSync } from 'node:fs';
import { promisify } from 'node:util';
const run = promisify(execFile);
export async function playable(path, got, bin = process.env.AGENCY_FFMPEG) {
  if (!bin || !got.type.startsWith('video/')) return got; const tmp = path + '.new.mp4', to = path.replace(/\.\w+$/, '.mp4');
  try {
    const { stderr } = await run(bin, ['-hide_banner', '-i', path, '-t', '0', '-f', 'null', '-'], { timeout: 60e3 }); if (/Video: h264/.test(stderr) && got.type === 'video/mp4') return got;
    await run(bin, ['-v', 'error', '-y', '-i', path, '-c:v', 'libx264', '-preset', 'fast', '-crf', '19', '-pix_fmt', 'yuv420p', '-r', '30', '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', tmp], { timeout: 15 * 6e4 });
    if (to !== path) unlinkSync(path); renameSync(tmp, to); return { name: to.split('/').pop(), type: 'video/mp4', size: statSync(to).size };
  } catch (e) { if (existsSync(tmp)) unlinkSync(tmp); console.error('ffmpeg:', String(e.message).slice(0, 200)); return got; }
}
