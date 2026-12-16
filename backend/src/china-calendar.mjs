export const DAY_MS = 24 * 60 * 60_000;
export const CHINA_OFFSET_HOURS = 8;
export const CHINA_OFFSET_MS = CHINA_OFFSET_HOURS * 60 * 60_000;

export function chinaDayIndex(timestamp) {
  return Math.floor((timestamp + CHINA_OFFSET_MS) / DAY_MS);
}
