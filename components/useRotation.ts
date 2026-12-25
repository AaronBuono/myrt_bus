"use client";

import { useEffect, useState } from "react";
import { PHOTO_SECONDS } from "@/lib/photos";

/**
 * Steps through `count` photos, one every PHOTO_SECONDS. Starts once the page has loaded (`ready`),
 * and starts paused for anyone whose device asks for reduced motion.
 */
export function useRotation(count: number) {
  const many = count > 1;
  const [index, setIndex] = useState(0);
  // Off until the page has loaded, so the first photo isn't competing with the others for bandwidth.
  const [ready, setReady] = useState(false);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    if (!many) return;
    const start = () => {
      setReady(true);
      setPlaying(!matchMedia("(prefers-reduced-motion: reduce)").matches);
    };
    if (document.readyState === "complete") start();
    else window.addEventListener("load", start, { once: true });
    return () => window.removeEventListener("load", start);
  }, [many]);

  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => setIndex((i) => (i + 1) % count), PHOTO_SECONDS * 1000);
    return () => clearInterval(timer);
  }, [playing, count]);

  return { index, ready, playing, toggle: () => setPlaying(!playing) };
}
