import React from 'react';

export const APP_NAME = 'NDMA Jobs Portal';
export const LOGO = '/ndma_logo.png';
export const brandFont = { fontFamily: "'Plus Jakarta Sans', Inter, system-ui, sans-serif" } as const;

/** NDMA logo, optionally followed by the application name. */
export const Brand: React.FC<{ size?: number; showName?: boolean; className?: string; nameClass?: string }> = ({ size = 40, showName = true, className = '', nameClass = '' }) => (
  <div className={`flex items-center gap-3 min-w-0 ${className}`}>
    <img src={LOGO} alt="NDMA" width={size} height={size} className="shrink-0 rounded-full bg-white/95 p-0.5 object-contain" style={{ width: size, height: size }} />
    {showName && <span className={`font-extrabold leading-tight tracking-tight ${nameClass}`} style={brandFont}>{APP_NAME}</span>}
  </div>
);
