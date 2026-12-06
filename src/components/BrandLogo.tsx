import React, { useId } from 'react';

interface BrandLogoProps {
  size?: number;
  variant?: 'tile' | 'mark';
  className?: string;
}

/**
 * Synova · 星脑 Codex S-Link Logo (4-Layer Semantic Spectrum)
 * - sources (#f59e0b): bottom-left terminal anchor
 * - wiki    (#3b82f6): upper interlocking fold
 * - self    (#10b981): lower interlocking fold
 * - spaces  (#8b5cf6): top-right terminal anchor
 */
export function BrandLogo({
  size = 30,
  variant = 'tile',
  className = '',
}: BrandLogoProps) {
  const uid = useId().replace(/:/g, '');
  const bgId = `sb-bg-${uid}`;
  const strokeId = `sb-stroke-${uid}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      {variant === 'tile' && (
        <>
          <defs>
            <linearGradient
              id={bgId}
              x1="6"
              y1="2"
              x2="42"
              y2="46"
              gradientUnits="userSpaceOnUse"
            >
              <stop offset="0%" stopColor="#1a2438" />
              <stop offset="100%" stopColor="#0b1120" />
            </linearGradient>
            <linearGradient
              id={strokeId}
              x1="24"
              y1="0"
              x2="24"
              y2="48"
              gradientUnits="userSpaceOnUse"
            >
              <stop offset="0%" stopColor="#ffffff" stopOpacity="0.18" />
              <stop offset="100%" stopColor="#ffffff" stopOpacity="0.04" />
            </linearGradient>
          </defs>
          <rect
            x="0.75"
            y="0.75"
            width="46.5"
            height="46.5"
            rx="11.25"
            fill={`url(#${bgId})`}
            stroke={`url(#${strokeId})`}
            strokeWidth="1.5"
          />
        </>
      )}

      {/* Upper interlocking fold (wiki) */}
      <path
        d="M35.75 8.5H18A7.25 7.25 0 0 0 18 23H28.75A2.25 2.25 0 0 0 28.75 18.5H18A2.75 2.75 0 0 1 18 13H35.75A2.25 2.25 0 0 0 35.75 8.5Z"
        fill="#3b82f6"
      />
      {/* Lower interlocking fold (self) */}
      <path
        d="M12.25 39.5H30A7.25 7.25 0 0 0 30 25H19.25A2.25 2.25 0 0 0 19.25 29.5H30A2.75 2.75 0 0 1 30 35H12.25A2.25 2.25 0 0 0 12.25 39.5Z"
        fill="#10b981"
      />
      {/* Semantic terminal anchors (spaces & sources) */}
      <circle cx="35.75" cy="10.75" r="2.15" fill="#8b5cf6" />
      <circle cx="12.25" cy="37.25" r="2.15" fill="#f59e0b" />
    </svg>
  );
}
