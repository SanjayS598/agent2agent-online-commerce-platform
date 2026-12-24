"use client";
import { useEffect, useRef } from "react";
import { cn } from "@/lib/cn";

/**
 * The background: a crowd of buyers (blue strokes, leaning in from the left) and sellers (red, from the right).
 * They press against each other along a moving front, and where they meet the strokes stand up and turn black.
 * The front follows the pointer. Strokes shrink away behind anything marked data-quiet, so words stay readable.
 */
export function Field({ className, strength = 1, front = 0.5, gap = 30 }: { className?: string; strength?: number; front?: number; gap?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current!, host = cv.parentElement!, g = cv.getContext("2d");
    if (!g) return;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let w = 0, h = 0, raf = 0, seen = true, last = 0, quiet: { x: number; y: number; r: number; b: number }[] = [];
    const ptr = { x: 0, y: 0, on: 0, to: 0 };
    const measure = () => {
      const box = host.getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio || 1);
      w = box.width; h = box.height; cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); g.setTransform(dpr, 0, 0, dpr, 0, 0);
      quiet = [...host.querySelectorAll("[data-quiet]")].map((e) => { const r = e.getBoundingClientRect(); return { x: r.left - box.left, y: r.top - box.top, r: r.right - box.left, b: r.bottom - box.top }; });
    };
    const draw = (ms: number) => {
      const t = ms / 1000; g.clearRect(0, 0, w, h); g.lineCap = "round";
      ptr.on += (ptr.to - ptr.on) * 0.08;
      const cols = Math.ceil(w / gap) + 1, rows = Math.ceil(h / gap) + 1, reach = Math.max(170, w * 0.2);
      for (let j = 0; j < rows; j++) {
        const y = j * gap + gap / 2;
        // Where the two sides meet on this row.
        let f = w * front + Math.sin(y * 0.006 + t * 0.35) * w * 0.07 + Math.sin(y * 0.017 - t * 0.55) * w * 0.028;
        if (ptr.on > 0.01) f += (ptr.x - f) * 0.45 * ptr.on * Math.exp(-(((y - ptr.y) / 210) ** 2));
        for (let i = 0; i < cols; i++) {
          const x = i * gap + (j % 2 ? gap / 2 : 0), d = x - f, a = Math.abs(d), near = Math.exp(-((a / reach) ** 2));
          const wave = 0.5 + 0.5 * Math.sin(a * 0.02 + t * 1.5 + j * 0.45);
          let size = 0.3 + 0.42 * near + 0.2 * wave;
          for (const q of quiet) { const dx = Math.max(q.x - x, 0, x - q.r), dy = Math.max(q.y - y, 0, y - q.b), away = Math.hypot(dx, dy) / 56; if (away < 1) size *= away * away; }
          if (size < 0.06) continue;
          const met = a < gap * 0.75, lean = met ? 0 : Math.sign(d) * -0.5 * (1 - near * 0.35), len = gap * 0.5 * size;
          g.strokeStyle = met ? "#000" : d < 0 ? "#2B44FF" : "#E5142E";
          g.globalAlpha = strength * (met ? 0.85 : 0.2 + 0.5 * near + 0.12 * wave) * Math.min(1, size * 2.2);
          g.lineWidth = Math.max(1.5, gap * 0.17 * size * (met ? 1.25 : 1));
          const sx = Math.sin(lean) * len, sy = Math.cos(lean) * len;
          g.beginPath(); g.moveTo(x - sx, y + sy); g.lineTo(x + sx, y - sy); g.stroke();
        }
      }
      g.globalAlpha = 1;
    };
    const loop = (ms: number) => { raf = requestAnimationFrame(loop); if (!seen || document.hidden || ms - last < 30) return; last = ms; draw(ms); };
    const move = (e: PointerEvent) => { const b = host.getBoundingClientRect(); ptr.x = e.clientX - b.left; ptr.y = e.clientY - b.top; ptr.to = 1; };
    const leave = () => { ptr.to = 0; };
    const ro = new ResizeObserver(() => { measure(); if (still) draw(4000); });
    const io = new IntersectionObserver(([e]) => { seen = e.isIntersecting; });
    ro.observe(host); for (const q of host.querySelectorAll("[data-quiet]")) ro.observe(q); io.observe(host); measure();
    if (still) draw(4000);
    else { raf = requestAnimationFrame(loop); host.addEventListener("pointermove", move, { passive: true }); host.addEventListener("pointerleave", leave); }
    return () => { cancelAnimationFrame(raf); ro.disconnect(); io.disconnect(); host.removeEventListener("pointermove", move); host.removeEventListener("pointerleave", leave); };
  }, [strength, front, gap]);
  return <canvas ref={ref} aria-hidden className={cn("pointer-events-none absolute inset-0 size-full", className)} />;
}
