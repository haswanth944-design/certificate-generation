export function BrandMark({ className = 'w-7 h-7' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 36 36"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="cf-gold-mark" x1="4" y1="2" x2="32" y2="34" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#F5D47A" />
          <stop offset="50%" stopColor="#D4AF37" />
          <stop offset="100%" stopColor="#8C6820" />
        </linearGradient>
      </defs>
      {/* Hanging ribbons */}
      <path d="M13 21L10 33L14.5 30L17.5 33.5L18 22" fill="url(#cf-gold-mark)" opacity="0.88" />
      <path d="M23 21L26 33L21.5 30L18.5 33.5L18 22" fill="url(#cf-gold-mark)" opacity="0.72" />
      {/* Scalloped medallion seal */}
      <path
        d="M18 3L20.8 5.2L24.4 4.8L25.8 8.2L29.1 9.8L28.8 13.4L31 16.2L28.8 19L29.1 22.6L25.8 24.2L24.4 27.6L20.8 27.2L18 29.4L15.2 27.2L11.6 27.6L10.2 24.2L6.9 22.6L7.2 19L5 16.2L7.2 13.4L6.9 9.8L10.2 8.2L11.6 4.8L15.2 5.2L18 3Z"
        fill="url(#cf-gold-mark)"
      />
      <circle cx="18" cy="16.2" r="7.2" fill="#0D0B08" />
      <circle cx="18" cy="16.2" r="5.6" stroke="url(#cf-gold-mark)" strokeWidth="1.2" />
      {/* Stylized inner checkmark / star crest */}
      <path d="M15.2 16.3L17.2 18.2L21.1 14.1" stroke="#F5D47A" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
