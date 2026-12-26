// Logo/image normalisation in the renderer: any PNG/JPG/WebP/SVG of any size → a data URL ≤ budget chars,
// longest side ≤ max px, transparency kept (PNG, or WebP when PNG is too heavy). Never rejects for size.
const loadImg = src => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('BAD_IMAGE')); i.src = src; });
const enc = (c, type, q) => c.toDataURL(type, q);
export async function downscaleImage(dataUrl, { max = 1200, budget = 680000 } = {}) {
  const img = await loadImg(dataUrl);
  let w = img.naturalWidth || img.width || max, h = img.naturalHeight || img.height || max;
  if (/^data:image\/svg/.test(dataUrl) && (!img.naturalWidth || !img.naturalHeight)) { w = max; h = max; }
  const scale0 = Math.min(1, max / Math.max(w, h));
  for (const sc of [1, 0.75, 0.55, 0.4, 0.28]) {
    const s = scale0 * sc; const cw = Math.max(1, Math.round(w * s)), ch = Math.max(1, Math.round(h * s));
    const c = document.createElement('canvas'); c.width = cw; c.height = ch;
    const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.clearRect(0, 0, cw, ch); g.drawImage(img, 0, 0, cw, ch);
    // keep the original when it is already small and raster
    if (sc === 1 && scale0 === 1 && dataUrl.length <= budget && /^data:image\/(png|jpeg|webp);/.test(dataUrl)) return { dataUrl, width: cw, height: ch, resized: false };
    for (const [type, q] of [['image/png'], ['image/webp', 0.92], ['image/webp', 0.82]]) {
      const out = enc(c, type, q); if (out.startsWith('data:' + type) && out.length <= budget) return { dataUrl: out, width: cw, height: ch, resized: true };
    }
  }
  throw Object.assign(new Error('BAD_IMAGE'), { code: 'BAD_IMAGE' });
}
