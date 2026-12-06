"use client";

import React, { useRef, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";

interface TiltStageProps {
  children: React.ReactNode;
  className?: string;
  showGlare?: boolean;
}

/**
 * Cursor-reactive 3D perspective stage with optional dynamic glass specular glare.
 */
export function TiltStage({
  children,
  className = "",
  showGlare = false,
}: TiltStageProps) {
  const ref = useRef<HTMLDivElement | null>(null);
  const prefersReduced = useReducedMotion();
  const [state, setState] = useState({
    rotateX: 0,
    rotateY: 0,
    scale: 1,
    gx: 50,
    gy: 30,
    hovered: false,
  });

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (prefersReduced || !ref.current) return;
    const rect = ref.current.getBoundingClientRect();
    const rx = (e.clientX - rect.left) / rect.width;
    const ry = (e.clientY - rect.top) / rect.height;
    const px = rx - 0.5;
    const py = ry - 0.5;
    setState({
      rotateX: Number((-py * 16).toFixed(2)),
      rotateY: Number((px * 20).toFixed(2)),
      scale: 1.03,
      gx: Math.round(rx * 100),
      gy: Math.round(ry * 100),
      hovered: true,
    });
  };

  const handleMouseLeave = () => {
    setState((prev) => ({
      ...prev,
      rotateX: 0,
      rotateY: 0,
      scale: 1,
      hovered: false,
    }));
  };

  return (
    <div
      ref={ref}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      className={`[perspective:1100px] ${className}`}
    >
      <motion.div
        animate={{
          rotateX: state.rotateX,
          rotateY: state.rotateY,
          scale: state.scale,
        }}
        transition={{ type: "spring", stiffness: 260, damping: 22 }}
        className="relative flex h-full w-full items-center justify-center [transform-style:preserve-3d]"
      >
        {children}

        {showGlare && state.hovered && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 rounded-[28px] transition-opacity duration-200"
            style={{
              background: `radial-gradient(circle 160px at ${state.gx}% ${state.gy}%, rgba(255,255,255,0.2), transparent 72%)`,
              transform: "translateZ(60px)",
            }}
          />
        )}
      </motion.div>
    </div>
  );
}
