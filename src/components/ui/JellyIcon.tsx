"use client";

import React from "react";
import { motion, useReducedMotion } from "framer-motion";

interface JellyIconProps {
  src: string;
  alt?: string;
  size?: number;
  active?: boolean;
  className?: string;
}

/**
 * Interactive 3D jelly icon with spring hover lift, subtle squash-and-stretch press,
 * and dark forest-green backlit halo when active (Torch-inspired tactile polish).
 */
export function JellyIcon({
  src,
  alt = "",
  size = 28,
  active = false,
  className = "",
}: JellyIconProps) {
  const prefersReduced = useReducedMotion();

  return (
    <motion.span
      className={`inline-flex shrink-0 items-center justify-center select-none ${className}`}
      whileHover={
        prefersReduced
          ? undefined
          : {
              scale: 1.14,
              y: -2,
              rotate: [-1.5, 1.5, 0],
              transition: { type: "spring", stiffness: 420, damping: 18 },
            }
      }
      whileTap={
        prefersReduced
          ? undefined
          : {
              scaleX: 1.08,
              scaleY: 0.88,
              transition: { type: "spring", stiffness: 520, damping: 20 },
            }
      }
    >
      <img
        src={src}
        alt={alt}
        width={size}
        height={size}
        loading="eager"
        decoding="async"
        className={`object-contain transition duration-200 ${
          active
            ? "scale-105 opacity-100 drop-shadow-[0_6px_14px_rgba(22,101,52,0.45)]"
            : "opacity-85 group-hover:opacity-100 group-hover:drop-shadow-[0_4px_10px_rgba(22,101,52,0.3)]"
        }`}
        style={{ width: size, height: size }}
      />
    </motion.span>
  );
}
