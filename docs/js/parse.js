// Lecture d'une course à partir du texte d'une capture (OCR) ou d'un SMS collé.
// Pas d'IA : des règles simples, tolérantes aux erreurs de lecture.
// Formats connus (02/12/2026) :
//  - fiche de l'appli Comet : « Mission F… », « Le 4 novembre 2026 à 18:00 »,
//    puis l'adresse de départ et l'adresse d'arrivée, chacune terminée par « , FR » ;
//  - SMS d'assisteur à libellés : « Lieu de départ : », « Lieu de destination : »,
//    « Date : », « Heure : », « Numéro de commande : » ;
//  - SMS « trajet scolaire » : « Date du déplacement : », deux adresses dans l'ordre
//    (départ puis arrivée), « Km en charge (à titre indicatif) : », « Commande : ».
// Nouveau format : ajouter une règle ici et un exemple (fictif) dans tests/parse.test.mjs.
//
// Données personnelles : on n'extrait jamais le nom, le téléphone ni la date de naissance.

const MOIS = {
  janvier: 1, fevrier: 2, février: 2, mars: 3, avril: 4, mai: 5, juin: 6, juillet: 7,
  aout: 8, août: 8, septembre: 9, octobre: 10, novembre: 11, decembre: 12, décembre: 12,
};

const ASSISTEURS = [
  [/inter\s*mutuelles?\s*assistance|\bIMA\b/i, 'IMA'],
  [/europ\s*assistance/i, 'Europ Assistance'],
  [/mondial\s*assistance|allianz\s*(partners|travel)/i, 'Allianz Partners'],
  [/axa\s*assistance/i, 'AXA Assistance'],
  [/mutuaide/i, 'Mutuaide'],
  [/fid[ée]lia/i, 'Fidélia'],
  [/opteven/i, 'Opteven'],
  [/filassistance/i, 'Filassistance'],
  [/ressources\s*mutuelles|\bRMA\b/i, 'RMA'],
  [/matmut/i, 'Matmut'],
];

const VOIE = '(?:rue|avenue|av\\.|a[l1i]{1,2}[ée]e|boulevard|bd|chemin|route|rte|place|impasse|quai|rond-point|rond point|cours|square|esplanade|passage|mail|voie|sentier|promenade|parvis|lieu-dit|hameau|zac|za|zi|gare|a[ée]roport)';
const RE_VOIE = new RegExp(`(?:\\b\\d{1,4}\\s*(?:bis|ter)?\\s*,?\\s+)?\\b${VOIE}\\b.*`, 'i');
const RE_CP = /(?<![\d+])\b(\d{5})\b\s+([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ' -]*)/;
const LIAISON = /\b(de|du|des|la|le|les|l'|d'|de la|aux?)\s*$/i;

/** Nettoie une ligne lue par l'OCR : bords de cadre, icônes, espaces. */
function propre(l) {
  return l
    .replace(/[|‘’“”«»©®¢$#*_~]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function pad(n) { return String(n).padStart(2, '0'); }

function dateIso(j, m, a) {
  j = +j; m = +m; a = +a;
  if (a < 100) a += 2000;
  if (!(j >= 1 && j <= 31 && m >= 1 && m <= 12 && a >= 2024 && a <= 2100)) return '';
  return `${a}-${pad(m)}-${pad(j)}`;
}

function heure(h, m) {
  h = +h; m = +m;
  if (!(h >= 0 && h <= 23 && m >= 0 && m <= 59)) return '';
  return `${pad(h)}:${pad(m)}`;
}

/** Corrige les confusions courantes de l'OCR dans un nombre (O→0, l→1…). */
function chiffres(s) {
  return s.replace(/[Oo]/g, '0').replace(/[lI|]/g, '1').replace(/S/g, '5');
}

function trouverDate(lignes, texte) {
  // 1. Libellé explicite : « Date du déplacement : » ou « Date : », valeur sur la ligne ou la suivante
  for (let i = 0; i < lignes.length; i++) {
    const l = lignes[i];
    if (/naissance/i.test(l)) continue;
    if (/\bdate\b/i.test(l)) {
      for (const c of [l, lignes[i + 1] || '']) {
        if (/naissance/i.test(c)) continue;
        const m = c.match(/(\d{1,2})\s*[/.-]\s*(\d{1,2})\s*[/.-]\s*(\d{2,4})/);
        if (m) { const d = dateIso(m[1], m[2], m[3]); if (d) return d; }
      }
    }
  }
  // 2. Fiche Comet : « Le 4 novembre 2026 à 18:00 »
  const m2 = texte.match(/\b(\d{1,2})\s+(janvier|f[ée]vrier|mars|avril|mai|juin|juillet|ao[uû]t|septembre|octobre|novembre|d[ée]cembre)\s+(\d{4})/i);
  if (m2) {
    const mois = MOIS[m2[2].toLowerCase()] || MOIS[m2[2].toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')];
    const d = dateIso(m2[1], mois, m2[3]); if (d) return d;
  }
  // 3. N'importe quelle date jj/mm/aaaa qui n'est pas une date de naissance
  for (const l of lignes) {
    if (/naissance/i.test(l)) continue;
    const m = l.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    if (m) { const d = dateIso(m[1], m[2], m[3]); if (d) return d; }
  }
  return '';
}

function trouverHeure(lignes, texte) {
  const RE_H = /(\d{1,2})\s*[:hH.\-]\s*(\d{2})/;
  // 1. Libellé « Heure : » (l'OCR le lit parfois mal : Hewe, Four…), valeur sur la ligne ou la suivante
  for (let i = 0; i < lignes.length; i++) {
    if (/^\W*(heure|hewe|heur|four|houre)\b/i.test(lignes[i]) || /\bheure\s*:/i.test(lignes[i])) {
      for (const c of [lignes[i], lignes[i + 1] || '']) {
        const m = c.match(RE_H); if (m) { const h = heure(m[1], m[2]); if (h) return h; }
      }
    }
  }
  // 2. Comet : « Le 4 novembre 2026 à 18:00 »
  const m2 = texte.match(/\b\d{4}\s*[àa]\s*(\d{1,2})\s*[:hH.]\s*(\d{2})/);
  if (m2) { const h = heure(m2[1], m2[2]); if (h) return h; }
  // 3. « … au domicile » ou heure collée à l'adresse : « Baugé-en-Anjou à 09:00 »
  for (let i = 0; i < lignes.length; i++) {
    const l = lignes[i];
    if (/\b(lun|mar|mer|jeu|ven|sam|dim)\.?\b/i.test(l)) continue; // horodatage du SMS
    if (/domicile/i.test(l)) { const m = l.match(RE_H); if (m) { const h = heure(m[1], m[2]); if (h) return h; } }
    if (/\b\d{5}\b.*\s[àa]\s*$/.test(l)) {
      const m = (lignes[i + 1] || '').match(/^\W*(\d{1,2})\s*[:hH]\s*(\d{2})/);
      if (m) { const h = heure(m[1], m[2]); if (h) return h; }
    }
    const m = l.match(/\b\d{5}\b.*\s[àa]\s*(\d{1,2})\s*[:hH]\s*(\d{2})/);
    if (m) { const h = heure(m[1], m[2]); if (h) return h; }
  }
  return '';
}

function trouverRef(lignes, texte) {
  // Comet : « Mission F64393420AB_452909F » → F64393420AB
  let m = texte.match(/mission\s*:?\s*([A-Z@][0-9OoIl]{6,10}[A-Z]{0,3})/i);
  if (m) return normRef(m[1]);
  // SMS : « Numéro de commande : F64435302AF » ou « Commande : 202635570 »
  for (let i = 0; i < lignes.length; i++) {
    if (/commande/i.test(lignes[i])) {
      for (const c of [lignes[i].replace(/.*commande/i, ''), lignes[i + 1] || '']) {
        const r = c.match(/:?\s*([A-Z@]?[0-9OoIl]{6,12}[A-Z]{0,3})\b/);
        if (r && /\d{5}/.test(chiffres(r[1]))) return normRef(r[1]);
      }
    }
  }
  // Numéro de dossier au format assisteur, n'importe où : F + 8 chiffres + 2 lettres
  m = texte.match(/(?<![A-Z0-9])([F@][0-9]{8}[A-Z]{2})(?![A-Z0-9])/);
  if (m) return normRef(m[1]);
  return '';
}

function normRef(r) {
  r = r.replace(/^@/, 'F');
  const lettre = /^[A-Za-z]/.test(r) ? r[0].toUpperCase() : '';
  const reste = lettre ? r.slice(1) : r;
  const m = reste.match(/^([0-9OoIl]+)([A-Za-z]*)$/);
  if (!m) return r.toUpperCase();
  return lettre + chiffres(m[1]) + m[2].toUpperCase();
}

function trouverAssisteur(texte, ref) {
  for (const [re, nom] of ASSISTEURS) if (re.test(texte)) return nom;
  if (/^F\d{8}[A-Z]{2}$/.test(ref) && /452909F/.test(texte)) return 'IMA'; // code prestataire IMA du frère
  return '';
}

/** Repère les adresses : une ligne « code postal + ville », plus la voie (même ligne ou au-dessus). */
function trouverAdresses(lignes) {
  const adresses = [];
  for (let i = 0; i < lignes.length; i++) {
    const l = lignes[i];
    if (/naissance|t[ée]l[ée]phone|\+33/i.test(l)) continue;
    let cp = l.match(RE_CP);
    // code postal en fin de ligne, ville sur la ligne suivante : « …, 49570 » + « Mauges-sur-Loire »
    if (!cp) {
      const fin = l.match(/(?<![\d+])\b(\d{5})\s*$/);
      const suiv = (lignes[i + 1] || '').replace(/^[^A-Za-zÀ-ÿ]+/, '');
      if (!fin || !/^[A-Za-zÀ-ÿ]/.test(suiv)) continue;
      cp = [fin[0], fin[1], suiv];
      cp.index = fin.index;
    }
    let ville = cp[2];
    // ville coupée en fin de ligne : « 44800 SAINT- » + « HERBLAIN, FR »
    if (/-\s*$/.test(ville) && lignes[i + 1]) {
      ville = ville.replace(/\s*$/, '') + (lignes[i + 1].replace(/^[^A-Za-zÀ-ÿ]+/, '').match(/^[A-Za-zÀ-ÿ' -]+/) || [''])[0];
    }
    ville = ville.replace(/\s+[àa]\s*$/i, '').replace(/\s+[àa]\s+\d.*$/i, '')
      .replace(/\b(FR|FRANCE)\b.*$/i, '').replace(/[\s,'-]+$/, '').trim();
    if (!ville) continue;

    // Voie : texte avant le code postal sur la même ligne, sinon les lignes au-dessus
    const avant = l.slice(0, cp.index).replace(/^\W+/, '').replace(/[\s,-]+$/, '');
    let voie = '';
    const vMeme = avant.match(RE_VOIE);
    const prec = [lignes[i - 1] || '', lignes[i - 2] || ''];
    const vPrec = prec.map((p) => (/(lieu|date|heure|t[ée]l)\b.*:/i.test(p) || RE_CP.test(p) ? null : p.match(RE_VOIE)));
    if (vMeme) {
      voie = vMeme[0];
    } else if (vPrec[0]) {
      voie = vPrec[0][0];
      // voie coupée : « 2 Chemin de » + « Rigné, 49150 … »
      if (LIAISON.test(voie) && avant) voie += ' ' + avant;
    } else if (vPrec[1] && !RE_CP.test(prec[0])) {
      voie = vPrec[1][0] + (prec[0] && !/:/.test(prec[0]) ? ' ' + prec[0] : '');
    } else if (avant && /\d/.test(avant)) {
      voie = avant;
    }
    voie = voie
      .replace(/\(.*?\)/g, ' ')
      .replace(/\b\d*\s*(?:i|j|l|1)?(?:er|e|ème|eme)\s*[ée]tage\b/gi, ' ')
      .replace(/\b(bat|b[âa]timent|appt|appartement|porte|escalier|esc)\b.*?(?=\b\d{1,4}\s*(bis|ter)?\s*,?\s+\b(rue|avenue|all|bd|boulevard|chemin|route|place|impasse|quai)\b|$)/gi, ' ')
      .replace(/^[^\wÀ-ÿ]+/, '')
      .replace(/^[A-Za-zÀ-ÿ]\s+(?=\d)/, '') // icône lue comme une lettre : « Q 6 allée… »
      .replace(/[\s,-]+$/, '')
      .replace(/\s+/g, ' ')
      .replace(/\b(de|du) ia\b/gi, '$1 la') // « l » lu comme « i » : « de ia Corbinerie »
      .trim();
    adresses.push({ ligne: i, texte: (voie ? voie + ', ' : '') + cp[1] + ' ' + ville });
  }
  return adresses;
}

function trouverLieux(lignes) {
  const adresses = trouverAdresses(lignes);
  const iDep = lignes.findIndex((l) => /lieu\s+de\s+d[ée]part/i.test(l));
  const iDest = lignes.findIndex((l) => /lieu\s+de\s+destination|lieu\s+d'arriv[ée]e/i.test(l));
  // SMS à libellés : l'adresse qui suit chaque libellé
  if (iDep >= 0 && iDest > iDep) {
    const dep = adresses.find((a) => a.ligne > iDep && a.ligne < iDest);
    const arr = adresses.find((a) => a.ligne > iDest);
    if (dep && arr) return { depart: dep.texte, arrivee: arr.texte };
  }
  // Sinon : dans l'ordre (Comet, trajet scolaire)
  return { depart: adresses[0]?.texte || '', arrivee: adresses[1]?.texte || '' };
}

/**
 * Analyse le texte d'une capture.
 * Renvoie { source, ref, assisteur, date, heure, depart, arrivee, passagers, kmIndicatif, manquants }.
 */
export function analyser(brut) {
  const texte = (brut || '').normalize('NFC')
    // message transféré par WhatsApp : « [14:02, 02/12/2026] Nom: » n'est pas la date de la course
    .replace(/^\s*\[\d{1,2}:\d{2}(?::\d{2})?,\s*\d{1,2}\/\d{1,2}\/\d{2,4}\][^:\n]*:\s?/gm, '')
    // en-tête de transfert iOS / Android
    .replace(/^\s*(transféré|forwarded|message transféré)\s*:?\s*$/gim, '');
  const lignes = texte.split(/\r?\n/).map(propre).filter((l) => l.length > 0);
  const plat = lignes.join('\n');
  const comet = /tarif\s+pr[ée]fectoral|mission\s+[A-Z@]?\d{6}|,\s*FR\b/i.test(plat) && /\bmission\b/i.test(plat);
  const ref = trouverRef(lignes, plat);
  const { depart, arrivee } = trouverLieux(lignes);
  const pass = plat.match(/(\d+)\s*passag/i);
  let kmInd = '';
  const ik = lignes.findIndex((l) => /km\s+en\s+charge/i.test(l));
  if (ik >= 0) {
    const m = (lignes[ik] + ' ' + (lignes[ik + 1] || '')).match(/:\s*\W*(\d{1,4})\s*km/i);
    if (m) kmInd = +m[1];
  }
  const r = {
    source: comet ? 'Comet' : /lieu\s+de|commande|prestataire|trajet/i.test(plat) ? 'SMS' : 'Texte',
    ref,
    assisteur: trouverAssisteur(plat, ref),
    date: trouverDate(lignes, plat),
    heure: trouverHeure(lignes, plat),
    depart,
    arrivee,
    passagers: pass ? +pass[1] : '',
    kmIndicatif: kmInd,
  };
  r.manquants = ['date', 'heure', 'depart', 'arrivee'].filter((k) => !r[k]);
  return r;
}
