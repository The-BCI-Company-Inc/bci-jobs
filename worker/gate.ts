export const MAX_SHARE_CLOSED = 0.2;
export const RELEASE_AFTER_MILLISECONDS = 48 * 60 * 60 * 1000;
export const MISSES_TO_CLOSE = 2;
export const MAX_SHARE_REFUSED = 0.2;

export function allowedClosures(openCount: number): number {
  return Math.max(1, Math.floor(openCount * MAX_SHARE_CLOSED));
}

export function closingHeld(openCount: number, closing: number): boolean {
  return closing > allowedClosures(openCount);
}

export function feedRefused(postings: number, refused: number): boolean {
  return postings > 0 && refused / postings > MAX_SHARE_REFUSED;
}

export function publishHeld(previousOpen: number, nextOpen: number): boolean {
  return previousOpen > 0 && (previousOpen - nextOpen) / previousOpen > MAX_SHARE_CLOSED;
}

export function pastRelease(missingSince: string | null, now: string): boolean {
  return missingSince !== null && Date.parse(now) - Date.parse(missingSince) >= RELEASE_AFTER_MILLISECONDS;
}
