import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { app } from 'electron'
import { WebSocketServer, type WebSocket } from 'ws'
import type { SlidePayload } from '@shared/types'
import { getMimeType } from './mediaManager'

/**
 * Built-in HTTP + WebSocket server providing:
 * 1. Full-parity transparent 1920x1080 OBS/vMix overlays at `/overlay/<1..4>`
 * 2. Live slide JSON at `/api/slide/<1..4>` and live NDI BG frame at `/api/ndi-bg.jpg`
 * 3. Tokenized local media streaming with safe HTTP 206 Byte-Range & HEAD support at `/media/<id>`
 * 4. Bundled offline Tamil font serving at `/fonts/<name>`
 */
export class ObsOverlayServer {
  private server: http.Server | null = null
  private wss: WebSocketServer | null = null
  private readonly clients = new Map<WebSocket, number>()
  private readonly latestSlides = new Map<number, SlidePayload>()
  private latestNdiBgJpeg: Buffer | null = null
  private resolveMediaPath: (id: string) => string | null = () => null
  public port: number
  public bindHost: string
  public shiftedPort = false

  constructor(port = 45880, allowLan = false) {
    this.port = port
    this.bindHost = allowLan ? '0.0.0.0' : '127.0.0.1'
  }

  public setMediaResolver(fn: (id: string) => string | null): void {
    this.resolveMediaPath = fn
  }

  public setNdiBgJpegBase64(b64: string): void {
    if (!b64) return
    try {
      this.latestNdiBgJpeg = Buffer.from(b64, 'base64')
      const msg = JSON.stringify({ type: 'ndiFrame', dataUrl: `data:image/jpeg;base64,${b64}` })
      for (const ws of this.clients.keys()) {
        if (ws.readyState === 1) {
          try { ws.send(msg) } catch {}
        }
      }
    } catch {
      // ignore invalid frame
    }
  }

  get baseUrl(): string {
    return `http://127.0.0.1:${this.port}`
  }

  private getFontsDir(): string {
    const candidates = [
      path.join(process.resourcesPath || '', 'fonts'),
      path.join(app.getAppPath(), 'resources', 'fonts'),
      path.join(process.cwd(), 'resources', 'fonts'),
      path.join(app.getAppPath(), 'src', 'renderer', 'assets', 'fonts')
    ]
    return candidates.find((p) => fs.existsSync(p)) || candidates[candidates.length - 1]
  }

  private serveFileWithRange(req: http.IncomingMessage, res: http.ServerResponse, filePath: string): void {
    let total = 0
    try {
      total = fs.statSync(filePath).size
    } catch {
      res.writeHead(404)
      res.end('Not found')
      return
    }
    const mime = getMimeType(filePath)
    const range = req.headers.range
    const isHead = req.method === 'HEAD'

    res.setHeader('Accept-Ranges', 'bytes')
    res.setHeader('Access-Control-Allow-Origin', '*')
    res.setHeader('Cache-Control', 'public, max-age=3600')

    let start = 0
    let end = total - 1
    let status = 200

    if (range) {
      const m = /^bytes=(\d*)-(\d*)$/.exec(range.trim())
      if (!m || total === 0) {
        res.writeHead(416, { 'Content-Range': `bytes */${total}` })
        res.end()
        return
      }
      if (!m[1] && m[2]) {
        // Suffix range: bytes=-500 -> last 500 bytes
        const suffixLen = Number(m[2])
        if (!Number.isFinite(suffixLen) || suffixLen <= 0) {
          res.writeHead(416, { 'Content-Range': `bytes */${total}` })
          res.end()
          return
        }
        start = Math.max(0, total - suffixLen)
        end = total - 1
      } else {
        start = m[1] ? Number(m[1]) : 0
        end = m[2] ? Math.min(total - 1, Number(m[2])) : total - 1
      }
      if (!Number.isFinite(start) || !Number.isFinite(end) || start >= total || start > end) {
        res.writeHead(416, { 'Content-Range': `bytes */${total}` })
        res.end()
        return
      }
      status = 206
      res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`)
    }

    res.writeHead(status, {
      'Content-Length': total === 0 ? 0 : end - start + 1,
      'Content-Type': mime
    })
    if (isHead || total === 0) {
      res.end()
      return
    }

    const stream = status === 206 ? fs.createReadStream(filePath, { start, end }) : fs.createReadStream(filePath)
    stream.on('error', () => {
      if (!res.headersSent) res.writeHead(500)
      res.destroy()
    })
    res.on('close', () => stream.destroy())
    stream.pipe(res)
  }

  start(): Promise<void> {
    return new Promise((resolve) => {
      this.server = http.createServer((req, res) => {
        const rawUrl = (req.url || '/').split('?')[0]

        const om = /^\/overlay\/([1-4])$/.exec(rawUrl)
        if (om) {
          const dispId = Number(om[1])
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' })
          if (req.method === 'HEAD') { res.end(); return }
          res.end(buildOverlayHtml(dispId))
          return
        }

        const jm = /^\/api\/slide\/([1-4])$/.exec(rawUrl)
        if (jm) {
          const slide = this.latestSlides.get(Number(jm[1])) || null
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*' })
          if (req.method === 'HEAD') { res.end(); return }
          res.end(JSON.stringify(slide))
          return
        }

        if (rawUrl === '/api/ndi-bg.jpg') {
          if (!this.latestNdiBgJpeg) {
            res.writeHead(404)
            res.end('No NDI frame')
            return
          }
          res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' })
          if (req.method === 'HEAD') { res.end(); return }
          res.end(this.latestNdiBgJpeg)
          return
        }

        const mm = /^\/media\/(.+)$/.exec(rawUrl)
        if (mm) {
          let id = ''
          try {
            id = decodeURIComponent(mm[1])
          } catch {
            res.writeHead(400)
            res.end('Malformed media URL')
            return
          }
          const fp = this.resolveMediaPath(id)
          if (!fp) {
            res.writeHead(404)
            res.end('Not found')
            return
          }
          this.serveFileWithRange(req, res, fp)
          return
        }

        const fm = /^\/fonts\/([a-zA-Z0-9._-]+\.ttf)$/.exec(rawUrl)
        if (fm) {
          const fp = path.join(this.getFontsDir(), fm[1])
          if (!fs.existsSync(fp)) {
            res.writeHead(404)
            res.end('Font not found')
            return
          }
          this.serveFileWithRange(req, res, fp)
          return
        }

        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
        if (req.method === 'HEAD') { res.end(); return }
        res.end(`<!doctype html><html><body style="font-family:sans-serif;background:#0f172a;color:#e2e8f0;padding:24px;">
          <h2>ScriptureShow OBS / vMix Browser Sources</h2>
          <ul>
            ${[1, 2, 3, 4].map((i) => `<li><a style="color:#38bdf8" href="/overlay/${i}">Display ${i}: ${this.baseUrl}/overlay/${i}</a></li>`).join('')}
          </ul>
        </body></html>`)
      })

      this.wss = new WebSocketServer({ server: this.server, path: '/ws' })
      this.wss.on('connection', (ws, req) => {
        const q = new URL(req.url || '/ws', this.baseUrl)
        const disp = Number(q.searchParams.get('display') || '1')
        this.clients.set(ws, disp)
        ws.on('error', () => this.clients.delete(ws))
        ws.on('close', () => this.clients.delete(ws))
        const current = this.latestSlides.get(disp)
        if (current) {
          try { ws.send(JSON.stringify(current)) } catch {}
        }
      })

      this.server.on('error', () => {
        this.shiftedPort = true
        this.server?.listen(0, this.bindHost, () => {
          const addr = this.server?.address()
          if (addr && typeof addr === 'object') this.port = addr.port
          resolve()
        })
      })

      this.server.listen(this.port, this.bindHost, () => resolve())
    })
  }

  broadcast(slide: SlidePayload): void {
    this.latestSlides.set(slide.displayId, slide)
    const msg = JSON.stringify(slide)
    for (const [ws, disp] of this.clients.entries()) {
      if (disp === slide.displayId && ws.readyState === 1) {
        try { ws.send(msg) } catch { this.clients.delete(ws) }
      }
    }
  }

  broadcastProgress(displayId: number, ratio: number, lineWidth: number, lineColor: string): void {
    const cached = this.latestSlides.get(displayId)
    if (cached) cached.progressRatio = ratio
    const msg = JSON.stringify({ type: 'progress', displayId, ratio, lineWidth, lineColor })
    for (const [ws, disp] of this.clients.entries()) {
      if (disp === displayId && ws.readyState === 1) {
        try { ws.send(msg) } catch { this.clients.delete(ws) }
      }
    }
  }

  stop(): void {
    try {
      this.wss?.close()
      this.server?.close()
    } catch {
      // ignore
    }
    this.clients.clear()
  }
}

function buildOverlayHtml(displayId: number): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>ScriptureShow Display ${displayId}</title>
<style>
  @font-face { font-family: "Noto Sans Tamil"; src: url("/fonts/NotoSansTamil.ttf") format("truetype"); font-weight: 100 900; font-display: swap; }
  @font-face { font-family: "Noto Serif Tamil"; src: url("/fonts/NotoSerifTamil.ttf") format("truetype"); font-weight: 100 900; font-display: swap; }
  @font-face { font-family: "Noto Sans Devanagari"; src: url("/fonts/NotoSansDevanagari.ttf") format("truetype"); font-weight: 100 900; font-display: swap; }
  @keyframes bs-grad-shift { 0% { background-position: 0% 50%; } 50% { background-position: 100% 50%; } 100% { background-position: 0% 50%; } }
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; width: 100vw; height: 100vh; overflow: hidden; background: transparent; font-family: "Noto Sans Tamil", "Noto Sans Devanagari", "Segoe UI", sans-serif; }
  #root { width: 100vw; height: 100vh; display: flex; align-items: center; justify-content: center; overflow: hidden; }
  #stage { position: relative; width: 1920px; height: 1080px; overflow: hidden; transform-origin: center center; transition: opacity 0.35s ease; flex-shrink: 0; }
  #stage.hidden { opacity: 0; }
  #bg, #tint, #vignette, #textLayer { position: absolute; inset: 0; }
  #bgImg, #bgVid, #bgNdi { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; display: none; }
  .box { position: absolute; display: flex; overflow: hidden; box-sizing: border-box; }
  .inner { max-width: 100%; white-space: pre-wrap; word-break: break-word; line-height: 1.3; }
  #verseZone { position: relative; width: 100%; height: 100%; overflow: hidden; }
  .vblock { position: absolute; left: 0; right: 0; display: flex; overflow: hidden; box-sizing: border-box; padding: 0.08em 0.06em 0.12em; }
  #progress { position: absolute; left: 0; bottom: 0; height: 0; width: 0; }
</style>
</head>
<body>
<div id="root">
  <div id="stage" class="hidden">
    <div id="bg"><img id="bgImg" alt="" /><video id="bgVid" autoplay loop muted playsinline></video><img id="bgNdi" alt="" /></div>
    <div id="tint" style="pointer-events:none;mix-blend-mode:overlay;"></div>
    <div id="vignette" style="pointer-events:none;"></div>
    <div id="textLayer">
      <div id="refBox" class="box"><div id="refInner" class="inner"></div></div>
      <div id="verseBox" class="box"><div id="verseZone"></div></div>
      <div id="cprtBox" class="box" style="display:none;"><div id="cprtInner" class="inner"></div></div>
    </div>
    <div id="progress"></div>
  </div>
</div>
<script>
const DISPLAY_ID = ${displayId};
const stage = document.getElementById('stage');
const textLayer = document.getElementById('textLayer');
const bgNdi = document.getElementById('bgNdi');
let lastSlide = null;
let stageW = 1920;
let stageH = 1080;

function computeCanvasScale(w, h) {
  if (!w || !h) return 1;
  const r = w / h;
  const raw = r >= 1 ? h / 1080 : w / 1080;
  return Math.max(0.5, Math.min(2.5, Number(raw.toFixed(4))));
}

function rescale() {
  stage.style.width = stageW + 'px';
  stage.style.height = stageH + 'px';
  const s = Math.min(window.innerWidth / stageW, window.innerHeight / stageH);
  stage.style.transform = 'scale(' + s + ')';
}
window.addEventListener('resize', () => { rescale(); if (lastSlide) refitAll(lastSlide); });
rescale();

function argbToCss(hex) {
  if (!hex) return 'rgba(0,0,0,0)';
  const c = String(hex).trim().replace(/^#/, '');
  if (c.length === 8) {
    const a = (parseInt(c.slice(0,2), 16) / 255).toFixed(3);
    return 'rgba(' + parseInt(c.slice(2,4),16) + ',' + parseInt(c.slice(4,6),16) + ',' + parseInt(c.slice(6,8),16) + ',' + a + ')';
  }
  return hex;
}
function computeBoxes(th) {
  if (!th.symmetricalLayout) return { refBox: th.refBox, verseBox: th.verseBox };
  const m = th.layMargin || 0;
  const innerH = Math.max(10, 100 - m * 2);
  const refH = Math.max(5, Math.min(40, (innerH * (th.layProp || 12)) / 100 + 2));
  const gap = 2;
  const verseH = Math.max(10, innerH - refH - gap);
  return th.symRefUp
    ? { refBox: { left: m, top: m, width: 100 - m * 2, height: refH }, verseBox: { left: m, top: m + refH + gap, width: 100 - m * 2, height: verseH } }
    : { verseBox: { left: m, top: m, width: 100 - m * 2, height: verseH }, refBox: { left: m, top: m + verseH + gap, width: 100 - m * 2, height: refH } };
}
function applyBox(el, box, plate, resScale) {
  const sc = resScale || 1;
  el.style.left = box.left + '%';
  el.style.top = box.top + '%';
  el.style.width = box.width + '%';
  el.style.height = box.height + '%';
  if (plate) {
    el.style.background = plate.background || 'transparent';
    el.style.border = plate.borderThick > 0 ? (plate.borderThick * sc).toFixed(2) + 'px solid ' + argbToCss(plate.borderColor) : 'none';
    el.style.borderRadius = Math.round((plate.borderRadius || 0) * sc) + 'px';
    el.style.padding = Math.round((plate.paddingY || 0) * sc) + 'px ' + Math.round((plate.paddingX || 0) * sc) + 'px';
  } else {
    el.style.background = 'transparent';
    el.style.border = 'none';
    el.style.borderRadius = '0';
    el.style.padding = '0 ' + Math.round(16 * sc) + 'px';
  }
}
function mapWeight(w) {
  const k = (w || 'bold').toLowerCase();
  return k === 'normal' ? 400 : k === 'medium' ? 500 : k === 'semibold' ? 600 : k === 'extrabold' ? 800 : k === 'black' ? 900 : 700;
}
function applyStyle(boxEl, innerEl, st, endHyphen, lh, resScale) {
  const sc = resScale || 1;
  innerEl.style.fontFamily = st.fontFamily || '"Noto Sans Tamil", "Noto Sans Devanagari", "Segoe UI", sans-serif';
  innerEl.style.fontWeight = mapWeight(st.fontWeight);
  innerEl.style.fontStyle = (st.fontStyle || 'Normal').toLowerCase();
  innerEl.style.fontStretch = (st.fontStretch || 'Normal').toLowerCase();
  innerEl.style.color = argbToCss(st.color);
  innerEl.style.textAlign = (st.alignH || 'Center').toLowerCase();
  innerEl.style.textDecoration = st.decoration === 'None' ? 'none' : st.decoration === 'LineThrough' ? 'line-through' : (st.decoration || 'none').toLowerCase();
  innerEl.style.hyphens = endHyphen ? 'none' : 'manual';
  innerEl.style.lineHeight = String(lh || 1.3);
  innerEl.style.width = '100%';
  boxEl.style.justifyContent = st.alignH === 'Left' ? 'flex-start' : st.alignH === 'Right' ? 'flex-end' : 'center';
  boxEl.style.alignItems = st.alignV === 'Top' ? 'flex-start' : st.alignV === 'Bottom' ? 'flex-end' : 'center';
  const rad = ((st.shadowAngle || 135) * Math.PI) / 180;
  const sx = Math.cos(rad) * (st.shadowDepth || 0) * sc;
  const sy = Math.sin(rad) * (st.shadowDepth || 0) * sc;
  const sh = [];
  if (st.shadowDepth > 0) sh.push(sx.toFixed(1)+'px '+sy.toFixed(1)+'px '+(st.shadowDepth*1.2*sc).toFixed(1)+'px '+argbToCss(st.shadowColor));
  if (st.glowRadius > 0) sh.push('0 0 '+(st.glowRadius*sc).toFixed(1)+'px '+argbToCss(st.glowColor));
  innerEl.style.textShadow = sh.join(',');
  innerEl.style.webkitTextStroke = st.outlineThick > 0 ? (st.outlineThick*sc).toFixed(2)+'px '+argbToCss(st.outlineColor) : '0px transparent';
  innerEl.style.paintOrder = 'stroke fill';
}
function computeSafeLayout(count, dualGapPct, isCompact) {
  if (count <= 0) return [];
  if (count === 1) return [{ topPct: 0, heightPct: 100 }];
  const gap = isCompact ? Math.max(0, Math.min(8, dualGapPct * 0.6)) : Math.max(0, Math.min(18, dualGapPct * (100 / 85)));
  if (count === 2) {
    const avail = Math.max(20, 100 - gap);
    const pH = avail * (44 / 80);
    return [{ topPct: 0, heightPct: pH }, { topPct: pH + gap, heightPct: 100 - pH - gap }];
  }
  const sub = count - 1;
  const subGap = isCompact ? 1.5 : 2.5;
  const pH = Math.max(30, Math.min(50, (100 - gap) * 0.48));
  const remTop = pH + gap;
  const eachH = Math.max(4, (100 - remTop - subGap * (sub - 1)) / sub);
  const out = [{ topPct: 0, heightPct: pH }];
  for (let i = 0; i < sub; i++) out.push({ topPct: remTop + i * (eachH + subGap), heightPct: eachH });
  return out;
}
function binaryFit(boxEl, innerEl, minSize, maxSize) {
  const cs = getComputedStyle(boxEl);
  const padY = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0);
  const padX = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
  const safeW = Math.max(1, boxEl.clientWidth - padX) + 1;
  const safeH = Math.max(1, boxEl.clientHeight - padY);
  if (safeW <= 2 || safeH <= 1) return minSize;
  const lo0 = Math.max(10, Math.floor(minSize));
  const hi0 = Math.max(lo0, Math.floor(maxSize));
  innerEl.style.fontSize = hi0 + 'px';
  if (innerEl.scrollHeight <= safeH && innerEl.scrollWidth <= safeW) return hi0;
  let lo = lo0, hi = hi0, best = lo0;
  while (lo <= hi) {
    const mid = Math.floor((lo + hi) / 2);
    innerEl.style.fontSize = mid + 'px';
    if (innerEl.scrollHeight <= safeH && innerEl.scrollWidth <= safeW) { best = mid; lo = mid + 1; }
    else hi = mid - 1;
  }
  innerEl.style.fontSize = best + 'px';
  return best;
}
function refitAll(s) {
  const sc = computeCanvasScale(stageW, stageH);
  const refBox = document.getElementById('refBox');
  const refInner = document.getElementById('refInner');
  if (refBox.style.display !== 'none') binaryFit(refBox, refInner, Math.round(16 * sc), Math.round((s.theme.refStyle.maxSize || 84) * sc));
  const zone = document.getElementById('verseZone');
  const blocks = zone.querySelectorAll('.vblock');
  const styleMax = Math.round((s.theme.verseStyle.maxSize || 150) * sc);
  const secPct = Math.max(50, Math.min(100, (s.aspect && s.aspect.secondaryScalePct) || 88));
  let primaryPx = styleMax;
  blocks.forEach((b, i) => {
    const inner = b.querySelector('.inner');
    if (!inner) return;
    if (i === 0) {
      primaryPx = binaryFit(b, inner, Math.round(18 * sc), styleMax);
    } else {
      const cap = Math.max(Math.round(14 * sc), Math.min(styleMax, Math.floor(primaryPx * secPct / 100)));
      binaryFit(b, inner, Math.round(14 * sc), cap);
    }
  });
  const cprtBox = document.getElementById('cprtBox');
  if (cprtBox.style.display !== 'none' && s.copyright) {
    binaryFit(cprtBox, document.getElementById('cprtInner'), Math.round(10 * sc), Math.round((s.copyright.style.maxSize || 28) * sc));
  }
}
function triggerTransition(eff, dur) {
  textLayer.style.transition = 'none';
  textLayer.style.clipPath = 'none';
  textLayer.style.filter = 'none';
  let tr = 'none', fl = 'none', cp = 'none';
  switch (eff) {
    case 'SlideLeft': tr = 'translateX(120px)'; break;
    case 'SlideRight': tr = 'translateX(-120px)'; break;
    case 'SlideUp': tr = 'translateY(80px)'; break;
    case 'SlideDown': tr = 'translateY(-80px)'; break;
    case 'Zoom': tr = 'scale(0.86)'; break;
    case 'Stretch': tr = 'scaleX(0.65) scaleY(1.1)'; break;
    case 'FlipX': tr = 'perspective(1200px) rotateX(60deg)'; break;
    case 'FlipY': tr = 'perspective(1200px) rotateY(60deg)'; break;
    case 'Ripple': tr = 'scale(1.08)'; break;
    case 'Blur': fl = 'blur(14px)'; break;
    case 'Wipe': cp = 'inset(0 100% 0 0)'; break;
    default: break;
  }
  if (tr === 'none' && fl === 'none' && cp === 'none') {
    textLayer.style.transform = 'none';
    return;
  }
  textLayer.style.transform = tr;
  textLayer.style.filter = fl;
  textLayer.style.clipPath = cp;
  requestAnimationFrame(() => {
    textLayer.style.transition = 'transform ' + dur + 's ease, filter ' + dur + 's ease, clip-path ' + dur + 's ease';
    textLayer.style.transform = 'none';
    textLayer.style.filter = 'none';
    textLayer.style.clipPath = 'inset(0 0% 0 0)';
  });
}
function escapeHtml(t) {
  return String(t).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
}
function formatTextHtml(raw, woc, showWoc, hl, hlCol) {
  let parts = [{ text: String(raw || ''), isWoC: false }];
  if (showWoc) {
    const out = [];
    const rx = /<(?:red|woc|J)>([\\s\\S]*?)<\\/(?:red|woc|J)>|‹([\\s\\S]*?)›/gi;
    let last = 0, m;
    while ((m = rx.exec(raw)) !== null) {
      if (m.index > last) out.push({ text: raw.slice(last, m.index), isWoC: false });
      out.push({ text: m[1] || m[2] || '', isWoC: true });
      last = m.index + m[0].length;
    }
    if (last < raw.length) out.push({ text: raw.slice(last), isWoC: false });
    parts = out;
  }
  const hlCss = argbToCss(hlCol || '#5500FF00');
  return parts.map(p => {
    let html = escapeHtml(p.text);
    if (hl && hl.trim()) {
      const esc = escapeHtml(hl.trim()).replace(/[.*+?^\${}()|[\\]\\\\]/g, '\\\\$&');
      html = html.replace(new RegExp('(' + esc + ')', 'gi'), '<span style="background:'+hlCss+';border-radius:4px;padding:0 4px;">$1</span>');
    }
    if (p.isWoC && woc) {
      const c = woc.color ? argbToCss(woc.color) : '#ff9999';
      html = '<span style="color:'+c+';font-weight:'+mapWeight(woc.fontWeight)+';font-style:'+(woc.fontStyle||'Italic').toLowerCase()+';">'+html+'</span>';
    }
    return html;
  }).join('');
}

let lastVidUrl = '';
let lastVidStart = 0;
let lastVidEnd = 0;
let lastVidPaused = false;
let lastTs = 0;
function getVidBounds(dur) {
  if (!dur || !isFinite(dur) || dur <= 0) return { start: 0, end: 0 };
  const gap = Math.min(0.5, dur * 0.5);
  const s = Math.max(0, Math.min(dur - gap, lastVidStart || 0));
  const rawE = lastVidEnd > 0 ? lastVidEnd : dur;
  const e = Math.max(Math.min(dur, s + gap), Math.min(dur, rawE));
  return { start: s, end: e };
}
function enforceVidLoop(v) {
  if (!v || v.paused || v.seeking || lastVidPaused || v.readyState < 1) return;
  const dur = v.duration;
  if (!dur || !isFinite(dur) || dur <= 0) return;
  const b = getVidBounds(dur);
  if (b.end > b.start && (v.currentTime >= b.end - 0.04 || v.currentTime < b.start - 0.25)) {
    try { v.currentTime = b.start; } catch {}
  }
}
function applyProgress(ratio, width, color) {
  const prog = document.getElementById('progress');
  if (ratio !== undefined && width > 0) {
    prog.style.height = width + 'px';
    prog.style.width = Math.max(0, Math.min(100, ratio * 100)) + '%';
    prog.style.background = argbToCss(color || '#8838BDF8');
  } else {
    prog.style.height = '0';
  }
}

function render(s) {
  lastSlide = s;
  const bg = document.getElementById('bg');
  const bgImg = document.getElementById('bgImg');
  const bgVid = document.getElementById('bgVid');
  const tint = document.getElementById('tint');
  const vig = document.getElementById('vignette');
  const refBox = document.getElementById('refBox');
  const refInner = document.getElementById('refInner');
  const verseBox = document.getElementById('verseBox');
  const cprtBox = document.getElementById('cprtBox');
  const cprtInner = document.getElementById('cprtInner');

  if (!s || !s.visible) { stage.classList.add('hidden'); return; }
  const nextW = s.canvasWidth || 1920;
  const nextH = s.canvasHeight || 1080;
  if (nextW !== stageW || nextH !== stageH) {
    stageW = nextW;
    stageH = nextH;
    rescale();
  }
  const sc = computeCanvasScale(stageW, stageH);
  const th = s.theme;
  const dur = Math.max(0.05, s.transitionDuration || 0.35);
  stage.style.transition = 'opacity ' + dur + 's ease';
  stage.classList.remove('hidden');
  stage.style.border = th.bgBorderThick > 0 ? (th.bgBorderThick * sc).toFixed(2) + 'px solid ' + argbToCss(th.bgBorderColor) : 'none';
  stage.style.borderRadius = th.bgBorderRadius > 0 ? Math.round(th.bgBorderRadius * sc) + 'px' : '0';

  const e = th.enhance || {};
  const fx = th.effects || {};
  const filters = [];
  if (e.brightness) filters.push('brightness(' + Math.max(0, 1 + e.brightness/100).toFixed(2) + ')');
  if (e.contrast) filters.push('contrast(' + Math.max(0, 1 + e.contrast/100).toFixed(2) + ')');
  if (e.saturation) filters.push('saturate(' + Math.max(0, 1 + e.saturation/100).toFixed(2) + ')');
  if (e.gamma) filters.push('brightness(' + Math.max(0.2, 1 + e.gamma/200).toFixed(2) + ')');
  if (fx.blur) filters.push('blur(' + (fx.blur * 0.25).toFixed(1) + 'px)');
  if (fx.sketch) filters.push('grayscale(' + Math.min(1, fx.sketch/100).toFixed(2) + ') contrast(' + (1 + fx.sketch/50).toFixed(2) + ')');
  bg.style.filter = filters.join(' ') || 'none';
  bg.style.opacity = String(Math.max(0, Math.min(1, 1 - (fx.transparency || 0)/100)));

  bgImg.style.display = 'none';
  bgVid.style.display = 'none';
  bgNdi.style.display = 'none';
  if (th.background === 'Color') {
    bg.style.background = argbToCss(th.bgColor);
    bg.style.animation = 'none';
  } else if (th.background === 'Animation') {
    bg.style.background = 'linear-gradient(125deg,'+argbToCss(th.bgAniColor1)+','+argbToCss(th.bgAniColor2)+','+argbToCss(th.bgAniColor3)+','+argbToCss(th.bgAniColor4)+')';
    bg.style.backgroundSize = '300% 300%';
    bg.style.animation = th.bgAniSpeed > 0 ? 'bs-grad-shift ' + Math.max(3, 28 - th.bgAniSpeed) + 's ease infinite' : 'none';
  } else if (th.background === 'Picture' && th.bgPicUrl) {
    bg.style.background = 'transparent'; bg.style.animation = 'none';
    if (bgImg.src !== th.bgPicUrl) bgImg.src = th.bgPicUrl;
    bgImg.style.display = 'block';
  } else if (th.background === 'Video' && th.bgVidUrl) {
    bg.style.background = 'transparent'; bg.style.animation = 'none';
    const spd = Math.max(0.25, Math.min(4, th.bgVidSpeed || 1));
    lastVidStart = Number(th.bgVidStart) || 0;
    lastVidEnd = Number(th.bgVidEnd) || 0;
    lastVidPaused = Boolean(th.bgVidPaused);
    bgVid.loop = false;
    if (lastVidUrl !== th.bgVidUrl) {
      lastVidUrl = th.bgVidUrl;
      bgVid.src = th.bgVidUrl;
      bgVid.onloadedmetadata = () => {
        bgVid.playbackRate = spd;
        const b = getVidBounds(bgVid.duration);
        try { bgVid.currentTime = b.start; } catch {}
        if (lastVidPaused) bgVid.pause();
        else bgVid.play().catch(()=>{});
      };
      bgVid.ontimeupdate = () => enforceVidLoop(bgVid);
      bgVid.onended = () => {
        if (lastVidPaused) return;
        const b = getVidBounds(bgVid.duration);
        try { bgVid.currentTime = b.start; } catch {}
        bgVid.play().catch(()=>{});
      };
      bgVid.load();
    } else {
      if (bgVid.readyState >= 1) {
        const b = getVidBounds(bgVid.duration);
        if (b.end > b.start && (bgVid.currentTime < b.start - 0.25 || bgVid.currentTime >= b.end - 0.04)) {
          try { bgVid.currentTime = b.start; } catch {}
        }
      }
      if (lastVidPaused) bgVid.pause();
      else bgVid.play().catch(()=>{});
    }
    bgVid.playbackRate = spd;
    bgVid.style.display = 'block';
  } else if (th.background === 'NDI') {
    bg.style.background = 'transparent'; bg.style.animation = 'none';
    bgNdi.style.display = 'block';
  } else {
    bg.style.background = 'transparent'; bg.style.animation = 'none';
  }

  if (e.red || e.green || e.blue) {
    tint.style.background = 'rgba('+Math.max(0,(e.red||0)*2.55)+','+Math.max(0,(e.green||0)*2.55)+','+Math.max(0,(e.blue||0)*2.55)+','+Math.min(0.45,Math.max(Math.abs(e.red||0),Math.abs(e.green||0),Math.abs(e.blue||0))/220)+')';
  } else tint.style.background = 'transparent';

  vig.style.background = fx.vignette > 0
    ? 'radial-gradient(ellipse at center, transparent ' + Math.max(15, 70 - fx.vignette*0.5) + '%, rgba(0,0,0,' + (fx.vignette/100).toFixed(2) + ') 100%)'
    : 'transparent';

  const boxes = computeBoxes(th);
  const endHyphen = Boolean(s.aspect && s.aspect.endHyphen);
  const lh = (s.aspect && s.aspect.lineHeight) || 1.3;
  const showTag = !(s.aspect && s.aspect.showVersionTag === false) && !(s.aspect && s.aspect.mergeRefVer);
  const gapPct = s.aspect && typeof s.aspect.dualGapPct === 'number' ? s.aspect.dualGapPct : 7;
  applyBox(refBox, boxes.refBox, th.refBoxStyle, sc);
  applyBox(verseBox, boxes.verseBox, th.verseBoxStyle, sc);
  applyStyle(refBox, refInner, th.refStyle, endHyphen, 1.2, sc);

  const showText = !s.blankOnly;
  refBox.style.display = showText && s.referenceText ? 'flex' : 'none';
  verseBox.style.display = showText ? 'flex' : 'none';
  refInner.textContent = showText ? s.referenceText : '';

  const zone = document.getElementById('verseZone');
  zone.innerHTML = '';
  if (showText) {
    const lines = s.scriptureLines || [];
    const slots = computeSafeLayout(lines.length, gapPct, Boolean(th.isLowerThird));
    lines.forEach((l, i) => {
      const slot = slots[i];
      const block = document.createElement('div');
      block.className = 'vblock';
      block.style.top = slot.topPct + '%';
      block.style.height = slot.heightPct + '%';
      const inner = document.createElement('div');
      inner.className = 'inner';
      const prefix = showTag && l.label ? '[' + l.label + '] ' : '';
      inner.innerHTML = formatTextHtml(prefix + (l.text || ''), th.wocStyle, s.aspect && s.aspect.wordsOfChrist, s.highlightText, s.aspect && s.aspect.highlightColor);
      applyStyle(block, inner, th.verseStyle, endHyphen, lh, sc);
      block.appendChild(inner);
      zone.appendChild(block);
    });
  }

  if (showText && s.showCopyright && s.copyright && s.copyright.duration > 0) {
    cprtBox.style.display = 'flex';
    applyBox(cprtBox, s.copyright.box, null, sc);
    applyStyle(cprtBox, cprtInner, s.copyright.style, endHyphen, 1.2, sc);
    cprtInner.textContent = s.copyrightText || (s.scriptureLines[0] && s.scriptureLines[0].version) || '';
  } else {
    cprtBox.style.display = 'none';
  }

  refitAll(s);
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(() => { if (lastSlide === s) refitAll(s); });
  }
  if (s.timestamp !== lastTs && s.transitionEffect && s.transitionEffect !== 'None') {
    lastTs = s.timestamp;
    triggerTransition(s.transitionEffect, dur);
  }
  applyProgress(s.progressRatio, s.progressLineWidth, s.progressLineColor);
}

function connect() {
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const ws = new WebSocket(proto + '//' + location.host + '/ws?display=' + DISPLAY_ID);
  ws.onmessage = (e) => {
    try {
      const msg = JSON.parse(e.data);
      if (msg.type === 'progress') {
        if (msg.displayId === DISPLAY_ID) applyProgress(msg.ratio, msg.lineWidth, msg.lineColor);
      } else if (msg.type === 'ndiFrame') {
        if (msg.dataUrl && bgNdi.style.display !== 'none') bgNdi.src = msg.dataUrl;
      } else {
        render(msg);
      }
    } catch {}
  };
  ws.onclose = () => setTimeout(connect, 1200);
}
connect();
</script>
</body>
</html>`
}
