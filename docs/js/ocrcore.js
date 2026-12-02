// Préparation de l'image avant la lecture (OCR).
// Fonctions pures (tableaux de pixels), utilisées dans le navigateur et dans les tests.
//
// Idée : le texte se détache de son fond local (bulle SMS, carte Comet).
// On retire le fond estimé par un flou large, puis on sépare texte / fond (méthode d'Otsu).
// Résultat : texte noir sur fond blanc, ce que Tesseract lit le mieux,
// que la capture soit en mode clair ou en mode sombre.

/** Redimensionne une image en niveaux de gris (interpolation bilinéaire). */
export function resizeGray(src, w, h, nw) {
  const nh = Math.round((h * nw) / w);
  const out = new Uint8ClampedArray(nw * nh);
  const sx = w / nw, sy = h / nh;
  for (let y = 0; y < nh; y++) {
    const fy = Math.min(h - 1, (y + 0.5) * sy - 0.5);
    const y0 = Math.max(0, Math.floor(fy)), y1 = Math.min(h - 1, y0 + 1), dy = fy - y0;
    for (let x = 0; x < nw; x++) {
      const fx = Math.min(w - 1, (x + 0.5) * sx - 0.5);
      const x0 = Math.max(0, Math.floor(fx)), x1 = Math.min(w - 1, x0 + 1), dx = fx - x0;
      const a = src[y0 * w + x0], b = src[y0 * w + x1], c = src[y1 * w + x0], d = src[y1 * w + x1];
      out[y * nw + x] = (a * (1 - dx) + b * dx) * (1 - dy) + (c * (1 - dx) + d * dx) * dy;
    }
  }
  return { data: out, w: nw, h: nh };
}

/** Convertit des pixels RGBA en niveaux de gris. */
export function rgbaToGray(rgba, w, h) {
  const g = new Uint8ClampedArray(w * h);
  for (let i = 0, j = 0; i < g.length; i++, j += 4) {
    g[i] = (rgba[j] * 299 + rgba[j + 1] * 587 + rgba[j + 2] * 114) / 1000;
  }
  return g;
}

/** Flou moyen de rayon r (image intégrale : rapide, quel que soit r). */
function boxBlur(g, w, h, r) {
  const ii = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      row += g[y * w + x];
      ii[(y + 1) * (w + 1) + x + 1] = ii[y * (w + 1) + x + 1] + row;
    }
  }
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const ya = Math.max(0, y - r), yb = Math.min(h, y + r + 1);
    for (let x = 0; x < w; x++) {
      const xa = Math.max(0, x - r), xb = Math.min(w, x + r + 1);
      const s = ii[yb * (w + 1) + xb] - ii[ya * (w + 1) + xb] - ii[yb * (w + 1) + xa] + ii[ya * (w + 1) + xa];
      out[y * w + x] = s / ((yb - ya) * (xb - xa));
    }
  }
  return out;
}

/** Seuil d'Otsu sur un histogramme de 256 cases. */
function otsu(hist) {
  let tot = 0, sum = 0;
  for (let i = 0; i < 256; i++) { tot += hist[i]; sum += i * hist[i]; }
  let wb = 0, sb = 0, best = -1, t = 128;
  for (let i = 0; i < 256; i++) {
    wb += hist[i]; if (!wb) continue;
    const wf = tot - wb; if (!wf) break;
    sb += i * hist[i];
    const mb = sb / wb, mf = (sum - sb) / wf, v = wb * wf * (mb - mf) ** 2;
    if (v > best) { best = v; t = i; }
  }
  return t;
}

/**
 * Prépare une image en niveaux de gris pour l'OCR.
 * Renvoie { data, w, h } : texte noir (0) sur fond blanc (255).
 */
export function prepareForOcr(gray, w, h, targetW = 1536) {
  const img = resizeGray(gray, w, h, targetW);
  const { data, w: W, h: H } = img;
  let mean = 0;
  for (let i = 0; i < data.length; i++) mean += data[i];
  mean /= data.length;
  const dark = mean < 128; // mode sombre : texte plus clair que son fond
  const bg = boxBlur(data, W, H, Math.round(W / 60));
  const diff = new Uint8ClampedArray(data.length);
  for (let i = 0; i < data.length; i++) {
    const d = dark ? data[i] - bg[i] : bg[i] - data[i];
    diff[i] = 128 + d * 2;
  }
  const hist = new Array(256).fill(0);
  for (let i = 0; i < diff.length; i++) hist[diff[i]]++;
  const t = Math.max(otsu(hist), 140); // le texte doit vraiment se détacher du fond
  const out = new Uint8ClampedArray(data.length);
  for (let i = 0; i < diff.length; i++) out[i] = diff[i] > t ? 0 : 255;
  return { data: out, w: W, h: H };
}
