import { memo, useEffect, useRef } from "react"

export function Brand() {
  return (
    <div className="brand">
      <img src="/mark.svg" alt="" width={35} height={35} />
      Cyber Recursion
    </div>
  )
}

// A twisted ribbon on a lemniscate. Draw its back half first so the crossing has depth.
export const Orbit = memo(function Orbit() {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current!
    const ctx = canvas.getContext("2d")!
    const scale = Math.max(2, window.devicePixelRatio)
    canvas.width = 520 * scale
    canvas.height = 185 * scale
    ctx.scale(scale, scale)
    ctx.translate(260, 91)
    ctx.rotate(-0.095)
    const tau = Math.PI * 2
    const wave = (t: number, u: number) => {
      const twist = t * 2 + 0.56
      const width = 22 + 6 * Math.sin(t * 2 + 1)
      const offset = width * Math.sin(twist + u)
      const slope = Math.atan2(88 * Math.cos(2 * t), 111 * Math.cos(t))
      const x = 111 * Math.sin(t) - Math.sin(slope) * offset
      const y = 44 * Math.sin(2 * t) + Math.cos(slope) * offset
      return { x, y }
    }
    const ink = ctx.createLinearGradient(-136, -34, 133, 34)
    ink.addColorStop(0, "#7154ff")
    ink.addColorStop(0.27, "#4636fa")
    ink.addColorStop(0.55, "#1554ff")
    ink.addColorStop(0.82, "#007efe")
    ink.addColorStop(1, "#00c8f5")
    ctx.strokeStyle = ink
    ctx.fillStyle = ink
    for (const start of [Math.PI / 2, -Math.PI / 2]) {
      for (let i = 0; i < 77; i++) {
        const u = (i / 76) * 3.45 - 1.84
        ctx.beginPath()
        for (let j = 0; j <= 360; j++) {
          const p = wave(start + (Math.PI * j) / 360, u)
          ctx.lineTo(p.x, p.y)
        }
        ctx.globalAlpha = 0.34 + 0.19 * Math.sin(i * 1.3)
        ctx.lineWidth = i % 5 === 0 ? 1 : 0.48
        ctx.stroke()
      }
    }
    for (let i = 0; i < 5800; i++) {
      const t = Math.random() * tau
      const p = wave(t, Math.random() * 3.9 - 2.1)
      const drift = Math.pow(Math.random(), 5)
      const size = 0.26 + Math.random() ** 3 * 0.9
      ctx.globalAlpha = (0.35 + 0.58 * Math.random()) * (1 - drift * 0.85)
      ctx.beginPath()
      ctx.arc(p.x + Math.sin(t) * drift * 112, p.y + Math.cos(i) * drift * 39, size, 0, tau)
      ctx.fill()
    }
  }, [])
  return (
    <div className="orbit" aria-hidden="true">
      <canvas ref={ref} />
    </div>
  )
})
