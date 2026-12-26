/**
 * Profile pictures are small and stored with the profile, so they're covered
 * by the same privacy gate, erasure and merge rules as every other field, and
 * no picture has an address of its own that outlives them. The browser shrinks
 * a photo before sending it, which also strips its location data.
 */
export const MAX_PHOTO_CHARS = 120_000;

const PHOTO = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/;
const MAGIC: Record<string, (b: Buffer) => boolean> = {
  jpeg: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  png: (b) => b.subarray(0, 4).toString("latin1") === "\x89PNG",
  webp: (b) => b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP",
};

/** A picture we'll store: never a web address (which could track who looks). */
export function isStoredPhoto(v: string): boolean {
  if (v.length > MAX_PHOTO_CHARS) return false;
  const m = PHOTO.exec(v);
  return !!m && MAGIC[m[1]!]!(Buffer.from(m[2]!.slice(0, 24), "base64"));
}
