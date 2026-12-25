/**
 * The URL as it was when the app first loaded.
 *
 * Supabase's browser client consumes auth tokens from the URL (and may clear
 * the hash) while it initialises, so auth landing pages keep this snapshot to
 * tell the difference between “arrived from an email link” and “opened the
 * route directly”. It is captured synchronously at module evaluation, before
 * the client's first network round-trip finishes.
 */
export const initialPageUrl: { search: string; hash: string } = (() => {
  if (typeof window === 'undefined') return { search: '', hash: '' };
  return { search: window.location.search, hash: window.location.hash };
})();
