/**
 * The spells' drawn icons for the skill bar: each fills its slot, a picture on a dark ground of its own colour, bold
 * enough to read at 35 pixels. Chosen by what the spell does (its description); one with no drawing keeps its emoji.
 */
const art = (id: string, light: string, dark: string, body: string) =>
  `<svg viewBox="0 0 36 36" width="100%" height="100%" aria-hidden="true" style="display:block"><defs><radialGradient id="sp-${id}" cx="50%" cy="50%" r="72%"><stop offset="0" stop-color="${light}"/><stop offset="1" stop-color="${dark}"/></radialGradient></defs><rect width="36" height="36" fill="url(#sp-${id})"/>${body}</svg>`;

/** Lines drawn twice: a wide soft one under, for the glow, and the line itself. */
const glow = (d: string, colour: string, core: string, w: number) =>
  `<g fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="${d}" stroke="${colour}" stroke-opacity="0.4" stroke-width="${w * 2.4}"/><path d="${d}" stroke="${core}" stroke-width="${w}"/></g>`;

// (three glyphs of no real alphabet in a line of writing, ruled above and below)
const GLYPHS = [
  'M7.5 10v16M4.3 13.5l3.2-3.5l3.2 3.5M4.5 20.5h6', // a stem under a peak, barred
  'M21.6 11.2a5 5 0 1 0 0 8.4M18 15.4h.01M18 20.6v5.4M15.4 23.4h5.2', // a crescent about a point, on a cross
  'M28.5 10l3.6 5.6l-3.6 5.6l-3.6-5.6zM28.5 21.2v4.8M25.4 26h6.2', // a lozenge on a foot
].join('');

const DRAWN: [RegExp, () => string][] = [
  [/\bread magic|\brunes?\b/, () => art('read', '#4a2a86', '#140a2c',
    `<path d="M3 5.6h30M3 30.4h30" stroke="#a98be8" stroke-opacity="0.75" stroke-width="1"/>${glow(GLYPHS, '#6fd6ff', '#e6fbff', 1.8)}`)],
  [/\bwind\b|\bwhisper/, () => art('wind', '#2c6d7d', '#0a1f28',
    glow('M4 13h16a4.2 4.2 0 1 0-4.2-4.2M4 18.5h23a4 4 0 1 1-4 4M4 24h11.5a3.6 3.6 0 1 1-3.6 3.6', '#8fe6f0', '#e9fdff', 2))],
  [/\bcurse|\bhex\b/, () => art('curse', '#4c5f1c', '#10160a',
    // (a grinning shadow)
    `<path d="M18 4.5c7.6 0 11.5 5.6 11.5 12.4c0 5.6-1.6 8.3-1.2 14.1l-3.5-2.8l-3.2 3.3l-3.6-3.3l-3.6 3.3l-3.2-3.3l-3.5 2.8c.4-5.800-1.200-8.500-1.200-14.100C6.500 10.100 10.400 4.500 18 4.500z" fill="#0b0d08" stroke="#a9cf45" stroke-width="1.200"/><path d="M10.500 12.500l6 3.200c-1.200 2.600-5.400 2-6-3.200zM25.500 12.500l-6 3.200c1.200 2.600 5.400 2 6-3.200z" fill="#d8ff62"/><path d="M10.800 20.200c4.400 2.600 10 2.600 14.400 0c-.8 5.200-13.600 5.200-14.400 0z" fill="#d8ff62"/><path d="M14.600 21.500v2.300M18 22v2.200M21.400 21.500v2.300" stroke="#0b0d08" stroke-width="1.100"/>`)],
  [/\bprismatic|multicolou?red|\brainbow/, () => art('prism', '#30365c', '#0b0d1c',
    // (a glass prism in the middle: a hair of white light in at its left face, out of its right one as a spray of colours)
    (() => {
      const hue = ['#ff4b4b', '#ff9d3a', '#ffe24a', '#4fdc6a', '#46b7ff', '#a566ff'], n = hue.length, face = (y: number) => 18 + 6.2 * (y - 12) / 11;
      const near = (i: number) => 16.2 + i * 2.6 / n, far = (i: number) => 11.5 + i * 16 / n; // (each colour's edge at the glass, and at the icon's)
      return hue.map((c, i) => `<path d="M${face(near(i)).toFixed(2)} ${near(i).toFixed(2)}L36 ${far(i).toFixed(2)}V${far(i + 1).toFixed(2)}L${face(near(i + 1)).toFixed(2)} ${near(i + 1).toFixed(2)}z" fill="${c}"/>`).join('')
        + '<path d="M18 12L24.200 23H11.800z" fill="#bcd8ff" fill-opacity="0.2"/>'
        + `<path d="M14.900 17.500L${face(near(0)).toFixed(2)} ${near(0)}L${face(near(n)).toFixed(2)} ${near(n).toFixed(2)}z" fill="#fff" fill-opacity="0.5"/>`
        + '<path d="M18 12L24.200 23H11.800z" fill="none" stroke="#eaf4ff" stroke-width="1.100" stroke-linejoin="round"/>'
        + '<path d="M0 21.500L14.900 17.500" stroke="#fff" stroke-width="0.700"/>';
    })())],
  [/\begg\b/, () => art('egg', '#8a4a17', '#231004',
    // (the white egg, its strength going up from it)
    `<path d="M18 2v4M7.500 5.500l2.300 3.300M28.500 5.500l-2.300 3.300M2.500 14l3.800 1.300M33.500 14l-3.800 1.300" stroke="#ffcf5e" stroke-width="2" stroke-linecap="round"/><path d="M18 8.500c5 0 9 7.400 9 13.200c0 6-4 9.800-9 9.800s-9-3.800-9-9.800c0-5.800 4-13.200 9-13.200z" fill="#fff6df" stroke="#ffcf5e" stroke-width="1.200"/><path d="M13 21.500l5-5l5 5M13 27l5-5l5 5" fill="none" stroke="#c8641c" stroke-width="2.200" stroke-linecap="round" stroke-linejoin="round"/>`)],
];

/** A spell's drawing, by its description ("Read magic - a cantrip to assist understanding magical runes"), or null. */
export function spellDrawing(desc: string): string | null {
  const d = desc.toLowerCase();
  return DRAWN.find(([re]) => re.test(d))?.[1]() ?? null;
}
