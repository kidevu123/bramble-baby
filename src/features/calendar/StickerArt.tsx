import type { ReactNode, SVGProps } from 'react'

/* The calendar's stickers: one hand, bold lines with one filled part each, so they read at 18 px in a week's column and at 40 px in the tray. */
const F = { fill: 'currentColor', stroke: 'none' } as const
const ART: Record<string, ReactNode> = {
  doctor: (
    <>
      <path d="M6 3v5a4 4 0 0 0 8 0V3M10 12v3a5 5 0 0 0 9 3v-3" />
      <circle cx="19" cy="12.5" r="2.5" {...F} />
    </>
  ),
  shots: (
    <>
      <path d="m4 20 4-4M14 4l6 6M17 7l-8.5 8.5-3-3L14 4" />
      <path d="m7 11 5 5 3-3-5-5Z" {...F} />
    </>
  ),
  visit: (
    <>
      <path d="M4 11 12 4l8 7v9H4Z" />
      <path d="M12 17.5c-2.6-1.6-3.6-2.9-3.6-4.2a1.9 1.9 0 0 1 3.6-.8 1.9 1.9 0 0 1 3.6.8c0 1.3-1 2.6-3.6 4.2Z" {...F} />
    </>
  ),
  work: (
    <>
      <path d="M4 8h16v11H4ZM9 8V5h6v3" />
      <path d="M4 11h16v3H4Z" {...F} />
    </>
  ),
  dinner: (
    <>
      <path d="M4 4v5a2 2 0 0 0 4 0V4M6 11v9M19 20V4c-2 1-3 4-3 8h3" />
      <circle cx="12" cy="16" r="1.8" {...F} />
    </>
  ),
  walk: (
    <>
      <path d="M4 5h3l1 7h12a8 8 0 0 0-8-8v8M9 12v3h9" />
      <circle cx="9" cy="19" r="2" {...F} />
      <circle cx="18" cy="19" r="2" {...F} />
    </>
  ),
  bath: (
    <>
      <path d="M3 12h18v2a5 5 0 0 1-5 5H8a5 5 0 0 1-5-5ZM6 19l-1 2M18 19l1 2" />
      <circle cx="9" cy="8" r="2" {...F} />
      <circle cx="14.5" cy="6" r="1.6" {...F} />
    </>
  ),
  play: (
    <>
      <path d="M4 12h8v8H4ZM12 12h8v8h-8Z" />
      <path d="m12 3 4.5 7h-9Z" {...F} />
    </>
  ),
  shop: (
    <>
      <path d="M3 4h3l2.5 11H18l2-8H7" />
      <circle cx="10" cy="19" r="1.8" {...F} />
      <circle cx="17" cy="19" r="1.8" {...F} />
    </>
  ),
  laundry: (
    <>
      <path d="M8 4 3 7l2 4 2-1v10h10V10l2 1 2-4-5-3a4 4 0 0 1-8 0Z" />
      <path d="M10 12h4v3h-4Z" {...F} />
    </>
  ),
  clean: (
    <>
      <path d="M8 10h7l1 10H7ZM9 10V6h4l3-2" />
      <circle cx="19" cy="4" r="1.3" {...F} />
      <circle cx="20" cy="8" r="1.3" {...F} />
      <path d="M9.5 14h4.5v3H9.5Z" {...F} />
    </>
  ),
  pharmacy: (
    <>
      <path d="m10 20-1-1a4.6 4.6 0 0 1 0-6.5l5-5a4.6 4.6 0 0 1 6.5 6.5l-5 5a4.6 4.6 0 0 1-5.5 1Z" transform="translate(-3 -1)" />
      <path d="m9 8.5 6.5 6.5 2-2a4.6 4.6 0 0 0-6.5-6.5Z" {...F} />
    </>
  ),
  call: (
    <>
      <path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a1 1 0 0 1-1 1C11 20 4 13 4 5a1 1 0 0 1 1-1Z" />
      <circle cx="17" cy="6" r="2" {...F} />
    </>
  ),
  car: (
    <>
      <path d="M4 16v-4l2-5h12l2 5v4ZM4 12h16" />
      <circle cx="8" cy="17" r="2" {...F} />
      <circle cx="16" cy="17" r="2" {...F} />
    </>
  ),
  cake: (
    <>
      <path d="M4 20v-7h16v7ZM12 13V8M4 16.5c2 1.5 3.3 1.5 5.3 0s3.4-1.5 5.4 0 3.3 1.5 5.3 0" />
      <path d="M12 3c1.4 1.5 1.8 2.2 1.8 3a1.8 1.8 0 0 1-3.6 0c0-.8.4-1.5 1.8-3Z" {...F} />
    </>
  ),
  date: (
    <>
      <path d="M5 4h6l-.6 5a2.4 2.4 0 0 1-4.8 0ZM8 12v7M5.5 19h5" />
      <path d="M17 17c-3-1.9-4-3.3-4-4.8a2.1 2.1 0 0 1 4-1 2.1 2.1 0 0 1 4 1c0 1.5-1 2.9-4 4.8Z" {...F} />
    </>
  ),
  gym: (
    <>
      <path d="M8 12h8M3 10v4M21 10v4" />
      <rect x="5" y="7" width="3" height="10" rx="1" {...F} />
      <rect x="16" y="7" width="3" height="10" rx="1" {...F} />
    </>
  ),
  rest: (
    <>
      <path d="M4 10h13v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5ZM17 11h1.5a2.5 2.5 0 0 1 0 5H17" />
      <path d="M8 3c1.5 1.5-1.5 2.5 0 4M13 3c1.5 1.5-1.5 2.5 0 4" />
      <path d="M6.5 13h8v2a3 3 0 0 1-3 3h-2a3 3 0 0 1-3-3Z" {...F} />
    </>
  ),
  // Not in the tray: an event with no sticker of its own.
  star: <path d="m12 4 2.4 5 5.6.8-4 3.9 1 5.5-5-2.6-5 2.6 1-5.5-4-3.9 5.6-.8Z" {...F} />,
}

export const hasSticker = (id: string | null) => Boolean(id && id in ART)

export function StickerArt({ id, ...rest }: { id: string | null } & Omit<SVGProps<SVGSVGElement>, 'id'>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden {...rest}>
      {ART[id ?? 'star'] ?? ART.star}
    </svg>
  )
}
