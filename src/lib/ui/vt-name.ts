// Plain helper (no 'use client'): server components call it while rendering.
/** A stable view-transition-name shared by a campaign's card and its page. */
export const vtName = (kind: 'cover' | 'title', slug: string) => `${kind}-${slug.replace(/[^a-z0-9-]/gi, '')}`.slice(0, 80);
