import React from "react";

// The one place the app's name lives in code (index.html repeats it for the
// browser tab). Google Drive folder names keep the older names on purpose: the
// app finds existing folders by it.
export const APP_NAME = "Simply Sarvesh";
export const APP_TAGLINE = "Personal, work and UPSC, in one flow";

// Three streams meeting in one: Personal, Work, UPSC.
export function BrandMark({ size = 34 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none" strokeWidth="5" strokeLinecap="round" aria-hidden="true">
      <path d="M8 7C8 22 24 20 24 33" stroke="#f08bb4" />
      <path d="M40 7C40 22 24 20 24 33" stroke="#ffc05c" />
      <path d="M24 7V42" stroke="#8fb4ff" />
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
