import { useEffect, useRef, useState } from 'react'

const THEMES = {
  Fire: [[8, 30, 34], [20, 90, 85], [255, 150, 60], [220, 30, 25], [255, 240, 200]],
  Neon: [[10, 5, 40], [80, 20, 160], [255, 40, 200], [40, 220, 255], [240, 255, 255]],
  Aurora: [[3, 20, 25], [10, 90, 70], [60, 220, 140], [120, 160, 255], [240, 255, 245]],
  Mono: [[10, 10, 10], [70, 70, 70], [150, 150, 150], [220, 220, 220], [255, 255, 255]],
}
const MODES = ['Radial', 'Bars', 'Scope', 'Particles']
const heat = (stops, t) => {
  const x = Math.min(0.999, Math.max(0, t)) * (stops.length - 1), i = Math.floor(x), f = x - i
  return stops[i].map((c, k) => Math.round(c + (stops[i + 1][k] - c) * f))
}
const rgb = (c, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`
const avg = (a, from, to) => { let s = 0; for (let i = from; i < to; i++) s += a[i]; return s / (to - from) / 255 }
const fmt = (s) => (isFinite(s) ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}` : '0:00')

export default function App() {
  const canvasRef = useRef(null)
  const audioRef = useRef(null)
  const cfg = useRef({ mode: 0, theme: 'Fire', sens: 1, trails: 0.6 })
  const [mode, setMode] = useState('idle')
  const [vis, setVis] = useState(0)
  const [theme, setTheme] = useState('Fire')
  const [sens, setSens] = useState(1)
  const [trails, setTrails] = useState(0.6)
  const [err, setErr] = useState('')
  const [name, setName] = useState('')
  const [playing, setPlaying] = useState(false)
  const [pos, setPos] = useState({ t: 0, d: 0 })
  const [vol, setVol] = useState(1)
  const [drag, setDrag] = useState(false)
  cfg.current = { mode: vis, theme, sens, trails }

  async function ensureCtx() {
    if (!audioRef.current) {
      const ctx = new AudioContext()
      const analyser = ctx.createAnalyser()
      analyser.fftSize = 2048; analyser.smoothingTimeConstant = 0.8
      const gain = ctx.createGain()
      audioRef.current = { ctx, analyser, gain }
    }
    await audioRef.current.ctx.resume()
    return audioRef.current
  }
  function disconnect(a) {
    a.source?.disconnect(); a.analyser.disconnect(); a.gain.disconnect(); a.stream?.getTracks().forEach((t) => t.stop())
    if (a.el) { a.el.pause(); URL.revokeObjectURL(a.el.src) }
    a.source = a.stream = a.el = null
  }
  async function startMic() {
    try {
      setErr(''); const a = await ensureCtx(); disconnect(a)
      a.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false } })
      a.source = a.ctx.createMediaStreamSource(a.stream); a.source.connect(a.analyser)
      setMode('mic'); setName('microfone'); setPlaying(false)
    } catch (e) { setErr('Microfone indisponível: ' + e.message) }
  }
  async function loadFile(file) {
    if (!file || !file.type.startsWith('audio/')) { setErr('Ficheiro de áudio inválido'); return }
    setErr('')
    const a = await ensureCtx(); disconnect(a)
    a.el = new Audio(URL.createObjectURL(file)); a.el.loop = true
    a.el.ontimeupdate = () => setPos({ t: a.el.currentTime, d: a.el.duration })
    a.el.onplay = () => setPlaying(true); a.el.onpause = () => setPlaying(false)
    a.source = a.ctx.createMediaElementSource(a.el)
    a.source.connect(a.analyser); a.analyser.connect(a.gain); a.gain.connect(a.ctx.destination)
    a.gain.gain.value = vol
    a.el.play(); setMode('file'); setName(file.name)
  }
  const togglePlay = () => { const e = audioRef.current?.el; if (e) e.paused ? e.play() : e.pause() }
  const seek = (v) => { const e = audioRef.current?.el; if (e) e.currentTime = v }
  const setVolume = (v) => { setVol(v); if (audioRef.current) audioRef.current.gain.gain.value = v }
  const fullscreen = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen())

  useEffect(() => {
    const cv = canvasRef.current, c = cv.getContext('2d')
    let raf, t = 0, bass = 0, mid = 0, treb = 0, avgBass = 0, beat = 0, lastBeat = 0
    const freq = new Uint8Array(1024), wave = new Uint8Array(2048)
    const parts = []
    const frame = (now) => {
      const dpr = Math.min(devicePixelRatio || 1, 2)
      const W = Math.round(cv.clientWidth * dpr), H = Math.round(cv.clientHeight * dpr)
      if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H }
      const { mode: md, theme: th, sens: sn, trails: tr0 } = cfg.current
      const stops = THEMES[th]
      const a = audioRef.current
      if (a?.source) { a.analyser.getByteFrequencyData(freq); a.analyser.getByteTimeDomainData(wave) } else { freq.fill(0); wave.fill(128) }
      const f = (i) => Math.min(1, (freq[i] / 255) * sn)
      const b = Math.min(1, avg(freq, 1, 10) * sn), m = Math.min(1, avg(freq, 10, 80) * sn), tr = Math.min(1, avg(freq, 80, 300) * sn)
      bass += (b - bass) * 0.35; mid += (m - mid) * 0.3; treb += (tr - treb) * 0.3
      // beat: bass jumps above its running average
      avgBass += (b - avgBass) * 0.04
      if (b > avgBass * 1.35 + 0.08 && now - lastBeat > 220) { beat = 1; lastBeat = now }
      beat *= 0.92
      t += 0.004 + bass * 0.03

      c.globalCompositeOperation = 'source-over'
      c.fillStyle = `rgba(5,9,11,${1 - tr0 * 0.9})`; c.fillRect(0, 0, W, H)
      const cx = W / 2, cy = H / 2, R = Math.min(W, H) * 0.2
      const col0 = heat(stops, 0.35 + bass * 0.65)
      c.globalCompositeOperation = 'lighter'

      if (md === 0) {
        const grd = c.createRadialGradient(cx, cy, 0, cx, cy, R * (2.4 + bass * 2 + beat))
        grd.addColorStop(0, rgb(col0, 0.6 + beat * 0.3)); grd.addColorStop(1, 'rgba(0,0,0,0)')
        c.fillStyle = grd; c.fillRect(0, 0, W, H)
        const N = 96; c.lineCap = 'round'
        for (let i = 0; i < N; i++) {
          const k = i < N / 2 ? i : N - 1 - i, v = f(2 + Math.floor((k / (N / 2)) * 180))
          const ang = (i / N) * Math.PI * 2 + t, len = R * 0.15 + v * R * 1.5
          c.strokeStyle = rgb(heat(stops, v)); c.lineWidth = Math.max(2, R * 0.06 * (0.5 + v)); c.beginPath()
          c.moveTo(cx + Math.cos(ang) * R * 1.02, cy + Math.sin(ang) * R * 1.02)
          c.lineTo(cx + Math.cos(ang) * (R + len), cy + Math.sin(ang) * (R + len)); c.stroke()
        }
        c.strokeStyle = 'rgba(246,236,223,.9)'; c.lineWidth = (2 + beat * 3) * dpr; c.beginPath()
        for (let i = 0; i <= 180; i++) {
          const a2 = (i / 180) * Math.PI * 2
          const rad = R * (0.92 + beat * 0.08 + mid * 0.25 * Math.sin(a2 * 5 + t * 6) + treb * 0.1 * Math.sin(a2 * 17 - t * 20))
          i ? c.lineTo(cx + Math.cos(a2) * rad, cy + Math.sin(a2) * rad) : c.moveTo(cx + Math.cos(a2) * rad, cy + Math.sin(a2) * rad)
        }
        c.closePath(); c.stroke()
      } else if (md === 1) {
        const N = 64, gap = W / N, base = H * 0.85
        for (let i = 0; i < N; i++) {
          const v = f(1 + Math.floor(Math.pow(i / N, 1.6) * 400)), h = v * H * 0.7 + 2
          c.fillStyle = rgb(heat(stops, v)); c.fillRect(i * gap + gap * 0.15, base - h, gap * 0.7, h)
          c.fillStyle = rgb(heat(stops, v), 0.18); c.fillRect(i * gap + gap * 0.15, base, gap * 0.7, h * 0.35)
        }
      } else if (md === 2) {
        c.lineWidth = (2 + beat * 3) * dpr; c.strokeStyle = rgb(heat(stops, 0.5 + bass * 0.5)); c.shadowBlur = 18 * dpr; c.shadowColor = rgb(col0)
        c.beginPath()
        for (let i = 0; i < 1024; i++) {
          const x = (i / 1023) * W, y = cy + ((wave[i * 2] - 128) / 128) * H * 0.35 * sn
          i ? c.lineTo(x, y) : c.moveTo(x, y)
        }
        c.stroke(); c.shadowBlur = 0
      } else {
        if (beat > 0.9) for (let i = 0; i < 24; i++) {
          const ang = Math.random() * 6.283, sp = (2 + Math.random() * 6) * dpr * (1 + bass)
          parts.push({ x: cx, y: cy, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp, life: 1, c: Math.random() })
        }
        if (parts.length > 900) parts.splice(0, parts.length - 900)
        for (let i = parts.length - 1; i >= 0; i--) {
          const p = parts[i]; p.x += p.vx; p.y += p.vy; p.vx *= 0.985; p.vy *= 0.985; p.life -= 0.012
          if (p.life <= 0) { parts.splice(i, 1); continue }
          c.fillStyle = rgb(heat(stops, 0.4 + p.c * 0.6), p.life); c.beginPath(); c.arc(p.x, p.y, (2 + p.life * 4) * dpr, 0, 6.283); c.fill()
        }
        const grd = c.createRadialGradient(cx, cy, 0, cx, cy, R * (1 + bass * 1.5 + beat))
        grd.addColorStop(0, rgb(col0, 0.9)); grd.addColorStop(1, 'rgba(0,0,0,0)'); c.fillStyle = grd; c.fillRect(0, 0, W, H)
      }
      raf = requestAnimationFrame(frame)
    }
    raf = requestAnimationFrame(frame)
    return () => cancelAnimationFrame(raf)
  }, [])

  useEffect(() => {
    const onKey = (e) => {
      if (e.target.tagName === 'INPUT') return
      if (e.key === ' ') { e.preventDefault(); togglePlay() }
      else if (e.key === 'f') fullscreen()
      else if (e.key >= '1' && e.key <= '4') setVis(+e.key - 1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  return (
    <div className="app" onDragOver={(e) => { e.preventDefault(); setDrag(true) }} onDragLeave={() => setDrag(false)}
      onDrop={(e) => { e.preventDefault(); setDrag(false); loadFile(e.dataTransfer.files[0]) }}>
      <canvas ref={canvasRef} />
      {drag && <div className="drop">larga o ficheiro de áudio aqui</div>}
      <header>
        <h1>Music Visualizer</h1>
        <div className="row">
          <button onClick={startMic} className={mode === 'mic' ? 'on' : ''}>Microfone</button>
          <label className={'btn' + (mode === 'file' ? ' on' : '')}>Ficheiro de áudio
            <input type="file" accept="audio/*" hidden onChange={(e) => loadFile(e.target.files[0])} />
          </label>
          <button onClick={fullscreen} title="F">⛶</button>
        </div>
        <div className="row">{MODES.map((n, i) => <button key={n} className={vis === i ? 'on' : ''} onClick={() => setVis(i)}>{n}</button>)}</div>
        <div className="row">
          <select value={theme} onChange={(e) => setTheme(e.target.value)}>{Object.keys(THEMES).map((n) => <option key={n}>{n}</option>)}</select>
          <label>sens <input type="range" min="0.5" max="2.5" step="0.05" value={sens} onChange={(e) => setSens(+e.target.value)} /></label>
          <label>trail <input type="range" min="0" max="1" step="0.05" value={trails} onChange={(e) => setTrails(+e.target.value)} /></label>
        </div>
        <p>{err || (mode === 'idle' ? 'escolhe uma fonte (ou arrasta um ficheiro) · teclas 1-4, F, espaço' : 'a ouvir: ' + name)}</p>
      </header>
      {mode === 'file' && (
        <footer>
          <button onClick={togglePlay}>{playing ? '❚❚' : '▶'}</button>
          <span>{fmt(pos.t)}</span>
          <input type="range" min="0" max={pos.d || 0} step="0.1" value={pos.t} onChange={(e) => seek(+e.target.value)} />
          <span>{fmt(pos.d)}</span>
          <label>vol <input type="range" min="0" max="1" step="0.01" value={vol} onChange={(e) => setVolume(+e.target.value)} /></label>
        </footer>
      )}
    </div>
  )
}
