// Shared Open Graph artwork (next/og, node runtime). Brand: Manrope, ivory, forest, deep forest.
// The wordmark is the official outlined SVG (never retyped); fonts are bundled OFL files in public/fonts.
/* eslint-disable @next/next/no-img-element -- next/og renders plain <img> only. */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ImageResponse } from 'next/og';

export const OG_SIZE = { width: 1200, height: 630 };
const C = { bg: '#F7F6F0', deep: '#173D30', forest: '#245C46', ink: '#19231F', ink2: '#3D4D46', mint: '#DCE9DF', line: 'rgba(25,35,31,0.12)' };
const SYMBOL = '<path d="M9.5 25.2A23 23 0 1 0 54.5 25.2"/><path d="M32 38V9M23.5 40 18.5 17M40.5 40l5-23"/>';

type Font = { name: string; data: ArrayBuffer; weight: 500 | 600; style: 'normal' };

async function assets(): Promise<{ fonts: Font[]; logo: string | null }> {
  const pub = join(process.cwd(), 'public');
  const load = async (f: string) => {
    try {
      const b = await readFile(join(pub, 'fonts', f));
      return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
    } catch {
      return null;
    }
  };
  const [m500, m600] = await Promise.all([load('Manrope-Medium.ttf'), load('Manrope-SemiBold.ttf')]);
  const fonts: Font[] = [];
  if (m500) fonts.push({ name: 'Manrope', data: m500, weight: 500, style: 'normal' });
  if (m600) fonts.push({ name: 'Manrope', data: m600, weight: 600, style: 'normal' });
  let logo: string | null = null;
  try {
    // Strip only the embedded C2PA metadata block for the data URI; the file on disk is untouched.
    const svg = (await readFile(join(pub, 'brand', 'openpalm-logo-light.svg'), 'utf8')).replace(/<metadata>[\s\S]*?<\/metadata>/, '');
    logo = `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
  } catch {
    logo = null;
  }
  return { fonts, logo };
}

function symbolUri(stroke: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="4 3 56 56"><g fill="none" stroke="${stroke}" stroke-width="6" stroke-linecap="round" stroke-linejoin="round">${SYMBOL}</g></svg>`;
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
}

function LogoRow({ logo, height }: { logo: string | null; height: number }) {
  return logo ? (
    <img src={logo} alt="OpenPalm" height={height} width={Math.round((height * 215.6) / 56)} />
  ) : (
    <img src={symbolUri(C.forest)} alt="OpenPalm" height={height} width={height} />
  );
}

export async function brandOg(): Promise<ImageResponse> {
  const { fonts, logo } = await assets();
  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', background: C.bg, padding: '72px 80px', fontFamily: 'Manrope' }}>
        <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', flex: 1 }}>
          <LogoRow logo={logo} height={44} />
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <span style={{ fontSize: 84, fontWeight: 600, color: C.deep, lineHeight: 1.02, letterSpacing: -2.7 }}>Private giving.</span>
            <span style={{ fontSize: 84, fontWeight: 600, color: C.deep, lineHeight: 1.02, letterSpacing: -2.7 }}>Public proof.</span>
            <span style={{ marginTop: 28, fontSize: 28, fontWeight: 500, color: C.ink2, lineHeight: 1.35, maxWidth: 820 }}>
              Back the causes you trust. Stay unnamed. Prove it happened.
            </span>
          </div>
          <span style={{ fontSize: 22, fontWeight: 500, color: C.forest }}>Nothing moves until named reviewers attest and the target is met.</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', width: 230 }}>
          <img src={symbolUri(C.forest)} alt="" width={210} height={210} />
        </div>
      </div>
    ),
    { ...OG_SIZE, fonts: fonts.length ? fonts : undefined },
  );
}

export async function campaignOg(c: { title: string; category: string; organizerName: string; coverImageUrl: string | null }): Promise<ImageResponse> {
  const { fonts, logo } = await assets();
  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', background: C.bg, fontFamily: 'Manrope' }}>
        <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', padding: '64px 72px', width: c.coverImageUrl ? 660 : 1200 }}>
          <LogoRow logo={logo} height={36} />
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <span style={{ fontSize: 24, color: C.forest, fontWeight: 600 }}>{c.category}</span>
            <span style={{ marginTop: 16, fontSize: c.title.length > 60 ? 50 : 60, fontWeight: 600, color: C.deep, lineHeight: 1.08, letterSpacing: -1.8 }}>{c.title}</span>
            <span style={{ marginTop: 24, fontSize: 26, fontWeight: 500, color: C.ink2 }}>Organised by {c.organizerName}</span>
          </div>
          <span style={{ fontSize: 22, fontWeight: 500, color: C.forest }}>Pledges stay in the giver&apos;s wallet until this cause is verified and funded.</span>
        </div>
        {c.coverImageUrl ? <img src={c.coverImageUrl} alt="" width={540} height={630} style={{ objectFit: 'cover', width: 540, height: 630 }} /> : null}
      </div>
    ),
    { ...OG_SIZE, fonts: fonts.length ? fonts : undefined },
  );
}
