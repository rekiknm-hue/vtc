// Les pages superviseur/ et chauffeur/ sont des copies de la page d'accueil : seules quelques lignes changent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const lire = (f) => readFileSync(new URL(`../docs/${f}`, import.meta.url), 'utf8');

for (const [espace, nom] of [['superviseur', 'Superviseur'], ['chauffeur', 'Chauffeur']]) {
  test(`page ${espace} identique à l'accueil, hors lignes propres à l'espace`, () => {
    const page = lire(`${espace}/index.html`)
      .replace(` data-espace="${espace}"`, '').replace('<base href="../">\n', '')
      .replace(`web-app-title" content="${nom}"`, 'web-app-title" content="Courses"')
      .replace(`<title>${nom} · `, '<title>').replace(`href="${espace}/manifest`, 'href="manifest')
      .replace(`id="bande">${nom}</div>`, 'id="bande"></div>');
    assert.equal(page, lire('index.html'));
  });
}
