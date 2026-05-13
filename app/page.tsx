"use client";
import { ParticleTextWebGL } from "@/components/ParticleTextWebGL";
import dynamic from "next/dynamic";

// Disable SSR for canvas component
const ParticleTextVisualizer = dynamic(
  () => import("../components/ParticleTextVisualizer"),
  { ssr: false },
);

export default function Home() {
  return (
    <ParticleTextWebGL
      particleCount={10000}
      inputPlaceholder="Type to form words..."
    />
  );
}
