// Relevé IK en vrai fichier PDF (jsPDF, dans le téléphone) : l'impression du navigateur
// ne fonctionne pas quand l'appli est installée sur l'écran d'accueil.

// Les polices intégrées au PDF ne connaissent pas certains caractères : on les remplace.
const t = (s) => String(s ?? '').replace(/[  ]/g, ' ').replace(/→/g, '>').replace(/[’]/g, "'").replace(/[«»]/g, '"');

/**
 * Construit le PDF.
 * entete : { titre, sousTitre } ; resume : [[libellé, valeur]] ; annee : [[libellé, valeur]] ;
 * lignes : [{ date, source, trajet, km }] ; notes : [texte]. Renvoie un Blob.
 */
export async function pdfReleve({ entete, resume, annee, lignes, notes }) {
  const { jsPDF } = await import('../vendor/jspdf.js');
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const G = 15, D = 195, BAS = 280;
  let y = 18;
  const saut = (h) => { if (y + h > BAS) { doc.addPage(); y = 18; } };

  doc.setFont('helvetica', 'bold'); doc.setFontSize(16); doc.text(t(entete.titre), G, y); y += 7;
  doc.setFont('helvetica', 'normal'); doc.setFontSize(10); doc.setTextColor(90);
  doc.text(t(entete.sousTitre), G, y); y += 9; doc.setTextColor(0);

  const bloc = (titre, paires) => {
    saut(10 + paires.length * 6);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.text(t(titre), G, y); y += 6;
    doc.setFontSize(10);
    for (const [k, v] of paires) {
      doc.setFont('helvetica', 'normal'); doc.text(t(k), G, y);
      doc.setFont('helvetica', 'bold'); doc.text(t(v), D, y, { align: 'right' });
      doc.setDrawColor(225); doc.line(G, y + 2, D, y + 2); y += 6;
    }
    y += 4;
  };
  bloc('Synthèse de la période', resume);
  bloc('Année en cours', annee);

  // Tableau du détail
  saut(16);
  doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.text('Détail', G, y); y += 6;
  const enTete = () => {
    doc.setFontSize(9); doc.setFont('helvetica', 'bold'); doc.setFillColor(240, 241, 245);
    doc.rect(G, y - 4, D - G, 6, 'F');
    doc.text('Date', G + 1, y); doc.text('Source', G + 20, y); doc.text('Trajet', G + 62, y); doc.text('Km', D - 1, y, { align: 'right' });
    y += 5; doc.setFont('helvetica', 'normal');
  };
  enTete();
  if (!lignes.length) { doc.text('Rien sur cette période.', G + 1, y); y += 6; }
  for (const l of lignes) {
    const trajet = doc.splitTextToSize(t(l.trajet), D - G - 62 - 16);
    const h = Math.max(1, trajet.length) * 4.2 + 1.5;
    if (y + h > BAS) { doc.addPage(); y = 18; enTete(); }
    doc.text(t(l.date), G + 1, y); doc.text(t(l.source), G + 20, y);
    doc.text(trajet, G + 62, y); doc.text(t(l.km), D - 1, y, { align: 'right' });
    y += h; doc.setDrawColor(235); doc.line(G, y - 3, D, y - 3);
  }
  y += 4;
  doc.setFontSize(8.5); doc.setTextColor(90);
  for (const n of notes) {
    const l = doc.splitTextToSize(t(n), D - G);
    saut(l.length * 4 + 2); doc.text(l, G, y); y += l.length * 4 + 2;
  }
  const nb = doc.getNumberOfPages();
  for (let i = 1; i <= nb; i++) { doc.setPage(i); doc.setFontSize(8); doc.setTextColor(140); doc.text(`Page ${i} / ${nb}`, D, 290, { align: 'right' }); }
  return doc.output('blob');
}
