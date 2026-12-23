import type { ReactNode } from 'react'
import type { ArtName } from './art'

/*
 * The drawings on the Play tab. One hand: flat shapes in white and a softer white, one sunny yellow and navy lines, so
 * each works on all four colours in light and dark. Classes: w white, s soft white, y yellow, i navy; k a navy line, l a
 * white line. Which idea has which drawing is in art.ts.
 */

/** A baby's face: white, a curl on top. (x, y) is the centre, r the size. */
const Face = ({ x, y, r = 13, mood = 'happy' }: { x: number; y: number; r?: number; mood?: 'happy' | 'open' | 'sad' }) => (
  <g transform={`translate(${x} ${y}) scale(${r / 13})`}>
    <circle className="w" r="13" />
    <circle className="i" cx="-4.6" cy="-1.5" r="1.7" />
    <circle className="i" cx="4.6" cy="-1.5" r="1.7" />
    {mood === 'open' ? <ellipse className="i" cx="0" cy="5" rx="2.6" ry="3" /> : <path className="k" d={mood === 'sad' ? 'M-4 6.5q4-3.6 8 0' : 'M-4.4 3.6q4.4 4.4 8.8 0'} />}
    <path className="k" d="M0-13c-1 4 4 4.5 4 1.5" />
  </g>
)

const DRAWINGS: Record<ArtName, ReactNode> = {
  talk: (
    <>
      <path className="w" d="M8 14h28a6 6 0 0 1 6 6v12a6 6 0 0 1-6 6H22l-9 8v-8H8a6 6 0 0 1-6-6V20a6 6 0 0 1 6-6Z" />
      <path className="y" d="M34 30h22a6 6 0 0 1 6 6v10a6 6 0 0 1-6 6v7l-8-7H34a6 6 0 0 1-6-6V36a6 6 0 0 1 6-6Z" />
      <path className="k" d="M10 22h22M10 29h12M37 41h.01M45 41h.01M53 41h.01" />
    </>
  ),
  sounds: (
    <>
      <Face x={23} y={34} r={19} mood="open" />
      <path className="l" d="M47 24q6 9 0 19M54 18q10 15 0 31" />
    </>
  ),
  music: (
    <>
      <path className="w" d="M22 14 52 7v9l-30 7Z" />
      <path className="l" d="M23 16v31M51 9v31" />
      <ellipse className="y" cx="16" cy="48" rx="9" ry="7" transform="rotate(-18 16 48)" />
      <ellipse className="y" cx="44" cy="41" rx="9" ry="7" transform="rotate(-18 44 41)" />
    </>
  ),
  book: (
    <>
      <path className="s" d="M4 18h56v36H4Z" />
      <path className="w" d="M32 18C25 12 15 11 7 13v36c8-2 18-1 25 5 7-6 17-7 25-5V13c-8-2-18-1-25 5Z" />
      <path className="k" d="M32 18v35M14 23q6-1 11 1.500M14 31q6-1 11 1.5" />
      <circle className="y" cx="45" cy="25" r="5" />
      <path className="k" d="m39 40 5-6 4 4 3-3" />
    </>
  ),
  hug: (
    <>
      <path className="y" d="M32 57C12 44 5 34 5 23A13.5 13.5 0 0 1 32 17a13.5 13.5 0 0 1 27 6c0 11-7 21-27 34Z" />
      <Face x={32} y={31} r={14} />
    </>
  ),
  face: (
    <>
      <circle className="s" cx="42" cy="26" r="20" />
      <circle className="i" cx="36" cy="24" r="2" />
      <circle className="i" cx="47" cy="24" r="2" />
      <path className="k" d="M36 32q6 5 11 0" />
      <Face x={19} y={42} r={15} />
    </>
  ),
  mirror: (
    <>
      <rect className="y" x="28" y="44" width="8" height="18" rx="4" />
      <circle className="y" cx="32" cy="26" r="23" />
      <circle className="s" cx="32" cy="26" r="18" />
      <Face x={32} y={27} r={13} />
    </>
  ),
  rattle: (
    <>
      <path className="l thick" d="m30 34 17 17" />
      <circle className="w" cx="50" cy="54" r="7" />
      <circle className="y" cx="23" cy="26" r="17" />
      <path className="w" d="M7.5 21A17 17 0 0 0 9 36l27-22A17 17 0 0 0 23 9 17 17 0 0 0 7.5 21Z" />
      <path className="l" d="M46 9q6 5 7 12M52 3q8 6 9 16" />
    </>
  ),
  duck: (
    <>
      <path className="y" d="M5 33c6 3 12 4 17 1-4-4-5-9-3-14a13 13 0 0 1 25 2c1 5-1 9-3 11 9 0 15 3 15 9 0 9-9 14-25 14S6 51 5 33Z" transform="translate(-1 -6)" />
      <path className="w" d="m43 15 11 3-10 5Z" />
      <circle className="i" cx="35" cy="14" r="2.2" />
      <path className="k" d="M22 36q7 6 14 0" />
      <path className="s" d="M0 47q8-5 16 0t16 0 16 0 16 0v14H0Z" />
      <circle className="w" cx="8" cy="12" r="4" />
      <circle className="s" cx="16" cy="5" r="3" />
    </>
  ),
  toes: (
    <>
      <path className="w" d="M12 34c0-9 5-13 10-13s9 5 8 13c-1 7 1 10 0 16-1 5-4 8-9 8-6 0-9-9-9-24Z" />
      <path className="w" d="M52 34c0-9-5-13-10-13s-9 5-8 13c1 7-1 10 0 16 1 5 4 8 9 8 6 0 9-9 9-24Z" />
      <g className="y">
        <circle cx="28" cy="13" r="4.5" />
        <circle cx="20" cy="12" r="3.6" />
        <circle cx="13.5" cy="15" r="3.2" />
        <circle cx="8.5" cy="20" r="2.8" />
        <circle cx="36" cy="13" r="4.5" />
        <circle cx="44" cy="12" r="3.6" />
        <circle cx="50.5" cy="15" r="3.2" />
        <circle cx="55.5" cy="20" r="2.8" />
      </g>
    </>
  ),
  dance: (
    <>
      <circle className="w" cx="30" cy="13" r="8" />
      <path className="l thick" d="M30 24v17M30 27 15 18M30 27l16 6M30 41l-10 16M30 41l13 8-3 9" />
      <path className="y" d="M50 5v14a4.5 4 0 1 1-3-3.700V8l12-3v11a4.5 4 0 1 1-3-3.700V8Z" />
    </>
  ),
  look: (
    <>
      <path className="w" d="M3 32c8-13 18-19 29-19s21 6 29 19c-8 13-18 19-29 19S11 45 3 32Z" />
      <circle className="y" cx="32" cy="32" r="13" />
      <circle className="i" cx="32" cy="32" r="6.5" />
      <circle className="w" cx="35" cy="29" r="2.2" />
    </>
  ),
  point: (
    <>
      <path className="y" d="m50 4 3 8 8 .5-6.3 5.2 2.2 8.100L50 21.300l-6.9 4.5 2.2-8.100L39 12.500l8-.5Z" />
      <path className="w" d="M7 38 27 27l11-7a4.2 4.2 0 0 1 4.7 7L33 34h8a5 5 0 0 1 2 9.5 5 5 0 0 1-3 7.5 5 5 0 0 1-5 6H20L7 61Z" />
      <path className="k" d="M31 43h10M30 50.500h8" />
    </>
  ),
  tummy: (
    <>
      <path className="s" d="M3 48h58v8a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3Z" />
      <path className="w" d="M22 48c0-10 9-15 19-15s19 5 19 15Z" />
      <Face x={18} y={30} r={15} />
      <path className="l thick" d="m24 43 2 5" />
      <circle className="y" cx="57" cy="44" r="4" />
    </>
  ),
  eyelevel: (
    <>
      <path className="s" d="M0 49h64v8H0Z" />
      <path className="w" d="M1 49c0-10 7-14 15-14s17 5 17 14Z" />
      <Face x={18} y={30} r={14} />
      <circle className="y" cx="40" cy="26" r="4" />
      <circle className="y" cx="56" cy="26" r="4" />
      <circle className="y" cx="48" cy="34" r="11" />
      <path className="y" d="M39 49a9 7 0 0 1 18 0Z" />
      <circle className="i" cx="44" cy="32" r="1.6" />
      <circle className="i" cx="52" cy="32" r="1.6" />
      <path className="k" d="M45 38q3 2.5 6 0" />
    </>
  ),
  reach: (
    <>
      <path className="l" d="M6 5h52M18 5v9M46 5v7" />
      <path className="y" d="m18 11 2.9 6 6.5.9-4.7 4.5 1.2 6.5-5.9-3.1-5.9 3.1 1.2-6.5-4.7-4.5 6.5-.9Z" />
      <circle className="w" cx="46" cy="19" r="7" />
      <Face x={32} y={45} r={15} />
      <path className="l thick" d="M18 50 8 37M46 50l10-13" />
      <circle className="w" cx="8" cy="36" r="4" />
      <circle className="w" cx="56" cy="36" r="4" />
    </>
  ),
  move: (
    <>
      <Face x={32} y={16} r={12} />
      <path className="w" d="M22 31h20v12a10 10 0 0 1-20 0Z" />
      <path className="l thick" d="M23 34 9 25M41 34l14-9M27 50l-8 9M37 50l8 9" />
      <path className="y" d="M4 40l6-3v8ZM60 40l-6-3v8Z" />
    </>
  ),
  bounce: (
    <>
      <Face x={32} y={18} r={13} />
      <path className="w" d="M22 33h20v9a10 9 0 0 1-20 0Z" />
      <path className="y" d="M8 55q24-9 48 0v7H8Z" />
      <path className="l" d="M10 24v14m-5-5 5 5 5-5M54 38V24m-5 5 5-5 5 5" />
    </>
  ),
  peekaboo: (
    <>
      <Face x={32} y={28} r={21} />
      <path className="y" d="M8 30q24 9 48 0v24a5 5 0 0 1-5 5H13a5 5 0 0 1-5-5Z" />
      <path className="w" d="M10 29a6 6 0 0 1 12 0v5a6 6 0 0 1-12 0ZM42 29a6 6 0 0 1 12 0v5a6 6 0 0 1-12 0Z" />
      <path className="k" d="M18 46h.01M27 51h.01M38 47h.01M47 51h.01" />
    </>
  ),
  name: (
    <>
      <path className="l" d="M22 4v9M42 4v9" />
      <rect className="w" x="4" y="13" width="56" height="42" rx="8" />
      <path className="y" d="M4 27v-6a8 8 0 0 1 8-8h40a8 8 0 0 1 8 8v6Z" />
      <circle className="i" cx="17" cy="38" r="4.5" />
      <path className="i" d="M9 49a8 6 0 0 1 16 0Z" />
      <path className="k" d="M33 37h18M33 45h12" />
    </>
  ),
  toy: (
    <>
      <circle className="w" cx="18" cy="17" r="7" />
      <circle className="w" cx="46" cy="17" r="7" />
      <circle className="y" cx="18" cy="17" r="3.5" />
      <circle className="y" cx="46" cy="17" r="3.5" />
      <ellipse className="w" cx="32" cy="50" rx="15" ry="12" />
      <circle className="w" cx="32" cy="27" r="17" />
      <ellipse className="y" cx="32" cy="32" rx="8" ry="6" />
      <circle className="i" cx="26" cy="23" r="2" />
      <circle className="i" cx="38" cy="23" r="2" />
      <path className="k" d="M32 30v3m-3.5 1q3.5 3 7 0" />
    </>
  ),
  outofreach: (
    <>
      <path className="s" d="M2 50h60v7H2Z" />
      <Face x={14} y={37} r={12} />
      <path className="l thick" d="m24 46 9-1" />
      <path className="l dash" d="M36 38h7" />
      <circle className="y" cx="53" cy="41" r="9" />
      <path className="k" d="M45 39q8 5 16 1" />
    </>
  ),
  sit: (
    <>
      <path className="s" d="M4 54h56v6H4Z" />
      <Face x={32} y={18} r={14} />
      <path className="w" d="M21 34h22v13H21Z" />
      <path className="w" d="M12 54a6 6 0 0 1 6-8h28a6 6 0 0 1 6 8Z" />
      <path className="l thick" d="m22 37-8 7M42 37l8 7" />
      <circle className="y" cx="53" cy="41" r="6" />
    </>
  ),
  stand: (
    <>
      <path className="y" d="M42 20h6v40h-6Z" />
      <path className="y" d="M36 18h26v7H36Z" />
      <Face x={18} y={17} r={12} />
      <path className="w" d="M10 31h16v16H10Z" />
      <path className="l thick" d="M13 46v13M23 46v13M25 34l13-7" />
    </>
  ),
  wave: (
    <>
      <path className="w" d="M18 58c-6-8-11-15-13-21a4 4 0 0 1 7-3.500l5 6V15a4 4 0 0 1 8 0v14l1-21a4 4 0 0 1 8 0v21l2-18a4 4 0 0 1 8 .5l-1 20 3-11a4 4 0 0 1 7.5 1.500C51 38 48 50 41 58Z" />
      <path className="l" d="M51 6q7 5 8 13M56 0q7 6 8 12" />
      <path className="y" d="M17 55h25v7H17Z" />
    </>
  ),
  blocks: (
    <>
      <rect className="w" x="4" y="35" width="25" height="25" rx="5" />
      <rect className="y" x="34" y="35" width="25" height="25" rx="5" />
      <rect className="s" x="19" y="6" width="25" height="25" rx="5" />
      <path className="k" d="M12 52l4.5-10 4.5 10M13.5 49h6M43 42v11h4a3 3 0 0 0 0-5.500h-4 3.500a2.7 2.7 0 0 0 0-5.500ZM35.5 14.500a5.5 5.5 0 1 0 0 8" />
    </>
  ),
  bucket: (
    <>
      <path className="l" d="M10 30C10 6 40 6 40 30" />
      <path className="w" d="M4 29h42l-5 27a4 4 0 0 1-4 3H13a4 4 0 0 1-4-3Z" />
      <path className="y" d="M7 42h36l-2 9H9Z" />
      <path className="l" d="M56 6v28M51 6h10" />
      <path className="y" d="M50 33h12v14q-1 9-6 12-5-3-6-12Z" />
    </>
  ),
  blanket: (
    <>
      <rect className="y" x="21" y="12" width="22" height="26" rx="6" />
      <path className="w" d="M4 57c5-9 7-30 28-30s23 21 28 30c-6-4-9 3-14 0s-9 3-14 0-9 3-14 0-9 4-14 0Z" />
      <path className="k" d="M20 38h.01M30 34h.01M41 38h.01M26 46h.01M38 47h.01" />
      <path className="l" d="M53 9q5-6 9 0 0 4-5 6v3M57 24v.01" />
    </>
  ),
  feelings: (
    <>
      <Face x={20} y={24} r={18} />
      <circle className="y" cx="45" cy="43" r="17" />
      <circle className="i" cx="39" cy="41" r="2" />
      <circle className="i" cx="51" cy="41" r="2" />
      <path className="k" d="M39 51q6-5 12 0" />
    </>
  ),
  drum: (
    <>
      <path className="w" d="M8 29h48v22c0 5-11 9-24 9S8 56 8 51Z" />
      <ellipse className="y" cx="32" cy="29" rx="24" ry="9" />
      <path className="k" d="m9 38 11 19 11-18 12 18 12-19" />
      <path className="l thick" d="M29 25 14 5M36 25 52 6" />
    </>
  ),
  push: (
    <>
      <path className="l thick" d="M6 14h8l9 30h30" />
      <path className="w" d="M24 24h30v16H28Z" />
      <rect className="y" x="30" y="9" width="15" height="15" rx="3" />
      <circle className="y" cx="28" cy="53" r="7" />
      <circle className="y" cx="50" cy="53" r="7" />
      <circle className="i" cx="28" cy="53" r="2" />
      <circle className="i" cx="50" cy="53" r="2" />
    </>
  ),
  walk: (
    <>
      <path className="w" d="M4 22h15l5 9 12 4c5 2 7 4 7 9H4Z" />
      <path className="y" d="M3 43h41v7H3Z" />
      <path className="k" d="m24 31-5 3M29 33l-4 4" />
      <path className="l" d="M50 18h10M47 27h14M52 36h10" />
    </>
  ),
  helper: (
    <>
      <path className="l thick" d="M45 5 29 34" />
      <path className="y" d="m19 30 18 10-3 6L16 36Z" />
      <path className="w" d="m16 36 18 10-7 14L4 47Z" />
      <path className="k" d="m17 42-5 7M23 45l-5 8" />
      <path className="y" d="m52 38 2 5 5 2-5 2-2 5-2-5-5-2 5-2ZM14 8l2 5 5 2-5 2-2 5-2-5-5-2 5-2Z" />
    </>
  ),
  hat: (
    <>
      <ellipse className="s" cx="32" cy="47" rx="30" ry="9" />
      <path className="w" d="M14 46c0-24 6-34 18-34s18 10 18 34c-9 5-27 5-36 0Z" />
      <path className="y" d="M14 38c11 5 25 5 36 0v8c-9 5-27 5-36 0Z" />
      <circle className="y" cx="32" cy="11" r="6" />
    </>
  ),
  hide: (
    <>
      <Face x={42} y={21} r={16} />
      <path className="y" d="M4 9h30a4 4 0 0 1 4 4v28H8a4 4 0 0 1-4-4Z" />
      <path className="w" d="M2 36h40v11H2ZM5 47h7v14H5ZM32 47h7v14h-7Z" />
      <path className="k" d="M14 16v15M25 16v15" />
    </>
  ),
  tidy: (
    <>
      <circle className="s" cx="20" cy="19" r="10" />
      <rect className="w" x="33" y="8" width="17" height="17" rx="4" transform="rotate(14 41 16)" />
      <path className="y" d="M5 30h54l-5 27a4 4 0 0 1-4 3H14a4 4 0 0 1-4-3Z" />
      <path className="k" d="M14 41h36M16 50h32" />
    </>
  ),
  bubbles: (
    <>
      <circle className="s" cx="42" cy="20" r="17" />
      <circle className="s" cx="16" cy="18" r="10" />
      <circle className="s" cx="51" cy="47" r="8" />
      <path className="l" d="M33 14q3-5 8-5M11 15q2-3 5-3M47 45q1-2 4-2" />
      <circle className="ring" cx="24" cy="42" r="9" />
      <path className="l thick" d="m17 49-10 11" />
    </>
  ),
  spoon: (
    <>
      <path className="y" d="M5 33h54c0 15-11 26-27 26S5 48 5 33Z" />
      <path className="w" d="M3 29h58v7H3Z" />
      <path className="l thick" d="M41 29 53 8" />
      <ellipse className="w" cx="54" cy="7" rx="5" ry="7" transform="rotate(28 54 7)" />
      <path className="l" d="M16 21q-4-5 0-9t0-9M28 21q-4-5 0-9t0-9" />
    </>
  ),
  question: (
    <>
      <circle className="w" cx="32" cy="29" r="26" />
      <path className="w" d="m14 44-7 17 20-7Z" />
      <path className="k thick" d="M24 23a8 8 0 1 1 12 7c-3 2-4 3-4 7" />
      <circle className="y" cx="32" cy="45" r="4" />
    </>
  ),
  body: (
    <>
      <Face x={32} y={16} r={13} />
      <path className="w" d="M21 31h22v18H21Z" />
      <path className="l thick" d="M23 34 8 44M41 34l15 10M26 48v12M38 48v12" />
      <path className="y" d="M8 44m-5 0a5 5 0 1 0 10 0 5 5 0 1 0-10 0M56 44m-5 0a5 5 0 1 0 10 0 5 5 0 1 0-10 0" />
    </>
  ),
  car: (
    <>
      <path className="w" d="M3 38a6 6 0 0 1 5-6l7-1 7-12a5 5 0 0 1 4-2h14a5 5 0 0 1 4 2l7 12 6 1a6 6 0 0 1 5 6v8a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4Z" />
      <path className="i dim" d="M22 31l5-8h4v8ZM35 23h4l5 8h-9Z" />
      <circle className="y" cx="17" cy="49" r="8" />
      <circle className="y" cx="47" cy="49" r="8" />
      <circle className="i" cx="17" cy="49" r="2.5" />
      <circle className="i" cx="47" cy="49" r="2.5" />
    </>
  ),
  ball: (
    <>
      <circle className="w" cx="35" cy="32" r="23" />
      <path className="y" d="M35 9a23 23 0 0 1 21 14c-13 2-26-1-33-10a23 23 0 0 1 12-4ZM13 38c13-3 27 1 34 13a23 23 0 0 1-34-13Z" />
      <path className="l" d="M3 20h7M1 30h7M4 49h7" />
    </>
  ),
  buttons: (
    <>
      <rect className="w" x="5" y="14" width="54" height="40" rx="10" />
      <circle className="y" cx="20" cy="34" r="8" />
      <path className="k" d="M35 25h16M35 34h16M35 43h9" />
      <path className="l" d="M20 9V3M11 11 7 6M29 11l4-5" />
      <circle className="i" cx="20" cy="34" r="2.5" />
    </>
  ),
  dressup: (
    <>
      <path className="y" d="m6 34 4-26 12 14L32 4l10 18L54 8l4 26Z" />
      <path className="w" d="M6 34h52v9H6Z" />
      <circle className="w" cx="10" cy="8" r="4" />
      <circle className="w" cx="32" cy="5" r="4" />
      <circle className="w" cx="54" cy="8" r="4" />
      <path className="s" d="M12 47h40l5 14H7Z" />
    </>
  ),
  crayon: (
    <>
      <path className="s" d="M4 10h44v48H4Z" />
      <path className="k" d="M11 47c4-14 8 4 12-7s7 5 12-3" />
      <path className="y" d="M31 25 50 6l9 9-19 19Z" />
      <path className="w" d="m31 25 9 9-13 5ZM50 6l4-4 9 9-4 4Z" />
    </>
  ),
  puzzle: (
    <>
      <path className="w" d="M5 23h12a7 7 0 1 1 12 0h12v12a7 7 0 1 1 0 12v13H5Z" />
      <path className="y" d="M46 4h15v15a6 6 0 0 0 0 0H46v-5a5 5 0 1 0 0-6Z" />
    </>
  ),
  explore: (
    <>
      <circle className="s" cx="26" cy="26" r="21" />
      <circle className="ring big" cx="26" cy="26" r="20" />
      <path className="y" d="M26 34c-8 0-10-6-10-12 8 0 10 5 10 9 0-7 3-13 11-14 1 10-3 17-11 17Z" />
      <path className="k" d="M26 41V31" />
      <path className="l thick" d="m41 41 18 18" />
    </>
  ),
  door: (
    <>
      <path className="s" d="M10 54h7v7h-7ZM47 54h7v7h-7Z" />
      <rect className="w" x="5" y="5" width="54" height="51" rx="6" />
      <path className="k" d="M5 21h54" />
      <path className="y" d="M1 27h62v17H1Z" />
      <circle className="i" cx="32" cy="13" r="2.5" />
      <circle className="i" cx="32" cy="35.5" r="2.5" />
      <circle className="i" cx="32" cy="50" r="2.5" />
    </>
  ),
  box: (
    <>
      <Face x={32} y={18} r={14} />
      <path className="y" d="M8 30h48v26a4 4 0 0 1-4 4H12a4 4 0 0 1-4-4Z" />
      <path className="w" d="M8 30 1 41h16l6-11ZM56 30l7 11H47l-6-11Z" />
      <circle className="k" cx="22" cy="51" r="4" />
      <circle className="k" cx="42" cy="51" r="4" />
    </>
  ),
  friends: (
    <>
      <path className="s" d="M5 61c0-12 5-17 13-17s13 5 13 17ZM33 61c0-12 5-17 13-17s13 5 13 17Z" />
      <Face x={18} y={29} r={14} />
      <circle className="y" cx="46" cy="29" r="14" />
      <circle className="i" cx="41" cy="27.5" r="1.8" />
      <circle className="i" cx="51" cy="27.5" r="1.8" />
      <path className="k" d="M41 33q5 5 10 0M46 15v-5" />
    </>
  ),
  shapes: (
    <>
      <circle className="w" cx="18" cy="19" r="14" />
      <rect className="y" x="36" y="6" width="25" height="25" rx="4" />
      <path className="s" d="M32 33 49 61H15Z" />
    </>
  ),
  slide: (
    <>
      <path className="l thick" d="M12 60V14M24 60V14M12 26h12M12 37h12M12 48h12" />
      <path className="y" d="M22 14h8c3 24 11 37 32 37v9C36 60 24 44 22 14Z" />
      <circle className="w" cx="40" cy="23" r="7" />
      <path className="l thick" d="m39 32 7 9" />
    </>
  ),
  follow: (
    <>
      <circle className="y" cx="12" cy="19" r="8" />
      <circle className="w" cx="32" cy="24" r="7" />
      <circle className="w" cx="51" cy="28" r="6" />
      <path className="l thick" d="M12 31v14l-5 13M12 45l6 13M32 35v11l-4 12M32 46l5 12M51 38v9l-3 11M51 47l4 11" />
    </>
  ),
  count: (
    <>
      <circle className="w" cx="16" cy="19" r="14" />
      <circle className="y" cx="47" cy="19" r="14" />
      <circle className="s" cx="32" cy="46" r="15" />
      <path className="k thick" d="m12.5 15 4-3v14M42 15.500c1-5 10-4 9 1-.5 3-6 5-9 9h10M27.5 40.500c2-4 9-3 8.5 1 0 3-4 3.5-4 3.500s4.5.5 4.5 4c0 5-8 5.5-9.5 1.5" />
    </>
  ),
  steps: (
    <>
      <path className="w" d="M3 61V46h15V32h15V18h15V4h13v57Z" />
      <path className="y" d="M3 46h15v5H3ZM18 32h15v5H18ZM33 18h15v5H33ZM48 4h13v5H48Z" />
    </>
  ),
  dough: (
    <>
      <path className="y" d="M4 50c-1-13 9-15 13-15 2-10 21-11 25-1 9-2 19 4 18 16-9 7-47 7-56 0Z" />
      <rect className="w" x="13" y="8" width="38" height="14" rx="7" transform="rotate(-8 32 15)" />
      <path className="l thick" d="M8 19 3 20M56 11l5-1" />
      <path className="k" d="M22 45q4 3 8 0" />
    </>
  ),
  opposites: (
    <>
      <path className="y" d="M17 5 31 24h-8v33H11V24H3Z" />
      <path className="w" d="m47 59 11-15h-6V27H42v17h-6Z" />
    </>
  ),
  match: (
    <>
      <rect className="w" x="3" y="12" width="27" height="40" rx="5" />
      <rect className="w" x="34" y="12" width="27" height="40" rx="5" />
      <path className="y" d="m16.5 23 2.8 6 6.5.8-4.8 4.5 1.3 6.5-5.8-3.2-5.8 3.2 1.3-6.5-4.8-4.5 6.5-.8ZM47.5 23l2.8 6 6.5.8-4.8 4.5 1.3 6.5-5.8-3.2-5.8 3.2 1.3-6.5-4.8-4.5 6.5-.8Z" />
    </>
  ),
  outside: (
    <>
      <circle className="y" cx="48" cy="15" r="11" />
      <path className="w" d="M22 6 8 28h6L4 44h36L30 28h6Z" />
      <path className="s" d="M0 53q32-12 64 0v9H0Z" />
      <path className="k" d="M22 44v9" />
    </>
  ),
  places: (
    <>
      <path className="s" d="M3 52q29-10 58 0v9H3Z" />
      <path className="w" d="M32 4a19 19 0 0 1 19 19c0 13-19 32-19 32S13 36 13 23A19 19 0 0 1 32 4Z" />
      <circle className="y" cx="32" cy="23" r="9" />
    </>
  ),
  lights: (
    <>
      <rect className="w" x="17" y="3" width="30" height="58" rx="13" />
      <circle className="k" cx="32" cy="16" r="6" />
      <circle className="k" cx="32" cy="32" r="6" />
      <circle className="y" cx="32" cy="48" r="8" />
      <path className="l" d="M10 13H4M10 32H4M60 13h-6M60 32h-6" />
    </>
  ),
  tictactoe: (
    <>
      <rect className="w" x="4" y="4" width="56" height="56" rx="10" />
      <path className="k" d="M24 11v42M40 11v42M11 24h42M11 40h42" />
      <circle className="y" cx="32" cy="32" r="5.5" />
      <circle className="y" cx="49" cy="15" r="5" />
      <path className="k thick" d="m11 11 7 7m0-7-7 7M46 46l7 7m0-7-7 7" />
    </>
  ),
  time: (
    <>
      <path className="l thick" d="m14 54-5 7M50 54l5 7" />
      <circle className="y" cx="12" cy="13" r="8" />
      <circle className="y" cx="52" cy="13" r="8" />
      <circle className="w" cx="32" cy="34" r="25" />
      <path className="k thick" d="M32 20v15l9 5" />
    </>
  ),
  rhyme: (
    <>
      <path className="w" d="M9 26 11 5l12 9h18L53 5l2 21c0 20-9 33-23 33S9 46 9 26Z" />
      <circle className="i" cx="23" cy="31" r="2.6" />
      <circle className="i" cx="41" cy="31" r="2.6" />
      <path className="y" d="M28 39h8l-4 5Z" />
      <path className="k" d="M32 44q-4 6-8 1M32 44q4 6 8 1M14 38l-9-2M14 43l-8 2M50 38l9-2M50 43l8 2" />
    </>
  ),
  dice: (
    <>
      <rect className="w" x="3" y="22" width="36" height="36" rx="9" />
      <rect className="y" x="33" y="5" width="27" height="27" rx="7" transform="rotate(14 46 18)" />
      <g className="i">
        <circle cx="12.5" cy="31.5" r="3" />
        <circle cx="21" cy="40" r="3" />
        <circle cx="29.5" cy="48.5" r="3" />
        <circle cx="42" cy="13" r="2.5" />
        <circle cx="50" cy="23" r="2.5" />
      </g>
    </>
  ),
}

export function PlayArt({ name, className = '' }: { name: ArtName; className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={`play-art ${className}`} aria-hidden focusable="false">
      {DRAWINGS[name]}
    </svg>
  )
}
