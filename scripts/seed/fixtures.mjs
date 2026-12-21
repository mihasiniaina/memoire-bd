/**
 * Fichiers fictifs pour le seed : cartes (PNG) et conventions (PDF).
 * Générés en mémoire, sans dépendance ni image personnelle. Fonctionne dans
 * Node (18+) comme dans un navigateur (CompressionStream, Uint8Array).
 */
const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(octets) {
  let c = 0xffffffff;
  for (const b of octets) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function concat(parties) {
  const sortie = new Uint8Array(parties.reduce((n, p) => n + p.length, 0));
  let pos = 0;
  for (const p of parties) { sortie.set(p, pos); pos += p.length; }
  return sortie;
}
const u32 = (n) => new Uint8Array([n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]);
function chunk(type, donnees) {
  const corps = concat([new TextEncoder().encode(type), donnees]);
  return concat([u32(donnees.length), corps, u32(crc32(corps))]);
}
async function deflate(octets) {
  const flux = new Blob([octets]).stream().pipeThrough(new CompressionStream('deflate'));
  return new Uint8Array(await new Response(flux).arrayBuffer());
}

/**
 * Carte 480x300 : bandeau de couleur, zone photo, lignes de texte simulées.
 * La graine (matricule, id…) fait varier couleur et motif d'une carte à l'autre.
 */
export async function carte(graine, teinte) {
  const W = 480, H = 300, ligne = W * 3 + 1;
  const couleur = teinte ?? [(graine * 47) % 200 + 30, (graine * 91) % 160 + 60, (graine * 13) % 120 + 100];
  const brut = new Uint8Array(ligne * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let px = [245, 243, 238];
      if (y < 60) px = couleur;
      else if (x > 24 && x < 134 && y > 84 && y < 224) px = [200, 200, 205];
      else if (x > 160 && x < 280 + ((graine * (y >> 5)) % 180) && (y - 90) % 32 < 10 && y > 90 && y < 250) px = [90, 90, 100];
      brut.set(px, y * ligne + 1 + x * 3);
    }
  }
  const ihdr = concat([u32(W), u32(H), new Uint8Array([8, 2, 0, 0, 0])]);
  return concat([
    new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', await deflate(brut)),
    chunk('IEND', new Uint8Array(0)),
  ]);
}

/** PDF d'une page avec quelques lignes de texte (accents retirés). */
export function pdf(lignes) {
  const echapper = (s) => s.normalize('NFD').replace(/[^\x20-\x7e]/g, '').replace(/[\\()]/g, '\\$&');
  const texte = lignes.map((l, i) => `BT /F1 ${i === 0 ? 16 : 11} Tf 60 ${770 - i * 24} Td (${echapper(l)}) Tj ET`).join('\n');
  const objets = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${texte.length} >>\nstream\n${texte}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let sortie = '%PDF-1.4\n';
  const positions = [];
  objets.forEach((o, i) => {
    positions.push(sortie.length);
    sortie += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = sortie.length;
  sortie += `xref\n0 ${objets.length + 1}\n0000000000 65535 f \n`;
  sortie += positions.map((p) => `${String(p).padStart(10, '0')} 00000 n \n`).join('');
  sortie += `trailer\n<< /Size ${objets.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(sortie);
}
