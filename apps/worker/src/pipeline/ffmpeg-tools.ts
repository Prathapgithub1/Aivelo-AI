import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const require = createRequire(import.meta.url);

function getCompositorPackageName(): string | null {
  if (process.platform === 'win32' && process.arch === 'x64') {
    return '@remotion/compositor-win32-x64-msvc';
  }
  if (process.platform === 'darwin' && process.arch === 'arm64') {
    return '@remotion/compositor-darwin-arm64';
  }
  if (process.platform === 'darwin' && process.arch === 'x64') {
    return '@remotion/compositor-darwin-x64';
  }
  if (process.platform === 'linux' && process.arch === 'x64') {
    return '@remotion/compositor-linux-x64-gnu';
  }
  if (process.platform === 'linux' && process.arch === 'arm64') {
    return '@remotion/compositor-linux-arm64-gnu';
  }
  return null;
}

/**
 * Extracts the scoped package directory name under `node_modules/@remotion/`
 * from a pnpm virtual store entry such as `@remotion+compositor-win32-x64-msvc@4.0.548`.
 */
export function resolveCompositorPkgDirName(pnpmEntry: string): string | null {
  const match = /^@remotion\+([^@_]+)/.exec(pnpmEntry);
  return match?.[1] ?? null;
}

export async function findMediaBinary(name: 'ffmpeg' | 'ffprobe'): Promise<string> {
  const exe = process.platform === 'win32' ? `${name}.exe` : name;
  const pkg = getCompositorPackageName();
  const targetShortName = pkg ? pkg.replace('@remotion/', '') : null;

  if (pkg) {
    try {
      const pkgJsonPath = require.resolve(`${pkg}/package.json`);
      const candidate = path.join(path.dirname(pkgJsonPath), exe);
      await fs.access(candidate);
      return candidate;
    } catch {
      // Fall through to pnpm virtual store scan below.
    }
  }

  // Locate binary inside root node_modules/.pnpm/@remotion+compositor-*
  try {
    let dir = process.cwd();
    for (let i = 0; i < 6; i += 1) {
      const pnpmDir = path.join(dir, 'node_modules', '.pnpm');
      try {
        const entries = await fs.readdir(pnpmDir);
        const compositorEntry =
          (targetShortName
            ? entries.find((e) => e.startsWith(`@remotion+${targetShortName}@`))
            : undefined) ?? entries.find((e) => e.startsWith('@remotion+compositor-'));
        if (compositorEntry) {
          const pkgDirName = resolveCompositorPkgDirName(compositorEntry);
          if (pkgDirName) {
            const candidate = path.join(
              pnpmDir,
              compositorEntry,
              'node_modules',
              '@remotion',
              pkgDirName,
              exe,
            );
            await fs.access(candidate);
            return candidate;
          }
        }
      } catch {
        // Keep walking up.
      }
      const parent = path.dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
  } catch {
    // Fall back to PATH.
  }

  return name;
}

/**
 * Concatenates per-scene MP3 audio buffers into a single clean MP3 file using
 * ffmpeg's concat demuxer (stripping duplicate ID3/Xing headers) when available,
 * falling back to raw buffer concatenation if ffmpeg cannot be executed.
 */
export async function concatMp3ChunksToFile(
  chunks: Buffer[],
  outputPath: string,
  tempDir: string,
  onWarn?: (message: string, err: unknown) => void,
): Promise<{ outputPath: string; byteLength: number; usedFfmpeg: boolean }> {
  await fs.mkdir(path.dirname(outputPath), { recursive: true });
  await fs.mkdir(tempDir, { recursive: true });

  if (chunks.length === 0) {
    throw new Error('Cannot concatenate empty narration audio chunks.');
  }

  if (chunks.length === 1) {
    await fs.writeFile(outputPath, chunks[0]!);
    return { outputPath, byteLength: chunks[0]!.byteLength, usedFfmpeg: false };
  }

  const chunkPaths: string[] = [];
  const listPath = path.join(tempDir, 'concat-list.txt');

  try {
    for (let i = 0; i < chunks.length; i += 1) {
      const p = path.join(tempDir, `scene-${String(i + 1).padStart(2, '0')}.mp3`);
      await fs.writeFile(p, chunks[i]!);
      chunkPaths.push(p);
    }

    const listContent = chunkPaths
      .map((p) => `file '${p.replaceAll('\\', '/').replaceAll("'", "'\\''")}'`)
      .join('\n');
    await fs.writeFile(listPath, listContent, 'utf8');

    const ffmpeg = await findMediaBinary('ffmpeg');
    await execFileAsync(ffmpeg, [
      '-y',
      '-f',
      'concat',
      '-safe',
      '0',
      '-i',
      listPath,
      '-c:a',
      'libmp3lame',
      '-q:a',
      '2',
      outputPath,
    ]);
    const stat = await fs.stat(outputPath);
    return { outputPath, byteLength: stat.size, usedFfmpeg: true };
  } catch (err) {
    onWarn?.('FFmpeg MP3 concat failed; falling back to raw buffer concat.', err);
    const merged = Buffer.concat(chunks);
    await fs.writeFile(outputPath, merged);
    return { outputPath, byteLength: merged.byteLength, usedFfmpeg: false };
  } finally {
    await Promise.all([
      fs.unlink(listPath).catch(() => undefined),
      ...chunkPaths.map((p) => fs.unlink(p).catch(() => undefined)),
    ]);
  }
}

export { execFileAsync };
