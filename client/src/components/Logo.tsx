import { useId } from "react";

// Neara v1 原版双圆交叠 Logo（源自 Neara-v1.app / res/logo.svg）
export function Logo({ size = 28 }: { size?: number }) {
  const uid = useId().replace(/:/g, "");
  const bgId = `neara-bg-${uid}`;
  const clipId = `neara-clip-${uid}`;
  return (
    <svg className="logo" width={size} height={size} viewBox="0 0 120 120" fill="none" aria-hidden>
      <defs>
        <linearGradient id={bgId} x1="0" y1="0" x2="120" y2="120" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#1B1F2A" />
          <stop offset="100%" stopColor="#0C0E14" />
        </linearGradient>
        <clipPath id={clipId}>
          <circle cx="47" cy="60" r="24" />
        </clipPath>
      </defs>
      <rect width="120" height="120" rx="27" fill={`url(#${bgId})`} />
      <rect x="1" y="1" width="118" height="118" rx="26" stroke="rgba(255,255,255,0.14)" strokeWidth="1.5" />
      <circle cx="47" cy="60" r="24" fill="rgba(255,255,255,0.92)" />
      <circle cx="73" cy="60" r="24" fill="rgba(255,255,255,0.22)" stroke="rgba(255,255,255,0.58)" strokeWidth="2.2" />
      <circle cx="73" cy="60" r="24" fill="#0A84FF" clipPath={`url(#${clipId})`} />
    </svg>
  );
}
