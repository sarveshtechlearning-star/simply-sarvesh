import React from "react";

export const APP_TAGLINE = "Personal, work and UPSC, in one flow";

// One mark for the three sections: a briefcase (Work) with a heart (Personal),
// resting on an open book (UPSC). public/logo.svg is the same drawing on its
// dark tile, for the browser tab; keep the two in step.
export function BrandMark({ size = 36 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true">
      <path d="M18 13V10a3.5 3.5 0 0 1 3.5-3.5h5A3.5 3.5 0 0 1 30 10v3" fill="none" stroke="#8fb4ff" strokeWidth="3.2" />
      <rect x="8" y="12" width="32" height="18.5" rx="5" fill="#8fb4ff" />
      <path transform="translate(24 21.4)" d="M0 6.3C-5.2 2.7-7.3-.2-7.3-2.9-7.3-5.2-5.7-6.7-3.7-6.7-2.1-6.7-.7-5.9 0-4.5.7-5.9 2.1-6.7 3.7-6.7 5.7-6.7 7.3-5.2 7.3-2.9 7.3-.2 5.2 2.7 0 6.3Z" fill="#b3265f" />
      <path d="M4 33.2C11 32 18.5 33 24 37.2 29.5 33 37 32 44 33.2V39.5C37 38.3 29.5 39.3 24 43.5 18.5 39.3 11 38.3 4 39.5Z" fill="#ffc05c" />
    </svg>
  );
}

// Same hills as the Today header, tinted per section through CSS.
export function SectionHeader({ section, title, children }) {
  return (
    <header className="ucc-band">
      <svg viewBox="0 0 1000 120" preserveAspectRatio="none" aria-hidden="true">
        <path d="M0 70Q170 18 330 58T640 46T1000 34V120H0Z" opacity=".35" />
        <path d="M0 96Q220 48 450 88T1000 66V120H0Z" opacity=".55" />
      </svg>
      <div className="text">
        {section && section !== title && <p>{section}</p>}
        <h2>{title}</h2>
      </div>
      <div className="side">{children}</div>
    </header>
  );
}
