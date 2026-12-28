import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { EventEmitter } from 'node:events'
import type { MediaAsset, MediaStatusEvent, ThemeConfig } from '@shared/types'
import { resolveFfmpegExe } from './systemCheck'

const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.svg'])
const VIDEO_EXTS = new Set(['.mp4', '.webm', '.mov', '.m4v'])
const TRANSCODE_EXTS = new Set(['.wmv', '.avi', '.mkv', '.flv', '.mpg', '.mpeg'])

const MIME_MAP: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.bmp': 'image/bmp',
  '.svg': 'image/svg+xml',
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.ttf': 'font/ttf'
}

export function getMimeType(filePath: string): string {
  return MIME_MAP[path.extname(filePath).toLowerCase()] || 'application/octet-stream'
}

function hashFileSync(filePath: string): string {
  const hash = crypto.createHash('sha1')
  const fd = fs.openSync(filePath, 'r')
  const buf = Buffer.allocUnsafe(64 * 1024)
  try {
    let bytesRead: number
    while ((bytesRead = fs.readSync(fd, buf, 0, buf.length, null)) > 0) {
      hash.update(buf.subarray(0, bytesRead))
    }
  } finally {
    fs.closeSync(fd)
  }
  return hash.digest('hex').slice(0, 16)
}

/**
 * Manages user-uploaded background photos & videos cleanly:
 * - Copies files into ScriptureShow/media/ deduplicated by SHA-1 hash
 * - Transcodes Chromium-incompatible formats (.wmv, .avi, .mkv) to H.264 MP4 via ffmpeg
 * - Generates video poster JPG thumbnail for Theme previews
 * - Non-blocking sync URL resolver for hot slide rendering (no sync copy on main thread!)
 */
export class MediaManager extends EventEmitter {
  public readonly mediaDir: string
  private readonly pathCache = new Map<string, string>() // resolved sourcePath -> mediaId

  constructor(baseDir: string, private getBaseUrl: () => string) {
    super()
    this.mediaDir = path.join(baseDir, 'media')
    fs.mkdirSync(this.mediaDir, { recursive: true })
  }

  public getStoredPath(mediaId: string): string | null {
    const safe = path.basename(mediaId)
    if (safe !== mediaId || !/^[a-zA-Z0-9._-]+$/.test(safe)) return null
    const full = path.join(this.mediaDir, safe)
    return fs.existsSync(full) ? full : null
  }

  public buildUrl(mediaId: string): string {
    return `${this.getBaseUrl()}/media/${encodeURIComponent(mediaId)}`
  }

  private emitStatus(ev: MediaStatusEvent): void {
    this.emit('status', ev)
  }

  public async registerFile(sourcePath: string): Promise<MediaAsset> {
    if (!sourcePath || !fs.existsSync(sourcePath)) {
      throw new Error(`Media file not found: ${sourcePath}`)
    }
    const ext = path.extname(sourcePath).toLowerCase()
    const origName = path.basename(sourcePath)
    const isImg = IMAGE_EXTS.has(ext)
    const isVid = VIDEO_EXTS.has(ext)
    const needsTranscode = TRANSCODE_EXTS.has(ext)
    if (!isImg && !isVid && !needsTranscode) {
      throw new Error(`Unsupported media format "${ext}". Use PNG/JPG/WEBP/SVG/GIF or MP4/WebM/MOV/WMV/MKV/AVI.`)
    }

    const resolvedSrc = path.resolve(sourcePath)
    const resolvedMedia = path.resolve(this.mediaDir)
    if (resolvedSrc.startsWith(resolvedMedia + path.sep)) {
      const id = path.basename(resolvedSrc)
      const kind: 'image' | 'video' = IMAGE_EXTS.has(ext) ? 'image' : 'video'
      const thumbId = kind === 'video' ? await this.ensurePoster(resolvedSrc, id) : id
      return {
        id,
        name: origName,
        kind,
        url: this.buildUrl(id),
        thumbUrl: this.buildUrl(thumbId),
        storedPath: resolvedSrc,
        mime: getMimeType(resolvedSrc)
      }
    }

    const digest = hashFileSync(resolvedSrc)
    if (needsTranscode) {
      const outId = `${digest}.mp4`
      const outPath = path.join(this.mediaDir, outId)
      if (!fs.existsSync(outPath)) {
        this.emitStatus({ stage: 'transcoding', name: origName, progress: 0, message: `Converting ${ext} → H.264 MP4…` })
        await this.transcodeToMp4(resolvedSrc, outPath, origName)
      }
      const posterId = await this.ensurePoster(outPath, outId)
      this.pathCache.set(resolvedSrc, outId)
      this.emitStatus({ stage: 'done', name: origName, progress: 100, message: 'Video ready' })
      return {
        id: outId,
        name: origName,
        kind: 'video',
        url: this.buildUrl(outId),
        thumbUrl: this.buildUrl(posterId),
        storedPath: outPath,
        mime: 'video/mp4',
        transcoded: true
      }
    }

    this.emitStatus({ stage: 'copying', name: origName })
    const outId = `${digest}${ext}`
    const outPath = path.join(this.mediaDir, outId)
    if (!fs.existsSync(outPath)) {
      await fs.promises.copyFile(resolvedSrc, outPath)
    }
    this.pathCache.set(resolvedSrc, outId)
    const kind: 'image' | 'video' = isImg ? 'image' : 'video'
    const thumbId = kind === 'video' ? await this.ensurePoster(outPath, outId) : outId
    this.emitStatus({ stage: 'done', name: origName })
    return {
      id: outId,
      name: origName,
      kind,
      url: this.buildUrl(outId),
      thumbUrl: this.buildUrl(thumbId),
      storedPath: outPath,
      mime: getMimeType(outPath)
    }
  }

  /**
   * Async ingestion for legacy imported `.thm` media paths (avoids blocking slide render).
   */
  public async ensureThemeMediaAsync(theme: ThemeConfig): Promise<ThemeConfig> {
    const out: ThemeConfig = { ...theme }
    if (theme.bgPicPath && !theme.bgPicPath.startsWith('http') && fs.existsSync(theme.bgPicPath)) {
      try {
        const asset = await this.registerFile(theme.bgPicPath)
        out.bgPicPath = asset.storedPath
        out.bgPicUrl = asset.url
      } catch {
        // leave original path
      }
    }
    if (theme.bgVidPath && !theme.bgVidPath.startsWith('http') && fs.existsSync(theme.bgVidPath)) {
      try {
        const asset = await this.registerFile(theme.bgVidPath)
        out.bgVidPath = asset.storedPath
        out.bgVidUrl = asset.url
        out.bgVidPosterUrl = asset.thumbUrl
      } catch {
        // leave original path
      }
    }
    return out
  }

  /**
   * Pure non-blocking sync URL resolver (never copies or hashes files on the hot path!).
   */
  public resolveThemeUrls(theme: ThemeConfig): ThemeConfig {
    const out: ThemeConfig = { ...theme }
    if (theme.bgPicPath) {
      out.bgPicUrl = this.resolvePathSync(theme.bgPicPath) || ''
    } else {
      out.bgPicUrl = ''
    }
    if (theme.bgVidPath) {
      const url = this.resolvePathSync(theme.bgVidPath)
      out.bgVidUrl = url || ''
      if (url) {
        const id = decodeURIComponent(url.split('/').pop() || '')
        const posterName = `${path.basename(id, path.extname(id))}_poster.jpg`
        const posterPath = path.join(this.mediaDir, posterName)
        out.bgVidPosterUrl = fs.existsSync(posterPath) ? this.buildUrl(posterName) : ''
      } else {
        out.bgVidPosterUrl = ''
      }
    } else {
      out.bgVidUrl = ''
      out.bgVidPosterUrl = ''
    }
    return out
  }

  private resolvePathSync(p: string): string | null {
    if (!p) return null
    if (p.startsWith('http://') || p.startsWith('https://')) return p
    const base = path.basename(p)
    const inMedia = path.join(this.mediaDir, base)
    if (fs.existsSync(inMedia)) return this.buildUrl(base)
    const cached = this.pathCache.get(path.resolve(p))
    if (cached && fs.existsSync(path.join(this.mediaDir, cached))) return this.buildUrl(cached)
    return null
  }

  public cleanupUnused(themes: ThemeConfig[]): { removed: number; freedBytes: number } {
    const keep = new Set<string>()
    for (const t of themes) {
      if (t.bgPicPath) keep.add(path.basename(t.bgPicPath))
      if (t.bgVidPath) {
        const vid = path.basename(t.bgVidPath)
        keep.add(vid)
        keep.add(`${path.basename(vid, path.extname(vid))}_poster.jpg`)
      }
    }
    let removed = 0
    let freedBytes = 0
    if (!fs.existsSync(this.mediaDir)) return { removed, freedBytes }
    for (const name of fs.readdirSync(this.mediaDir)) {
      if (keep.has(name)) continue
      const full = path.join(this.mediaDir, name)
      try {
        const st = fs.statSync(full)
        if (st.isFile()) {
          fs.unlinkSync(full)
          removed++
          freedBytes += st.size
        }
      } catch {
        // ignore busy file
      }
    }
    return { removed, freedBytes }
  }

  private ensurePoster(videoPath: string, videoId: string): Promise<string> {
    const stem = path.basename(videoId, path.extname(videoId))
    const posterId = `${stem}_poster.jpg`
    const posterPath = path.join(this.mediaDir, posterId)
    if (fs.existsSync(posterPath)) return Promise.resolve(posterId)

    return new Promise((resolve) => {
      const ff = spawn(resolveFfmpegExe().path, [
        '-y', '-ss', '0.5', '-i', videoPath,
        '-vframes', '1', '-vf', 'scale=320:-2', '-q:v', '4', posterPath
      ], { windowsHide: true, stdio: 'ignore' })
      ff.on('error', () => resolve(videoId))
      ff.on('exit', (code) => resolve(code === 0 && fs.existsSync(posterPath) ? posterId : videoId))
    })
  }

  private transcodeToMp4(src: string, dest: string, origName: string): Promise<void> {
    const tmp = `${dest}.${process.pid}.tmp.mp4`
    return new Promise((resolve, reject) => {
      const ff = spawn(resolveFfmpegExe().path, [
        '-y', '-i', src,
        '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21',
        '-pix_fmt', 'yuv420p', '-movflags', '+faststart',
        '-an', tmp
      ], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] })
      let stderr = ''
      let durationSec = 0
      const timer = setTimeout(() => {
        try { ff.kill() } catch {}
        reject(new Error(`Video conversion timed out after 120s for ${origName}`))
      }, 120_000)
      ff.stderr?.on('data', (d) => {
        const chunk = d.toString()
        stderr = (stderr + chunk).slice(-800)
        if (!durationSec) {
          const dm = /Duration:\s*(\d+):(\d+):([\d.]+)/.exec(chunk)
          if (dm) durationSec = Number(dm[1]) * 3600 + Number(dm[2]) * 60 + Number(dm[3])
        }
        if (durationSec > 0) {
          const tm = /time=(\d+):(\d+):([\d.]+)/.exec(chunk)
          if (tm) {
            const cur = Number(tm[1]) * 3600 + Number(tm[2]) * 60 + Number(tm[3])
            const pct = Math.max(0, Math.min(99, Math.round((cur / durationSec) * 100)))
            this.emitStatus({ stage: 'transcoding', name: origName, progress: pct, message: `Converting → H.264 MP4 (${pct}%)…` })
          }
        }
      })
      ff.on('error', (err) => {
        clearTimeout(timer)
        this.emitStatus({ stage: 'error', name: origName, message: err.message })
        reject(new Error(`ffmpeg not found for transcode: ${err.message}`))
      })
      ff.on('exit', (code) => {
        clearTimeout(timer)
        if (code === 0 && fs.existsSync(tmp)) {
          fs.renameSync(tmp, dest)
          resolve()
        } else {
          try { fs.unlinkSync(tmp) } catch {}
          const msg = `Video conversion failed (exit ${code}): ${stderr.slice(-240)}`
          this.emitStatus({ stage: 'error', name: origName, message: msg })
          reject(new Error(msg))
        }
      })
    })
  }
}
