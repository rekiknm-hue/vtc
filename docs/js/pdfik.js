// Relevé IK en fichier PDF (jsPDF, fabriqué dans le téléphone).
// Mise en page sobre pour un contrôle : identité, véhicule, détail de chaque déplacement,
// calcul au barème, attestation signée.

// Les polices intégrées au PDF ne connaissent pas certains caractères : on les remplace.
const t = (s) => String(s ?? '').replace(/[  ]/g, ' ').replace(/→/g, '>').replace(/[’]/g, "'").replace(/[«»]/g, '"').replace(/×/g, 'x');

const C = {
  marine: [31, 58, 138], bleuClair: [236, 241, 254], ligne: [218, 222, 230], zebre: [248, 249, 251],
  encre: [17, 24, 39], gris: [107, 114, 128], orange: [194, 65, 12],
};

/**
 * d = {
 *   titre, periode: { libelle, du, au }, edite,
 *   beneficiaire: { nom, societe, siret }, vehicule: { modele, immat, cv }, compteur: { debut, fin, roules, partPro } | null,
 *   chiffres: { total, ik, cumul, cumulAu },
 *   repartition: [[libellé, nb, km]],
 *   lignes: [{ date, nature, ref, trajet, aller, course, retour, total }], totalKm,
 *   bareme: { tranche, lignes: [[tranche, formule]], debut: { au, km, ik }, fin: { au, km, ik, formule }, ik },
 *   notes: [texte]
 * }
 */
export async function pdfReleve(d) {
  const { jsPDF } = await import('../vendor/jspdf.js');
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const G = 14, D = 196, L = D - G, BAS = 278;
  let y = 0;
  const couleur = (c) => doc.setTextColor(...c);
  const fond = (c) => doc.setFillColor(...c);
  const trait = (c) => doc.setDrawColor(...c);
  const police = (style, taille) => { doc.setFont('helvetica', style); doc.setFontSize(taille); };
  const texte = (s, x, yy, o) => doc.text(t(s), x, yy, o);

  // ---------- En-tête ----------
  fond(C.marine); doc.rect(0, 0, 210, 30, 'F');
  couleur([255, 255, 255]); police('bold', 15); texte(d.titre, G, 13);
  police('normal', 10); texte(`Période : ${d.periode.libelle.startsWith('du ') ? d.periode.libelle : `${d.periode.libelle} (du ${d.periode.du} au ${d.periode.au})`}`, G, 21);
  police('bold', 9); texte('Barème kilométrique fiscal', D, 13, { align: 'right' });
  police('normal', 9); texte(`Véhicule ${d.vehicule.cv || '—'} CV · édité le ${d.edite}`, D, 21, { align: 'right' });
  y = 38;

  // ---------- Bénéficiaire / véhicule ----------
  const boite = (x, w, titre, paires) => {
    trait(C.ligne); doc.setLineWidth(0.3); doc.roundedRect(x, y, w, 32, 2, 2, 'S');
    police('bold', 8); couleur(C.marine); texte(titre.toUpperCase(), x + 4, y + 6);
    let yy = y + 12;
    for (const [k, v] of paires) {
      police('normal', 8.5); couleur(C.gris); texte(k, x + 4, yy);
      const vide = !v;
      police(vide ? 'italic' : 'bold', 9); couleur(vide ? C.orange : C.encre);
      texte(vide ? 'à compléter' : doc.splitTextToSize(t(v), w - 40)[0], x + 36, yy);
      yy += 5.2;
    }
  };
  const demi = (L - 6) / 2;
  boite(G, demi, 'Bénéficiaire', [['Nom', d.beneficiaire.nom], ['Société', d.beneficiaire.societe], ['SIRET', d.beneficiaire.siret], ['Adresse', d.beneficiaire.adresse]]);
  const cpt = d.compteur;
  boite(G + demi + 6, demi, 'Véhicule', [['Modèle', d.vehicule.modele], ['Immatriculation', d.vehicule.immat], ['Puissance fiscale', d.vehicule.cv ? `${d.vehicule.cv} CV` : ''],
    ['Compteur', cpt ? `${cpt.debut.toLocaleString('fr-FR')} > ${cpt.fin.toLocaleString('fr-FR')} km` : '']]);
  y += 40;

  // ---------- Chiffres clés ----------
  const kpi = [['Km professionnels de la période', d.chiffres.total], ['Indemnités de la période', d.chiffres.ik], [`Km cumulés au ${d.chiffres.cumulAu}`, d.chiffres.cumul]];
  const wk = (L - 8) / 3;
  kpi.forEach(([k, v], i) => {
    const x = G + i * (wk + 4);
    fond(i === 1 ? C.marine : C.bleuClair); doc.roundedRect(x, y, wk, 20, 2, 2, 'F');
    police('normal', 8); couleur(i === 1 ? [255, 255, 255] : C.gris); texte(k, x + 4, y + 7);
    police('bold', 14); couleur(i === 1 ? [255, 255, 255] : C.marine); texte(v, x + 4, y + 15.5);
  });
  y += 28;

  // ---------- Tableaux ----------
  const titre = (s) => { police('bold', 10.5); couleur(C.marine); texte(s, G, y); y += 2; trait(C.marine); doc.setLineWidth(0.5); doc.line(G, y, D, y); y += 5; };
  const nouvellePage = () => { doc.addPage(); y = 18; };

  // Répartition
  titre('Répartition par origine');
  const colsR = [[G, 'Origine', 'left'], [G + 120, 'Nombre', 'right'], [D - 2, 'Km', 'right']];
  police('bold', 8.5); couleur(C.gris); colsR.forEach(([x, s, a]) => texte(s, a === 'right' ? x : x + 2, y, { align: a })); y += 2;
  trait(C.ligne); doc.setLineWidth(0.2); doc.line(G, y, D, y); y += 4.5;
  d.repartition.forEach(([k, n, v], i) => {
    const dernier = i === d.repartition.length - 1;
    if (dernier) { fond(C.bleuClair); doc.rect(G, y - 3.8, L, 5.6, 'F'); }
    police(dernier ? 'bold' : 'normal', 9); couleur(C.encre);
    texte(k, G + 2, y); texte(String(n), G + 120, y, { align: 'right' }); texte(v, D - 2, y, { align: 'right' });
    y += 5.8;
  });
  y += 5;

  // Détail
  titre('Détail des déplacements professionnels');
  const cols = [
    { x: G + 1.5, w: 17, l: 'Date' }, { x: G + 19, w: 20, l: 'Nature' }, { x: G + 40, w: 22, l: 'N° dossier' },
    { x: G + 63, w: 66, l: 'Trajet' },
    { x: D - 41, l: 'Aller', a: 'right' }, { x: D - 28, l: 'Course', a: 'right' }, { x: D - 15, l: 'Retour', a: 'right' }, { x: D - 1.5, l: 'Total', a: 'right' },
  ];
  const enTete = () => {
    fond(C.marine); doc.rect(G, y - 4, L, 6.5, 'F');
    police('bold', 8); couleur([255, 255, 255]);
    cols.forEach((c) => texte(c.l, c.x, y, { align: c.a || 'left' }));
    y += 6;
  };
  enTete();
  if (!d.lignes.length) { police('italic', 9); couleur(C.gris); texte('Aucun déplacement sur la période.', G + 2, y); y += 7; }
  d.lignes.forEach((l, i) => {
    police('normal', 8);
    const trajet = doc.splitTextToSize(t(l.trajet), 66);
    const ref = doc.splitTextToSize(t(l.ref || ''), 22);
    const h = Math.max(trajet.length, ref.length, 1) * 3.6 + 2.4;
    if (y + h > BAS) { nouvellePage(); enTete(); }
    if (i % 2) { fond(C.zebre); doc.rect(G, y - 3.6, L, h, 'F'); }
    couleur(C.encre); police('normal', 8);
    texte(l.date, cols[0].x, y); texte(l.nature, cols[1].x, y); doc.text(ref, cols[2].x, y); doc.text(trajet, cols[3].x, y);
    texte(l.aller, cols[4].x, y, { align: 'right' }); texte(l.course, cols[5].x, y, { align: 'right' }); texte(l.retour, cols[6].x, y, { align: 'right' });
    police('bold', 8); texte(l.total, cols[7].x, y, { align: 'right' });
    y += h;
  });
  if (y + 7 > BAS) nouvellePage();
  fond(C.bleuClair); doc.rect(G, y - 3.6, L, 6, 'F');
  police('bold', 9); couleur(C.marine); texte('Total de la période', G + 2, y + 0.4); texte(d.totalKm, D - 1.5, y + 0.4, { align: 'right' });
  y += 11;

  // ---------- Calcul au barème ----------
  if (y + 62 > BAS) nouvellePage();
  titre(`Calcul des indemnités (barème fiscal, véhicule de ${d.bareme.cv || '5 CV'})`);
  d.bareme.lignes.forEach(([tr, f], i) => {
    const actif = i + 1 === d.bareme.tranche;
    if (actif) { fond(C.bleuClair); doc.rect(G, y - 3.8, L, 5.6, 'F'); }
    police(actif ? 'bold' : 'normal', 9); couleur(actif ? C.marine : C.encre);
    texte(tr, G + 2, y); texte(f, G + 95, y);
    if (actif) texte('tranche applicable', D - 2, y, { align: 'right' });
    y += 5.8;
  });
  police('italic', 7.5); couleur(C.gris); texte("La tranche s'applique à la totalité des kilomètres de l'année (et non par paliers).", G + 2, y); y += 7;
  police('normal', 9); couleur(C.encre);
  const ligneCalc = (k, v, gras) => { police(gras ? 'bold' : 'normal', 9); couleur(gras ? C.marine : C.encre); texte(k, G + 2, y); texte(v, D - 2, y, { align: 'right' }); y += 5.6; };
  ligneCalc(`IK de l'année au ${d.bareme.fin.au} : ${d.bareme.fin.km} (${d.bareme.fin.formule})`, d.bareme.fin.ik);
  ligneCalc(`moins IK de l'année au ${d.bareme.debut.au} : ${d.bareme.debut.km}`, d.bareme.debut.ik);
  trait(C.ligne); doc.setLineWidth(0.2); doc.line(G, y - 3.4, D, y - 3.4);
  ligneCalc('Indemnités kilométriques de la période', d.bareme.ik, true);
  y += 4;

  // ---------- Méthode ----------
  police('normal', 7.5); couleur(C.gris);
  for (const n of d.notes) {
    const l = doc.splitTextToSize(t(n), L);
    if (y + l.length * 3.4 > BAS) nouvellePage();
    doc.text(l, G, y); y += l.length * 3.4 + 1.2;
  }
  y += 4;

  // ---------- Attestation ----------
  if (y + 46 > BAS) nouvellePage();
  trait(C.marine); doc.setLineWidth(0.4); doc.roundedRect(G, y, L, 44, 2, 2, 'S');
  police('bold', 9); couleur(C.marine); texte('ATTESTATION', G + 4, y + 6);
  police('normal', 8.5); couleur(C.encre);
  const att = doc.splitTextToSize(t(`Je soussigné(e) ${d.beneficiaire.nom || '[nom à compléter dans la fiche superviseur]'}, certifie sur l'honneur l'exactitude des déplacements professionnels figurant sur ce relevé, effectués avec le véhicule désigné ci-dessus, dont je dispose à titre personnel.`), L - 8);
  doc.text(att, G + 4, y + 12);
  const champ = (lib, val, x, yy) => {
    police('normal', 8.5); couleur(C.gris); texte(lib, x, yy);
    police(val ? 'bold' : 'normal', 9); couleur(val ? C.encre : C.gris); texte(val || '..............................', x + doc.getTextWidth(t(lib)) + 2, yy);
  };
  champ('Fait à :', d.faitA, G + 4, y + 27);
  champ('Le :', d.faitLe, G + 4, y + 34);
  police('normal', 8.5); couleur(C.gris); texte('Signature :', G + 112, y + 22);
  const sx = G + 112, sy = y + 24, sw = 66, sh = 17;
  trait(C.ligne); doc.setLineWidth(0.3); doc.rect(sx, sy, sw, sh);
  if (d.signature) {
    try {
      const p = doc.getImageProperties(d.signature);
      const k = Math.min((sw - 2) / p.width, (sh - 2) / p.height);
      const w = p.width * k, h = p.height * k;
      doc.addImage(d.signature, 'PNG', sx + (sw - w) / 2, sy + (sh - h) / 2, w, h, 'signature', 'FAST');
    } catch { /* image illisible : le cadre reste vide */ }
  }

  // ---------- Pied de page ----------
  const nb = doc.getNumberOfPages();
  for (let i = 1; i <= nb; i++) {
    doc.setPage(i);
    trait(C.ligne); doc.setLineWidth(0.2); doc.line(G, 287, D, 287);
    police('normal', 7); couleur(C.gris);
    texte(`Relevé IK · ${d.beneficiaire.nom || ''} · ${d.periode.libelle}`, G, 291);
    texte(`Page ${i} / ${nb}`, D, 291, { align: 'right' });
  }
  return doc.output('blob');
}

/**
 * Récap mensuel d'un chauffeur (montants dus, HT).
 * d = { mois, edite, emetteur: { nom, societe, siret }, chauffeur: { nom, societe, siret, immat },
 *       lignes: [{ date, heure, ref, trajet, detail, creneau, km, approche, montant, annulee }], totaux: { nb, km, montant }, tarifs }
 */
export async function pdfRecapChauffeur(d) {
  const { jsPDF } = await import('../vendor/jspdf.js');
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'landscape' });
  const G = 12, D = 285, L = D - G, BAS = 192;
  const couleur = (c) => doc.setTextColor(...c);
  const fond = (c) => doc.setFillColor(...c);
  const trait = (c) => doc.setDrawColor(...c);
  const police = (style, taille) => { doc.setFont('helvetica', style); doc.setFontSize(taille); };
  const texte = (s, x, yy, o) => doc.text(t(s), x, yy, o);
  const fr14 = (s) => String(s || '').replace(/^(\d{3})(\d{3})(\d{3})(\d{5})$/, '$1 $2 $3 $4');

  fond(C.marine); doc.rect(0, 0, 297, 26, 'F');
  couleur([255, 255, 255]); police('bold', 15); texte('RÉCAPITULATIF MENSUEL DES COURSES', G, 12);
  police('normal', 10); texte(`${d.chauffeur.nom} · ${d.mois}`, G, 20);
  police('normal', 9); texte(`${d.tva ? 'Montants HT + TVA 10 %' : 'Montants HT, sans TVA'} · édité le ${d.edite}`, D, 12, { align: 'right' });
  let y = 34;

  const boite = (x, w, titre, paires) => {
    trait(C.ligne); doc.setLineWidth(0.3); doc.roundedRect(x, y, w, 24, 2, 2, 'S');
    police('bold', 8); couleur(C.marine); texte(titre.toUpperCase(), x + 4, y + 6);
    let yy = y + 11.5;
    for (const [k, v] of paires) {
      police('normal', 8.5); couleur(C.gris); texte(k, x + 4, yy);
      police(v ? 'bold' : 'italic', 9); couleur(v ? C.encre : C.orange); texte(v || 'à compléter', x + 32, yy);
      yy += 5;
    }
  };
  const w3 = (L - 8) / 3;
  boite(G, w3, 'Donneur d\'ordre', [['Nom', d.emetteur.nom], ['Société', d.emetteur.societe], ['SIRET', fr14(d.emetteur.siret)]]);
  boite(G + w3 + 4, w3, 'Chauffeur', [['Nom', d.chauffeur.nom], ['Société', d.chauffeur.societe], ['SIRET', fr14(d.chauffeur.siret)]]);
  const x3 = G + 2 * (w3 + 4);
  fond(C.marine); doc.roundedRect(x3, y, w3, 24, 2, 2, 'F');
  police('normal', 8.5); couleur([255, 255, 255]);
  texte(d.totaux.peages ? `Montant estimé pour le mois (${d.tva ? 'TTC' : 'HT'} + péages)` : d.tva ? 'Montant estimé pour le mois (TTC)' : 'Montant estimé pour le mois (HT, sans TVA)', x3 + 4, y + 7);
  police('bold', 18); texte(d.totaux.peages ? d.totaux.general : d.tva ? d.totaux.ttc : d.totaux.montant, x3 + 4, y + 17);
  police('normal', 8.5); texte(`${d.totaux.nb} course${d.totaux.nb > 1 ? 's' : ''} · ${d.totaux.km}`, D - 4, y + 17, { align: 'right' });
  y += 32;

  const cols = [
    { x: G + 1.5, l: 'Date' }, { x: G + 21, l: 'Heure' }, { x: G + 34, l: 'N° dossier' }, { x: G + 62, l: 'Trajet' },
    { x: G + 140, l: 'Statut' }, { x: G + 172, l: 'Créneau' },
    { x: D - 52, l: 'Km', a: 'right' }, { x: D - 28, l: 'Approche', a: 'right' }, { x: D - 1.5, l: 'Montant HT', a: 'right' },
  ];
  const enTete = () => {
    fond(C.marine); doc.rect(G, y - 4, L, 6.5, 'F');
    police('bold', 8); couleur([255, 255, 255]);
    cols.forEach((c) => texte(c.l, c.x, y, { align: c.a || 'left' }));
    y += 6.5;
  };
  enTete();
  d.lignes.forEach((l, i) => {
    police('normal', 8.5);
    const trajet = doc.splitTextToSize(t(l.trajet), 76);
    const h = Math.max(trajet.length, 1) * 3.8 + 2.4;
    if (y + h > BAS) { doc.addPage(); y = 16; enTete(); }
    if (i % 2) { fond(C.zebre); doc.rect(G, y - 3.8, L, h, 'F'); }
    couleur(l.annulee ? C.gris : C.encre); police('normal', 8.5);
    texte(l.date, cols[0].x, y); texte(l.heure, cols[1].x, y); texte(l.ref, cols[2].x, y); doc.text(trajet, cols[3].x, y);
    texte(l.detail, cols[4].x, y); texte(l.creneau, cols[5].x, y);
    texte(l.km, cols[6].x, y, { align: 'right' }); texte(l.approche, cols[7].x, y, { align: 'right' });
    police('bold', 8.5); texte(l.montant, cols[8].x, y, { align: 'right' });
    y += h;
  });
  if (y + 8 > BAS) { doc.addPage(); y = 16; }
  fond(C.bleuClair); doc.rect(G, y - 3.8, L, 6.2, 'F');
  police('bold', 9.5); couleur(C.marine);
  texte(`Total : ${d.totaux.nb} course${d.totaux.nb > 1 ? 's' : ''}`, G + 2, y + 0.4);
  texte(d.totaux.km, cols[6].x, y + 0.4, { align: 'right' }); texte(d.totaux.montant + (d.tva ? ' HT' : ''), cols[8].x, y + 0.4, { align: 'right' });
  y += 6.2;
  if (d.tva) {
    police('normal', 9); couleur(C.encre);
    texte('TVA 10 %', cols[7].x, y + 0.4, { align: 'right' }); texte(d.totaux.tva, cols[8].x, y + 0.4, { align: 'right' }); y += 5.5;
    fond(C.marine); doc.rect(cols[7].x - 24, y - 3.8, cols[8].x - cols[7].x + 25.5, 6.2, 'F');
    police('bold', 9.5); couleur([255, 255, 255]);
    texte('Total TTC', cols[7].x, y + 0.4, { align: 'right' }); texte(d.totaux.ttc, cols[8].x, y + 0.4, { align: 'right' }); y += 6.2;
  }
  // péages (frais réels, hors TVA ajoutée)
  if (d.peages && d.peages.length) {
    y += 4;
    if (y + 14 > BAS) { doc.addPage(); y = 16; }
    police('bold', 9.5); couleur(C.marine); texte('PÉAGES (frais réels, justificatifs en annexe)', G, y); y += 5;
    const cp = [{ x: G + 1.5, l: 'Date' }, { x: G + 21, l: 'N° dossier' }, { x: G + 62, l: 'Lieu' }, { x: G + 172, l: 'Justificatifs' }, { x: D - 1.5, l: 'Montant', a: 'right' }];
    const teteP = () => { fond(C.marine); doc.rect(G, y - 4, L, 6.5, 'F'); police('bold', 8); couleur([255, 255, 255]); cp.forEach((c) => texte(c.l, c.x, y, { align: c.a || 'left' })); y += 6.5; };
    teteP();
    d.peages.forEach((p, i) => {
      if (y + 6 > BAS) { doc.addPage(); y = 16; teteP(); }
      if (i % 2) { fond(C.zebre); doc.rect(G, y - 3.8, L, 6.2, 'F'); }
      police('normal', 8.5); couleur(C.encre);
      texte(p.date, cp[0].x, y); texte(p.ref, cp[1].x, y); texte(p.libelle || '—', cp[2].x, y);
      couleur(p.nbJ ? C.encre : C.orange); texte(p.nbJ ? String(p.nbJ) : 'aucun', cp[3].x, y);
      police('bold', 8.5); couleur(C.encre); texte(p.montant, cp[4].x, y, { align: 'right' });
      y += 6.2;
    });
    if (y + 14 > BAS) { doc.addPage(); y = 16; }
    fond(C.bleuClair); doc.rect(G, y - 3.8, L, 6.2, 'F');
    police('bold', 9.5); couleur(C.marine);
    texte('Total péages', G + 2, y + 0.4); texte(d.totaux.peages, cp[4].x, y + 0.4, { align: 'right' }); y += 7.5;
    fond(C.marine); doc.rect(G, y - 3.8, L, 6.8, 'F');
    police('bold', 10); couleur([255, 255, 255]);
    texte(`Total à régler (courses ${d.tva ? 'TTC' : 'HT'} + péages)`, G + 2, y + 0.8); texte(d.totaux.general, cp[4].x, y + 0.8, { align: 'right' }); y += 6.8;
  }
  y += 3.8;
  police('normal', 7.5); couleur(C.gris);
  police('bold', 8.5); couleur(C.orange);
  texte("Montants indicatifs : il s'agit d'une estimation, susceptible d'être revue (frais d'approche, km confirmés, vérification du donneur d'ordre).", G, y); y += 5;
  police('normal', 7.5); couleur(C.gris);
  const n = doc.splitTextToSize(t(`${d.tarifs} Les courses annulées ne sont pas comptées. Km de course arrondis au km le plus proche.`), L);
  if (y + n.length * 3.4 > BAS) { doc.addPage(); y = 16; }
  doc.text(n, G, y);

  // annexe : photos des justificatifs de péage, deux par page
  (d.annexes || []).forEach((a, i) => {
    const gauche = i % 2 === 0;
    if (gauche) {
      doc.addPage();
      police('bold', 11); couleur(C.marine); texte('ANNEXE · JUSTIFICATIFS DE PÉAGE', G, 14);
    }
    const x = gauche ? G : G + L / 2 + 3, w = L / 2 - 3, hMax = 170, yImg = 24;
    police('normal', 8.5); couleur(C.encre);
    doc.text(doc.splitTextToSize(t(a.legende), w), x, yImg - 3);
    if (!a.data) { couleur(C.orange); texte('Image indisponible', x, yImg + 6); return; }
    try {
      const p = doc.getImageProperties(a.data);
      const k = Math.min(w / p.width, hMax / p.height);
      doc.addImage(a.data, 'JPEG', x, yImg, p.width * k, p.height * k);
    } catch { couleur(C.orange); texte('Image illisible', x, yImg + 6); }
  });

  const nb = doc.getNumberOfPages();
  for (let i = 1; i <= nb; i++) {
    doc.setPage(i);
    trait(C.ligne); doc.setLineWidth(0.2); doc.line(G, 200, D, 200);
    police('normal', 7); couleur(C.gris);
    texte(`Récap · ${d.chauffeur.nom} · ${d.mois}`, G, 204);
    texte(`Page ${i} / ${nb}`, D, 204, { align: 'right' });
  }
  return doc.output('blob');
}
