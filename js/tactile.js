(function () {
  // Uncontracted (grade 1) braille. Letters, digits and punctuation follow Unified English Braille;
  // the Turkish letters come from the liblouis tr-g1 table. Each cell is its dot numbers; '5 126' is two cells.
  const LETTERS = {
    a: '1', b: '12', c: '14', d: '145', e: '15', f: '124', g: '1245', h: '125', i: '24', j: '245',
    k: '13', l: '123', m: '134', n: '1345', o: '135', p: '1234', q: '12345', r: '1235', s: '234', t: '2345',
    u: '136', v: '1236', w: '2456', x: '1346', y: '13456', z: '1356',
    'ç': '16', 'ğ': '126', 'ı': '35', 'ö': '246', 'ş': '146', 'ü': '1256', 'â': '345', 'î': '34', 'û': '156'
  };
  const PUNCT = {
    '.': '256', ',': '2', '?': '236', '!': '235', "'": '3', '’': '3', '-': '36', '–': '36', '—': '36',
    ':': '25', ';': '23', '(': '5 126', ')': '5 345', '×': '5 236', '/': '456 34'
  };
  const CAPITAL = '6';
  const NUMBER = '3456';
  const GRADE1 = '56'; // after a number, marks a following a–j as a letter rather than a digit
  const DIGIT_LETTERS = 'jabcdefghi';

  // Standard braille size, so a sheet printed at 100% reads correctly by touch.
  const DOT_STEP = 2.5;
  const CELL_STEP = 6.2;
  const LINE_STEP = 10;
  const DOT_R = 0.75;
  const PAGE_W = 180; // A4 width minus 15 mm margins
  const CELLS_PER_LINE = Math.floor(PAGE_W / CELL_STEP);

  // One word to braille cells.
  function wordToCells(word, lang) {
    const locale = lang === 'tr' ? 'tr' : 'en';
    const cells = [];
    let inNumber = false;
    const chars = [...word];
    chars.forEach((ch, i) => {
      if (/[0-9]/.test(ch)) {
        if (!inNumber) cells.push(NUMBER);
        cells.push(LETTERS[DIGIT_LETTERS[Number(ch)]]);
        inNumber = true;
        return;
      }
      // A decimal point or thousands comma between digits stays inside the number.
      if (inNumber && (ch === '.' || ch === ',') && /[0-9]/.test(chars[i + 1] || '')) {
        cells.push(PUNCT[ch]);
        return;
      }
      const lower = ch.toLocaleLowerCase(locale);
      const base = LETTERS[lower] ? lower : lower.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      if (LETTERS[base]) {
        if (inNumber && 'abcdefghij'.includes(base)) cells.push(GRADE1);
        if (ch !== lower) cells.push(CAPITAL);
        cells.push(LETTERS[base]);
        inNumber = false;
        return;
      }
      if (PUNCT[ch]) {
        PUNCT[ch].split(' ').forEach(c => cells.push(c));
        inNumber = false;
      }
      // Anything else (quotes, symbols) is left out.
    });
    return cells;
  }

  function cellToUnicode(dots) {
    let bits = 0;
    for (const d of dots) bits |= 1 << (Number(d) - 1);
    return String.fromCharCode(0x2800 + bits);
  }

  // Text to Unicode braille, words separated by a blank cell.
  function toUnicode(text, lang) {
    return String(text).split(/\s+/).filter(Boolean)
      .map(w => wordToCells(w, lang).map(cellToUnicode).join('')).join('\u2800');
  }

  // Wraps text into braille lines of whole words: [{ ink, cells }].
  function layoutLines(text, lang) {
    const lines = [];
    let cur = { ink: [], cells: [] };
    const flush = () => { if (cur.cells.length) lines.push({ ink: cur.ink.join(' '), cells: cur.cells }); cur = { ink: [], cells: [] }; };
    String(text).split(/\s+/).filter(Boolean).forEach((word) => {
      let cells = wordToCells(word, lang);
      if (!cells.length) return;
      const needed = cells.length + (cur.cells.length ? 1 : 0);
      if (cur.cells.length + needed > CELLS_PER_LINE) flush();
      // A word longer than a whole line is split across lines.
      while (cells.length > CELLS_PER_LINE) {
        lines.push({ ink: word, cells: cells.slice(0, CELLS_PER_LINE) });
        cells = cells.slice(CELLS_PER_LINE);
      }
      if (cur.cells.length) cur.cells.push('');
      cur.cells.push(...cells);
      cur.ink.push(word);
    });
    flush();
    return lines;
  }

  // Dots of one cell with its top-left corner at (x, y), in mm.
  function cellDots(dots, x, y) {
    const POS = { 1: [0, 0], 2: [0, 1], 3: [0, 2], 4: [1, 0], 5: [1, 1], 6: [1, 2] };
    return [...dots].map((d) => {
      const [c, r] = POS[d];
      return `<circle cx="${(x + DOT_R + c * DOT_STEP).toFixed(2)}" cy="${(y + DOT_R + r * DOT_STEP).toFixed(2)}" r="${DOT_R}"/>`;
    }).join('');
  }

  function brailleLineSvg(cells) {
    const dots = cells.map((c, i) => cellDots(c, i * CELL_STEP, 1)).join('');
    return `<svg class="braille" width="${PAGE_W}mm" height="${LINE_STEP}mm" viewBox="0 0 ${PAGE_W} ${LINE_STEP}" aria-hidden="true">${dots}</svg>`;
  }

  const esc = (s) => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  // Interlined block: grey print text over each braille line, for sighted helpers.
  function brailleBlock(text, lang) {
    return layoutLines(text, lang).map(l =>
      `<div class="bl"><div class="ink">${esc(l.ink)}</div>${brailleLineSvg(l.cells)}</div>`).join('');
  }

  // Original region map: a frame in the artwork's proportions, a raised marker per region,
  // and the region's number in braille beside it. Drawn from our own region notes, not traced from the image.
  function diagramSvg(hotspots, ratio, lang) {
    const w = PAGE_W;
    const h = Math.min(150, Math.max(80, w / ratio));
    const inner = { x: 4, y: 4, w: w - 8, h: h - 8 };
    const marks = hotspots.map((hs, i) => {
      const cx = inner.x + (hs.x / 100) * inner.w;
      const cy = inner.y + (hs.y / 100) * inner.h;
      const label = wordToCells(String(i + 1), lang);
      // Keep the braille number inside the frame: on the left of the marker near the right edge.
      const labelW = label.length * CELL_STEP;
      const lx = cx + 5 + labelW > inner.x + inner.w ? cx - 5 - labelW : cx + 5;
      const ly = cy - 3.5;
      return `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="3.5"/>` +
        `<rect x="${(lx - 1).toFixed(1)}" y="${(ly - 1).toFixed(1)}" width="${(labelW + 1).toFixed(1)}" height="9" fill="#fff"/>` +
        label.map((c, j) => cellDots(c, lx + j * CELL_STEP, ly)).join('') +
        `<text x="${cx.toFixed(1)}" y="${(cy + 8).toFixed(1)}" class="ink-num">${i + 1}</text>`;
    }).join('');
    return `<svg class="diagram" width="${w}mm" height="${h.toFixed(1)}mm" viewBox="0 0 ${w} ${h.toFixed(1)}" role="img">` +
      `<rect x="${inner.x}" y="${inner.y}" width="${inner.w}" height="${inner.h}" fill="none" stroke="#000" stroke-width="1.2"/>${marks}</svg>`;
  }

  // Builds the printable sheet. t: translator (I18n.t); art: localized artwork; raw: data entry.
  function buildSheet({ art, raw, lang, t, ratio, rightsText }) {
    const isTr = lang === 'tr';
    const protectedWork = raw.rights && raw.rights.status === 'copyrighted';
    const hotspots = (raw.hotspots || []).map(h => ({ x: h.x, y: h.y, label: isTr ? h.labelTr : h.label, text: isTr ? h.textTr : h.text }));
    const showDiagram = !protectedWork && hotspots.length > 0;

    const parts = [];
    parts.push(`<h2 class="ink-h">${esc(art.title)}</h2>${brailleBlock(art.title, lang)}`);
    parts.push(brailleBlock(`${art.artist}, ${art.year}`, lang));
    if (showDiagram) {
      parts.push(`<figure>${diagramSvg(hotspots, ratio, lang)}</figure>`);
      parts.push(`<h3 class="ink-h">${esc(t('brailleKeyTitle'))}</h3>${brailleBlock(t('brailleKeyTitle'), lang)}`);
      hotspots.forEach((h, i) => parts.push(brailleBlock(`${i + 1} ${h.label}: ${h.text}`, lang)));
    } else if (protectedWork) {
      parts.push(`<p class="note">${esc(t('brailleNoDiagram', { year: raw.rights.protectedUntil }))}</p>`);
    }
    parts.push(`<h3 class="ink-h">${esc(t('brailleAboutTitle'))}</h3>${brailleBlock(art.description, lang)}`);
    if (protectedWork) parts.push(brailleBlock(raw.rights.holder, lang));

    return `<!DOCTYPE html><html lang="${lang}"><head><meta charset="utf-8">
<title>${esc(t('brailleSheetTitle'))} — ${esc(art.title)}</title>
<style>
  @page { size: A4 portrait; margin: 15mm; }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: Verdana, sans-serif; color: #000; background: #fff; }
  .sheet { width: ${PAGE_W}mm; margin: 0 auto; }
  .bar { display: flex; gap: 12px; align-items: center; justify-content: space-between; padding: 12px 0; border-bottom: 2px solid #000; margin-bottom: 8mm; }
  .bar button { font: 700 16px Verdana, sans-serif; padding: 10px 16px; border: 2px solid #000; background: #F4C21B; cursor: pointer; }
  .howto, .credit { font-size: 9pt; line-height: 1.5; color: #555; margin: 0 0 6mm; }
  .ink-h { font-size: 10pt; font-weight: 700; color: #888; margin: 6mm 0 1mm; }
  .bl { break-inside: avoid; margin-bottom: 1mm; }
  .ink { font-size: 7pt; color: #aaa; height: 3.2mm; overflow: hidden; white-space: nowrap; }
  svg { display: block; }
  svg circle { fill: #000; }
  .ink-num { font-size: 3px; fill: #aaa; text-anchor: middle; }
  figure { margin: 4mm 0; break-inside: avoid; }
  .note { font-size: 10pt; line-height: 1.5; border: 1px solid #999; padding: 3mm; color: #333; }
  @media print { .bar { display: none; } }
</style></head><body><div class="sheet">
<div class="bar"><strong>ARTIFACT — ${esc(t('brailleSheetTitle'))}</strong><button type="button" onclick="window.print()">${esc(t('braillePrintBtn'))}</button></div>
<p class="howto">${esc(t('brailleHowTo'))}</p>
${parts.join('\n')}
<p class="credit">${esc(rightsText)}<br>${esc(t('brailleMethod'))}</p>
</div></body></html>`;
  }

  window.ArtifactTactile = { toUnicode, wordToCells, layoutLines, buildSheet, CELLS_PER_LINE };
})();
