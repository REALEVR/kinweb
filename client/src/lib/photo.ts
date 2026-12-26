/**
 * Shrinks a chosen photo to a small square picture in the browser. Redrawing
 * it also drops everything hidden in the file, such as where it was taken.
 */
export async function shrinkPhoto(file: File, size = 320): Promise<string> {
  if (!file.type.startsWith("image/")) throw new Error("Choose a picture file.");
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode().catch(() => { throw new Error("We couldn't open that picture. Try a JPEG or PNG."); });
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext("2d");
    if (!ctx || !side) throw new Error("We couldn't open that picture. Try a JPEG or PNG.");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, size, size);
    // Faces sit above the middle of a tall photo, so crop from nearer the top.
    ctx.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 3, side, side, 0, 0, size, size);
    for (const quality of [0.85, 0.7, 0.5]) {
      const out = canvas.toDataURL("image/jpeg", quality);
      if (out.length <= 120_000) return out;
    }
    throw new Error("That picture is too detailed to store. Try another one.");
  } finally {
    URL.revokeObjectURL(url);
  }
}
