
(function () {
  const I18n = window.ArtifactI18n;
  const Store = window.ArtifactStore;
  const Audio = window.ArtifactAudio;
  const Sensory = window.ArtifactSensory;
  const Sketch = window.ArtifactSketch;
  const AI = window.ArtifactAI;
  const QR = window.ArtifactQR;
  const Docent = window.ArtifactDocent;

  let artworks = [];
  let filteredArtworks = [];
  let currentArtwork = null;
  let currentLayer = null;
  let currentView = 'grid';
  let slideIndex = 0;
  let slideTimer = null;
  let isSlidePaused = false;
  let prefs = Store.getPrefs();

  // The entry notice's recording starts downloading now, while init loads and renders the collection.
  const introAudioSrc = (lang) => `assets/audio/intro-${lang === 'tr' ? 'tr' : 'en'}.mp3`;
  const introAudio = new window.Audio(introAudioSrc(prefs.lang));
  introAudio.preload = 'auto';
  // Text of each recorded shortcut line, by language, from scripts/make-intro-audio.cjs.
  let shortcutRecordings = {};
  fetch('assets/audio/shortcuts.json').then(r => r.json()).then((m) => { shortcutRecordings = m; }).catch(() => {});

  let activeTour = null;
  let activeTourStep = 0;
  let isAutoTourRunning = false;
  let layerSequenceQueue = [];

  let isVeiled = false;
  let isHotspotsOn = false;
  let isSonifyOn = false;
  let lastTouchedHotspotId = null;
  let selectedMood = '';
  let activeListenBtn = null;
  let lastTriggerCardId = null;
  let pendingUploadDataUrl = '';
  let pendingUploadMime = 'image/jpeg';
  let curatorImageDataUrl = '';

  let zoomScale = 1;
  let zoomX = 0;
  let zoomY = 0;
  let isDraggingZoom = false;
  let dragStartX = 0;
  let dragStartY = 0;

  let voiceCmdRec = null;
  let isVoiceCmdOn = false;

  let deferredInstallPrompt = null;

  const $ = (id) => document.getElementById(id);
  const grid = $('artGrid');
  const detail = $('detail');
  const collection = $('collection');
  const toursSection = $('tours');
  const heroSection = $('top');
  const aboutSection = $('about');
  const playerWrap = $('playerWrap');
  const transcriptText = $('transcriptText');
  const audioStatus = $('audioStatus');
  const pauseResumeBtn = $('pauseResumeButton');
  const voiceSelect = $('voiceSelect');
  const srAnnouncer = $('srAnnouncer');

  function announce(msg) {
    if (!srAnnouncer) return;
    srAnnouncer.textContent = '';
    setTimeout(() => { srAnnouncer.textContent = msg; }, 40);
  }

  async function init() {
    Store.track('session');
    applyPrefs(prefs, false);

    try {
      const response = await fetch('data/artworks.json');
      if (!response.ok) throw new Error('Fetch failed');
      artworks = await response.json();
    } catch {
      artworks = Array.isArray(window.ARTIFACT_FALLBACK_DATA)
        ? JSON.parse(JSON.stringify(window.ARTIFACT_FALLBACK_DATA))
        : [];
    }

    const custom = Store.getCustomArtworks();
    custom.forEach(c => {
      if (!artworks.some(a => a.id === c.id)) artworks.push(c);
    });

    if (!artworks.length) {
      grid.innerHTML = '<p>Artwork data could not be loaded.</p>';
      return;
    }

    populateVoices();
    if (window.speechSynthesis && window.speechSynthesis.onvoiceschanged !== undefined) {
      window.speechSynthesis.onvoiceschanged = populateVoices;
    }

    bindEvents();
    Sketch.init($('empathySketchCanvas'));
    loadAiSettingsForm();
    applyLanguage(prefs.lang, false);
    populateFilterOptions();
    populateComparePickers();
    renderTours();
    renderSlideDots();
    showSlide(0);
    startSlideTimer();
    applyFiltersAndRender();
    updateProgressStrip();
    registerPWA();

    Store.onSyncMessage((msg) => {
      if (msg && msg.type === 'reflections_updated' && currentArtwork && msg.artworkId === currentArtwork.id) {
        renderReflections();
      }
    });

    handleHashRoute();
    window.addEventListener('hashchange', handleHashRoute);
    showIntroNotice();
  }

  function applyPrefs(p, save = true) {
    prefs = { ...Store.DEFAULT_PREFS, ...p };
    if (save) Store.updatePrefs(prefs);

    document.body.dataset.theme = prefs.theme || 'default';
    document.body.dataset.visionFilter = prefs.visionFilter || 'none';
    if ($('artworkVisual')) $('artworkVisual').dataset.visionFilter = prefs.visionFilter || 'none';
    if ($('visionFilterSelect')) $('visionFilterSelect').value = prefs.visionFilter || 'none';
    if ($('drawerVisionFilter')) $('drawerVisionFilter').value = prefs.visionFilter || 'none';
    document.documentElement.style.setProperty('--font-scale', String(prefs.textScale || 1));
    document.body.classList.toggle('dyslexia-font', Boolean(prefs.dyslexiaFont));
    document.body.classList.toggle('extra-spacing', Boolean(prefs.extraSpacing));
    document.body.classList.toggle('reduced-motion', Boolean(prefs.reducedMotion));

    Audio.setRate(prefs.rate || 1.0);
    Audio.setVoice(prefs.voiceName || '');
    Audio.setMissingVoiceFallback((text, lang) => AI.synthesizeStudioSpeech(text, lang, true));
    Audio.setVoiceVolume(prefs.voiceVolume !== undefined ? prefs.voiceVolume : 1);
    Audio.setAmbientVolume(prefs.ambientVolume !== undefined ? prefs.ambientVolume : 0.4);

    document.querySelectorAll('.theme-opt').forEach(b => {
      const active = b.dataset.theme === prefs.theme;
      b.classList.toggle('active', active);
      b.setAttribute('aria-pressed', String(active));
    });
    document.querySelectorAll('.scale-opt').forEach(b => {
      const active = parseFloat(b.dataset.scale) === parseFloat(prefs.textScale);
      b.classList.toggle('active', active);
      b.setAttribute('aria-pressed', String(active));
    });
    document.querySelectorAll('.speed-btn').forEach(b => {
      const active = parseFloat(b.dataset.rate) === parseFloat(prefs.rate);
      b.classList.toggle('active', active);
      b.setAttribute('aria-pressed', String(active));
    });

    if ($('prefDyslexia')) $('prefDyslexia').checked = Boolean(prefs.dyslexiaFont);
    if ($('prefSpacing')) $('prefSpacing').checked = Boolean(prefs.extraSpacing);
    if ($('prefReducedMotion')) $('prefReducedMotion').checked = Boolean(prefs.reducedMotion);
    if ($('prefAudioFirstDefault')) $('prefAudioFirstDefault').checked = Boolean(prefs.audioFirstDefault);
    if ($('voiceVolSlider')) $('voiceVolSlider').value = String(prefs.voiceVolume !== undefined ? prefs.voiceVolume : 1);
    if ($('ambientVolSlider')) $('ambientVolSlider').value = String(prefs.ambientVolume !== undefined ? prefs.ambientVolume : 0.4);

    if (prefs.reducedMotion) {
      stopSlideTimer();
      isSlidePaused = true;
      updateSlidePlayPauseUI();
    }
  }

  function applyLanguage(lang, save = true) {
    I18n.setLang(lang);
    if (save) {
      prefs = Store.updatePrefs({ lang });
      Store.track('a11y', 'lang_' + lang);
    }

    document.querySelectorAll('.lang-btn').forEach(b => {
      const active = b.dataset.lang === lang;
      b.classList.toggle('active', active);
      b.setAttribute('aria-pressed', String(active));
    });

    document.querySelectorAll('[data-i18n]').forEach(el => {
      const key = el.getAttribute('data-i18n');
      const val = I18n.t(key);
      if (typeof val === 'string') el.textContent = val;
    });

    document.querySelectorAll('[data-i18n-html]').forEach(el => {
      const key = el.getAttribute('data-i18n-html');
      const val = I18n.t(key);
      if (typeof val === 'string') el.innerHTML = val;
    });

    $('searchInput').placeholder = I18n.t('searchPlaceholder');
    $('docentInput').placeholder = I18n.t('docentPlaceholder');
    $('visitorName').placeholder = I18n.t('namePlaceholder');
    $('visitorThought').placeholder = I18n.t('thoughtPlaceholder');
    $('collectionEyebrow').textContent = I18n.t('collectionEyebrow', { n: String(artworks.length).padStart(2, '0') });

    renderShortcutsList();
    renderMoodChips();
    populateVoices();
    populateFilterOptions();
    populateComparePickers();
    renderTours();
    applyFiltersAndRender();
    updateProgressStrip();
    showSlide(slideIndex, true);

    if (currentArtwork && !detail.hidden) {
      populateArtworkDetail(currentArtwork, false);
    }
    updateAmbientBtnLabel();
  }

  function renderShortcutsList() {
    const list = $('shortcutList');
    if (!list) return;
    stopShortcutReading();
    list.innerHTML = '';
    (I18n.t('shortcuts') || []).forEach(([key, desc]) => {
      const li = document.createElement('li');
      const kbd = document.createElement('kbd');
      kbd.textContent = key;
      const span = document.createElement('span');
      span.textContent = desc;
      li.append(kbd, span);
      list.appendChild(li);
    });
  }

  // Resolves once the browser has loaded its voice list (or after 1.5 s if it never reports one).
  function voicesReady() {
    const synth = window.speechSynthesis;
    if (!synth || synth.getVoices().length) return Promise.resolve();
    return new Promise((resolve) => {
      const done = () => { synth.removeEventListener('voiceschanged', done); resolve(); };
      synth.addEventListener('voiceschanged', done);
      setTimeout(done, 1500);
    });
  }

  // Reads lines one after another in the page language, with a device voice for that language when there is
  // one, else the studio voice. onLine(i) fires as line i starts. done resolves to 'ended', 'cancelled' or
  // 'blocked' (the browser refuses audio until the visitor has clicked or pressed a key on the page).
  function speakLines(lines, onLine = () => {}) {
    const lang = I18n.getLang();
    let cancelled = false;
    let current = null;

    const sayOne = (text) => new Promise((resolve) => {
      const voices = Audio.getVoicesForLang(lang);
      if (window.speechSynthesis && voices.length) {
        const u = new SpeechSynthesisUtterance(text);
        u.lang = lang === 'tr' ? 'tr-TR' : 'en-US';
        u.voice = voices.find(v => v.name === prefs.voiceName) || voices[0];
        u.rate = prefs.rate || 1;
        u.volume = prefs.voiceVolume !== undefined ? prefs.voiceVolume : 1;
        // Chrome, before the visitor's first click or key press, skips the utterance and fires onend without
        // onstart (no 'not-allowed' error): that silent end means blocked, not finished.
        let started = false;
        const endResult = () => (started || !navigator.userActivation || navigator.userActivation.hasBeenActive
          ? 'ended' : 'blocked');
        u.onstart = () => { started = true; };
        // Chrome sometimes never fires onend: move on after a generous estimate.
        const guard = setTimeout(() => resolve(endResult()), 4000 + text.length * 120);
        u.onend = () => { clearTimeout(guard); resolve(endResult()); };
        u.onerror = (ev) => {
          clearTimeout(guard);
          // 'interrupted'/'canceled': other narration took the voice over, so stop this queue.
          resolve(ev.error === 'not-allowed' ? 'blocked' : ['interrupted', 'canceled'].includes(ev.error) ? 'cancelled' : 'ended');
        };
        current = () => { clearTimeout(guard); window.speechSynthesis.cancel(); resolve('cancelled'); };
        window.speechSynthesis.cancel();
        window.speechSynthesis.speak(u);
        return;
      }
      current = () => resolve('cancelled');
      AI.synthesizeStudioSpeech(text, lang, true).then((url) => {
        if (cancelled) return;
        // No voice at all: leave the text on screen for reading time instead.
        if (!url) { setTimeout(() => resolve('ended'), 1500 + text.length * 60); return; }
        const el = new window.Audio(url);
        el.volume = prefs.voiceVolume !== undefined ? prefs.voiceVolume : 1;
        el.onended = () => resolve('ended');
        el.onerror = () => resolve('ended');
        current = () => { el.pause(); resolve('cancelled'); };
        el.play().catch((e) => resolve(e && e.name === 'NotAllowedError' ? 'blocked' : 'ended'));
      }, () => resolve('ended'));
    });

    const done = (async () => {
      await voicesReady();
      for (let i = 0; i < lines.length; i++) {
        if (cancelled) return 'cancelled';
        onLine(i);
        const result = await sayOne(lines[i]);
        if (result !== 'ended') return result;
      }
      return 'ended';
    })();

    return { done, cancel: () => { cancelled = true; if (current) current(); } };
  }

  // Plays clips ({ audio, text }) one after another, with the same onLine/done/cancel contract as speakLines.
  // A clip with no audio, or whose file fails, is spoken by speakLines instead.
  function playRecorded(clips, onLine = () => {}) {
    let cancelled = false;
    let stop = null;

    const playOne = ({ audio, text }) => new Promise((resolve) => {
      const viaVoice = () => { const run = speakLines([text]); stop = run.cancel; run.done.then(resolve); };
      if (!audio) { viaVoice(); return; }
      let fellBack = false;
      const fallback = () => { if (!fellBack) { fellBack = true; viaVoice(); } };
      audio.volume = prefs.voiceVolume !== undefined ? prefs.voiceVolume : 1;
      audio.currentTime = 0;
      audio.onended = () => resolve('ended');
      audio.onerror = fallback;
      stop = () => { audio.onerror = null; audio.pause(); resolve('cancelled'); };
      // A preload that already failed fired its error event before onerror was set: play() rejects then.
      audio.play().catch((e) => {
        if (e && e.name === 'NotAllowedError') resolve('blocked');
        else if (e && e.name !== 'AbortError') fallback();
      });
    });

    const done = (async () => {
      for (let i = 0; i < clips.length; i++) {
        if (cancelled) return 'cancelled';
        onLine(i);
        const result = await playOne(clips[i]);
        if (result !== 'ended') return result;
      }
      return 'ended';
    })();

    return { done, cancel: () => { cancelled = true; if (stop) stop(); } };
  }

  let shortcutReading = null;

  function stopShortcutReading() {
    if (shortcutReading) { shortcutReading.cancel(); shortcutReading = null; }
    document.querySelectorAll('#shortcutList .reading').forEach(li => li.classList.remove('reading'));
  }

  // Reads the title, then each shortcut, highlighting the one being read.
  function readShortcuts() {
    stopShortcutReading();
    Audio.stop(true);
    const isTr = I18n.getLang() === 'tr';
    const items = I18n.t('shortcuts') || [];
    const lis = [...$('shortcutList').children];
    // scripts/make-intro-audio.cjs builds the same lines to record them: keep the two in step.
    const lines = [I18n.t('shortcutsTitle') + '.'].concat(items.map(([key, desc, spoken]) =>
      `${spoken || key}: ${desc.replace(/ \/ /g, isTr ? ' veya ' : ' or ')}.`));
    // A line uses its recording only while the recorded text still matches it.
    const lang = isTr ? 'tr' : 'en';
    const recorded = shortcutRecordings[lang] || [];
    const clips = lines.map((text, i) => ({
      text,
      audio: recorded[i] === text ? Object.assign(new window.Audio(`assets/audio/shortcuts-${lang}-${i}.mp3`), { preload: 'auto' }) : null
    }));
    const run = playRecorded(clips, (i) => {
      lis.forEach((li, j) => {
        const on = j === i - 1;
        li.classList.toggle('reading', on);
        if (on) li.scrollIntoView({ block: 'nearest' });
      });
    });
    shortcutReading = run;
    run.done.then(() => {
      if (shortcutReading !== run) return;
      shortcutReading = null;
      lis.forEach(li => li.classList.remove('reading'));
    });
  }

  function openShortcutsModal() {
    closeAllModals();
    openModal('shortcutsModal');
    readShortcuts();
  }

  // Entry notice: tells visitors, aloud, to press H for the shortcuts, and closes itself when the voice ends.
  // It has no close control and ignores Esc and clicks; only H ends it early, by opening the shortcuts.
  function showIntroNotice() {
    const el = $('introNotice');
    if (!el) return;
    const previousFocus = document.activeElement;
    el.hidden = false;
    el.focus();
    let speech = null;
    let waitingForGesture = false;

    const finish = (openShortcuts) => {
      if (el.hidden) return;
      el.hidden = true;
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('pointerdown', onGesture, true);
      if (speech) speech.cancel();
      if (openShortcuts) openShortcutsModal();
      else if (previousFocus && previousFocus.focus) previousFocus.focus();
    };
    const start = () => {
      const run = speechFor();
      speech = run;
      run.done.then((result) => {
        if (speech !== run) return;
        // Browsers only allow sound after the visitor's first click or key press: speak on that gesture.
        if (result === 'blocked') waitingForGesture = true;
        else if (result === 'ended') finish(false);
      });
    };
    // A recording made once by scripts/make-intro-audio.cjs: no speech API call on each visit.
    const speechFor = () => {
      const src = introAudioSrc(I18n.getLang());
      return playRecorded([{
        audio: introAudio.src.endsWith(src) ? introAudio : new window.Audio(src),
        text: `${$('introNoticeTitle').textContent}. ${$('introNoticeText').textContent}`
      }]);
    };
    function onGesture() {
      if (!waitingForGesture) return;
      waitingForGesture = false;
      start();
    }
    function onKey(e) {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.key.toLowerCase() === 'h' && !e.repeat) { finish(true); return; }
      onGesture();
    }

    document.addEventListener('keydown', onKey, true);
    document.addEventListener('pointerdown', onGesture, true);
    start();
  }

  function populateVoices() {
    const voices = Audio.getVoicesForLang(I18n.getLang());
    if (!voiceSelect) return;
    if (!voices.length) {
      // Voices loaded, but none in this language: narration goes through the Gemini studio voice.
      if (!window.speechSynthesis || !window.speechSynthesis.getVoices().length) return;
      voiceSelect.innerHTML = '';
      voiceSelect.appendChild(new Option(I18n.getLang() === 'tr'
        ? 'Gemini stüdyo sesi (cihazda Türkçe ses yok)'
        : 'Gemini studio voice (no English voice on this device)', ''));
      return;
    }

    voiceSelect.innerHTML = '';
    voices.forEach((v) => {
      const opt = document.createElement('option');
      opt.value = v.name;
      const cleanName = v.name
        .replace('Microsoft ', '')
        .replace('Online (Natural) - ', '')
        .replace('Google ', '');
      opt.textContent = `${cleanName} (${v.lang})`;
      voiceSelect.appendChild(opt);
    });

    if (prefs.voiceName && voices.some(v => v.name === prefs.voiceName)) {
      voiceSelect.value = prefs.voiceName;
    } else if (voices[0]) {
      voiceSelect.value = voices[0].name;
      Audio.setVoice(voices[0].name);
    }
  }

  function renderSlideDots() {
    const dotsWrap = $('slideDots');
    if (!dotsWrap) return;
    dotsWrap.innerHTML = '';
    artworks.forEach((art, idx) => {
      const dot = document.createElement('button');
      dot.type = 'button';
      dot.className = 'slide-dot' + (idx === slideIndex ? ' active' : '');
      dot.setAttribute('aria-label', `${idx + 1}: ${I18n.getArt(art).title}`);
      dot.addEventListener('click', () => {
        showSlide(idx);
        restartSlideTimer();
      });
      dotsWrap.appendChild(dot);
    });
  }

  function showSlide(index, instant = false) {
    if (!artworks.length) return;
    slideIndex = (index + artworks.length) % artworks.length;
    const raw = artworks[slideIndex];
    const art = I18n.getArt(raw);

    const image = $('slideImage');
    const sliderBox = $('heroSlider');
    const caption = $('slideCaption');
    const counter = $('slideCounter');

    const applyContent = () => {
      image.src = raw.image || raw.thumb;
      image.alt = `${art.title} — ${art.artist}`;
      caption.textContent = `${art.title} — ${art.artist}`;
      counter.textContent = `${String(slideIndex + 1).padStart(2, '0')} / ${String(artworks.length).padStart(2, '0')}`;
      sliderBox.style.setProperty('--slider-bg', `color-mix(in srgb, ${raw.accent} 38%, #1e1d1a)`);
      image.classList.remove('slide-fade');
      document.querySelectorAll('.slide-dot').forEach((d, i) => d.classList.toggle('active', i === slideIndex));
    };

    if (instant || prefs.reducedMotion) {
      applyContent();
    } else {
      image.classList.add('slide-fade');
      setTimeout(applyContent, 160);
    }
  }

  function startSlideTimer() {
    stopSlideTimer();
    if (isSlidePaused || prefs.reducedMotion) return;
    slideTimer = setInterval(() => {
      if (detail.hidden) showSlide(slideIndex + 1);
    }, 6500);
  }

  function stopSlideTimer() {
    if (slideTimer) {
      clearInterval(slideTimer);
      slideTimer = null;
    }
  }

  function restartSlideTimer() {
    if (!isSlidePaused && !prefs.reducedMotion) startSlideTimer();
  }

  function updateSlidePlayPauseUI() {
    const btn = $('slidePlayPause');
    if (!btn) return;
    btn.innerHTML = isSlidePaused ? PLAY_SVG : PAUSE_SVG;
    btn.setAttribute('aria-pressed', String(isSlidePaused));
    btn.title = isSlidePaused ? I18n.t('playSlide') : I18n.t('pauseSlide');
  }

  let heroAudio = null;
  let heroVoice = null;
  let heroTouchOn = false;
  let heroScorePts = [];
  const heroCanvas = document.createElement('canvas');
  const heroCtx = heroCanvas.getContext('2d', { willReadFrequently: true });

  function drawHeroScore() {
    const path = $('heroScorePath');
    if (!path) return;
    path.setAttribute('d', heroScorePts.map((p, k) => (k ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' '));
  }

  function seedHeroScore() {
    const img = $('slideImage');
    if (!img || !img.naturalWidth) return;
    heroCanvas.width = 320;
    heroCanvas.height = Math.max(1, Math.round(320 * img.naturalHeight / img.naturalWidth));
    try {
      heroCtx.drawImage(img, 0, 0, heroCanvas.width, heroCanvas.height);
      const row = heroCtx.getImageData(0, Math.floor(heroCanvas.height * 0.42), heroCanvas.width, 1).data;
      heroScorePts = [];
      for (let i = 0; i < 48; i++) {
        const x = Math.floor(i * (heroCanvas.width - 1) / 47) * 4;
        const lum = (0.2126 * row[x] + 0.7152 * row[x + 1] + 0.0722 * row[x + 2]) / 255;
        heroScorePts.push([i * 600 / 47, 90 - lum * 84]);
      }
    } catch {
      heroScorePts = [[0, 48], [600, 48]];
    }
    heroScorePts.live = false;
    $('heroScoreDot').style.opacity = '0';
    drawHeroScore();
  }

  function heroSample(e) {
    const img = $('slideImage');
    const r = img.getBoundingClientRect();
    const x = Math.min(Math.max((e.clientX - r.left) / r.width, 0), 1);
    const y = Math.min(Math.max((e.clientY - r.top) / r.height, 0), 1);
    let p;
    try {
      p = heroCtx.getImageData(Math.floor(x * (heroCanvas.width - 1)), Math.floor(y * (heroCanvas.height - 1)), 1, 1).data;
    } catch {
      return;
    }
    const lum = (0.2126 * p[0] + 0.7152 * p[1] + 0.0722 * p[2]) / 255;
    const warm = (p[0] - p[2]) / 255;
    if (heroVoice) {
      const pent = [0, 2, 4, 7, 9];
      const step = Math.round(lum * 15);
      const midi = 48 + Math.floor(step / 5) * 12 + pent[step % 5];
      const t = heroAudio.currentTime;
      heroVoice.osc.frequency.setTargetAtTime(440 * Math.pow(2, (midi - 69) / 12), t, 0.03);
      heroVoice.filter.frequency.setTargetAtTime(600 + (warm + 1) * 1600, t, 0.05);
      heroVoice.pan.pan.setTargetAtTime(x * 1.84 - 0.92, t, 0.03);
    }
    if (!heroScorePts.live) {
      heroScorePts = [];
      heroScorePts.live = true;
    }
    heroScorePts.push([x * 600, 90 - lum * 84]);
    if (heroScorePts.length > 60) heroScorePts.shift();
    drawHeroScore();
    const dot = $('heroScoreDot');
    dot.setAttribute('cx', x * 600);
    dot.setAttribute('cy', 90 - lum * 84);
    dot.style.opacity = '1';
    dot.style.fill = `rgb(${p[0]}, ${p[1]}, ${p[2]})`;
  }

  function heroToneStart() {
    if (!heroTouchOn || heroVoice) return;
    heroAudio = heroAudio || new (window.AudioContext || window.webkitAudioContext)();
    const osc = heroAudio.createOscillator();
    const filter = heroAudio.createBiquadFilter();
    const gain = heroAudio.createGain();
    const pan = heroAudio.createStereoPanner();
    osc.type = 'triangle';
    gain.gain.value = 0;
    osc.connect(filter).connect(gain).connect(pan).connect(heroAudio.destination);
    osc.start();
    gain.gain.setTargetAtTime(0.12, heroAudio.currentTime, 0.05);
    heroVoice = { osc, filter, gain, pan };
  }

  function heroToneStop() {
    if (!heroVoice) return;
    const v = heroVoice;
    heroVoice = null;
    v.gain.gain.setTargetAtTime(0, heroAudio.currentTime, 0.08);
    setTimeout(() => v.osc.stop(), 400);
  }

  function setupNavCurrent() {
    const links = [...document.querySelectorAll('.topbar nav a')];
    const targets = links.map(a => document.querySelector(a.getAttribute('href'))).filter(Boolean);
    if (!('IntersectionObserver' in window) || !targets.length) return;
    const io = new IntersectionObserver((entries) => {
      entries.forEach(en => {
        if (!en.isIntersecting) return;
        links.forEach(a => {
          if (a.getAttribute('href') === '#' + en.target.id) a.setAttribute('aria-current', 'true');
          else a.removeAttribute('aria-current');
        });
      });
    }, { rootMargin: '-30% 0px -60% 0px' });
    targets.forEach(t => io.observe(t));
  }

  function setupHero() {
    const img = $('slideImage');
    img.addEventListener('load', seedHeroScore);
    if (img.complete) seedHeroScore();
    img.addEventListener('pointerenter', heroToneStart);
    img.addEventListener('pointerleave', heroToneStop);
    img.addEventListener('pointermove', (e) => { if (heroTouchOn) heroSample(e); });
    $('heroTouchBtn').addEventListener('click', () => {
      heroTouchOn = !heroTouchOn;
      $('heroTouchBtn').setAttribute('aria-pressed', String(heroTouchOn));
      $('heroTouchLabel').textContent = I18n.t(heroTouchOn ? 'heroTouchOff' : 'heroTouch');
      $('heroSlider').classList.toggle('touch-on', heroTouchOn);
      if (heroTouchOn) {
        isSlidePaused = true;
        updateSlidePlayPauseUI();
        stopSlideTimer();
      } else {
        heroToneStop();
      }
    });
    document.querySelectorAll('[data-hero-layer]').forEach(btn => {
      btn.addEventListener('click', () => {
        const raw = artworks[slideIndex];
        if (!raw) return;
        heroToneStop();
        openArtwork(raw.id, true);
        setMode('explore');
        layerSequenceQueue = [];
        playLayer(btn.dataset.heroLayer);
      });
    });
  }

  function renderTours() {
    const wrap = $('toursGrid');
    if (!wrap) return;
    wrap.innerHTML = '';
    const lang = I18n.getLang();

    I18n.TOURS.forEach(tour => {
      const copy = tour[lang] || tour.en;
      const card = document.createElement('article');
      card.className = 'tour-card';
      card.style.setProperty('--tour-accent', tour.accent);

      const meta = document.createElement('span');
      meta.className = 'tour-meta';
      meta.textContent = I18n.t('tourStops', { n: tour.artworks.length });

      const h3 = document.createElement('h3');
      h3.textContent = copy.title;

      const p = document.createElement('p');
      p.textContent = copy.subtitle;

      const actions = document.createElement('div');
      actions.className = 'tour-card-actions';

      const startBtn = document.createElement('button');
      startBtn.type = 'button';
      startBtn.className = 'pill-btn primary-pill';
      startBtn.textContent = I18n.t('startTour');
      startBtn.addEventListener('click', () => startGuidedTour(tour, false));

      const autoBtn = document.createElement('button');
      autoBtn.type = 'button';
      autoBtn.className = 'pill-btn';
      autoBtn.textContent = I18n.t('autoPlayTour');
      autoBtn.addEventListener('click', () => startGuidedTour(tour, true));

      actions.append(startBtn, autoBtn);
      card.append(meta, h3, p, actions);
      wrap.appendChild(card);
    });
  }

  function startGuidedTour(tour, autoPlay = false) {
    activeTour = tour;
    activeTourStep = 0;
    isAutoTourRunning = autoPlay;
    updateTourUI();

    const firstId = tour.artworks[0];
    openArtwork(firstId, true);

    const copy = tour[I18n.getLang()] || tour.en;
    if (autoPlay) {
      Audio.speak({
        text: copy.intro,
        label: copy.title,
        lang: I18n.getLang(),
        onComplete: () => {
          if (isAutoTourRunning && currentArtwork) {
            playLayer('traditional', () => advanceAutoTour());
          }
        }
      });
    } else {
      announce(copy.title);
    }
  }

  function exitGuidedTour() {
    activeTour = null;
    activeTourStep = 0;
    isAutoTourRunning = false;
    updateTourUI();
    updateAutoTourBtn();
  }

  function updateTourUI() {
    const colBanner = $('activeTourBanner');
    const detBar = $('detailTourBar');
    if (!activeTour) {
      if (colBanner) colBanner.hidden = true;
      if (detBar) detBar.hidden = true;
      return;
    }
    const copy = activeTour[I18n.getLang()] || activeTour.en;
    const text = I18n.t('activeTourBanner', {
      title: copy.title,
      current: activeTourStep + 1,
      total: activeTour.artworks.length
    });
    if (colBanner) {
      colBanner.hidden = false;
      $('activeTourLabel').textContent = text;
      $('activeTourSubtitle').textContent = copy.subtitle;
    }
    if (detBar) {
      detBar.hidden = false;
      $('detailTourText').textContent = text;
    }
  }

  function advanceAutoTour() {
    if (!isAutoTourRunning) return;
    if (activeTour) {
      if (activeTourStep + 1 < activeTour.artworks.length) {
        activeTourStep++;
        openArtwork(activeTour.artworks[activeTourStep], true);
        playLayer('traditional', () => advanceAutoTour());
      } else {
        isAutoTourRunning = false;
        updateAutoTourBtn();
      }
      return;
    }

    const list = filteredArtworks.length ? filteredArtworks : artworks;
    const curIdx = currentArtwork ? list.findIndex(a => a.id === currentArtwork.id) : -1;
    if (curIdx + 1 < list.length) {
      openArtwork(list[curIdx + 1].id, true);
      playLayer('traditional', () => advanceAutoTour());
    } else {
      isAutoTourRunning = false;
      updateAutoTourBtn();
    }
  }

  function toggleContinuousCollectionTour() {
    if (isAutoTourRunning) {
      isAutoTourRunning = false;
      Audio.stop();
      updateAutoTourBtn();
      return;
    }
    const list = filteredArtworks.length ? filteredArtworks : artworks;
    if (!list.length) return;
    activeTour = null;
    isAutoTourRunning = true;
    updateAutoTourBtn();
    openArtwork(list[0].id, true);
    playLayer('traditional', () => advanceAutoTour());
  }

  function updateAutoTourBtn() {
    const btn = $('autoTourAllBtn');
    if (!btn) return;
    btn.textContent = isAutoTourRunning ? I18n.t('stopAutoTourBtn') : I18n.t('autoTourAllBtn');
  }

  function populateFilterOptions() {
    const movSel = $('movementFilter');
    const eraSel = $('eraFilter');
    if (!movSel || !eraSel) return;

    const prevMov = movSel.value;
    const prevEra = eraSel.value;

    const movements = [...new Set(artworks.map(a => I18n.getArt(a).movement))].sort();
    const eras = [...new Set(artworks.map(a => I18n.getArt(a).era || a.era))].filter(Boolean);

    movSel.innerHTML = `<option value="">${I18n.t('filterMovement')}</option>`;
    movements.forEach(m => {
      const opt = document.createElement('option');
      opt.value = m;
      opt.textContent = m;
      movSel.appendChild(opt);
    });

    eraSel.innerHTML = `<option value="">${I18n.t('filterEra')}</option>`;
    eras.forEach(e => {
      const opt = document.createElement('option');
      opt.value = e;
      opt.textContent = e;
      eraSel.appendChild(opt);
    });

    if ([...movSel.options].some(o => o.value === prevMov)) movSel.value = prevMov;
    if ([...eraSel.options].some(o => o.value === prevEra)) eraSel.value = prevEra;
  }

  function applyFiltersAndRender() {
    const query = ($('searchInput').value || '').trim().toLowerCase();
    const mov = $('movementFilter').value;
    const era = $('eraFilter').value;
    const scope = $('scopeFilter').value;
    const sort = $('sortSelect').value;

    const favs = Store.getFavorites();
    const prog = Store.getProgress();

    filteredArtworks = artworks.filter(raw => {
      const art = I18n.getArt(raw);
      if (mov && art.movement !== mov) return false;
      if (era && (art.era || raw.era) !== era) return false;
      if (scope === 'favorites' && !favs.includes(raw.id)) return false;
      if (scope === 'unheard' && prog[raw.id] && prog[raw.id].layers.length > 0) return false;
      if (query) {
        const hay = [
          art.title, raw.title, art.artist, art.movement, art.location,
          raw.city, art.description, ...(raw.themes || [])
        ].join(' ').toLowerCase();
        if (!hay.includes(query)) return false;
      }
      return true;
    });

    if (sort === 'oldest') {
      filteredArtworks.sort((a, b) => (a.yearNum || 0) - (b.yearNum || 0));
    } else if (sort === 'newest') {
      filteredArtworks.sort((a, b) => (b.yearNum || 0) - (a.yearNum || 0));
    } else if (sort === 'az') {
      filteredArtworks.sort((a, b) => I18n.getArt(a).title.localeCompare(I18n.getArt(b).title));
    }

    const hasFilters = Boolean(query || mov || era || scope !== 'all' || sort !== 'curated');
    $('clearFiltersBtn').hidden = !hasFilters;
    $('resultsCount').textContent = I18n.t('resultsCount', {
      shown: filteredArtworks.length,
      total: artworks.length
    });

    renderActiveCollectionView();
  }

  function setCollectionView(view) {
    currentView = view;
    document.querySelectorAll('.view-tab').forEach(tab => {
      const active = tab.dataset.view === view;
      tab.classList.toggle('active', active);
      tab.setAttribute('aria-selected', String(active));
    });
    $('artGrid').hidden = view !== 'grid';
    $('timelineView').hidden = view !== 'timeline';
    $('museumsView').hidden = view !== 'museums';
    $('compareView').hidden = view !== 'compare';
    renderActiveCollectionView();
  }

  function renderActiveCollectionView() {
    if (currentView === 'grid') renderGallery(filteredArtworks);
    else if (currentView === 'timeline') renderTimeline(filteredArtworks);
    else if (currentView === 'museums') renderMuseums(filteredArtworks);
    else if (currentView === 'compare') renderCompareCards();
  }

  function renderGallery(list) {
    grid.innerHTML = '';
    if (!list.length) {
      const p = document.createElement('p');
      p.className = 'reflection-sub';
      p.textContent = I18n.t('noResults');
      grid.appendChild(p);
      return;
    }

    const favs = Store.getFavorites();
    const prog = Store.getProgress();

    list.forEach((raw) => {
      const art = I18n.getArt(raw);
      const origIdx = artworks.indexOf(raw);
      const heardCount = (prog[raw.id]?.layers || []).filter(l => l !== 'traditional').length;
      const hasAnyHeard = (prog[raw.id]?.layers || []).length > 0;
      const isFav = favs.includes(raw.id);

      const wrap = document.createElement('div');
      wrap.className = 'art-card-wrap';

      const favBtn = document.createElement('button');
      favBtn.type = 'button';
      favBtn.className = 'card-fav-btn' + (isFav ? ' saved' : '');
      favBtn.setAttribute('aria-pressed', String(isFav));
      favBtn.setAttribute('aria-label', `${isFav ? I18n.t('savedFav') : I18n.t('saveFav')}: ${art.title}`);
      favBtn.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h12v18l-6-4.5L6 21z" fill="' + (isFav ? 'currentColor' : 'none') + '" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"/></svg>';
      favBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        Store.toggleFavorite(raw.id);
        updateProgressStrip();
        applyFiltersAndRender();
      });

      const button = document.createElement('button');
      button.className = 'art-card';
      button.id = `card_${raw.id}`;
      button.type = 'button';
      button.style.setProperty('--card', raw.accent);
      button.setAttribute('aria-label', `${art.title} — ${art.artist}, ${art.year}`);

      const cardArt = document.createElement('div');
      cardArt.className = 'card-art';

      const img = document.createElement('img');
      img.src = raw.thumb || raw.image;
      img.alt = '';
      img.loading = 'lazy';
      cardArt.appendChild(img);

      const num = document.createElement('span');
      num.className = 'card-number';
      num.textContent = `${String(origIdx + 1).padStart(2, '0')} / ${String(artworks.length).padStart(2, '0')}`;
      cardArt.appendChild(num);

      if (hasAnyHeard) {
        const badge = document.createElement('span');
        badge.className = 'card-progress-badge';
        badge.textContent = `${heardCount}/4`;
        cardArt.appendChild(badge);
      }

      const meta = document.createElement('div');
      meta.className = 'card-meta';
      const titleEl = document.createElement('strong');
      titleEl.textContent = art.title;
      const yearEl = document.createElement('span');
      yearEl.textContent = art.year;
      meta.append(titleEl, yearEl);

      const artistEl = document.createElement('p');
      artistEl.className = 'card-artist';
      artistEl.textContent = `${art.artist}, ${art.movement}`;

      button.append(cardArt, meta, artistEl);
      button.addEventListener('click', () => {
        lastTriggerCardId = button.id;
        openArtwork(raw.id, true);
      });

      wrap.append(favBtn, button);
      grid.appendChild(wrap);
    });
  }

  function renderTimeline(list) {
    const wrap = $('timelineView');
    wrap.innerHTML = '';
    const sorted = [...list].sort((a, b) => (a.yearNum || 0) - (b.yearNum || 0));
    sorted.forEach(raw => {
      const art = I18n.getArt(raw);
      const item = document.createElement('div');
      item.className = 'timeline-item';

      const img = document.createElement('img');
      img.className = 'timeline-thumb';
      img.src = raw.thumb || raw.image;
      img.alt = art.title;
      img.loading = 'lazy';

      const body = document.createElement('div');
      const yr = document.createElement('div');
      yr.className = 'timeline-year';
      yr.textContent = `${art.year}, ${art.movement}`;
      const h = document.createElement('strong');
      h.textContent = `${art.title} — ${art.artist}`;
      const desc = document.createElement('p');
      desc.className = 'card-artist';
      desc.textContent = art.description;
      body.append(yr, h, desc);

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'pill-btn';
      btn.textContent = I18n.t('openSlideArtwork');
      btn.addEventListener('click', () => openArtwork(raw.id, true));

      item.append(img, body, btn);
      wrap.appendChild(item);
    });
  }

  function renderMuseums(list) {
    const wrap = $('museumsView');
    wrap.innerHTML = '';
    const groups = {};
    list.forEach(raw => {
      const city = raw.city || 'Other';
      if (!groups[city]) groups[city] = [];
      groups[city].push(raw);
    });

    Object.entries(groups).sort((a, b) => b[1].length - a[1].length).forEach(([city, items]) => {
      const card = document.createElement('div');
      card.className = 'city-card';
      const h3 = document.createElement('h3');
      h3.innerHTML = '';
      h3.appendChild(document.createTextNode(city));
      const cnt = document.createElement('small');
      cnt.textContent = String(items.length);
      h3.appendChild(cnt);

      const listEl = document.createElement('div');
      listEl.className = 'city-works-list';
      items.forEach(raw => {
        const art = I18n.getArt(raw);
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'city-work-btn';
        const img = document.createElement('img');
        img.src = raw.thumb || raw.image;
        img.alt = '';
        const info = document.createElement('span');
        const st = document.createElement('strong');
        st.textContent = art.title;
        const sm = document.createElement('small');
        sm.style.display = 'block';
        sm.textContent = art.location;
        info.append(st, sm);
        btn.append(img, info);
        btn.addEventListener('click', () => openArtwork(raw.id, true));
        listEl.appendChild(btn);
      });

      card.append(h3, listEl);
      wrap.appendChild(card);
    });
  }

  function populateComparePickers() {
    const selA = $('compareSelectA');
    const selB = $('compareSelectB');
    if (!selA || !selB) return;
    const prevA = selA.value || 'mona-lisa';
    const prevB = selB.value || 'girl-with-pearl';

    [selA, selB].forEach(sel => {
      sel.innerHTML = '';
      artworks.forEach(raw => {
        const art = I18n.getArt(raw);
        const opt = document.createElement('option');
        opt.value = raw.id;
        opt.textContent = `${art.title} (${art.artist}, ${art.year})`;
        sel.appendChild(opt);
      });
    });

    selA.value = artworks.some(a => a.id === prevA) ? prevA : artworks[0]?.id;
    selB.value = artworks.some(a => a.id === prevB) ? prevB : artworks[1]?.id;
  }

  function renderCompareCards() {
    const wrap = $('compareCards');
    if (!wrap) return;
    const aRaw = artworks.find(a => a.id === $('compareSelectA').value);
    const bRaw = artworks.find(a => a.id === $('compareSelectB').value);
    wrap.innerHTML = '';

    [aRaw, bRaw].forEach(raw => {
      if (!raw) return;
      const art = I18n.getArt(raw);
      const card = document.createElement('div');
      card.className = 'compare-card';

      const img = document.createElement('img');
      img.src = raw.thumb || raw.image;
      img.alt = art.title;

      const h4 = document.createElement('h4');
      h4.textContent = art.title;

      const meta = document.createElement('p');
      meta.className = 'card-artist';
      meta.textContent = `${art.artist}, ${art.year}, ${art.movement}`;

      const loc = document.createElement('p');
      loc.className = 'location-line';
      loc.textContent = [art.location, art.dimensions, art.medium].filter(Boolean).join(', ');

      const desc = document.createElement('p');
      desc.textContent = art.description;

      const swatches = document.createElement('div');
      swatches.className = 'compare-swatches';
      (raw.colors || []).forEach(c => {
        const s = document.createElement('span');
        s.className = 'compare-swatch';
        s.style.background = c.hex;
        s.title = I18n.getLang() === 'tr' ? `${c.nameTr}: ${c.senseTr}` : `${c.name}: ${c.sense}`;
        swatches.appendChild(s);
      });

      const openBtn = document.createElement('button');
      openBtn.type = 'button';
      openBtn.className = 'pill-btn';
      openBtn.textContent = I18n.t('openSlideArtwork');
      openBtn.addEventListener('click', () => openArtwork(raw.id, true));

      card.append(img, h4, meta, loc, swatches, desc, openBtn);
      wrap.appendChild(card);
    });
  }

  function speakComparison() {
    const aRaw = artworks.find(a => a.id === $('compareSelectA').value);
    const bRaw = artworks.find(a => a.id === $('compareSelectB').value);
    if (!aRaw || !bRaw) return;
    const a = I18n.getArt(aRaw);
    const b = I18n.getArt(bRaw);
    const diffYears = Math.abs((aRaw.yearNum || 0) - (bRaw.yearNum || 0));
    const isTr = I18n.getLang() === 'tr';

    const text = isTr
      ? `${a.title} ve ${b.title} karşılaştırması. İki eser arasında yaklaşık ${diffYears} yıl fark bulunuyor. ${a.artist} tarafından ${a.year} yılında üretilen ${a.title}, ${a.movement} akımına aittir ve ${a.medium} ile yapılmıştır: ${a.description} Buna karşılık ${b.artist} tarafından ${b.year} yılında üretilen ${b.title}, ${b.movement} akımına aittir ve ${b.medium} ile yapılmıştır: ${b.description}`
      : `Comparing ${a.title} and ${b.title}. Separated by about ${diffYears} years, ${a.title} by ${a.artist} (${a.year}) belongs to ${a.movement} and uses ${a.medium}: ${a.description} By contrast, ${b.title} by ${b.artist} (${b.year}) belongs to ${b.movement} and uses ${b.medium}: ${b.description}`;

    Audio.speak({ text, label: 'Comparison', lang: I18n.getLang() });
  }

  function updateProgressStrip() {
    const prog = Store.getProgress();
    const favs = Store.getFavorites();
    const exploredCount = Object.keys(prog).filter(id => prog[id]?.layers?.length > 0).length;
    $('progressSummaryText').textContent = I18n.t('progressSummary', {
      explored: exploredCount,
      total: artworks.length,
      favorites: favs.length
    });
    const pct = artworks.length ? Math.round((exploredCount / artworks.length) * 100) : 0;
    $('collectionProgressFill').style.width = `${pct}%`;

    const contBtn = $('continueLastBtn');
    const lastArt = prefs.lastArtworkId && artworks.find(a => a.id === prefs.lastArtworkId);
    if (lastArt) {
      contBtn.hidden = false;
      contBtn.textContent = I18n.t('continueBtn', { title: I18n.getArt(lastArt).title });
    } else {
      contBtn.hidden = true;
    }
  }

  function openArtwork(id, updateHash = true) {
    const raw = artworks.find(item => item.id === id);
    if (!raw) return;

    currentArtwork = raw;
    Store.track('open_artwork', raw.id);
    prefs = Store.updatePrefs({ lastArtworkId: raw.id });
    updateProgressStrip();

    stopAllNarration(false);
    Audio.setAmbientProfile(raw.soundscape || 'warm-interior');

    if (updateHash && window.location.hash !== `#artwork/${raw.id}`) {
      window.location.hash = `#artwork/${raw.id}`;
    }

    if (activeTour) {
      const idx = activeTour.artworks.indexOf(raw.id);
      if (idx >= 0) activeTourStep = idx;
      updateTourUI();
    }

    isVeiled = Boolean(prefs.audioFirstDefault);
    isHotspotsOn = false;
    setSonifyMode(false);
    $('sketchCompareBox').hidden = true;
    $('sketchPadWrap').hidden = true;
    $('veilIntroState').hidden = false;
    Sketch.clear();

    populateArtworkDetail(raw, true);

    detail.hidden = false;
    collection.hidden = true;
    toursSection.hidden = true;
    heroSection.hidden = true;
    aboutSection.hidden = true;

    window.scrollTo({ top: 0, behavior: prefs.reducedMotion ? 'auto' : 'smooth' });
    setTimeout(() => $('artworkTitle').focus(), 60);
  }

  function populateArtworkDetail(raw, reloadImage = true) {
    const art = I18n.getArt(raw);
    const idx = artworks.indexOf(raw);

    detail.style.setProperty('--active-accent', raw.accent);
    $('artworkMovement').textContent = art.movement;
    $('artworkTitle').textContent = art.title;
    $('artworkArtist').textContent = `${art.artist}, ${art.year}`;
    $('artworkLocation').textContent = art.location;
    $('artworkRights').textContent = rightsLine(raw);
    $('artworkDescription').textContent = art.description;
    $('detailNumber').textContent = `${String(idx + 1).padStart(2, '0')} / ${String(artworks.length).padStart(2, '0')}`;
    $('visualLabel').textContent = `${art.title.toUpperCase()} — ${art.artist.toUpperCase()}`;

    const specs = $('artworkSpecs');
    specs.innerHTML = '';
    if (raw.dimensions) {
      const s1 = document.createElement('span');
      s1.className = 'spec-badge';
      s1.textContent = `${I18n.t('dimensionsLabel')}: ${raw.dimensions}`;
      specs.appendChild(s1);
    }
    if (art.medium) {
      const s2 = document.createElement('span');
      s2.className = 'spec-badge';
      s2.textContent = `${I18n.t('mediumLabel')}: ${art.medium}`;
      specs.appendChild(s2);
    }

    const isFav = Store.getFavorites().includes(raw.id);
    const favBtn = $('favDetailBtn');
    favBtn.setAttribute('aria-pressed', String(isFav));
    favBtn.textContent = isFav ? I18n.t('savedFav') : I18n.t('saveFav');

    const promptObj = raw.reflectionPrompt;
    $('reflectionPromptQuote').textContent = promptObj
      ? `“${promptObj[I18n.getLang()] || promptObj.en}”`
      : '';

    if (reloadImage) {
      const img = $('artworkImage');
      const placeholder = $('imagePlaceholder');
      img.hidden = true;
      placeholder.hidden = false;
      img.onload = () => { img.hidden = false; placeholder.hidden = true; };
      img.onerror = () => { img.hidden = true; placeholder.hidden = false; };
      img.src = raw.image;
      img.alt = `${art.title} — ${art.artist}`;
    }

    updateAudioFirstUI();
    renderHotspots(raw);
    renderSensoryPalette(raw);
    renderDocentChips(raw);
    $('docentAnswerBox').hidden = true;
    $('docentInput').value = '';

    setMode(prefs.defaultMode || 'traditional', false);
    updateLayerHeardBadges();
    renderReflections();
  }

  function closeArtworkToCollection(updateHash = true) {
    stopAllNarration(false);
    setSonifyMode(false);
    isAutoTourRunning = false;
    updateAutoTourBtn();

    detail.hidden = true;
    collection.hidden = false;
    toursSection.hidden = false;
    heroSection.hidden = false;
    aboutSection.hidden = false;

    if (updateHash && window.location.hash.startsWith('#artwork/')) {
      history.pushState(null, '', '#collection');
    }
    collection.scrollIntoView({ behavior: prefs.reducedMotion ? 'auto' : 'smooth', block: 'start' });

    if (lastTriggerCardId && $(lastTriggerCardId)) {
      setTimeout(() => $(lastTriggerCardId).focus(), 80);
    }
  }

  function navigateArtwork(step) {
    if (!currentArtwork || !artworks.length) return;
    if (activeTour) {
      const nextStep = (activeTourStep + step + activeTour.artworks.length) % activeTour.artworks.length;
      activeTourStep = nextStep;
      openArtwork(activeTour.artworks[nextStep], true);
      return;
    }
    const idx = artworks.indexOf(currentArtwork);
    const nextIdx = (idx + step + artworks.length) % artworks.length;
    openArtwork(artworks[nextIdx].id, true);
  }

  function updateAudioFirstUI() {
    const visual = $('artworkVisual');
    const veil = $('audioFirstVeil');
    const toggleBtn = $('toggleAudioFirstBtn');
    const toggleLbl = $('toggleAudioFirstLabel');

    visual.classList.toggle('veiled', isVeiled);
    veil.hidden = !isVeiled;
    toggleBtn.setAttribute('aria-pressed', String(isVeiled));
    toggleLbl.textContent = isVeiled ? I18n.t('audioFirstActive') : I18n.t('audioFirstToggle');
  }

  function toggleAudioFirstVeil(forceState) {
    const next = typeof forceState === 'boolean' ? forceState : !isVeiled;
    if (isVeiled && !next) Store.track('audio_first_reveal');
    isVeiled = next;
    updateAudioFirstUI();
    announce(isVeiled ? I18n.t('veilTitle') : I18n.t('veilReveal'));
  }

  function renderHotspots(raw) {
    const layer = $('hotspotsLayer');
    const readout = $('hotspotReadout');
    const pillList = $('hotspotPillList');
    const toggleBtn = $('toggleHotspotsBtn');

    layer.innerHTML = '';
    pillList.innerHTML = '';

    const spots = raw.hotspots || [];
    toggleBtn.hidden = spots.length === 0;
    toggleBtn.setAttribute('aria-pressed', String(isHotspotsOn));
    layer.hidden = !isHotspotsOn;
    readout.hidden = !isHotspotsOn;

    const isTr = I18n.getLang() === 'tr';

    spots.forEach((h, idx) => {
      const label = isTr ? (h.labelTr || h.label) : h.label;
      const text = isTr ? (h.textTr || h.text) : h.text;

      const dot = document.createElement('button');
      dot.type = 'button';
      dot.className = 'hotspot-dot';
      dot.style.left = `${h.x}%`;
      dot.style.top = `${h.y}%`;
      dot.dataset.hotspotId = h.id;
      dot.textContent = String(idx + 1);
      dot.setAttribute('aria-label', `${idx + 1}. ${label}`);
      dot.addEventListener('click', () => activateHotspot(h, idx));
      layer.appendChild(dot);

      const pill = document.createElement('button');
      pill.type = 'button';
      pill.className = 'chip-btn';
      pill.dataset.hotspotId = h.id;
      pill.textContent = `${idx + 1}. ${label}`;
      pill.addEventListener('click', () => activateHotspot(h, idx));
      pillList.appendChild(pill);
    });

    if (spots[0]) {
      $('hotspotReadoutTitle').textContent = isTr ? spots[0].labelTr : spots[0].label;
      $('hotspotReadoutText').textContent = isTr ? spots[0].textTr : spots[0].text;
    }
  }

  function activateHotspot(h, idx) {
    const isTr = I18n.getLang() === 'tr';
    const label = isTr ? (h.labelTr || h.label) : h.label;
    const text = isTr ? (h.textTr || h.text) : h.text;

    Store.track('hotspot');
    if (navigator.vibrate) navigator.vibrate(18);

    Sensory.playSpatialBeacon(h.x, h.y);

    document.querySelectorAll('.hotspot-dot, .hotspot-pill-list .chip-btn').forEach(el => {
      el.classList.toggle('active', el.dataset.hotspotId === h.id);
    });

    $('hotspotReadoutTitle').textContent = `${idx + 1}. ${label}`;
    $('hotspotReadoutText').textContent = text;

    Audio.speak({
      text: `${label}. ${text}`,
      label,
      lang: I18n.getLang()
    });
  }

  function setSonifyMode(enable) {
    isSonifyOn = Boolean(enable);
    const layer = $('sonifyLayer');
    const readout = $('sonifyReadout');
    const btn = $('toggleSonifyBtn');
    const lbl = $('toggleSonifyLabel');

    if (isSonifyOn) {
      if (isVeiled) toggleAudioFirstVeil(false);
      if (isHotspotsOn) {
        isHotspotsOn = false;
        if (currentArtwork) renderHotspots(currentArtwork);
      }
      Sensory.loadImageToCanvas($('artworkImage'));
    } else {
      Sensory.stopSonifier();
      if ($('sonifyCursor')) $('sonifyCursor').hidden = true;
    }

    if (layer) layer.hidden = !isSonifyOn;
    if (readout) readout.hidden = !isSonifyOn;
    if (btn) btn.setAttribute('aria-pressed', String(isSonifyOn));
    if (lbl) lbl.textContent = isSonifyOn ? I18n.t('sonifyActive') : I18n.t('sonifyToggle');
  }

  function handleSonifyPointer(e) {
    if (!isSonifyOn) return;
    const layer = $('sonifyLayer');
    const rect = layer.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const ny = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));

    const cursor = $('sonifyCursor');
    if (cursor) {
      cursor.hidden = false;
      cursor.style.left = `${nx * 100}%`;
      cursor.style.top = `${ny * 100}%`;
    }

    const sample = Sensory.sampleAt(nx, ny, I18n.getLang());
    if (sample) {
      $('sonifySwatch').style.background = sample.hex;
      $('sonifyColorName').textContent = `${sample.description}, ${sample.posLabel}`;
      $('sonifyMeta').textContent = `${sample.hex.toUpperCase()}, ${I18n.getLang() === 'tr' ? 'Parlaklık' : 'Brightness'} ${sample.brightness}%, ${I18n.getLang() === 'tr' ? 'Kontrast' : 'Contrast'} ${sample.edge}%`;
    }
  }

  function loadAiSettingsForm() {
    const s = AI.getSettings();
    if ($('aiStudioVoiceToggle')) $('aiStudioVoiceToggle').checked = s.studioVoiceEnabled;
    if ($('aiStudioVoiceSelect')) $('aiStudioVoiceSelect').value = s.studioVoiceName || 'Kore';
    if ($('aiGeminiKeyInput')) $('aiGeminiKeyInput').value = s.geminiApiKey || '';
  }

  function compressImageFile(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = reject;
      reader.onload = () => {
        const img = new Image();
        img.onerror = reject;
        img.onload = () => {
          const maxDim = 960;
          const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
          const c = document.createElement('canvas');
          c.width = Math.max(1, Math.round(img.width * scale));
          c.height = Math.max(1, Math.round(img.height * scale));
          c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
          const dataUrl = c.toDataURL('image/jpeg', 0.85);
          resolve({ dataUrl, img });
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  function handleHotspotPointerMove(e) {
    if (!isHotspotsOn || !currentArtwork || !currentArtwork.hotspots?.length) return;
    if (e.pointerType === 'mouse' && e.buttons === 0) return;

    const rect = $('hotspotsLayer').getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * 100;
    const py = ((e.clientY - rect.top) / rect.height) * 100;

    let closest = null;
    let closestIdx = -1;
    let minDist = 14;
    currentArtwork.hotspots.forEach((h, i) => {
      const dist = Math.hypot(h.x - px, h.y - py);
      if (dist < minDist) {
        minDist = dist;
        closest = h;
        closestIdx = i;
      }
    });

    if (closest && closest.id !== lastTouchedHotspotId) {
      lastTouchedHotspotId = closest.id;
      activateHotspot(closest, closestIdx);
    }
  }

  function renderSensoryPalette(raw) {
    const list = $('paletteList');
    const box = $('sensoryPaletteBox');
    list.innerHTML = '';
    const colors = raw.colors || [];
    box.hidden = colors.length === 0;
    const isTr = I18n.getLang() === 'tr';

    colors.forEach(c => {
      const item = document.createElement('div');
      item.className = 'palette-item';
      const sw = document.createElement('span');
      sw.className = 'palette-swatch';
      sw.style.background = c.hex;
      const txt = document.createElement('div');
      const name = document.createElement('strong');
      name.textContent = isTr ? (c.nameTr || c.name) : c.name;
      const sense = document.createElement('small');
      sense.textContent = isTr ? (c.senseTr || c.sense) : c.sense;
      txt.append(name, sense);
      item.append(sw, txt);
      list.appendChild(item);
    });
  }

  function speakPalette() {
    if (!currentArtwork || !currentArtwork.colors?.length) return;
    const isTr = I18n.getLang() === 'tr';
    const art = I18n.getArt(currentArtwork);
    const desc = currentArtwork.colors
      .map(c => isTr ? `${c.nameTr}: ${c.senseTr}` : `${c.name}: ${c.sense}`)
      .join('. ');
    const intro = isTr ? `${art.title} duyusal renk paleti. ` : `Sensory color palette of ${art.title}. `;
    speakWithPlayer(intro + desc, I18n.t('paletteEyebrow'));
  }

  function stopAllNarration(keepPanelOpen = false) {
    layerSequenceQueue = [];
    Audio.stop(true);
    pauseResumeBtn.textContent = I18n.t('pause');
    document.querySelectorAll('.layer-button').forEach(b => b.classList.remove('playing-layer'));
    if (!keepPanelOpen) {
      playerWrap.hidden = true;
      currentLayer = null;
      audioStatus.textContent = '';
      $('audioProgressFill').style.width = '0%';
      $('audioProgressBar').setAttribute('aria-valuenow', '0');
    }
  }

  function renderSynchronizedTranscript(sentences) {
    transcriptText.innerHTML = '';
    sentences.forEach((sent, idx) => {
      const span = document.createElement('span');
      span.className = 'transcript-sentence';
      span.dataset.idx = String(idx);
      span.tabIndex = 0;
      span.setAttribute('role', 'button');
      span.textContent = sent + ' ';
      span.addEventListener('click', () => Audio.jumpToSentence(idx));
      span.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          Audio.jumpToSentence(idx);
        }
      });
      transcriptText.appendChild(span);
    });
  }

  function highlightSentence(idx, total) {
    const spans = transcriptText.querySelectorAll('.transcript-sentence');
    spans.forEach((s, i) => s.classList.toggle('active', i === idx));
    const pct = total > 0 ? Math.round(((idx + 1) / total) * 100) : 0;
    $('audioProgressFill').style.width = `${pct}%`;
    $('audioProgressBar').setAttribute('aria-valuenow', String(pct));
  }

  function speakWithPlayer(text, label, audioUrl = '', onComplete = null) {
    playerWrap.hidden = false;
    $('nowPlaying').textContent = `${label.toUpperCase()} (${prefs.rate || 1}x)`;

    const sentences = Audio.speak({
      text,
      label,
      lang: I18n.getLang(),
      audioUrl,
      onSentence: (idx, total) => highlightSentence(idx, total),
      onStateChange: (st) => {
        if (st.status === 'playing') {
          pauseResumeBtn.textContent = I18n.t('pause');
          $('nowPlaying').textContent = `${st.label.toUpperCase()} (${st.rate}x)`;
          audioStatus.textContent = I18n.t('narratingStatus', {
            i: st.index + 1,
            n: st.total,
            rate: st.rate,
            sec: st.remainingSec
          });
        } else if (st.status === 'paused') {
          pauseResumeBtn.textContent = I18n.t('resume');
          audioStatus.textContent = I18n.t('pausedStatus', { i: st.index + 1, n: st.total });
        } else if (st.status === 'finished') {
          pauseResumeBtn.textContent = I18n.t('replay');
          audioStatus.textContent = I18n.t('finishedStatus');
          $('audioProgressFill').style.width = '100%';
          $('audioProgressBar').setAttribute('aria-valuenow', '100');
        } else if (st.status === 'loading') {
          audioStatus.textContent = I18n.t('studioLoading');
        } else if (st.status === 'unsupported') {
          audioStatus.textContent = I18n.t('noSpeechSupport');
        } else if (st.status === 'stopped' || st.status === 'error') {
          audioStatus.textContent = I18n.t('stoppedStatus');
        }
      },
      onComplete
    });

    renderSynchronizedTranscript(sentences);
  }

  async function playLayer(layer, onComplete = null) {
    if (!currentArtwork) return;
    currentLayer = layer;
    const art = I18n.getArt(currentArtwork);
    const layerLabels = I18n.t('layerNames') || {};
    const label = layerLabels[layer] || layer;
    const text = (art.transcripts && art.transcripts[layer])
      ? art.transcripts[layer]
      : 'No description available yet.';

    const lang = I18n.getLang();
    let audioUrl = (currentArtwork.audio && currentArtwork.audio[lang] && currentArtwork.audio[lang][layer])
      || (currentArtwork.audio && currentArtwork.audio[layer])
      || '';

    Store.markLayerHeard(currentArtwork.id, layer);
    Store.track('layer', layer);
    updateLayerHeardBadges();
    updateProgressStrip();

    document.querySelectorAll('.layer-button').forEach(b => {
      b.classList.toggle('playing-layer', b.dataset.layer === layer);
    });

    if (!audioUrl && AI.getSettings().studioVoiceEnabled) {
      playerWrap.hidden = false;
      audioStatus.textContent = I18n.t('studioLoading');
      audioUrl = await AI.synthesizeStudioSpeech(text, lang);
    }

    speakWithPlayer(text, label, audioUrl, () => {
      if (layerSequenceQueue.length > 0) {
        const nextLayer = layerSequenceQueue.shift();
        setTimeout(() => playLayer(nextLayer, onComplete), 500);
      } else if (typeof onComplete === 'function') {
        onComplete();
      }
    });
  }

  function playAllFourLayers() {
    if (!currentArtwork) return;
    setMode('explore', false);
    layerSequenceQueue = ['context', 'technique', 'interpretation'];
    playLayer('observation');
  }

  function updateLayerHeardBadges() {
    if (!currentArtwork) return;
    const heard = Store.getProgress()[currentArtwork.id]?.layers || [];
    document.querySelectorAll('[data-heard-layer]').forEach(badge => {
      const isHeard = heard.includes(badge.dataset.heardLayer);
      badge.hidden = !isHeard;
      badge.textContent = I18n.t('heardBadge');
    });
  }

  function setMode(mode, save = true) {
    const isTraditional = mode === 'traditional';
    if (save) {
      prefs = Store.updatePrefs({ defaultMode: mode });
      Store.track('mode', mode);
    }

    $('traditionalMode').classList.toggle('active', isTraditional);
    $('traditionalMode').setAttribute('aria-pressed', String(isTraditional));
    $('exploreMode').classList.toggle('active', !isTraditional);
    $('exploreMode').setAttribute('aria-pressed', String(!isTraditional));

    $('traditionalPanel').hidden = !isTraditional;
    $('explorePanel').hidden = isTraditional;
    stopAllNarration(false);
  }

  function updateAmbientBtnLabel() {
    const btn = $('ambientToggle');
    if (!btn) return;
    const on = Audio.isAmbientOn();
    btn.textContent = on ? I18n.t('galleryToneOn') : I18n.t('galleryToneOff');
    btn.setAttribute('aria-pressed', String(on));
  }

  function renderDocentChips(raw) {
    const wrap = $('docentChips');
    wrap.innerHTML = '';
    Docent.getSuggestedQuestions(raw, I18n.getLang()).forEach(q => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'chip-btn';
      btn.textContent = q;
      btn.addEventListener('click', () => {
        $('docentInput').value = q;
        submitDocentQuestion(q);
      });
      wrap.appendChild(btn);
    });
  }

  async function submitDocentQuestion(qText) {
    if (!currentArtwork || !qText.trim()) return;
    Store.track('docent');
    // A live answer can take a few seconds: show the question and a waiting line right away.
    $('docentQuestionEcho').textContent = qText.trim();
    $('docentAnswerText').textContent = I18n.t('docentThinking');
    $('docentAnswerBox').hidden = false;
    const answer = await Docent.ask(currentArtwork, qText.trim(), I18n.getLang());
    if ($('docentQuestionEcho').textContent !== qText.trim()) return; // a newer question took over
    $('docentAnswerText').textContent = answer;
    speakWithPlayer(answer, I18n.t('docentEyebrow'));
  }

  function resetListenBtn() {
    if (!activeListenBtn) return;
    activeListenBtn.textContent = I18n.t('listenReflection');
    activeListenBtn.classList.remove('active');
    activeListenBtn = null;
  }

  function setReflectionStatus(msg) {
    const el = $('reflectionStatus');
    if (el) el.textContent = msg;
  }

  function renderMoodChips() {
    const wrap = $('moodChips');
    if (!wrap) return;
    wrap.innerHTML = '';
    const isTr = I18n.getLang() === 'tr';
    I18n.MOODS.forEach(m => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'chip-btn' + (selectedMood === m.id ? ' active' : '');
      btn.textContent = isTr ? m.tr : m.en;
      btn.setAttribute('aria-pressed', String(selectedMood === m.id));
      btn.addEventListener('click', () => {
        selectedMood = selectedMood === m.id ? '' : m.id;
        renderMoodChips();
      });
      wrap.appendChild(btn);
    });
  }

  async function renderReflections() {
    if (!currentArtwork) return;
    setReflectionStatus('');
    activeListenBtn = null;
    const list = $('reflectionList');
    const artId = currentArtwork.id;
    let items = await Store.fetchReflections(artId);

    const samples = I18n.SAMPLE_REFLECTIONS[artId] || [];
    if (!items.length && samples.length) {
      items = samples;
    }

    list.innerHTML = '';
    if (!items.length) {
      const p = document.createElement('p');
      p.className = 'reflection-sub';
      p.textContent = I18n.t('noReflections');
      list.appendChild(p);
      return;
    }

    const isTr = I18n.getLang() === 'tr';

    items.forEach(item => {
      const card = document.createElement('div');
      card.className = 'reflection-item';

      const head = document.createElement('div');
      head.className = 'reflection-item-head';

      const who = document.createElement('span');
      who.textContent = `${item.name || 'Visitor'}, ${item.sample ? I18n.t('sampleBadge') : item.date}`;
      if (item.mood) {
        const moodObj = I18n.MOODS.find(m => m.id === item.mood);
        if (moodObj) {
          const mb = document.createElement('span');
          mb.className = 'mood-badge';
          mb.textContent = isTr ? moodObj.tr : moodObj.en;
          who.appendChild(mb);
        }
      }

      const actions = document.createElement('div');
      actions.className = 'reflection-item-actions';

      const listenBtn = document.createElement('button');
      listenBtn.type = 'button';
      listenBtn.className = 'listen-reflection-btn';
      listenBtn.textContent = I18n.t('listenReflection');
      listenBtn.addEventListener('click', () => {
        // The audio player sits far above the wall, so the button itself shows play/stop state.
        if (activeListenBtn === listenBtn) {
          Audio.stop();
          resetListenBtn();
          return;
        }
        resetListenBtn();
        activeListenBtn = listenBtn;
        listenBtn.textContent = I18n.t('stop');
        listenBtn.classList.add('active');
        currentLayer = null;
        const prefix = isTr ? `${item.name || 'Bir ziyaretçi'} paylaştı: ` : `${item.name || 'A visitor'} shared: `;
        speakWithPlayer(prefix + item.text, I18n.t('reflectionEyebrow'), '', resetListenBtn);
      });
      actions.appendChild(listenBtn);

      if (item.mine && !item.sample) {
        const editBtn = document.createElement('button');
        editBtn.type = 'button';
        editBtn.className = 'listen-reflection-btn';
        editBtn.textContent = I18n.t('editReflection');
        editBtn.addEventListener('click', () => {
          const updated = window.prompt(I18n.t('editReflection'), item.text);
          if (updated && updated.trim()) {
            Store.updateLocalReflection(artId, item.id, updated.trim());
            renderReflections();
          }
        });

        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'listen-reflection-btn';
        delBtn.textContent = I18n.t('deleteReflection');
        delBtn.addEventListener('click', () => {
          Store.deleteLocalReflection(artId, item.id);
          renderReflections();
        });
        actions.append(editBtn, delBtn);
      }

      head.append(who, actions);

      const p = document.createElement('p');
      p.textContent = item.text;

      card.append(head, p);
      list.appendChild(card);
    });
  }

  const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;

  const MIC_SVG = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>';
  const PLAY_SVG = '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 4l13 8-13 8z"/></svg>';
  const PAUSE_SVG = '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/></svg>';

  // Errors that will not fix themselves by restarting the recognizer.
  const VOICE_CMD_FATAL = { 'not-allowed': 'voiceCmdDenied', 'service-not-allowed': 'voiceCmdDenied', 'audio-capture': 'voiceCmdNoMic', 'network': 'voiceCmdFailed', 'language-not-supported': 'voiceCmdFailed' };

  // Native errors meaning "this browser has no speech service" (Brave reports 'network'): switch to Gemini transcription.
  const VOICE_CMD_CLOUD_FALLBACK = ['network', 'service-not-allowed', 'language-not-supported'];
  let useCloudVoice = !SpeechRec;
  let cloudVoice = null;

  function canCloudVoice() {
    return Boolean(window.MediaRecorder && navigator.mediaDevices?.getUserMedia)
      && (window.location.protocol !== 'file:' || Boolean(AI.getSettings().geminiApiKey));
  }

  function micErrorKey(e) {
    return e && e.name === 'NotFoundError' ? 'voiceCmdNoMic' : 'voiceCmdDenied';
  }

  // Gemini reliably accepts WAV, while MediaRecorder gives webm/ogg: decode and re-encode as 16 kHz mono WAV.
  async function blobToWavBase64(blob) {
    const decodeCtx = new (window.AudioContext || window.webkitAudioContext)();
    let decoded;
    try { decoded = await decodeCtx.decodeAudioData(await blob.arrayBuffer()); } finally { decodeCtx.close(); }
    const rate = 16000;
    const off = new OfflineAudioContext(1, Math.max(1, Math.ceil(decoded.duration * rate)), rate);
    const src = off.createBufferSource();
    src.buffer = decoded;
    src.connect(off.destination);
    src.start();
    const pcm = (await off.startRendering()).getChannelData(0);
    const view = new DataView(new ArrayBuffer(44 + pcm.length * 2));
    const writeStr = (o, str) => { for (let i = 0; i < str.length; i++) view.setUint8(o + i, str.charCodeAt(i)); };
    writeStr(0, 'RIFF'); view.setUint32(4, 36 + pcm.length * 2, true); writeStr(8, 'WAVE');
    writeStr(12, 'fmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
    view.setUint32(24, rate, true); view.setUint32(28, rate * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
    writeStr(36, 'data'); view.setUint32(40, pcm.length * 2, true);
    for (let i = 0; i < pcm.length; i++) view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, pcm[i])) * 0x7fff, true);
    const bytes = new Uint8Array(view.buffer);
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  }

  // Returns the transcript ('' if nothing was said) or null when no transcription service is reachable.
  async function transcribeClip(blob) {
    return AI.transcribeAudio(await blobToWavBase64(blob), 'audio/wav', I18n.getLang(), speechHint());
  }

  // Names visitors are likely to say, so the transcriber spells them right instead of guessing.
  function speechHint() {
    if (!currentArtwork) return 'ARTIFACT, museum, artwork, painting, müze, eser, tablo';
    const art = I18n.getArt(currentArtwork);
    return [...new Set([currentArtwork.title, art.title, currentArtwork.artist, art.movement])].filter(Boolean).join(', ');
  }

  // Simple level-based voice detection: records each utterance on the mic stream and hands it to onClip.
  // Returns stop(), which also releases the microphone. A clip cut short by stop() is dropped.
  function detectUtterances(stream, { onClip, onStart, silenceMs = 700, maxMs = 4000, isBusy = () => false }) {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    ctx.createMediaStreamSource(stream).connect(analyser);
    const buf = new Float32Array(analyser.fftSize);
    let recorder = null;
    let startedAt = 0;
    let lastLoud = 0;
    let noise = 0.01;
    let stopped = false;

    const timer = setInterval(() => {
      analyser.getFloatTimeDomainData(buf);
      let sum = 0;
      for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
      const rms = Math.sqrt(sum / buf.length);
      const loud = rms > Math.max(0.02, noise * 3);
      const now = Date.now();
      if (loud) lastLoud = now;
      else if (!recorder) noise = noise * 0.95 + rms * 0.05;

      if (!recorder && loud && !isBusy()) {
        const rec = new MediaRecorder(stream);
        const chunks = [];
        rec.ondataavailable = (ev) => { if (ev.data.size) chunks.push(ev.data); };
        rec.onstop = () => {
          recorder = null;
          const spokenMs = lastLoud - startedAt;
          // Under 300 ms is a click or bump, not speech.
          if (!stopped && spokenMs >= 300 && chunks.length) onClip(new Blob(chunks, { type: rec.mimeType }), spokenMs);
        };
        rec.start();
        recorder = rec;
        startedAt = now;
        if (onStart) onStart();
      } else if (recorder && recorder.state === 'recording' && (now - lastLoud > silenceMs || now - startedAt > maxMs)) {
        recorder.stop();
      }
    }, 50);

    return () => {
      stopped = true;
      clearInterval(timer);
      if (recorder && recorder.state === 'recording') recorder.stop();
      stream.getTracks().forEach(t => t.stop());
      ctx.close();
    };
  }

  // One-shot capture for a mic button. Records from the click, so the first word is never cut off,
  // and ends after silenceMs of quiet once speech began, or at maxMs. onClip gets null when nobody spoke.
  // Returns stop(), which drops the clip and releases the microphone.
  function recordUntilSilence(stream, { onClip, silenceMs = 1000, maxMs = 8000, noSpeechMs = 8000 }) {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    ctx.createMediaStreamSource(stream).connect(analyser);
    const buf = new Float32Array(analyser.fftSize);
    const recorder = new MediaRecorder(stream);
    const chunks = [];
    const t0 = Date.now();
    let noise = 0.01;
    let spokeAt = 0;
    let lastLoud = 0;
    let dropped = false;
    let timer = null;

    const release = () => {
      clearInterval(timer);
      stream.getTracks().forEach(t => t.stop());
      ctx.close();
    };
    recorder.ondataavailable = (ev) => { if (ev.data.size) chunks.push(ev.data); };
    recorder.onstop = () => {
      release();
      if (dropped) return;
      // Under 300 ms of sound is a click or bump, not speech.
      const spoke = spokeAt && lastLoud - spokeAt >= 300 && chunks.length;
      onClip(spoke ? new Blob(chunks, { type: recorder.mimeType }) : null);
    };
    recorder.start();

    timer = setInterval(() => {
      analyser.getFloatTimeDomainData(buf);
      let sum = 0;
      for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
      const rms = Math.sqrt(sum / buf.length);
      const loud = rms > Math.max(0.015, noise * 3);
      const now = Date.now();
      if (loud) {
        lastLoud = now;
        if (!spokeAt) spokeAt = now;
      } else if (!spokeAt) {
        noise = noise * 0.95 + rms * 0.05;
      }
      const done = spokeAt ? (now - lastLoud > silenceMs || now - t0 > maxMs) : now - t0 > noSpeechMs;
      if (done && recorder.state === 'recording') recorder.stop();
    }, 50);

    return () => {
      dropped = true;
      if (recorder.state === 'recording') recorder.stop(); else release();
    };
  }

  function attachOneShotMic(buttonEl, onTranscript, idleLabelFn, { silenceMs = 1000, maxMs = 8000, onMessage = null } = {}) {
    if (!buttonEl) return;
    const say = (msg) => { announce(msg); if (onMessage) onMessage(msg); };
    if (!SpeechRec && !canCloudVoice()) {
      buttonEl.hidden = true;
      return;
    }

    let rec = null;
    let active = false;
    let stopCloud = null;
    let run = 0;
    let cloudFailed = false;

    const resetBtn = () => {
      active = false;
      buttonEl.classList.remove('recording');
      if (idleLabelFn) {
        const label = idleLabelFn();
        if (label === null) buttonEl.innerHTML = MIC_SVG; else buttonEl.textContent = label;
      }
    };

    const showListening = () => {
      active = true;
      buttonEl.classList.add('recording');
      if (idleLabelFn) buttonEl.textContent = I18n.t('listeningMic');
    };

    const startCloud = async () => {
      const myRun = ++run;
      showListening();
      let stream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      } catch (e) {
        say(I18n.t(micErrorKey(e)));
        if (myRun === run) resetBtn();
        return;
      }
      if (myRun !== run || !active) { stream.getTracks().forEach(t => t.stop()); return; }

      stopCloud = recordUntilSilence(stream, {
        silenceMs,
        maxMs,
        onClip: async (blob) => {
          stopCloud = null;
          if (myRun !== run || !active) return;
          if (!blob) {
            say(I18n.t('noSpeechHeard'));
            resetBtn();
            return;
          }
          if (idleLabelFn) buttonEl.textContent = I18n.t('transcribingMic');
          try {
            const text = await transcribeClip(blob);
            if (myRun !== run || !active) return;
            if (text === null) {
              // No transcription service answered: the next click uses the browser's own recognizer.
              cloudFailed = true;
              say(I18n.t(SpeechRec ? 'dictationRetry' : 'voiceCmdFailed'));
            } else if (text) onTranscript(text);
            else say(I18n.t('noSpeechHeard'));
          } catch (e) {
            console.warn('Cloud dictation failed:', e);
            cloudFailed = true;
            say(I18n.t(SpeechRec ? 'dictationRetry' : 'voiceCmdFailed'));
          }
          if (myRun === run) resetBtn();
        }
      });
    };

    buttonEl.addEventListener('click', () => {
      if (active) {
        run++;
        if (stopCloud) { stopCloud(); stopCloud = null; }
        if (rec) { try { rec.stop(); } catch {} }
        resetBtn();
        return;
      }
      if (onMessage) onMessage('');
      // On a server, Whisper transcribes more accurately than the browser recognizer and hears
      // Turkish or English whatever the page language, so it goes first.
      const cloudFirst = window.location.protocol !== 'file:' && canCloudVoice() && !cloudFailed;
      if (useCloudVoice || cloudFirst) {
        if (canCloudVoice()) startCloud(); else say(I18n.t('voiceCmdFailed'));
        return;
      }
      try {
        rec = new SpeechRec();
        rec.lang = I18n.getLang() === 'tr' ? 'tr-TR' : 'en-US';
        rec.interimResults = false;
        let switchToCloud = false;
        showListening();

        rec.onresult = (ev) => {
          const spoken = ev.results?.[0]?.[0]?.transcript || '';
          if (spoken) onTranscript(spoken);
        };
        rec.onerror = (ev) => {
          if (VOICE_CMD_CLOUD_FALLBACK.includes(ev.error) && canCloudVoice()) { switchToCloud = true; return; }
          // 'aborted' is the user's own stop: no message.
          const key = ev.error === 'no-speech' ? 'noSpeechHeard' : VOICE_CMD_FATAL[ev.error];
          if (key) say(I18n.t(key));
          resetBtn();
        };
        rec.onend = () => {
          rec = null;
          if (switchToCloud && active) { useCloudVoice = true; startCloud(); } else resetBtn();
        };
        rec.start();
      } catch {
        say(I18n.t('voiceCmdFailed'));
        resetBtn();
      }
    });
  }

  // Hands-free command loop without the Web Speech API: each detected utterance goes to Gemini.
  async function startCloudVoiceCommands() {
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (e) {
      stopVoiceCommands(micErrorKey(e));
      return;
    }
    if (!isVoiceCmdOn) { stream.getTracks().forEach(t => t.stop()); return; }

    let busy = false;
    const session = {};
    session.stop = detectUtterances(stream, {
      isBusy: () => busy,
      onClip: async (blob) => {
        busy = true;
        try {
          const text = await transcribeClip(blob);
          if (cloudVoice !== session) return;
          if (text === null) { stopVoiceCommands('voiceCmdFailed'); return; }
          const cmd = text.toLocaleLowerCase(I18n.getLang() === 'tr' ? 'tr-TR' : 'en-US').trim();
          if (cmd) executeVoiceCommand(cmd);
        } catch (e) {
          console.warn('Cloud voice command failed:', e);
        } finally {
          busy = false;
        }
      }
    });
    cloudVoice = session;
  }

  function stopVoiceCommands(errorKey) {
    isVoiceCmdOn = false;
    const rec = voiceCmdRec;
    voiceCmdRec = null;
    if (rec) { try { rec.abort(); } catch {} }
    if (cloudVoice) { cloudVoice.stop(); cloudVoice = null; }
    $('voiceCmdToggle').setAttribute('aria-pressed', 'false');
    if (errorKey) {
      $('voiceCmdText').textContent = I18n.t(errorKey);
      $('voiceCmdBar').hidden = false;
      announce(I18n.t(errorKey));
    } else {
      $('voiceCmdBar').hidden = true;
    }
  }

  function toggleVoiceCommands() {
    if (isVoiceCmdOn) { stopVoiceCommands(); return; }
    if (useCloudVoice && !canCloudVoice()) { stopVoiceCommands('voiceCmdFailed'); return; }

    isVoiceCmdOn = true;
    $('voiceCmdBar').hidden = false;
    $('voiceCmdText').textContent = I18n.t('voiceCmdListening');
    $('voiceCmdToggle').setAttribute('aria-pressed', 'true');

    if (useCloudVoice) { startCloudVoiceCommands(); return; }

    const startLoop = () => {
      if (!isVoiceCmdOn) return;
      const lang = I18n.getLang() === 'tr' ? 'tr-TR' : 'en-US';
      const rec = new SpeechRec();
      let fatalKey = '';
      let switchToCloud = false;
      voiceCmdRec = rec;
      rec.lang = lang;
      rec.interimResults = false;
      rec.onresult = (ev) => {
        const cmd = (ev.results?.[0]?.[0]?.transcript || '').toLocaleLowerCase(lang).trim();
        if (cmd) executeVoiceCommand(cmd);
      };
      rec.onerror = (ev) => {
        if (VOICE_CMD_CLOUD_FALLBACK.includes(ev.error) && canCloudVoice()) switchToCloud = true;
        else fatalKey = VOICE_CMD_FATAL[ev.error] || '';
      };
      // Restart only from onend (it always follows onerror), and only for the current recognizer.
      rec.onend = () => {
        if (rec !== voiceCmdRec || !isVoiceCmdOn) return;
        if (switchToCloud) {
          useCloudVoice = true;
          voiceCmdRec = null;
          startCloudVoiceCommands();
        } else if (fatalKey) stopVoiceCommands(fatalKey);
        else setTimeout(startLoop, 300);
      };
      try {
        rec.start();
      } catch {
        stopVoiceCommands('voiceCmdFailed');
      }
    };
    startLoop();
  }

  function executeVoiceCommand(cmd) {
    Store.track('voice_cmd');
    $('voiceCmdText').textContent = I18n.t('voiceCmdHeard', { cmd });

    if (/(next|sonraki|ileri)/.test(cmd)) {
      if (!detail.hidden) navigateArtwork(1); else showSlide(slideIndex + 1);
    } else if (/(previous|prev|önceki|onceki)/.test(cmd)) {
      if (!detail.hidden) navigateArtwork(-1); else showSlide(slideIndex - 1);
    } else if (/(pause|duraklat|bekle)/.test(cmd)) {
      Audio.pause();
    } else if (/(resume|devam)/.test(cmd)) {
      Audio.resume();
    } else if (/(stop|dur|kapat)/.test(cmd)) {
      stopAllNarration(false);
    } else if (/(back|collection|geri|koleksiyon)/.test(cmd)) {
      if (!detail.hidden) closeArtworkToCollection(true);
    } else if (/(reveal|show|göster|goster|aç)/.test(cmd)) {
      if (!detail.hidden) toggleAudioFirstVeil(false);
    } else if (/(hide|gizle)/.test(cmd)) {
      if (!detail.hidden) toggleAudioFirstVeil(true);
    } else if (/(region|hotspot|bölge|bolge)/.test(cmd)) {
      if (!detail.hidden) $('toggleHotspotsBtn').click();
    } else if (/(observation|observe|gözlem|gozlem)/.test(cmd)) {
      if (!detail.hidden) { setMode('explore'); playLayer('observation'); }
    } else if (/(story|context|hikaye|hikâye|bağlam)/.test(cmd)) {
      if (!detail.hidden) { setMode('explore'); playLayer('context'); }
    } else if (/(technique|material|teknik|malzeme)/.test(cmd)) {
      if (!detail.hidden) { setMode('explore'); playLayer('technique'); }
    } else if (/(feeling|feel|interpret|yorum|his)/.test(cmd)) {
      if (!detail.hidden) { setMode('explore'); playLayer('interpretation'); }
    } else if (/(play|listen|dinle|oku)/.test(cmd)) {
      if (!detail.hidden) playLayer(currentLayer || 'traditional');
      else $('readIntroBtn').click();
    }
  }

  function rightsLine(raw) {
    const r = raw.rights || {};
    return r.status === 'copyrighted'
      ? I18n.t('rightsCopyrighted', { holder: r.holder })
      : I18n.t('rightsPublicDomain');
  }

  function openBrailleSheet() {
    if (!currentArtwork) return;
    const raw = currentArtwork;
    const img = $('artworkImage');
    const ratio = img && img.naturalWidth ? img.naturalWidth / img.naturalHeight : 1;
    const html = window.ArtifactTactile.buildSheet({
      art: I18n.getArt(raw), raw, lang: I18n.getLang(), t: I18n.t, ratio, rightsText: rightsLine(raw)
    });
    const url = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
    const win = window.open(url, '_blank');
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    announce(I18n.t(win ? 'brailleOpened' : 'braillePopupBlocked'));
  }

  function openCreditsModal() {
    const list = $('creditsList');
    list.innerHTML = '';
    artworks.forEach((raw) => {
      const art = I18n.getArt(raw);
      const r = raw.rights || {};
      const li = document.createElement('li');
      const name = document.createElement('strong');
      name.textContent = `${art.title}`;
      li.append(name, ` — ${art.artist}, ${art.year}. `);
      const status = document.createElement('span');
      status.className = r.status === 'copyrighted' ? 'credit-cr' : 'credit-pd';
      status.textContent = r.status === 'copyrighted'
        ? `${I18n.t('creditsCr', { year: r.protectedUntil })} (${r.holder})`
        : I18n.t('creditsPd');
      li.append(status, `. ${art.location}.`);
      list.appendChild(li);
    });
    openModal('creditsModal');
  }

  function openModal(id) {
    const el = $(id);
    if (!el) return;
    el.hidden = false;
    const focusable = el.querySelector('button, input, select, textarea');
    if (focusable) focusable.focus();
  }

  function closeModal(id) {
    const el = $(id);
    if (!el) return;
    el.hidden = true;
    if (id === 'shortcutsModal') stopShortcutReading();
  }

  function closeAllModals() {
    document.querySelectorAll('.modal-backdrop').forEach(m => { m.hidden = true; });
    stopShortcutReading();
  }

  function openZoomModal() {
    if (!currentArtwork) return;
    const art = I18n.getArt(currentArtwork);
    zoomScale = 1;
    zoomX = 0;
    zoomY = 0;
    $('zoomImage').src = currentArtwork.image;
    $('zoomImage').alt = `${art.title} — ${art.artist}`;
    $('zoomCaption').textContent = `${art.title}, ${art.artist} (${art.year})${art.dimensions ? ', ' + art.dimensions : ''}`;
    applyZoomTransform();
    openModal('zoomModal');
  }

  function applyZoomTransform() {
    $('zoomImage').style.transform = `translate(${zoomX}px, ${zoomY}px) scale(${zoomScale})`;
    $('zoomLevelLabel').textContent = `${Math.round(zoomScale * 100)}%`;
  }

  function openQrModal(singleArtwork = null) {
    const gridEl = $('qrGrid');
    gridEl.innerHTML = '';
    const base = window.location.href.split('#')[0];
    const items = singleArtwork ? [singleArtwork] : artworks;

    items.forEach(raw => {
      const art = I18n.getArt(raw);
      const url = `${base}#artwork/${raw.id}`;
      const card = document.createElement('div');
      card.className = 'qr-card';

      const tag = document.createElement('span');
      tag.className = 'qr-scan-tag';
      tag.textContent = 'ARTIFACT audio guide';

      const qrWrap = document.createElement('div');
      qrWrap.innerHTML = QR.toSVG(url, singleArtwork ? 210 : 155);

      const h4 = document.createElement('h4');
      h4.textContent = art.title;

      const sm = document.createElement('small');
      sm.textContent = `${art.artist}, ${art.year}`;

      card.append(tag, qrWrap, h4, sm);
      gridEl.appendChild(card);
    });

    openModal('qrModal');
  }

  function buildCuratorArtworkObject() {
    const slug = ($('curId').value || '').trim().toLowerCase().replace(/[^a-z0-9-]/g, '-');
    const yearStr = $('curYear').value.trim();
    const yearMatch = yearStr.match(/\d{4}/);
    const traditional = $('curTraditional').value.trim();
    return {
      id: slug || ('custom-' + Date.now()),
      title: $('curTitle').value.trim(),
      artist: $('curArtist').value.trim(),
      year: yearStr,
      yearNum: yearMatch ? parseInt(yearMatch[0], 10) : 2000,
      era: 'Custom',
      city: $('curLocation').value.trim().split(',').pop().trim() || 'Gallery',
      movement: $('curMovement').value.trim(),
      location: $('curLocation').value.trim(),
      dimensions: $('curDimensions').value.trim(),
      medium: $('curMedium').value.trim(),
      accent: $('curAccent').value || '#6a8ea1',
      description: $('curDesc').value.trim(),
      image: $('curImage').value.trim() || curatorImageDataUrl || 'assets/images/starry-night.jpg',
      thumb: $('curImage').value.trim() || curatorImageDataUrl || 'assets/images/thumbs/starry-night.jpg',
      soundscape: 'warm-interior',
      themes: ['custom'],
      colors: [],
      hotspots: [],
      audio: {},
      transcripts: {
        traditional,
        observation: $('curObservation').value.trim() || traditional,
        context: $('curContext').value.trim() || traditional,
        technique: $('curTechnique').value.trim() || traditional,
        interpretation: $('curInterpretation').value.trim() || traditional
      }
    };
  }

  function renderResearchModal() {
    const r = Store.getResearch();
    const gridEl = $('metricsGrid');
    gridEl.innerHTML = '';

    const stats = [
      ['Sessions', r.sessions],
      ['Traditional Plays', r.layerPlays.traditional || 0],
      ['Explore Layer Plays', (r.layerPlays.observation || 0) + (r.layerPlays.context || 0) + (r.layerPlays.technique || 0) + (r.layerPlays.interpretation || 0)],
      ['Audio-First Reveals', r.audioFirstReveals || 0],
      ['Spatial Hotspots', r.hotspotInteractions || 0],
      ['Docent Questions', r.docentQuestions || 0],
      ['Reflections Added', r.reflectionsAdded || 0],
      ['Study Feedbacks', Store.getFeedbackList().length]
    ];

    stats.forEach(([label, val]) => {
      const c = document.createElement('div');
      c.className = 'metric-card';
      const v = document.createElement('span');
      v.className = 'metric-val';
      v.textContent = String(val);
      const l = document.createElement('span');
      l.className = 'metric-lbl';
      l.textContent = label;
      c.append(v, l);
      gridEl.appendChild(c);
    });
  }

  function handleHashRoute() {
    const hash = window.location.hash || '';
    if (hash.startsWith('#artwork/')) {
      const id = decodeURIComponent(hash.replace('#artwork/', ''));
      if (artworks.some(a => a.id === id)) {
        if (!currentArtwork || currentArtwork.id !== id || detail.hidden) {
          openArtwork(id, false);
        }
        return;
      }
    }
    if (hash === '#timeline' || hash === '#museums' || hash === '#compare') {
      if (!detail.hidden) closeArtworkToCollection(false);
      setCollectionView(hash.slice(1));
      return;
    }
    if (!detail.hidden && (hash === '' || hash === '#collection' || hash === '#top' || hash === '#tours' || hash === '#about')) {
      closeArtworkToCollection(false);
    }
  }

  function registerPWA() {
    if ('serviceWorker' in navigator && window.location.protocol !== 'file:') {
      navigator.serviceWorker.register('./sw.js').then(() => {
        if ($('offlineBadge')) $('offlineBadge').hidden = false;
      }).catch(() => {});
    }

    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      deferredInstallPrompt = e;
      if ($('installPwaBtn')) $('installPwaBtn').hidden = false;
    });
  }

  function bindEvents() {

    $('brandHome').addEventListener('click', (e) => {
      if (!detail.hidden) {
        e.preventDefault();
        closeArtworkToCollection(true);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    });

    document.querySelectorAll('.lang-btn').forEach(btn => {
      btn.addEventListener('click', () => applyLanguage(btn.dataset.lang, true));
    });

    $('openA11yDrawer').addEventListener('click', () => openModal('a11yModal'));
    document.querySelectorAll('.theme-opt').forEach(btn => {
      btn.addEventListener('click', () => {
        Store.track('a11y', 'theme_' + btn.dataset.theme);
        applyPrefs({ ...prefs, theme: btn.dataset.theme });
      });
    });
    document.querySelectorAll('.scale-opt').forEach(btn => {
      btn.addEventListener('click', () => {
        Store.track('a11y', 'scale_' + btn.dataset.scale);
        applyPrefs({ ...prefs, textScale: parseFloat(btn.dataset.scale) });
      });
    });
    $('prefDyslexia').addEventListener('change', (e) => {
      Store.track('a11y', 'dyslexia');
      applyPrefs({ ...prefs, dyslexiaFont: e.target.checked });
    });
    $('prefSpacing').addEventListener('change', (e) => {
      Store.track('a11y', 'spacing');
      applyPrefs({ ...prefs, extraSpacing: e.target.checked });
    });
    $('prefReducedMotion').addEventListener('change', (e) => {
      applyPrefs({ ...prefs, reducedMotion: e.target.checked });
    });
    $('prefAudioFirstDefault').addEventListener('change', (e) => {
      applyPrefs({ ...prefs, audioFirstDefault: e.target.checked });
    });
    $('resetPrefsBtn').addEventListener('click', () => {
      const def = Store.resetPrefs();
      applyPrefs(def, false);
      applyLanguage(def.lang, false);
    });

    $('toggleShortcuts').addEventListener('click', openShortcutsModal);
    $('shortcutsReadBtn').addEventListener('click', readShortcuts);

    if (!SpeechRec && !canCloudVoice()) $('voiceCmdToggle').hidden = true;
    $('voiceCmdToggle').addEventListener('click', toggleVoiceCommands);
    $('voiceCmdStop').addEventListener('click', () => stopVoiceCommands());

    $('readIntroBtn').addEventListener('click', () => {
      const st = Audio.getState();
      if (st.isReading && st.label === 'Mission') {
        Audio.stop();
        $('readIntroLabel').textContent = I18n.t('listenMission');
        return;
      }
      $('readIntroLabel').textContent = I18n.t('stopMission');
      Audio.speak({
        text: $('missionText').innerText,
        label: 'Mission',
        lang: I18n.getLang(),
        onComplete: () => { $('readIntroLabel').textContent = I18n.t('listenMission'); }
      });
    });

    setupHero();
    setupNavCurrent();
    $('slidePrev').addEventListener('click', () => { showSlide(slideIndex - 1); restartSlideTimer(); });
    $('slideNext').addEventListener('click', () => { showSlide(slideIndex + 1); restartSlideTimer(); });
    $('slideOpenBtn').addEventListener('click', () => artworks[slideIndex] && openArtwork(artworks[slideIndex].id, true));
    $('slideOpenPill').addEventListener('click', () => artworks[slideIndex] && openArtwork(artworks[slideIndex].id, true));
    $('slidePlayPause').addEventListener('click', () => {
      isSlidePaused = !isSlidePaused;
      updateSlidePlayPauseUI();
      if (isSlidePaused) stopSlideTimer(); else startSlideTimer();
    });

    $('continueLastBtn').addEventListener('click', () => {
      if (prefs.lastArtworkId) openArtwork(prefs.lastArtworkId, true);
    });
    $('autoTourAllBtn').addEventListener('click', toggleContinuousCollectionTour);
    $('exitTourBtn').addEventListener('click', exitGuidedTour);
    $('detailTourExit').addEventListener('click', exitGuidedTour);
    $('detailTourNext').addEventListener('click', () => navigateArtwork(1));

    $('searchInput').addEventListener('input', applyFiltersAndRender);
    $('movementFilter').addEventListener('change', applyFiltersAndRender);
    $('eraFilter').addEventListener('change', applyFiltersAndRender);
    $('scopeFilter').addEventListener('change', applyFiltersAndRender);
    $('sortSelect').addEventListener('change', applyFiltersAndRender);
    $('clearFiltersBtn').addEventListener('click', () => {
      $('searchInput').value = '';
      $('movementFilter').value = '';
      $('eraFilter').value = '';
      $('scopeFilter').value = 'all';
      $('sortSelect').value = 'curated';
      applyFiltersAndRender();
    });
    attachOneShotMic($('voiceSearchBtn'), (spoken) => {
      $('searchInput').value = spoken;
      applyFiltersAndRender();
    }, () => null);

    document.querySelectorAll('.view-tab').forEach(tab => {
      tab.addEventListener('click', () => setCollectionView(tab.dataset.view));
    });

    $('compareSelectA').addEventListener('change', renderCompareCards);
    $('compareSelectB').addEventListener('change', renderCompareCards);
    $('listenCompareBtn').addEventListener('click', speakComparison);
    document.querySelectorAll('[data-pair]').forEach(btn => {
      btn.addEventListener('click', () => {
        const [a, b] = btn.dataset.pair.split(',');
        $('compareSelectA').value = a;
        $('compareSelectB').value = b;
        renderCompareCards();
      });
    });

    $('backButton').addEventListener('click', () => closeArtworkToCollection(true));
    $('prevArtBtn').addEventListener('click', () => navigateArtwork(-1));
    $('nextArtBtn').addEventListener('click', () => navigateArtwork(1));
    $('favDetailBtn').addEventListener('click', () => {
      if (!currentArtwork) return;
      const saved = Store.toggleFavorite(currentArtwork.id);
      $('favDetailBtn').setAttribute('aria-pressed', String(saved));
      $('favDetailBtn').textContent = saved ? I18n.t('savedFav') : I18n.t('saveFav');
      updateProgressStrip();
    });
    $('shareDetailBtn').addEventListener('click', async () => {
      const url = window.location.href;
      try {
        if (navigator.share) {
          await navigator.share({ title: I18n.getArt(currentArtwork).title, url });
        } else {
          await navigator.clipboard.writeText(url);
          $('shareDetailBtn').textContent = I18n.t('copiedLink');
          setTimeout(() => { $('shareDetailBtn').textContent = I18n.t('shareBtn'); }, 1800);
        }
      } catch {}
    });
    $('qrDetailBtn').addEventListener('click', () => openQrModal(currentArtwork));

    $('toggleAudioFirstBtn').addEventListener('click', () => {
      setSonifyMode(false);
      toggleAudioFirstVeil();
    });
    $('veilRevealBtn').addEventListener('click', () => toggleAudioFirstVeil(false));
    $('veilListenBtn').addEventListener('click', () => playLayer('traditional'));

    $('veilStartSketchBtn').addEventListener('click', () => {
      $('veilIntroState').hidden = true;
      $('sketchPadWrap').hidden = false;
    });
    $('sketchListenBtn').addEventListener('click', () => playLayer('traditional'));
    document.querySelectorAll('.sketch-swatch').forEach(sw => {
      sw.addEventListener('click', () => {
        document.querySelectorAll('.sketch-swatch').forEach(s => s.classList.remove('active'));
        sw.classList.add('active');
        $('sketchEraserBtn').classList.remove('active');
        Sketch.setColor(sw.dataset.color);
      });
    });
    $('sketchSizeBtn').addEventListener('click', (e) => {
      const sizes = [3, 6, 11];
      const labels = ['•', '●', '⬤'];
      const cur = parseInt(e.currentTarget.dataset.size, 10) || 3;
      const nextIdx = (sizes.indexOf(cur) + 1) % sizes.length;
      e.currentTarget.dataset.size = String(sizes[nextIdx]);
      e.currentTarget.textContent = labels[nextIdx];
      Sketch.setSize(sizes[nextIdx]);
    });
    $('sketchEraserBtn').addEventListener('click', (e) => {
      const active = e.currentTarget.classList.toggle('active');
      Sketch.setEraser(active);
    });
    $('sketchUndoBtn').addEventListener('click', () => Sketch.undo());
    $('sketchClearBtn').addEventListener('click', () => Sketch.clear());
    $('sketchRevealCompareBtn').addEventListener('click', () => {
      toggleAudioFirstVeil(false);
      if (currentArtwork) {
        $('sketchPreviewImg').src = Sketch.getDataURL();
        $('sketchOriginalImg').src = currentArtwork.image;
        $('sketchCompareBox').hidden = false;
      }
    });
    $('closeSketchCompareBtn').addEventListener('click', () => { $('sketchCompareBox').hidden = true; });
    $('downloadSketchCompareBtn').addEventListener('click', () => {
      if (!currentArtwork) return;
      const art = I18n.getArt(currentArtwork);
      Sketch.exportComparisonPNG($('artworkImage'), art.title, art.artist, I18n.getLang());
    });

    $('toggleSonifyBtn').addEventListener('click', () => setSonifyMode(!isSonifyOn));
    $('sonifyLayer').addEventListener('pointerdown', handleSonifyPointer);
    $('sonifyLayer').addEventListener('pointermove', (e) => {
      if (e.pointerType === 'mouse' || e.buttons > 0) handleSonifyPointer(e);
    });
    $('sonifyLayer').addEventListener('pointerleave', () => Sensory.muteSonifier());
    $('sonifyLayer').addEventListener('pointerup', () => Sensory.muteSonifier());

    const onVisionFilterChange = (val) => {
      Store.track('a11y', 'vision_' + val);
      applyPrefs({ ...prefs, visionFilter: val });
    };
    $('visionFilterSelect').addEventListener('change', (e) => onVisionFilterChange(e.target.value));
    $('drawerVisionFilter').addEventListener('change', (e) => onVisionFilterChange(e.target.value));

    $('toggleHotspotsBtn').addEventListener('click', () => {
      if (!currentArtwork) return;
      if (isVeiled) toggleAudioFirstVeil(false);
      if (isSonifyOn) setSonifyMode(false);
      isHotspotsOn = !isHotspotsOn;
      renderHotspots(currentArtwork);
    });
    $('hotspotsLayer').addEventListener('pointermove', handleHotspotPointerMove);
    $('hotspotsLayer').addEventListener('pointerdown', handleHotspotPointerMove);
    $('openZoomBtn').addEventListener('click', openZoomModal);
    $('openBrailleBtn').addEventListener('click', openBrailleSheet);
    $('openCreditsBtn').addEventListener('click', openCreditsModal);
    $('listenPaletteBtn').addEventListener('click', speakPalette);

    $('openUploadBtnTop').addEventListener('click', () => openModal('uploadModal'));
    $('openUploadBtnFooter').addEventListener('click', () => openModal('uploadModal'));
    $('openAiSettingsBtn').addEventListener('click', () => { loadAiSettingsForm(); openModal('aiSettingsModal'); });
    $('openAiFromPlayerBtn').addEventListener('click', () => { loadAiSettingsForm(); openModal('aiSettingsModal'); });

    $('aiSettingsForm').addEventListener('submit', (e) => {
      e.preventDefault();
      AI.saveSettings({
        studioVoiceEnabled: $('aiStudioVoiceToggle').checked,
        studioVoiceName: $('aiStudioVoiceSelect').value,
        geminiApiKey: $('aiGeminiKeyInput').value.trim()
      });
      $('aiSettingsStatus').textContent = I18n.getLang() === 'tr'
        ? 'AI ve Stüdyo Ses ayarları kaydedildi!'
        : 'AI & Studio Voice settings saved!';
    });

    $('uploadFileInput').addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const { dataUrl } = await compressImageFile(file);
        pendingUploadDataUrl = dataUrl;
        pendingUploadMime = 'image/jpeg';
        $('uploadPreviewImg').src = dataUrl;
        $('uploadPreviewImg').hidden = false;
        if (!$('uploadTitleInput').value.trim()) {
          $('uploadTitleInput').value = file.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ');
        }
      } catch {
        $('uploadStatus').textContent = 'Could not read image file.';
      }
    });

    $('uploadArtForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!pendingUploadDataUrl) {
        $('uploadStatus').textContent = I18n.getLang() === 'tr' ? 'Lütfen önce bir görsel seç.' : 'Please choose an image first.';
        return;
      }
      const btn = $('uploadAnalyzeBtn');
      btn.disabled = true;
      $('uploadStatus').textContent = I18n.t('uploadAnalyzing');

      const userTitle = $('uploadTitleInput').value.trim() || (I18n.getLang() === 'tr' ? 'Yüklenen Eser' : 'Uploaded Artwork');
      const base64 = pendingUploadDataUrl.split(',')[1];

      let aiResult = await AI.analyzeUploadedWithGemini(base64, pendingUploadMime, userTitle, I18n.getLang());

      if (!aiResult) {
        aiResult = Sensory.analyzeImageLocally($('uploadPreviewImg'), userTitle, I18n.getLang());
      }

      const newArtwork = {
        id: 'upload-' + Date.now(),
        title: aiResult?.title || userTitle,
        artist: aiResult?.artist || (I18n.getLang() === 'tr' ? 'Kişisel Yükleme' : 'Personal Upload'),
        year: aiResult?.year || String(new Date().getFullYear()),
        yearNum: new Date().getFullYear(),
        era: 'Custom Upload',
        eraTr: 'Kişisel Yükleme',
        city: 'Personal Studio',
        movement: aiResult?.movement || 'Personal Collection',
        location: aiResult?.location || 'Uploaded Studio',
        dimensions: aiResult?.dimensions || 'Custom Upload',
        medium: aiResult?.medium || 'Digital Image',
        accent: aiResult?.accent || '#6a8ea1',
        soundscape: aiResult?.soundscape || 'warm-interior',
        description: aiResult?.description || '',
        image: pendingUploadDataUrl,
        thumb: pendingUploadDataUrl,
        themes: ['custom'],
        colors: aiResult?.colors || [],
        hotspots: aiResult?.hotspots || [],
        reflectionPrompt: aiResult?.reflectionPrompt || {
          en: 'What detail in this uploaded image stands out most to you?',
          tr: 'Yüklediğin bu görselde seni en çok etkileyen ayrıntı ne?'
        },
        transcripts: aiResult?.transcripts || {
          traditional: userTitle, observation: userTitle, context: userTitle, technique: userTitle, interpretation: userTitle
        },
        tr: aiResult?.tr || null,
        audio: {}
      };

      artworks.unshift(newArtwork);
      populateFilterOptions();
      populateComparePickers();
      applyFiltersAndRender();
      btn.disabled = false;
      $('uploadStatus').textContent = '';
      closeModal('uploadModal');
      openArtwork(newArtwork.id, true);
    });

    $('traditionalMode').addEventListener('click', () => setMode('traditional'));
    $('exploreMode').addEventListener('click', () => setMode('explore'));
    $('playAllLayersBtn').addEventListener('click', playAllFourLayers);
    document.querySelectorAll('[data-layer]').forEach(btn => {
      btn.addEventListener('click', () => {
        layerSequenceQueue = [];
        playLayer(btn.dataset.layer);
      });
    });

    pauseResumeBtn.addEventListener('click', () => {
      const st = Audio.getState();
      if (!st.isReading && !st.isPaused && currentLayer) {
        playLayer(currentLayer);
        return;
      }
      Audio.togglePauseResume();
    });
    $('prevSentenceBtn').addEventListener('click', () => Audio.stepSentence(-1));
    $('nextSentenceBtn').addEventListener('click', () => Audio.stepSentence(1));
    $('stopButton').addEventListener('click', () => {
      isAutoTourRunning = false;
      updateAutoTourBtn();
      stopAllNarration(false);
    });

    voiceSelect.addEventListener('change', () => {
      prefs = Store.updatePrefs({ voiceName: voiceSelect.value });
      Audio.setVoice(voiceSelect.value);
    });

    document.querySelectorAll('.speed-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const r = parseFloat(btn.dataset.rate);
        prefs = Store.updatePrefs({ rate: r });
        Audio.setRate(r);
        document.querySelectorAll('.speed-btn').forEach(b => {
          const active = b === btn;
          b.classList.toggle('active', active);
          b.setAttribute('aria-pressed', String(active));
        });
      });
    });

    $('ambientToggle').addEventListener('click', () => {
      Audio.toggleAmbient(currentArtwork?.soundscape || 'warm-interior');
      updateAmbientBtnLabel();
    });
    $('voiceVolSlider').addEventListener('input', (e) => {
      const v = parseFloat(e.target.value);
      prefs = Store.updatePrefs({ voiceVolume: v });
      Audio.setVoiceVolume(v);
    });
    $('ambientVolSlider').addEventListener('input', (e) => {
      const v = parseFloat(e.target.value);
      prefs = Store.updatePrefs({ ambientVolume: v });
      Audio.setAmbientVolume(v);
    });

    $('docentForm').addEventListener('submit', (e) => {
      e.preventDefault();
      submitDocentQuestion($('docentInput').value);
    });
    $('docentListenBtn').addEventListener('click', () => {
      const ans = $('docentAnswerText').textContent;
      if (ans) speakWithPlayer(ans, I18n.t('docentEyebrow'));
    });
    attachOneShotMic($('docentMicBtn'), (spoken) => {
      $('docentInput').value = spoken;
      submitDocentQuestion(spoken);
    }, () => null, {
      onMessage: (msg) => {
        if (!msg) return;
        $('docentQuestionEcho').textContent = '';
        $('docentAnswerText').textContent = msg;
        $('docentAnswerBox').hidden = false;
      }
    });

    $('reflectionForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!currentArtwork) return;
      const text = $('visitorThought').value.trim();
      if (!text) return;
      await Store.addReflection(currentArtwork.id, {
        name: $('visitorName').value.trim() || 'Visitor',
        text,
        mood: selectedMood
      });
      $('visitorThought').value = '';
      selectedMood = '';
      renderMoodChips();
      await renderReflections();
      setReflectionStatus(I18n.t('reflectionAdded'));
      $('reflectionList').firstElementChild?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
    attachOneShotMic($('voiceDictateBtn'), (spoken) => {
      const box = $('visitorThought');
      box.value = box.value ? `${box.value} ${spoken}` : spoken;
      box.focus();
    }, () => I18n.t('speakThought'), { silenceMs: 1500, maxMs: 20000, onMessage: setReflectionStatus });
    $('downloadJournalBtn').addEventListener('click', () => {
      Store.exportMuseumJournal(artworks);
      setReflectionStatus(I18n.t('journalDownloaded'));
    });

    $('zoomInBtn').addEventListener('click', () => { zoomScale = Math.min(4, zoomScale + 0.4); applyZoomTransform(); });
    $('zoomOutBtn').addEventListener('click', () => { zoomScale = Math.max(1, zoomScale - 0.4); if (zoomScale === 1) { zoomX = 0; zoomY = 0; } applyZoomTransform(); });
    $('zoomResetBtn').addEventListener('click', () => { zoomScale = 1; zoomX = 0; zoomY = 0; applyZoomTransform(); });
    const vp = $('zoomViewport');
    vp.addEventListener('wheel', (e) => {
      e.preventDefault();
      zoomScale = Math.max(1, Math.min(4, zoomScale + (e.deltaY < 0 ? 0.25 : -0.25)));
      if (zoomScale === 1) { zoomX = 0; zoomY = 0; }
      applyZoomTransform();
    }, { passive: false });
    vp.addEventListener('pointerdown', (e) => {
      isDraggingZoom = true;
      dragStartX = e.clientX - zoomX;
      dragStartY = e.clientY - zoomY;
    });
    window.addEventListener('pointermove', (e) => {
      if (!isDraggingZoom) return;
      zoomX = e.clientX - dragStartX;
      zoomY = e.clientY - dragStartY;
      applyZoomTransform();
    });
    window.addEventListener('pointerup', () => { isDraggingZoom = false; });

    $('openQrSheetBtn').addEventListener('click', () => openQrModal(null));
    $('printQrBtn').addEventListener('click', () => window.print());
    $('openCuratorBtn').addEventListener('click', () => openModal('curatorModal'));
    $('openResearchBtn').addEventListener('click', () => {
      renderResearchModal();
      openModal('researchModal');
    });
    $('installPwaBtn').addEventListener('click', async () => {
      if (!deferredInstallPrompt) return;
      deferredInstallPrompt.prompt();
      await deferredInstallPrompt.userChoice;
      deferredInstallPrompt = null;
      $('installPwaBtn').hidden = true;
    });

    $('curImageFile').addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const { dataUrl } = await compressImageFile(file);
        curatorImageDataUrl = dataUrl;
        $('curImage').value = ''; // an uploaded file replaces any typed path
        $('curImagePreview').src = dataUrl;
        $('curImagePreview').hidden = false;
        $('curatorStatus').textContent = '';
      } catch {
        $('curatorStatus').textContent = I18n.getLang() === 'tr' ? 'Görsel dosyası okunamadı.' : 'Could not read image file.';
      }
    });

    $('curatorForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const obj = buildCuratorArtworkObject();
      Store.saveCustomArtwork(obj);
      const existingIdx = artworks.findIndex(a => a.id === obj.id);
      if (existingIdx >= 0) artworks[existingIdx] = obj;
      else artworks.push(obj);
      populateFilterOptions();
      populateComparePickers();
      applyFiltersAndRender();
      closeModal('curatorModal');
      openArtwork(obj.id, true);
    });
    $('curatorCopyBtn').addEventListener('click', async () => {
      const obj = buildCuratorArtworkObject();
      try {
        await navigator.clipboard.writeText(JSON.stringify(obj, null, 2));
        $('curatorStatus').textContent = 'Copied artwork JSON to clipboard!';
      } catch {
        $('curatorStatus').textContent = 'Could not copy automatically.';
      }
    });
    $('curatorDownloadBtn').addEventListener('click', () => {
      Store.downloadFile('artworks.json', JSON.stringify(artworks, null, 2), 'application/json');
      $('curatorStatus').textContent = 'Downloaded artworks.json!';
    });

    $('exportResearchJsonBtn').addEventListener('click', Store.exportResearchJSON);
    $('exportResearchCsvBtn').addEventListener('click', Store.exportResearchCSV);
    $('feedbackForm').addEventListener('submit', (e) => {
      e.preventDefault();
      Store.saveFeedback({
        preferredMode: $('fbMode').value,
        rating: parseInt($('fbRating').value, 10),
        comment: $('fbComment').value.trim()
      });
      $('fbComment').value = '';
      $('feedbackStatus').textContent = I18n.t('feedbackThanks');
      renderResearchModal();
    });

    document.querySelectorAll('[data-close-modal]').forEach(btn => {
      btn.addEventListener('click', () => closeModal(btn.dataset.closeModal));
    });
    document.querySelectorAll('.modal-backdrop').forEach(backdrop => {
      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) closeModal(backdrop.id);
      });
    });

    document.addEventListener('keydown', (e) => {
      const openModalEl = document.querySelector('.modal-backdrop:not([hidden])');
      if (openModalEl) {
        if (e.key === 'Escape') closeAllModals();
        return;
      }

      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;

      if (e.key.toLowerCase() === 'h' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.repeat) {
        openShortcutsModal();
        return;
      }

      if (detail.hidden) {
        if (e.key === 'ArrowRight') showSlide(slideIndex + 1);
        if (e.key === 'ArrowLeft') showSlide(slideIndex - 1);
        return;
      }

      const k = e.key.toLowerCase();
      if (e.code === 'Space') {
        e.preventDefault();
        pauseResumeBtn.click();
      } else if (e.key === 'Escape') {
        closeArtworkToCollection(true);
      } else if (e.key === 'ArrowRight') {
        navigateArtwork(1);
      } else if (e.key === 'ArrowLeft') {
        navigateArtwork(-1);
      } else if (k === 'j') {
        Audio.stepSentence(-1);
      } else if (k === 'l') {
        Audio.stepSentence(1);
      } else if (k === 't') {
        setMode('traditional');
        playLayer('traditional');
      } else if (k === 'a') {
        playAllFourLayers();
      } else if (k === 'r') {
        $('toggleHotspotsBtn').click();
      } else if (k === 'b' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        openBrailleSheet();
      } else if (k === 'v') {
        toggleAudioFirstVeil();
      } else if (['1', '2', '3', '4'].includes(e.key)) {
        const layers = ['observation', 'context', 'technique', 'interpretation'];
        setMode('explore');
        playLayer(layers[parseInt(e.key, 10) - 1]);
      }
    });

    window.addEventListener('beforeunload', () => {
      Audio.stop(true);
      Audio.stopAmbient();
    });
  }

  init();
})();
