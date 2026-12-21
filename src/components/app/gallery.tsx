"use client";
import { useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { cn } from "@/lib/cn";

export function Gallery({ images, title }: { images: string[]; title: string }) {
  const [i, setI] = useState(0);
  if (!images.length) return <div className="aspect-square rounded-[20px] bg-surface" />;
  return (
    <div>
      <div className="relative aspect-square overflow-hidden rounded-[20px] bg-surface">
        <AnimatePresence mode="popLayout" initial={false}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <motion.img key={images[i]} src={images[i]} alt={`${title}, photo ${i + 1}`} className="absolute inset-0 size-full object-cover" initial={{ opacity: 0, scale: 1.02 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.35 }} />
        </AnimatePresence>
      </div>
      {images.length > 1 && (
        <div className="mt-3 flex gap-2">
          {images.map((src, k) => (
            <button key={src} onClick={() => setI(k)} aria-label={`Photo ${k + 1}`} className={cn("size-16 overflow-hidden rounded-[10px] ring-2 ring-offset-2 transition", k === i ? "ring-ink" : "ring-transparent opacity-70 hover:opacity-100")}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={src} alt="" className="size-full object-cover" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
