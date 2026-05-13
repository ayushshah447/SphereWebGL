"use client";
import { ParticleTextWebGL } from "@/components/ParticleTextWebGL";

export default function Home() {
  return (
    <ParticleTextWebGL
      particleCount={10000}
      inputPlaceholder="Type to form words..."
    />
  );
}
