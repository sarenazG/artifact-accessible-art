
(function () {
  let ctx = null;
  let isSonifying = false;
  let canvas = null;
  let c2d = null;
  let imgWidth = 0;
  let imgHeight = 0;
  let lastEdgeTime = 0;

  let oscMain = null;
  let oscHarm = null;
  let filter = null;
  let panner = null;
  let masterGain = null;

  const SCALE = [
    130.81, 146.83, 164.81, 196.0, 220.0,
    261.63, 293.66, 329.63, 392.0, 440.0,
    523.25, 587.33, 659.25, 783.99, 880.0,
    1046.5
  ];

  function ensureContext() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    if (!ctx) ctx = new AC();
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }

  function playSpatialBeacon(xPct, yPct) {
    const ac = ensureContext();
    if (!ac) return;
    const now = ac.currentTime;

    const panVal = Math.max(-0.9, Math.min(0.9, ((xPct - 50) / 50) * 0.9));
    const scaleIdx = Math.max(0, Math.min(SCALE.length - 1, Math.round(((100 - yPct) / 100) * (SCALE.length - 1))));
    const baseFreq = SCALE[scaleIdx];

    const panNode = ac.createStereoPanner ? ac.createStereoPanner() : null;
    if (panNode) panNode.pan.setValueAtTime(panVal, now);

    const g = ac.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.exponentialRampToValueAtTime(0.14, now + 0.03);
    g.gain.exponentialRampToValueAtTime(0.0005, now + 0.55);

    const o1 = ac.createOscillator();
    o1.type = 'sine';
    o1.frequency.setValueAtTime(baseFreq, now);

    const o2 = ac.createOscillator();
    o2.type = 'triangle';
    o2.frequency.setValueAtTime(baseFreq * 1.5, now);
    const g2 = ac.createGain();
    g2.gain.setValueAtTime(0.25, now);

    o1.connect(g);
    o2.connect(g2);
    g2.connect(g);

    if (panNode) {
      g.connect(panNode);
      panNode.connect(ac.destination);
    } else {
      g.connect(ac.destination);
    }

    o1.start(now);
    o2.start(now);
    o1.stop(now + 0.58);
    o2.stop(now + 0.58);
  }

  function rgbToHsl(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    let h = 0, s = 0;
    const l = (max + min) / 2;
    if (max !== min) {
      const d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
      else if (max === g) h = ((b - r) / d + 2) / 6;
      else h = ((r - g) / d + 4) / 6;
    }
    return { h: Math.round(h * 360), s, l };
  }

  function describeColorSense(r, g, b, lang) {
    const { h, s, l } = rgbToHsl(r, g, b);
    const isTr = lang === 'tr';
    if (l < 0.16) return isTr ? 'Derin karanlık gölge' : 'Deep dark shadow';
    if (l > 0.86 && s < 0.2) return isTr ? 'Parlak beyaz ışık' : 'Bright white highlight';
    if (s < 0.14) return l > 0.5 ? (isTr ? 'Açık dingin gri' : 'Soft pale gray') : (isTr ? 'Ağır koyu gri' : 'Heavy charcoal gray');

    let tone = '';
    if (h < 22 || h >= 338) tone = isTr ? 'Sıcak kızıl / kırmızı' : 'Warm crimson red';
    else if (h < 48) tone = isTr ? 'Canlı turuncu / aşı' : 'Vibrant amber orange';
    else if (h < 72) tone = isTr ? 'Işıltılı altın sarısı' : 'Luminous golden yellow';
    else if (h < 155) tone = isTr ? 'Doğal yeşil' : 'Organic green';
    else if (h < 200) tone = isTr ? 'Serin turkuaz / deniz' : 'Cool sea turquoise';
    else if (h < 255) tone = isTr ? 'Derin gece mavisi' : 'Deep cool blue';
    else if (h < 305) tone = isTr ? 'Gizemli mor / lavanta' : 'Mysterious violet';
    else tone = isTr ? 'Yumuşak gül pembesi' : 'Soft rose magenta';

    const lumWord = l > 0.65
      ? (isTr ? 'aydınlık' : 'bright')
      : (l < 0.35 ? (isTr ? 'koyu' : 'deep') : (isTr ? 'dengeli' : 'balanced'));
    return `${tone} (${lumWord})`;
  }

  function loadImageToCanvas(imgEl) {
    if (!imgEl || !imgEl.naturalWidth) return false;
    if (!canvas) {
      canvas = document.createElement('canvas');
      c2d = canvas.getContext('2d', { willReadFrequently: true });
    }
    const maxDim = 320;
    const scale = Math.min(1, maxDim / Math.max(imgEl.naturalWidth, imgEl.naturalHeight));
    imgWidth = Math.max(1, Math.round(imgEl.naturalWidth * scale));
    imgHeight = Math.max(1, Math.round(imgEl.naturalHeight * scale));
    canvas.width = imgWidth;
    canvas.height = imgHeight;
    try {
      c2d.drawImage(imgEl, 0, 0, imgWidth, imgHeight);

      c2d.getImageData(0, 0, 1, 1);
      return true;
    } catch {
      return false;
    }
  }

  function startSonifier() {
    const ac = ensureContext();
    if (!ac) return;
    stopSonifier();

    const now = ac.currentTime;
    masterGain = ac.createGain();
    masterGain.gain.setValueAtTime(0.0005, now);

    filter = ac.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(700, now);
    filter.Q.setValueAtTime(2.0, now);

    panner = ac.createStereoPanner ? ac.createStereoPanner() : null;

    oscMain = ac.createOscillator();
    oscMain.type = 'sine';
    oscMain.frequency.setValueAtTime(261.63, now);

    oscHarm = ac.createOscillator();
    oscHarm.type = 'triangle';
    oscHarm.frequency.setValueAtTime(392.0, now);
    const harmGain = ac.createGain();
    harmGain.gain.setValueAtTime(0.28, now);

    oscMain.connect(filter);
    oscHarm.connect(harmGain);
    harmGain.connect(filter);
    filter.connect(masterGain);

    if (panner) {
      masterGain.connect(panner);
      panner.connect(ac.destination);
    } else {
      masterGain.connect(ac.destination);
    }

    oscMain.start(now);
    oscHarm.start(now);
    isSonifying = true;
  }

  function muteSonifier() {
    if (!ctx || !masterGain) return;
    const now = ctx.currentTime;
    masterGain.gain.setTargetAtTime(0.0001, now, 0.06);
  }

  function stopSonifier() {
    isSonifying = false;
    try { if (oscMain) { oscMain.stop(); oscMain.disconnect(); } } catch {}
    try { if (oscHarm) { oscHarm.stop(); oscHarm.disconnect(); } } catch {}
    try { if (filter) filter.disconnect(); } catch {}
    try { if (panner) panner.disconnect(); } catch {}
    try { if (masterGain) masterGain.disconnect(); } catch {}
    oscMain = oscHarm = filter = panner = masterGain = null;
  }

  function sampleAt(nx, ny, lang = 'en') {
    if (!c2d || !imgWidth || !imgHeight) return null;
    const x = Math.max(1, Math.min(imgWidth - 2, Math.floor(nx * imgWidth)));
    const y = Math.max(1, Math.min(imgHeight - 2, Math.floor(ny * imgHeight)));

    const block = c2d.getImageData(x - 1, y - 1, 3, 3).data;

    const r = block[16], g = block[17], b = block[18];
    const { h, s, l } = rgbToHsl(r, g, b);

    const lum = (i) => (block[i] * 0.299 + block[i + 1] * 0.587 + block[i + 2] * 0.114) / 255;
    const gx = Math.abs(lum(20) - lum(12));
    const gy = Math.abs(lum(28) - lum(4));
    const edge = Math.min(1, Math.hypot(gx, gy) * 2.4);

    if (!isSonifying) startSonifier();

    if (ctx && oscMain && oscHarm && filter && masterGain) {
      const now = ctx.currentTime;

      const idx = Math.max(0, Math.min(SCALE.length - 1, Math.round(l * (SCALE.length - 1))));
      const freq = SCALE[idx];

      const isWarm = h < 75 || h > 315;
      const cutoff = isWarm ? (650 + s * 1600) : (280 + s * 850);
      const harmRatio = isWarm ? 1.5 : 1.333;

      oscMain.frequency.setTargetAtTime(freq, now, 0.04);
      oscHarm.frequency.setTargetAtTime(freq * harmRatio, now, 0.04);
      filter.frequency.setTargetAtTime(cutoff + edge * 600, now, 0.05);

      if (panner) {
        const panVal = Math.max(-0.92, Math.min(0.92, (nx - 0.5) * 1.84));
        panner.pan.setTargetAtTime(panVal, now, 0.04);
      }

      const targetVol = 0.05 + l * 0.08 + edge * 0.05;
      masterGain.gain.setTargetAtTime(targetVol, now, 0.04);

      if (edge > 0.34 && navigator.vibrate && Date.now() - lastEdgeTime > 120) {
        lastEdgeTime = Date.now();
        navigator.vibrate(14);
      }
    }

    const hex = '#' + [r, g, b].map(v => v.toString(16).padStart(2, '0')).join('');
    const posLabel = nx < 0.33
      ? (lang === 'tr' ? 'Sol' : 'Left')
      : (nx > 0.66 ? (lang === 'tr' ? 'Sağ' : 'Right') : (lang === 'tr' ? 'Merkez' : 'Center'));

    return {
      hex,
      r, g, b,
      brightness: Math.round(l * 100),
      saturation: Math.round(s * 100),
      edge: Math.round(edge * 100),
      posLabel,
      description: describeColorSense(r, g, b, lang)
    };
  }

  function analyzeImageLocally(imgEl, title, lang = 'en') {
    const isTr = lang === 'tr';
    const loaded = loadImageToCanvas(imgEl);
    if (!loaded) return null;

    const data = c2d.getImageData(0, 0, imgWidth, imgHeight).data;
    const buckets = {};
    let totalLum = 0;
    let warmPx = 0;
    let count = 0;

    const quads = [
      { id: 'q-tl', x: 25, y: 28, r: 0, g: 0, b: 0, n: 0, label: 'Upper Left', labelTr: 'Sol Üst Bölge' },
      { id: 'q-tr', x: 75, y: 28, r: 0, g: 0, b: 0, n: 0, label: 'Upper Right', labelTr: 'Sağ Üst Bölge' },
      { id: 'q-bl', x: 25, y: 74, r: 0, g: 0, b: 0, n: 0, label: 'Lower Left', labelTr: 'Sol Alt Bölge' },
      { id: 'q-br', x: 75, y: 74, r: 0, g: 0, b: 0, n: 0, label: 'Lower Right', labelTr: 'Sağ Alt Bölge' }
    ];

    for (let y = 0; y < imgHeight; y += 3) {
      for (let x = 0; x < imgWidth; x += 3) {
        const i = (y * imgWidth + x) * 4;
        const r = data[i], g = data[i + 1], b = data[i + 2];
        const lum = (r * 0.299 + g * 0.587 + b * 0.114) / 255;
        totalLum += lum;
        if (r > b + 20) warmPx++;
        count++;

        const qIdx = (y >= imgHeight / 2 ? 2 : 0) + (x >= imgWidth / 2 ? 1 : 0);
        quads[qIdx].r += r; quads[qIdx].g += g; quads[qIdx].b += b; quads[qIdx].n++;

        const kr = Math.round(r / 42) * 42;
        const kg = Math.round(g / 42) * 42;
        const kb = Math.round(b / 42) * 42;
        const key = `${kr},${kg},${kb}`;
        buckets[key] = (buckets[key] || 0) + 1;
      }
    }

    const topColors = Object.entries(buckets)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4)
      .map(([k]) => {
        const [r, g, b] = k.split(',').map(Number);
        const hex = '#' + [r, g, b].map(v => Math.min(255, v).toString(16).padStart(2, '0')).join('');
        return {
          hex,
          name: describeColorSense(r, g, b, 'en'),
          nameTr: describeColorSense(r, g, b, 'tr'),
          sense: `RGB(${r}, ${g}, ${b}) tonal accent`,
          senseTr: `Görselden çıkarılmış baskın ton`
        };
      });

    const avgLum = Math.round((totalLum / Math.max(1, count)) * 100);
    const warmPct = Math.round((warmPx / Math.max(1, count)) * 100);
    const moodEn = avgLum < 40 ? 'deep, shadowed, and atmospheric' : (avgLum > 68 ? 'luminous, airy, and open' : 'balanced in light and shadow');
    const moodTr = avgLum < 40 ? 'derin, gölgeli ve atmosferik' : (avgLum > 68 ? 'aydınlık, ferah ve açık' : 'ışık ve gölge açısından dengeli');
    const tempEn = warmPct > 55 ? 'predominantly warm tones' : (warmPct < 35 ? 'predominantly cool tones' : 'a dialogue between warm and cool tones');
    const tempTr = warmPct > 55 ? 'ağırlıklı olarak sıcak tonlar' : (warmPct < 35 ? 'ağırlıklı olarak serin tonlar' : 'sıcak ve serin tonların dengeli bir diyaloğu');

    const hotspots = quads.map(q => {
      const r = Math.round(q.r / Math.max(1, q.n));
      const g = Math.round(q.g / Math.max(1, q.n));
      const b = Math.round(q.b / Math.max(1, q.n));
      const cEn = describeColorSense(r, g, b, 'en');
      const cTr = describeColorSense(r, g, b, 'tr');
      return {
        id: q.id,
        x: q.x,
        y: q.y,
        label: q.label,
        labelTr: q.labelTr,
        text: `${q.label} is shaped primarily by ${cEn.toLowerCase()}.`,
        textTr: `${q.labelTr} ağırlıklı olarak ${cTr.toLowerCase()} tonlarıyla şekilleniyor.`
      };
    });

    const aspect = imgWidth > imgHeight * 1.15
      ? { en: 'wide horizontal', tr: 'geniş yatay' }
      : (imgHeight > imgWidth * 1.15 ? { en: 'tall vertical', tr: 'dikey' } : { en: 'balanced square-like', tr: 'dengeli kareye yakın' });

    const colorSummaryEn = topColors.map(c => c.name.toLowerCase()).join(', ');
    const colorSummaryTr = topColors.map(c => c.nameTr.toLowerCase()).join(', ');

    const tradEn = `${title} is a ${aspect.en} visual composition that feels ${moodEn}, built around ${tempEn}. Its dominant sensory tones include ${colorSummaryEn}. Explore the spatial regions or activate Live Pixel Sonification to hear how light shifts across every part of the image.`;
    const tradTr = `${title}, ${aspect.tr} bir kompozisyona sahiptir; genel atmosferi ${moodTr} hissedilir ve ${tempTr} öne çıkar. Baskın duyusal tonları arasında ${colorSummaryTr} yer alır. Işığın ve renklerin dağılımını bizzat duymak için Bölgeleri Keşfet veya Canlı Seslendirme (Sonifikasyon) modunu açabilirsin.`;

    return {
      accent: topColors[0]?.hex || '#6a8ea1',
      soundscape: avgLum < 42 ? 'night-cosmos' : (warmPct > 55 ? 'golden-luminous' : 'serene-water'),
      colors: topColors,
      hotspots,
      description: isTr ? `${moodTr} bir atmosferde ${tempTr} sunan kişisel yükleme.` : `Personal upload featuring ${tempEn} in a ${moodEn} composition.`,
      transcripts: {
        traditional: tradEn,
        observation: `${tradEn} In the upper half, ${hotspots[0].text} On the opposite side, ${hotspots[1].text} Below, ${hotspots[2].text} ${hotspots[3].text}`,
        context: `This artwork was uploaded directly by you into ARTIFACT's personal listening studio. Add a Gemini API key in AI Settings (or deploy with GEMINI_API_KEY) for deep art-historical recognition and rich multi-layer storytelling.`,
        technique: `Optical pixel analysis shows an average luminance of ${avgLum}% with ${warmPct}% warm tonal coverage across a ${aspect.en} frame. Try dragging across the image with Live Pixel Sonification enabled to hear edge contrasts and tonal shifts.`,
        interpretation: `The balance of ${colorSummaryEn} creates a ${moodEn} emotional resonance. Reflect below on what memories, textures, or sounds this image awakens for you.`
      },
      tr: {
        title,
        movement: 'Kişisel Koleksiyon',
        location: 'Ziyaretçi Yüklemesi',
        medium: 'Dijital Görsel Analizi',
        description: `${moodTr} bir atmosferde ${tempTr} sunan kişisel yükleme.`,
        transcripts: {
          traditional: tradTr,
          observation: `${tradTr} Üst bölümde: ${hotspots[0].textTr} Karşı tarafta: ${hotspots[1].textTr} Alt bölümde: ${hotspots[2].textTr} ${hotspots[3].textTr}`,
          context: `Bu eser ARTIFACT kişisel dinleme stüdyosuna doğrudan senin tarafından yüklendi. Yapay Zekâ Ayarları'na bir Gemini API anahtarı eklersen (veya canlı sunucuda GEMINI_API_KEY tanımlanırsa) Gemini 4 Hydrogen görseli derinlemesine analiz ederek tam sanat tarihi anlatımı üretir.`,
          technique: `Optik piksel analizi %${avgLum} ortalama parlaklık ve %${warmPct} sıcak renk oranı gösteriyor. Fırça ve kontrast geçişlerini doğrudan duymak için Canlı Piksel Sonifikasyonu modunu açıp görsel üzerinde gezinebilirsin.`,
          interpretation: `${colorSummaryTr} tonlarının birleşimi ${moodTr} bir duygusal tını oluşturuyor. Bu görselin sende uyandırdığı hissi aşağıdaki yorum duvarına ekleyebilirsin.`
        }
      }
    };
  }

  window.ArtifactSensory = {
    playSpatialBeacon,
    loadImageToCanvas,
    startSonifier,
    muteSonifier,
    stopSonifier,
    sampleAt,
    analyzeImageLocally
  };
})();
