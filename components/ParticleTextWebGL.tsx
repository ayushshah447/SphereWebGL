// components/ParticleTextWebGL.tsx
import React, { useEffect, useRef, useCallback, useState } from "react";
import * as THREE from "three";

interface Props {
  particleCount?: number;
  className?: string;
  inputPlaceholder?: string;
}

export const ParticleTextWebGL: React.FC<Props> = ({
  particleCount = 8000, // Reduced for mobile performance
  inputPlaceholder = "Type something...",
  className = "",
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const pointsRef = useRef<THREE.Points | null>(null);
  const geometryRef = useRef<THREE.BufferGeometry | null>(null);

  // Touch/Mouse unified ref
  const pointerRef = useRef({
    x: 0,
    y: 0,
    active: false,
    isTouch: false,
  });

  const frameCountRef = useRef(0);
  const longPressTimer = useRef<NodeJS.Timeout | null>(null);
  const [showReset, setShowReset] = useState(false);

  // Physics data
  const positionsRef = useRef(new Float32Array(particleCount * 3));
  const targetsRef = useRef(new Float32Array(particleCount * 3));
  const velocitiesRef = useRef(new Float32Array(particleCount * 3));
  const homePositionsRef = useRef(new Float32Array(particleCount * 3));

  const [status, setStatus] = useState("interactive sphere ready");
  const [inputValue, setInputValue] = useState("");
  const [isMobile, setIsMobile] = useState(false);
  const appStateRef = useRef(0);
  const timeRef = useRef(0);

  const PHI = Math.PI * (1 + Math.sqrt(5));
  const REPEL_RADIUS = 100;
  const REPEL_RADIUS_SQ = REPEL_RADIUS * REPEL_RADIUS;
  const REPEL_FORCE = 10;

  // Check mobile on mount
  useEffect(() => {
    const checkMobile = () => {
      setIsMobile(window.innerWidth < 768 || "ontouchstart" in window);
    };
    checkMobile();
    window.addEventListener("resize", checkMobile);
    return () => window.removeEventListener("resize", checkMobile);
  }, []);

  useEffect(() => {
    if (!containerRef.current) return;

    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x05050f, 0.002);
    sceneRef.current = scene;

    const camera = new THREE.PerspectiveCamera(
      75,
      window.innerWidth / window.innerHeight,
      0.1,
      2000,
    );
    camera.position.z = isMobile ? 600 : 600; // Push back on mobile for better view
    camera.lookAt(0, 0, 0);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({
      antialias: false,
      powerPreference: "high-performance",
      alpha: false,
    });
    renderer.setPixelRatio(
      Math.min(window.devicePixelRatio, isMobile ? 1.5 : 2),
    ); // Lower on mobile
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.setClearColor(0x05050f);
    containerRef.current.appendChild(renderer.domElement);
    rendererRef.current = renderer;

    // Geometry setup
    const geometry = new THREE.BufferGeometry();
    const positions = new Float32Array(particleCount * 3);

    const baseDim = Math.min(window.innerWidth, window.innerHeight);
    // Smaller sphere on mobile
    const R = isMobile
      ? baseDim * 0.35
      : baseDim > 1200
        ? baseDim * 0.28
        : baseDim * 0.42;

    for (let i = 0; i < particleCount; i++) {
      const polar = Math.acos(1 - (2 * (i + 0.5)) / particleCount);
      const azim = PHI * i;

      const x = Math.sin(polar) * Math.cos(azim) * R;
      const y = Math.sin(polar) * Math.sin(azim) * R;
      const z = Math.cos(polar) * R;

      positions[i * 3] = x;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = z;

      homePositionsRef.current[i * 3] = x;
      homePositionsRef.current[i * 3 + 1] = y;
      homePositionsRef.current[i * 3 + 2] = z;
      targetsRef.current[i * 3] = x;
      targetsRef.current[i * 3 + 1] = y;
      targetsRef.current[i * 3 + 2] = z;
    }

    geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));

    // Colors - brighter on mobile for visibility
    const colors = new Float32Array(particleCount * 3);
    for (let i = 0; i < particleCount; i++) {
      const hue = (i / particleCount) * 0.88 + 0.47;
      const color = new THREE.Color().setHSL(hue, 0.9, isMobile ? 0.6 : 0.7);
      colors[i * 3] = color.r;
      colors[i * 3 + 1] = color.g;
      colors[i * 3 + 2] = color.b;
    }
    geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));

    positionsRef.current = positions;
    geometryRef.current = geometry;

    const material = new THREE.PointsMaterial({
      size: isMobile ? 3 : 2.5, // Larger particles on mobile
      vertexColors: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      transparent: true,
      opacity: 0.9,
      sizeAttenuation: true,
    });

    const points = new THREE.Points(geometry, material);
    scene.add(points);
    pointsRef.current = points;

    // Animation loop
    let frameId: number;

    const animate = () => {
      frameId = requestAnimationFrame(animate);
      timeRef.current += 0.005;
      const time = timeRef.current;
      frameCountRef.current++;

      const positions = positionsRef.current;
      const targets = targetsRef.current;
      const velocities = velocitiesRef.current;
      const state = appStateRef.current;
      const points = pointsRef.current!;

      if (state === 0) {
        points.rotation.y += isMobile ? 0.002 : 0.003; // Slower on mobile
      }

      // Get pointer world position
      let pointerWorld = { x: 0, y: 0 };
      if (pointerRef.current.active && cameraRef.current) {
        const vec = new THREE.Vector3(
          (pointerRef.current.x / window.innerWidth) * 2 - 1,
          -(pointerRef.current.y / window.innerHeight) * 2 + 1,
          0.5,
        );
        vec.unproject(cameraRef.current);
        const dir = vec.sub(cameraRef.current.position).normalize();
        const distance = -cameraRef.current.position.z / dir.z;
        const pos = cameraRef.current.position
          .clone()
          .add(dir.multiplyScalar(distance));
        pointerWorld = { x: pos.x, y: pos.y };
      }

      const speed = state === 0 ? 0.025 : 0.03;
      const jitter = state === 0 ? 1.5 : 0;

      // Process particles
      for (let i = 0; i < particleCount; i++) {
        const idx = i * 3;

        let x = positions[idx];
        let y = positions[idx + 1];
        let z = positions[idx + 2];

        let tx = targets[idx];
        let ty = targets[idx + 1];
        let tz = targets[idx + 2];

        if (state === 0) {
          const cosY = Math.cos(points.rotation.y);
          const sinY = Math.sin(points.rotation.y);
          const rx = tx * cosY - tz * sinY;
          const rz = tx * sinY + tz * cosY;
          tx = rx;
          tz = rz;

          tx += Math.sin(time * 6 + i * 0.1) * jitter;
          ty += Math.cos(time * 7 + i * 0.1) * jitter;
          tz += Math.sin(time * 5 + i * 0.2) * jitter;
        }

        velocities[idx] += (tx - x) * speed;
        velocities[idx + 1] += (ty - y) * speed;
        velocities[idx + 2] += (tz - z) * speed;

        // Pointer interaction (Mouse or Touch)
        if (pointerRef.current.active) {
          const vec = new THREE.Vector3(x, y, z);
          vec.project(cameraRef.current!);

          const screenX = ((vec.x + 1) * window.innerWidth) / 2;
          const screenY = ((-vec.y + 1) * window.innerHeight) / 2;

          const dx = screenX - pointerRef.current.x;
          const dy = screenY - pointerRef.current.y;
          const distSq = dx * dx + dy * dy;

          if (distSq < REPEL_RADIUS_SQ && distSq > 1) {
            const dist = Math.sqrt(distSq);
            const force = (1 - dist / REPEL_RADIUS) * REPEL_FORCE;

            velocities[idx] += (dx / dist) * force * 0.5;
            velocities[idx + 1] -= (dy / dist) * force * 0.5;
            velocities[idx + 2] += (Math.random() - 0.5) * force * 0.3;
          }
        }

        velocities[idx] *= 0.9;
        velocities[idx + 1] *= 0.9;
        velocities[idx + 2] *= 0.9;

        positions[idx] += velocities[idx];
        positions[idx + 1] += velocities[idx + 1];
        positions[idx + 2] += velocities[idx + 2];
      }

      geometry.attributes.position.needsUpdate = true;
      renderer.render(scene, camera);
    };

    animate();

    const handleResize = () => {
      if (!cameraRef.current || !rendererRef.current) return;
      cameraRef.current.aspect = window.innerWidth / window.innerHeight;
      cameraRef.current.updateProjectionMatrix();
      rendererRef.current.setSize(window.innerWidth, window.innerHeight);
    };

    window.addEventListener("resize", handleResize);

    return () => {
      cancelAnimationFrame(frameId);
      geometry.dispose();
      renderer.dispose();
      window.removeEventListener("resize", handleResize);
      if (containerRef.current && renderer.domElement) {
        containerRef.current.removeChild(renderer.domElement);
      }
    };
  }, [particleCount, isMobile]);

  const formWord = useCallback(
    (phrase: string) => {
      if (!phrase.trim()) return;

      appStateRef.current = 1;
      setStatus("forming...");
      setShowReset(true);

      const canvas = document.createElement("canvas");
      // Use visual viewport for mobile accuracy
      const cW = Math.floor(window.innerWidth);
      const cH = Math.floor(window.innerHeight);
      canvas.width = cW;
      canvas.height = cH;

      const ctx = canvas.getContext("2d")!;

      // Word wrapping with mobile-aware limits
      const words = phrase.split(" ");
      const lines: string[] = [];
      let currentLine = "";
      // Shorter lines on mobile
      const maxChars = isMobile ? 8 : phrase.length > 25 ? 12 : 20;

      words.forEach((word) => {
        if ((currentLine + word).length > maxChars) {
          lines.push(currentLine.trim());
          currentLine = word + " ";
        } else {
          currentLine += word + " ";
        }
      });
      lines.push(currentLine.trim());

      // Mobile-responsive font sizing
      const longestLine = Math.max(...lines.map((l) => l.length));
      const fs = Math.min(
        (cW * (isMobile ? 0.9 : 0.8)) / (longestLine * 0.6),
        (cH * 0.5) / lines.length,
        isMobile ? 120 : 180, // Cap font size on mobile
      );

      ctx.fillStyle = "#fff";
      ctx.font = `900 ${fs}px Arial Black, Arial, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";

      const lineHeight = fs * 1.2;
      const totalHeight = lines.length * lineHeight;
      const startY = cH / 2 - totalHeight / 2 + lineHeight / 2;

      lines.forEach((line, i) => {
        ctx.fillText(line, cW / 2, startY + i * lineHeight);
      });

      const data = ctx.getImageData(0, 0, cW, cH).data;
      const points: { x: number; y: number }[] = [];

      // Adaptive sampling - coarser on mobile for performance
      const step = isMobile ? 4 : phrase.length > 30 ? 3 : 2;

      for (let y = 0; y < cH; y += step) {
        const rowOffset = y * cW * 4;
        for (let x = 0; x < cW; x += step) {
          if (data[rowOffset + x * 4 + 3] > 120) {
            points.push({
              x: x - cW / 2,
              y: -(y - cH / 2),
            });
          }
        }
      }

      // Shuffle
      for (let i = points.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [points[i], points[j]] = [points[j], points[i]];
      }

      const pCount = points.length || 1;
      for (let i = 0; i < particleCount; i++) {
        const pt = points[i % pCount];
        targetsRef.current[i * 3] = pt.x;
        targetsRef.current[i * 3 + 1] = pt.y;
        targetsRef.current[i * 3 + 2] = 0;
      }

      setTimeout(() => {
        appStateRef.current = 2;
        setStatus("touch to repel");
      }, 1500);
    },
    [particleCount, isMobile],
  );

  const resetSphere = useCallback(() => {
    appStateRef.current = 0;
    for (let i = 0; i < particleCount * 3; i++) {
      targetsRef.current[i] = homePositionsRef.current[i];
    }
    if (pointsRef.current) {
      pointsRef.current.rotation.y = 0;
    }
    setStatus("interactive sphere ready");
    setInputValue("");
    setShowReset(false);
  }, [particleCount]);

  // Touch handlers
  const handleTouchStart = (e: React.TouchEvent) => {
    const touch = e.touches[0];
    pointerRef.current = {
      x: touch.clientX,
      y: touch.clientY,
      active: true,
      isTouch: true,
    };

    // Long press detection for reset
    longPressTimer.current = setTimeout(() => {
      resetSphere();
    }, 800);
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    e.preventDefault(); // Prevent scrolling while interacting
    const touch = e.touches[0];
    pointerRef.current.x = touch.clientX;
    pointerRef.current.y = touch.clientY;

    // Cancel long press if moving
    if (longPressTimer.current) clearTimeout(longPressTimer.current);
  };

  const handleTouchEnd = () => {
    pointerRef.current.active = false;
    pointerRef.current.isTouch = false;
    if (longPressTimer.current) clearTimeout(longPressTimer.current);
  };

  // Mouse handlers
  const handleMouseMove = (e: React.MouseEvent) => {
    pointerRef.current = {
      x: e.clientX,
      y: e.clientY,
      active: true,
      isTouch: false,
    };
  };

  const handleMouseLeave = () => {
    pointerRef.current.active = false;
  };

  return (
    <div
      className={`relative w-full h-screen bg-[#05050f] overflow-hidden touch-none ${className}`}
    >
      <div ref={containerRef} className="absolute inset-0" />

      <div className="absolute top-4 left-4 text-cyan-400 font-mono text-xs md:text-sm tracking-wider uppercase pointer-events-none z-20">
        {status}
      </div>

      {/* Reset button for mobile (since double-tap zooms) */}
      {showReset && (
        <button
          onClick={resetSphere}
          className="absolute top-4 right-4 bg-white/10 hover:bg-white/20 text-white/80 text-xs px-3 py-1.5 rounded-full backdrop-blur-md transition-colors z-30 md:hidden"
        >
          Reset
        </button>
      )}

      <div className="absolute top-4 right-4 text-white/60 font-mono text-xs tracking-wider uppercase pointer-events-none hidden md:block">
        double-click to reset
      </div>

      {/* Interaction layer */}
      <div
        className="absolute inset-0 cursor-crosshair z-10 touch-none"
        onMouseMove={handleMouseMove}
        onMouseLeave={handleMouseLeave}
        onDoubleClick={resetSphere}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        style={{ touchAction: "none" }}
      />

      {/* Input - positioned for mobile keyboard */}
      <div className="absolute bottom-6 left-1/2 -translate-x-1/2 w-full max-w-md px-4 z-30 pb-safe">
        <input
          type="text"
          value={inputValue}
          onChange={(e) => {
            const val = e.target.value;
            setInputValue(val);
            if (val.trim()) formWord(val);
            else resetSphere();
          }}
          placeholder={isMobile ? "Type..." : inputPlaceholder}
          className="w-full bg-black/40 border border-white/20 rounded-full px-5 py-3 text-white placeholder-white/40 outline-none focus:border-cyan-500/50 focus:bg-black/60 transition-all font-light tracking-wide backdrop-blur-md text-sm md:text-base"
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck="false"
        />
      </div>
    </div>
  );
};

export default ParticleTextWebGL;
