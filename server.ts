import express from 'express';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';

const PORT = Number(process.env.PORT || 3000);
const ROOT_DIR = path.resolve(process.cwd());
const MODELS_DIR = path.resolve(ROOT_DIR, 'models');
const DESKTOP_DIR = path.resolve(ROOT_DIR, 'desktop');
const TMP_ROOT = path.resolve(os.tmpdir(), 'jawad_voice_studio_tmp');

const ALLOWED_FORMATS = new Set([
  'wav16',
  'wav24',
  'wav32f',
  'mp3_128',
  'mp3_192',
  'mp3_256',
  'mp3_320',
]);

function ensureDir(dirPath: string): void {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
  }
}

function safeChildPath(baseDir: string, fileName: string): string {
  const cleaned = path.basename(fileName);
  const resolved = path.resolve(baseDir, cleaned);
  if (!resolved.startsWith(baseDir + path.sep)) {
    throw new Error('Invalid file path');
  }
  return resolved;
}

function sanitizeDownloadName(input: string, fallback = 'jawad-recording'): string {
  const stripped = input
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '')
    .replace(/\s+/g, '-')
    .trim()
    .slice(0, 64);
  return stripped || fallback;
}

function runFfmpeg(args: string[], timeoutMs = 45000): Promise<{ stdout: string; stderr: string; code: number }> {
  return new Promise((resolve, reject) => {
    const proc = spawn('ffmpeg', args, { shell: false });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      proc.kill('SIGKILL');
      reject(new Error('انتهت مهلة معالجة FFmpeg.'));
    }, timeoutMs);

    proc.stdout.on('data', (chunk) => {
      stdout += chunk.toString();
    });
    proc.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });
    proc.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    proc.on('close', (code) => {
      clearTimeout(timer);
      resolve({ stdout, stderr, code: code ?? 1 });
    });
  });
}

async function detectFfmpeg(): Promise<{ available: boolean; version: string }> {
  try {
    const res = await runFfmpeg(['-version'], 5000);
    const firstLine = res.stdout.split('\n')[0]?.trim() || res.stderr.split('\n')[0]?.trim() || '';
    return {
      available: res.code === 0,
      version: firstLine.slice(0, 90),
    };
  } catch {
    return { available: false, version: 'غير مثبت' };
  }
}

function listFilesRecursive(baseDir: string, current = baseDir): string[] {
  if (!fs.existsSync(current)) return [];
  const entries = fs.readdirSync(current, { withFileTypes: true });
  const results: string[] = [];
  for (const entry of entries) {
    if (entry.name === '__pycache__' || entry.name.endsWith('.pyc')) continue;
    const full = path.join(current, entry.name);
    if (entry.isDirectory()) {
      results.push(...listFilesRecursive(baseDir, full));
    } else {
      results.push(path.relative(baseDir, full));
    }
  }
  return results;
}

function getFreeDiskGb(): number | null {
  try {
    if (typeof fs.statfsSync === 'function') {
      const stat = fs.statfsSync(ROOT_DIR);
      return Number(((stat.bavail * stat.bsize) / (1024 * 1024 * 1024)).toFixed(2));
    }
  } catch {
    return null;
  }
  return null;
}

function parseEbur128Output(stderr: string): {
  integratedLufs: number | null;
  loudnessRangeLu: number | null;
  truePeakDb: number | null;
} {
  const iMatch = stderr.match(/I:\s*(-?\d+(?:\.\d+)?)\s*LUFS/g);
  const lraMatch = stderr.match(/LRA:\s*(-?\d+(?:\.\d+)?)\s*LU/g);
  const tpMatch = stderr.match(/Peak:\s*(-?\d+(?:\.\d+)?)\s*dBFS/g);

  const lastNum = (matches: RegExpMatchArray | null): number | null => {
    if (!matches || matches.length === 0) return null;
    const raw = matches[matches.length - 1];
    const num = raw.match(/-?\d+(?:\.\d+)?/);
    return num ? Number(num[0]) : null;
  };

  return {
    integratedLufs: lastNum(iMatch),
    loudnessRangeLu: lastNum(lraMatch),
    truePeakDb: lastNum(tpMatch),
  };
}

async function startServer() {
  ensureDir(TMP_ROOT);
  const app = express();
  app.disable('x-powered-by');

  app.get('/api/health', async (_req, res) => {
    const ffmpeg = await detectFfmpeg();
    const installedModels = fs.existsSync(MODELS_DIR)
      ? fs.readdirSync(MODELS_DIR).filter((name) => !name.startsWith('.'))
      : [];
    const desktopFiles = listFilesRecursive(DESKTOP_DIR);
    res.json({
      ok: true,
      mode: 'local-offline',
      platform: `${os.type()} ${os.release()}`,
      arch: os.arch(),
      cpus: os.cpus().length,
      totalMemMb: Math.round(os.totalmem() / (1024 * 1024)),
      freeMemMb: Math.round(os.freemem() / (1024 * 1024)),
      freeDiskGb: getFreeDiskGb(),
      ffmpegAvailable: ffmpeg.available,
      ffmpegVersion: ffmpeg.version,
      modelsDir: 'models/',
      installedModels,
      desktopFilesCount: desktopFiles.length,
    });
  });

  app.get('/api/desktop-manifest', (_req, res) => {
    const files = listFilesRecursive(DESKTOP_DIR).sort();
    res.json({
      root: 'desktop/',
      files,
      note: 'حزمة تطبيق Windows 11 الأصلي (Python 3.11 + PySide6) جاهزة للتجميع على جهاز Windows 11.',
    });
  });

  app.get('/api/desktop-file', (req, res) => {
    const relPath = typeof req.query.path === 'string' ? req.query.path : '';
    if (!relPath || relPath.includes('..') || path.isAbsolute(relPath)) {
      res.status(400).json({ error: 'مسار الملف غير صالح.' });
      return;
    }
    const resolved = path.resolve(DESKTOP_DIR, relPath);
    if (!resolved.startsWith(DESKTOP_DIR + path.sep) || !fs.existsSync(resolved) || fs.statSync(resolved).isDirectory()) {
      res.status(404).json({ error: 'الملف غير موجود.' });
      return;
    }
    const content = fs.readFileSync(resolved, 'utf-8');
    res.json({ path: relPath, content });
  });

  // Real FFmpeg loudness measurement (BS.1770 ebur128 + True Peak)
  app.post(
    '/api/audio/analyze',
    express.raw({ type: ['audio/*', 'application/octet-stream'], limit: '50mb' }),
    async (req, res) => {
      const buf = req.body as Buffer;
      if (!Buffer.isBuffer(buf) || buf.length < 44) {
        res.status(400).json({ error: 'البيانات الصوتية غير صالحة أو فارغة.' });
        return;
      }
      const id = crypto.randomUUID();
      const inPath = safeChildPath(TMP_ROOT, `${id}-in.wav`);
      try {
        fs.writeFileSync(inPath, buf);
        const result = await runFfmpeg([
          '-hide_banner',
          '-nostats',
          '-i',
          inPath,
          '-af',
          'ebur128=peak=true',
          '-f',
          'null',
          '-',
        ]);
        if (result.code !== 0) {
          res.status(422).json({ error: 'تعذر تحليل الملف الصوتي عبر FFmpeg.' });
          return;
        }
        const parsed = parseEbur128Output(result.stderr);
        res.json({ ok: true, engine: 'ffmpeg-ebur128', ...parsed });
      } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : 'خطأ أثناء التحليل الصوتي.' });
      } finally {
        if (fs.existsSync(inPath)) fs.unlinkSync(inPath);
      }
    }
  );

  // Real FFmpeg export conversion (WAV PCM 16/24/32f or MP3 128/192/256/320 kbps)
  app.post(
    '/api/audio/export',
    express.raw({ type: ['audio/*', 'application/octet-stream'], limit: '50mb' }),
    async (req, res) => {
      const buf = req.body as Buffer;
      const format = typeof req.query.format === 'string' ? req.query.format : 'mp3_192';
      const title = typeof req.query.title === 'string' ? req.query.title : 'jawad-recording';
      const applyLoudnorm = req.query.loudnorm === '1';

      if (!ALLOWED_FORMATS.has(format)) {
        res.status(400).json({ error: 'صيغة التصدير المطلوبة غير مدعومة.' });
        return;
      }
      if (!Buffer.isBuffer(buf) || buf.length < 44) {
        res.status(400).json({ error: 'بيانات الصوت فارغة أو غير صالحة.' });
        return;
      }

      const id = crypto.randomUUID();
      const inPath = safeChildPath(TMP_ROOT, `${id}-src.wav`);
      const isMp3 = format.startsWith('mp3_');
      const ext = isMp3 ? 'mp3' : 'wav';
      const outPath = safeChildPath(TMP_ROOT, `${id}-out.${ext}`);

      const args: string[] = ['-y', '-hide_banner', '-loglevel', 'error', '-i', inPath];
      if (applyLoudnorm) {
        args.push('-af', 'loudnorm=I=-16:TP=-1.0:LRA=11');
      }

      if (format === 'wav16') {
        args.push('-c:a', 'pcm_s16le');
      } else if (format === 'wav24') {
        args.push('-c:a', 'pcm_s24le');
      } else if (format === 'wav32f') {
        args.push('-c:a', 'pcm_f32le');
      } else if (isMp3) {
        const bitrate = format.split('_')[1];
        args.push('-c:a', 'libmp3lame', '-b:a', `${bitrate}k`);
      }
      args.push(outPath);

      try {
        fs.writeFileSync(inPath, buf);
        const result = await runFfmpeg(args);
        if (result.code !== 0 || !fs.existsSync(outPath)) {
          res.status(500).json({ error: `فشل التحويل عبر FFmpeg: ${result.stderr.slice(0, 180)}` });
          return;
        }
        const outBuf = fs.readFileSync(outPath);
        const safeName = sanitizeDownloadName(title);
        res.setHeader('Content-Type', isMp3 ? 'audio/mpeg' : 'audio/wav');
        res.setHeader('Content-Disposition', `attachment; filename="${safeName}-${format}.${ext}"`);
        res.send(outBuf);
      } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : 'خطأ أثناء التصدير عبر FFmpeg.' });
      } finally {
        if (fs.existsSync(inPath)) fs.unlinkSync(inPath);
        if (fs.existsSync(outPath)) fs.unlinkSync(outPath);
      }
    }
  );

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });
    app.get('/@vite/client', async (_req, res, next) => {
      try {
        const result = await vite.transformRequest('/@vite/client');
        if (!result?.code) return next();
        // Keep real style/HMR exports (e.g. updateStyle) while disabling dead WS transport in Cloud Run/offline preview.
        const patched = result.code.replace(
          /async connect\(handlers\)\s*\{[\s\S]*?\n\t\t\}/,
          'async connect() {}'
        );
        res.setHeader('Content-Type', 'application/javascript');
        res.send(patched);
      } catch (err) {
        next(err);
      }
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(ROOT_DIR, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`JAWAD VOICE STUDIO server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
