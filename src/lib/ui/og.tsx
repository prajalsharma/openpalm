// Shared Open Graph artwork (rendered by next/og at the edge or on the server).
import { ImageResponse } from 'next/og';

export const OG_SIZE = { width: 1200, height: 630 };
const C = { bg: '#faf9f6', ink: '#1d1f1a', ink2: '#4c4e48', accent: '#295c3d', on: '#fbfaf7', line: '#dfdeda' };

function Mark({ size = 56 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32">
      <rect width="32" height="32" rx="8" fill={C.accent} />
      <circle cx="16" cy="12.5" r="4.25" fill={C.on} />
      <path d="M7.5 17.5c2.2 4.4 5.2 6.5 8.5 6.5s6.3-2.1 8.5-6.5" fill="none" stroke={C.on} strokeWidth="2.4" strokeLinecap="round" />
    </svg>
  );
}

export function brandOg(): ImageResponse {
  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', background: C.bg, padding: 80, fontFamily: 'sans-serif' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 20 }}>
          <Mark />
          <span style={{ fontSize: 40, fontWeight: 600, color: C.ink, letterSpacing: -1 }}>OpenPalm</span>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
          <span style={{ fontSize: 76, fontWeight: 600, color: C.ink, lineHeight: 1.08, letterSpacing: -2, maxWidth: 960 }}>Private giving. Public proof.</span>
          <span style={{ fontSize: 32, color: C.ink2, maxWidth: 900, lineHeight: 1.35 }}>Milestone escrow for verified medical, emergency, community and humanitarian campaigns.</span>
        </div>
      </div>
    ),
    OG_SIZE,
  );
}

export function campaignOg(c: { title: string; category: string; organizerName: string; coverImageUrl: string | null }): ImageResponse {
  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', background: C.bg, fontFamily: 'sans-serif' }}>
        <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', padding: 64, width: c.coverImageUrl ? 640 : 1200 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
            <Mark size={44} />
            <span style={{ fontSize: 30, fontWeight: 600, color: C.ink }}>OpenPalm</span>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
            <span style={{ fontSize: 26, color: C.accent, fontWeight: 600 }}>{c.category}</span>
            <span style={{ fontSize: c.title.length > 60 ? 48 : 58, fontWeight: 600, color: C.ink, lineHeight: 1.1, letterSpacing: -1.5 }}>{c.title}</span>
            <span style={{ fontSize: 26, color: C.ink2 }}>Organized by {c.organizerName} · funds held in milestone escrow</span>
          </div>
        </div>
        {c.coverImageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={c.coverImageUrl} alt="" width={560} height={630} style={{ objectFit: 'cover', width: 560, height: 630 }} />
        ) : null}
      </div>
    ),
    OG_SIZE,
  );
}
