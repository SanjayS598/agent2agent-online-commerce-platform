"use client";
import { useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { cn } from "@/lib/cn";

export function Gallery({ images, title }: { images: string[]; title: string }) {
  const [i, setI] = useState(0);
  if (!images.length) return <div className="aspect-square rounded-[20px] bg-surface" />;
  return (
    <div>
      <div className="relative seam aspect-square overflow-hidden rounded-[32px] bg-surface">
        <AnimatePresence mode="popLayout" initial={false}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <motion.img key={images[i]} src={images[i]} alt={`${title}, photo ${i + 1}`} className="absolute inset-0 size-full object-cover" initial={{ clipPath: "inset(0 50% 0 50%)", scale: 1.15 }} animate={{ clipPath: "inset(0 0% 0 0%)", scale: 1 }} exit={{ opacity: 0.99 }} transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }} />
        </AnimatePresence>
      </div>
      {images.length > 1 && (
        <div className="mt-3 flex gap-2">
          {images.map((src, k) => (
            <button key={src} onClick={() => setI(k)} aria-label={`Photo ${k + 1}`} className={cn("size-[72px] overflow-hidden rounded-[14px] ring-[3px] ring-offset-2 transition duration-300 hover:-translate-y-1", k === i ? "ring-ink" : "ring-transparent opacity-70 hover:opacity-100")}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={src} alt="" className="size-full object-cover" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
