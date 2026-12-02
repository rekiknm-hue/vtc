// Lecture du texte d'une capture d'écran, entièrement dans le téléphone (Tesseract, gratuit).
// Les fichiers du moteur (≈ 5 Mo) sont servis par l'appli elle-même et gardés en cache après la 1re lecture.
import { rgbaToGray, prepareForOcr } from './ocrcore.js';

let worker;

function chargerScript(src) {
  return new Promise((ok, ko) => {
    if (window.Tesseract) return ok();
    const s = document.createElement('script');
    s.src = src; s.onload = ok; s.onerror = () => ko(new Error('Moteur de lecture introuvable'));
    document.head.appendChild(s);
  });
}

async function moteur(progres) {
  if (worker) return worker;
  const base = new URL('./vendor/tesseract/', document.baseURI).href;
  await chargerScript(base + 'tesseract.min.js');
  worker = await window.Tesseract.createWorker('fra', 1, {
    workerPath: base + 'worker.min.js',
    corePath: base,
    langPath: base,
    gzip: true,
    logger: (m) => {
      if (progres && m.status === 'recognizing text') progres(Math.round(m.progress * 100));
    },
  });
  return worker;
}

async function imageVersCanvas(fichier) {
  const bmp = await createImageBitmap(fichier);
  const c = document.createElement('canvas');
  c.width = bmp.width; c.height = bmp.height;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bmp, 0, 0);
  const px = ctx.getImageData(0, 0, c.width, c.height);
  const gris = rgbaToGray(px.data, c.width, c.height);
  const p = prepareForOcr(gris, c.width, c.height);
  const out = document.createElement('canvas');
  out.width = p.w; out.height = p.h;
  const octx = out.getContext('2d');
  const img = octx.createImageData(p.w, p.h);
  for (let i = 0, j = 0; i < p.data.length; i++, j += 4) {
    img.data[j] = img.data[j + 1] = img.data[j + 2] = p.data[i];
    img.data[j + 3] = 255;
  }
  octx.putImageData(img, 0, 0);
  return out;
}

/** Fichier image → texte lu. progres(%) est appelé pendant la lecture. */
export async function lireCapture(fichier, progres) {
  const [w, canvas] = await Promise.all([moteur(progres), imageVersCanvas(fichier)]);
  const { data } = await w.recognize(canvas);
  return data.text;
}
