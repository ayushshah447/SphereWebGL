// components/ParticleTextVisualizer.tsx
import React, { useEffect, useRef, useCallback, useState } from "react";

interface ParticleTextVisualizerProps {
  particleCount?: number;
  className?: string;
  inputPlaceholder?: string;
  initialStatusText?: string;
}

type AppState = 0 | 1 | 2; // 0 = sphere, 1 = forming, 2 = word + repel

interface Dimensions {
  width: number;
  height: number;
  cx: number;
  cy: number;
  dpr: number;
}

const PHI = Math.PI * (1 + Math.sqrt(5));

export const ParticleTextVisualizer: React.FC<ParticleTextVisualizerProps> = ({
  particleCount = 10000,
  className = "",
  inputPlaceholder = "Type something...",
  initialStatusText = "interactive sphere ready",
}) => {
  // Canvas refs
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const ctxRef = useRef<CanvasRenderingContext2D | null>(null);

  // DOM refs
  const statusRef = useRef<HTMLDivElement>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const transcriptRef = useRef<HTMLDivElement>(null);

  // Animation ref
  const rafRef = useRef<number>();
  const formTimeoutRef = useRef<NodeJS.Timeout>();

  // Physics state (using refs to avoid re-renders during animation)
  const dimensionsRef = useRef<Dimensions>({
    width: 0,
    height: 0,
    cx: 0,
    cy: 0,
    dpr: 1,
  });
  const mouseRef = useRef({ x: -9999, y: -9999 });
  const appStateRef = useRef<AppState>(0);
  const timeRef = useRef(0);
  const rotRef = useRef({ x: 0, y: 0 });

  // Particle buffers (Float32Arrays for zero-GC)
  const particlesRef = useRef({
    px: new Float32Array(particleCount),
    py: new Float32Array(particleCount),
    pz: new Float32Array(particleCount),
    vx: new Float32Array(particleCount),
    vy: new Float32Array(particleCount),
    vz: new Float32Array(particleCount),
    tx: new Float32Array(particleCount),
    ty: new Float32Array(particleCount),
    tz: new Float32Array(particleCount),
    ox: new Float32Array(particleCount),
    oy: new Float32Array(particleCount),
    oz: new Float32Array(particleCount),
    hue: new Float32Array(particleCount),
    phase: new Float32Array(particleCount),
  });

  // UI State
  const [status, setStatus] = useState(initialStatusText);
  const [transcript, setTranscript] = useState("");
  const [showTip, setShowTip] = useState(false);

  // Constants
  const FOV = 550;
  const CAMERA_Z = 600;
  const REPEL_RADIUS = 100;
  const REPEL_FORCE = 8;

  // Initialize sphere targets
  const initSphereTargets = useCallback(() => {
    const { width, height } = dimensionsRef.current;
    const baseDim = Math.min(width, height);
    const R = baseDim > 1200 ? baseDim * 0.28 : baseDim * 0.42;

    const { ox, oy, oz, tx, ty, tz } = particlesRef.current;

    for (let i = 0; i < particleCount; i++) {
      const polar = Math.acos(1 - (2 * (i + 0.5)) / particleCount);
      const azim = PHI * i;

      const x = Math.sin(polar) * Math.cos(azim) * R;
      const y = Math.sin(polar) * Math.sin(azim) * R;
      const z = Math.cos(polar) * R;

      ox[i] = x;
      oy[i] = y;
      oz[i] = z;
      tx[i] = x;
      ty[i] = y;
      tz[i] = z;
    }
  }, [particleCount]);

  // Initialize particles with random positions
  const initParticles = useCallback(() => {
    const { width, height } = dimensionsRef.current;
    const { px, py, pz, vx, vy, vz, hue, phase } = particlesRef.current;

    for (let i = 0; i < particleCount; i++) {
      px[i] = (Math.random() - 0.5) * width * 2;
      py[i] = (Math.random() - 0.5) * height * 2;
      pz[i] = (Math.random() - 0.5) * 1000;
      vx[i] = 0;
      vy[i] = 0;
      vz[i] = 0;
      hue[i] = (i / particleCount) * 320 + 170;
      phase[i] = Math.random() * Math.PI * 2;
    }
  }, [particleCount]);

  // Handle resize
  const resize = useCallback(() => {
    const canvas = canvasRef.current;
    const ctx = ctxRef.current;
    if (!canvas || !ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const width = window.innerWidth;
    const height = window.innerHeight;

    dimensionsRef.current = {
      width,
      height,
      cx: width / 2,
      cy: height / 2,
      dpr,
    };

    canvas.width = width * dpr;
    canvas.height = height * dpr;
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;

    ctx.resetTransform();
    ctx.scale(dpr, dpr);

    if (appStateRef.current === 0) {
      initSphereTargets();
    }
  }, [initSphereTargets]);

  // Sample text positions from offscreen canvas
  const sampleTextPositions = useCallback((phrase: string): Float32Array => {
    const { width, height } = dimensionsRef.current;
    const cW = Math.floor(width);
    const cH = Math.floor(height);

    const offscreen = document.createElement("canvas");
    offscreen.width = cW;
    offscreen.height = cH;
    const c2 = offscreen.getContext("2d");

    if (!c2) return new Float32Array(0);

    // Word wrapping logic
    const words = phrase.split(" ");
    const lines: string[] = [];
    let currentLine = "";
    const maxChars = phrase.length > 25 ? 12 : 20;

    words.forEach((word) => {
      if ((currentLine + word).length > maxChars) {
        lines.push(currentLine.trim());
        currentLine = word + " ";
      } else {
        currentLine += word + " ";
      }
    });
    lines.push(currentLine.trim());

    // Font sizing
    let fontSize = Math.min(
      (cW * 0.72) / (maxChars * 0.5),
      (cH * 0.5) / lines.length,
      180,
    );
    if (phrase.length > 30) fontSize *= 0.8;

    c2.fillStyle = "#fff";
    c2.font = `900 ${fontSize}px Arial Black, Arial, sans-serif`;
    c2.textAlign = "center";
    c2.textBaseline = "middle";

    const lineHeight = fontSize * 1.1;
    const startY = cH / 2 - ((lines.length - 1) * lineHeight) / 2;

    lines.forEach((line, i) => {
      c2.fillText(line, cW / 2, startY + i * lineHeight);
    });

    const data = c2.getImageData(0, 0, cW, cH).data;
    const pts: number[] = [];
    const step = phrase.length > 30 ? 2 : 1;

    for (let y = 0; y < cH; y += step) {
      for (let x = 0; x < cW; x += step) {
        if (data[(y * cW + x) * 4 + 3] > 120) {
          pts.push(
            x - cW / 2 + (Math.random() - 0.5) * 0.8,
            y - cH / 2 + (Math.random() - 0.5) * 0.8,
          );
        }
      }
    }

    // Shuffle points
    for (let i = pts.length / 2 - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const ia = i * 2,
        ja = j * 2;
      [pts[ia], pts[ja]] = [pts[ja], pts[ia]];
      [pts[ia + 1], pts[ja + 1]] = [pts[ja + 1], pts[ia + 1]];
    }

    return new Float32Array(pts);
  }, []);

  // Trigger word formation
  const formWord = useCallback(
    (phrase: string, isInterim: boolean = false) => {
      if (!phrase.trim()) return;

      appStateRef.current = 1;
      setShowTip(false);
      setStatus(isInterim ? "capturing..." : "sentence active");

      const pts = sampleTextPositions(phrase);
      const pCount = pts.length / 2;
      const { tx, ty, tz } = particlesRef.current;

      for (let i = 0; i < particleCount; i++) {
        const idx = (i % pCount) * 2;
        tx[i] = pts[idx];
        ty[i] = pts[idx + 1];
        tz[i] = 0;
      }

      rotRef.current.y = 0;
      timeRef.current = 0;

      if (formTimeoutRef.current) clearTimeout(formTimeoutRef.current);

      if (!isInterim) {
        formTimeoutRef.current = setTimeout(() => {
          appStateRef.current = 2;
          setStatus("move cursor to repel");
          setShowTip(true);
        }, 2000);
      }
    },
    [particleCount, sampleTextPositions],
  );

  // Physics update
  const update = useCallback(() => {
    timeRef.current += 0.005;
    const t = timeRef.current;
    const state = appStateRef.current;

    if (state === 0) rotRef.current.y += 0.006;

    const jitter = state === 0 ? 1.8 : 0;
    const { cx, cy } = dimensionsRef.current;
    const { x: mouseX, y: mouseY } = mouseRef.current;

    const { px, py, pz, vx, vy, vz, tx, ty, tz, ox, oy, oz, phase } =
      particlesRef.current;

    const sp = state === 0 ? 0.02 : 0.022;
    const cosY = Math.cos(rotRef.current.y);
    const sinY = Math.sin(rotRef.current.y);

    for (let i = 0; i < particleCount; i++) {
      let targetX = tx[i] * cosY - tz[i] * sinY;
      let targetY = ty[i];
      let targetZ = tx[i] * sinY + tz[i] * cosY;

      if (state === 0) {
        targetX += Math.sin(t * 8 + phase[i]) * jitter;
        targetY += Math.cos(t * 9 + phase[i]) * jitter;
        targetZ += Math.sin(t * 7 + phase[i] * 2) * jitter;
      }

      vx[i] += (targetX - px[i]) * sp;
      vy[i] += (targetY - py[i]) * sp;
      vz[i] += (targetZ - pz[i]) * sp;

      // Repulsion
      if (state >= 1 && mouseX > 0) {
        const scale = FOV / (FOV + pz[i] + CAMERA_Z);
        const sx = px[i] * scale + cx;
        const sy = py[i] * scale + cy;

        const rdx = sx - mouseX;
        const rdy = sy - mouseY;
        const d2 = rdx * rdx + rdy * rdy;

        if (d2 < REPEL_RADIUS * REPEL_RADIUS && d2 > 1) {
          const d = Math.sqrt(d2);
          const mag = REPEL_FORCE * (1 - d / REPEL_RADIUS) * 5;
          vx[i] += (rdx / d) * mag;
          vy[i] += (rdy / d) * mag;
        }
      }

      vx[i] *= 0.82;
      vy[i] *= 0.82;
      vz[i] *= 0.82;

      px[i] += vx[i];
      py[i] += vy[i];
      pz[i] += vz[i];
    }
  }, [particleCount]);

  // Render
  const draw = useCallback(() => {
    const ctx = ctxRef.current;
    if (!ctx) return;

    const { width, height, cx, cy } = dimensionsRef.current;
    const state = appStateRef.current;
    const t = timeRef.current;

    ctx.fillStyle = "rgba(5,5,15,0.22)";
    ctx.fillRect(0, 0, width, height);

    const { px, py, pz, vx, vy, vz, hue } = particlesRef.current;

    for (let i = 0; i < particleCount; i++) {
      const zPos = pz[i] + CAMERA_Z;
      if (zPos < 10) continue;

      const scale = FOV / zPos;
      const sx = px[i] * scale + cx;
      const sy = py[i] * scale + cy;

      const spd = Math.sqrt(vx[i] * vx[i] + vy[i] * vy[i] + vz[i] * vz[i]);
      let a = Math.min(1, (0.18 + spd * 0.1) * (scale * 0.65));
      let size = (0.4 + spd * 0.12) * scale;
      let h: number, s: number, l: number;

      if (state >= 1) {
        h = 190;
        s = 90;
        l = 85;
        a = Math.min(1, a * 1.5);
        size *= 0.9;
      } else {
        h = (hue[i] + t * 25) % 360;
        s = 80;
        l = 70;
      }

      ctx.beginPath();
      ctx.arc(sx, sy, size, 0, Math.PI * 2);
      ctx.fillStyle = `hsla(${h}, ${s}%, ${l}%, ${a})`;
      ctx.fill();
    }

    // Mouse repel indicator
    if (state >= 1 && mouseRef.current.x > 0) {
      const { x: mx, y: my } = mouseRef.current;
      const grd = ctx.createRadialGradient(mx, my, 0, mx, my, REPEL_RADIUS);
      grd.addColorStop(0, "rgba(255,255,255,0.05)");
      grd.addColorStop(1, "rgba(255,255,255,0)");
      ctx.beginPath();
      ctx.arc(mx, my, REPEL_RADIUS, 0, Math.PI * 2);
      ctx.fillStyle = grd;
      ctx.fill();
    }
  }, [particleCount]);

  // Animation loop
  const loop = useCallback(() => {
    update();
    draw();
    rafRef.current = requestAnimationFrame(loop);
  }, [update, draw]);

  // Reset to sphere
  const resetToSphere = useCallback(() => {
    appStateRef.current = 0;
    initSphereTargets();
    setStatus(initialStatusText);
    setShowTip(false);
    setTranscript("");
    if (inputRef.current) inputRef.current.value = "";
  }, [initSphereTargets, initialStatusText]);

  // Event handlers
  const handleMouseMove = useCallback((e: React.MouseEvent) => {
    mouseRef.current = { x: e.clientX, y: e.clientY };
  }, []);

  const handleMouseLeave = useCallback(() => {
    mouseRef.current = { x: -9999, y: -9999 };
  }, []);

  const handleInputChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const value = e.target.value;
      setTranscript(value);

      if (value.trim()) {
        formWord(value, true);
      } else {
        initSphereTargets();
      }
    },
    [formWord, initSphereTargets],
  );

  // Initialize
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctxRef.current = ctx;

    resize();
    initParticles();
    loop();

    const handleResize = () => {
      ctx.resetTransform();
      resize();
    };

    window.addEventListener("resize", handleResize);

    return () => {
      window.removeEventListener("resize", handleResize);
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      if (formTimeoutRef.current) clearTimeout(formTimeoutRef.current);
    };
  }, [resize, initParticles, loop]);

  return (
    <div
      className={`relative w-full h-screen overflow-hidden bg-[#05050f] ${className}`}
    >
      <canvas
        ref={canvasRef}
        onMouseMove={handleMouseMove}
        onMouseLeave={handleMouseLeave}
        onDoubleClick={resetToSphere}
        className="absolute inset-0 cursor-crosshair"
      />

      {/* Status */}
      <div
        ref={statusRef}
        className="absolute top-6 left-6 text-cyan-400 font-mono text-sm tracking-wider uppercase opacity-80 pointer-events-none select-none"
      >
        {status}
      </div>

      {/* Tip */}
      <div
        ref={tipRef}
        className={`absolute top-6 right-6 text-white/60 font-mono text-xs tracking-wider uppercase pointer-events-none select-none transition-opacity duration-500 ${showTip ? "opacity-100" : "opacity-0"}`}
      >
        double-click to reset
      </div>

      {/* Controls */}
      <div className="absolute bottom-8 left-1/2 -translate-x-1/2 w-full max-w-md px-4 flex flex-col items-center gap-4">
        <input
          ref={inputRef}
          type="text"
          onChange={handleInputChange}
          placeholder={inputPlaceholder}
          className="w-full bg-white/5 border border-white/10 rounded-full px-6 py-3 text-white placeholder-white/30 outline-none focus:border-cyan-500/50 focus:bg-white/10 transition-all font-light tracking-wide"
          autoComplete="off"
        />

        {transcript && (
          <div
            ref={transcriptRef}
            className="text-white/80 font-light text-lg tracking-wide text-center max-w-lg"
          >
            {transcript}
          </div>
        )}
      </div>
    </div>
  );
};

export default ParticleTextVisualizer;
