
(function () {
  let canvas = null;
  let ctx = null;
  let drawing = false;
  let color = '#201e1a';
  let lineWidth = 4;
  let isEraser = false;
  let history = [];
  let hasDrawn = false;

  const PAPER_BG = '#f6f2e8';

  function init(canvasEl) {
    canvas = canvasEl;
    if (!canvas) return;
    ctx = canvas.getContext('2d');
    clear();

    const getPos = (e) => {
      const rect = canvas.getBoundingClientRect();
      const scaleX = canvas.width / rect.width;
      const scaleY = canvas.height / rect.height;
      return {
        x: (e.clientX - rect.left) * scaleX,
        y: (e.clientY - rect.top) * scaleY
      };
    };

    const start = (e) => {
      e.preventDefault();
      if (canvas.setPointerCapture) {
        try { canvas.setPointerCapture(e.pointerId); } catch {}
      }
      saveSnapshot();
      drawing = true;
      hasDrawn = true;
      const p = getPos(e);
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = isEraser ? PAPER_BG : color;
      ctx.lineWidth = isEraser ? lineWidth * 3.5 : lineWidth;
      ctx.lineTo(p.x + 0.1, p.y + 0.1);
      ctx.stroke();
    };

    const move = (e) => {
      if (!drawing) return;
      e.preventDefault();
      const p = getPos(e);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();
    };

    const end = () => {
      if (!drawing) return;
      drawing = false;
      ctx.closePath();
    };

    canvas.addEventListener('pointerdown', start);
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);
  }

  function saveSnapshot() {
    if (!canvas || !ctx) return;
    if (history.length >= 20) history.shift();
    history.push(ctx.getImageData(0, 0, canvas.width, canvas.height));
  }

  function undo() {
    if (!ctx || !history.length) return;
    const prev = history.pop();
    ctx.putImageData(prev, 0, 0);
  }

  function clear() {
    if (!canvas || !ctx) return;
    history = [];
    hasDrawn = false;
    ctx.fillStyle = PAPER_BG;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }

  function setColor(hex) {
    isEraser = false;
    color = hex;
  }

  function setSize(sz) {
    lineWidth = sz;
  }

  function setEraser(on) {
    isEraser = Boolean(on);
  }

  function getDataURL() {
    return canvas ? canvas.toDataURL('image/png') : '';
  }

  function exportComparisonPNG(artworkImgEl, title, artist, lang = 'en') {
    if (!canvas) return;
    const out = document.createElement('canvas');
    out.width = 1280;
    out.height = 760;
    const g = out.getContext('2d');

    g.fillStyle = '#201e1a';
    g.fillRect(0, 0, out.width, out.height);

    g.strokeStyle = '#c79b54';
    g.lineWidth = 2;
    g.strokeRect(26, 26, out.width - 52, out.height - 52);

    g.fillStyle = '#c79b54';
    g.font = 'bold 14px sans-serif';
    g.fillText('ARTIFACT  ·  LISTEN, SKETCH & REVEAL', 54, 72);

    g.fillStyle = '#f0ede5';
    g.font = '500 32px Georgia, serif';
    g.fillText(`${title} — ${artist}`, 54, 114);

    g.fillStyle = '#b9b1a5';
    g.font = '600 13px sans-serif';
    g.fillText(lang === 'tr' ? 'ZİHNİMDE CANLANDIRDIĞIM' : 'WHAT I IMAGINED WHILE LISTENING', 54, 162);
    g.fillText(lang === 'tr' ? 'GERÇEK ESER' : 'THE ORIGINAL ARTWORK', 666, 162);

    const boxW = 560, boxH = 490;
    g.fillStyle = PAPER_BG;
    g.fillRect(54, 180, boxW, boxH);
    g.drawImage(canvas, 54, 180, boxW, boxH);

    g.fillStyle = '#141311';
    g.fillRect(666, 180, boxW, boxH);
    if (artworkImgEl && artworkImgEl.naturalWidth) {
      const ratio = Math.min(boxW / artworkImgEl.naturalWidth, boxH / artworkImgEl.naturalHeight);
      const dw = artworkImgEl.naturalWidth * ratio;
      const dh = artworkImgEl.naturalHeight * ratio;
      const dx = 666 + (boxW - dw) / 2;
      const dy = 180 + (boxH - dh) / 2;
      try {
        g.drawImage(artworkImgEl, dx, dy, dw, dh);
      } catch {}
    }

    g.fillStyle = '#9a9286';
    g.font = '12px sans-serif';
    g.fillText('Art, but on your terms.  ·  ARTIFACT Inclusive Art Project', 54, 712);

    const a = document.createElement('a');
    a.download = `artifact-sketch-compare-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.png`;
    a.href = out.toDataURL('image/png');
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  window.ArtifactSketch = {
    init,
    undo,
    clear,
    setColor,
    setSize,
    setEraser,
    hasDrawn: () => hasDrawn,
    getDataURL,
    exportComparisonPNG
  };
})();
