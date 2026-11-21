"use client";

// 테스트용: 히어로 배경 3D만 kobeta_three의 "걷는 나무 건물" 장면으로 바꾼 버전.
// 문구·버튼은 NeuralHero의 HeroCopy를 그대로 쓴다.
import { useEffect, useRef, useState } from "react";
import { DOMAIN_LINE, DOMAINS } from "@/data/site";
import { HeroCopy } from "../NeuralHero";
import { smoothstep } from "../stages";
import type { StationScene } from "./stationScene";

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const SHOTS = 5; // 카메라 키프레임 6개 → 구간 5개

export default function StationHero() {
  const [fallback, setFallback] = useState(false);
  const trackRef = useRef<HTMLElement>(null);
  const stickyRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const copyRef = useRef<HTMLDivElement>(null);
  const lineRef = useRef<HTMLDivElement>(null);
  const hintRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const track = trackRef.current, sticky = stickyRef.current, canvas = canvasRef.current;
    if (!track || !sticky || !canvas) return;

    const progress = () => {
      const r = track.getBoundingClientRect();
      const total = r.height - window.innerHeight;
      return total > 0 ? clamp(-r.top / total, 0, 1) : 0;
    };

    const applyStage = (p: number) => {
      const copyOpacity = 1 - smoothstep(0.1, 0.22, p);
      const line = smoothstep(0.72, 0.84, p);
      const copy = copyRef.current;
      if (copy) {
        copy.style.opacity = String(copyOpacity);
        copy.style.transform = `translate3d(0, ${(1 - copyOpacity) * -24}px, 0)`;
        copy.style.pointerEvents = copyOpacity < 0.2 ? "none" : "";
        const cta = copy.querySelector<HTMLElement>("[data-hero-cta]");
        if (cta) cta.inert = copyOpacity < 0.2;
      }
      if (hintRef.current) hintRef.current.style.opacity = String(copyOpacity);
      if (lineRef.current) {
        lineRef.current.style.opacity = String(line);
        lineRef.current.style.transform = `translate3d(0, ${(1 - line) * 20}px, 0)`;
      }
    };

    let scene: StationScene | null = null;
    let cancelled = false, inView = true;

    (async () => {
      try {
        const mod = await import("./stationScene");
        if (cancelled) return;
        if (!mod.hasWebGL2()) return setFallback(true);
        const s = await mod.createStationScene(canvas, { getT: () => progress() * SHOTS });
        if (cancelled) return s.dispose();
        scene = s;
        if (inView && !document.hidden) s.start();
        requestAnimationFrame(() => { canvas.dataset.ready = "true"; });
      } catch (err) {
        console.error("건물 3D 장면을 만들지 못했습니다", err);
        setFallback(true);
      }
    })();

    const onScroll = () => applyStage(progress());
    const onVisibility = () => { if (document.hidden) scene?.stop(); else if (inView) scene?.start(); };
    const io = new IntersectionObserver(([e]) => {
      inView = e.isIntersecting;
      if (inView && !document.hidden) scene?.start(); else scene?.stop();
    });
    io.observe(track);
    const ro = new ResizeObserver(() => { scene?.resize(); onScroll(); });
    ro.observe(sticky);
    window.addEventListener("scroll", onScroll, { passive: true });
    document.addEventListener("visibilitychange", onVisibility);
    applyStage(progress());

    return () => {
      cancelled = true;
      io.disconnect(); ro.disconnect();
      window.removeEventListener("scroll", onScroll);
      document.removeEventListener("visibilitychange", onVisibility);
      scene?.dispose(); scene = null;
    };
  }, []);

  return (
    <section id="top" ref={trackRef} className="neon sunset hero-track relative h-[420vh]">
      <div ref={stickyRef} className="sticky top-0 h-screen overflow-hidden supports-[height:100svh]:h-svh">
        <div className="station-sky" aria-hidden="true" />
        {!fallback && <canvas ref={canvasRef} aria-hidden="true" className="hero-canvas" />}
        <div className="station-scrim" aria-hidden="true" />

        <div
          ref={copyRef}
          className="absolute inset-x-5 bottom-[10svh] sm:inset-x-8 lg:inset-x-auto lg:bottom-auto lg:left-[clamp(6vw,calc((100vw_-_72rem)/2_+_2rem),14vw)] lg:top-1/2 lg:w-[min(44vw,42rem)] lg:-translate-y-[46%]"
        >
          <HeroCopy />
        </div>

        <div ref={lineRef} className="pointer-events-none absolute inset-x-0 bottom-[10svh] px-5 text-center opacity-0">
          <p className="label-mono mb-3 !text-warm">Domain + AI</p>
          <p className="hero-title text-[clamp(1.5rem,3.4vw,2.75rem)] font-bold tracking-[-0.03em]">{DOMAIN_LINE}</p>
          <ul className="mt-5 flex flex-wrap justify-center gap-2">
            {DOMAINS.map((d) => (
              <li key={d} className="rounded-full border border-warm/70 bg-bg/60 px-4 py-1.5 text-[0.95rem] font-semibold backdrop-blur">
                {d}
              </li>
            ))}
          </ul>
        </div>

        <div ref={hintRef} className="hero-hint" aria-hidden="true">
          <span>Scroll</span>
        </div>
      </div>
    </section>
  );
}
