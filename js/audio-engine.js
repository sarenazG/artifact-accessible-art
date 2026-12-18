
(function () {
  const synth = window.speechSynthesis;

  const state = {
    voices: [],
    sentences: [],
    index: 0,
    isReading: false,
    isPaused: false,
    rate: 1.0,
    voiceVolume: 1.0,
    voiceName: '',
    lang: 'en',
    label: '',
    text: '',
    timer: null,
    activeAudioEl: null,
    onSentence: null,
    onStateChange: null,
    onComplete: null,
    // Called as fn(text, lang) -> Promise<audio url> when the device has no voice for the language.
    missingVoiceFallback: null,
    requestId: 0,
    loadingFallback: false,
    clips: false,        // every sentence of the current text has a recording: play those, one per sentence
    preloaded: null      // the next sentence's recording, already loading
  };

  // Recordings made by scripts/make-narration-audio.cjs, one per sentence, named by recordingKey(sentence).
  const RECORDINGS_DIR = 'assets/audio/narration';
  let recorded = {}; // lang -> Set of keys
  if (typeof fetch === 'function') {
    fetch(`${RECORDINGS_DIR}/index.json`).then(r => r.json()).then((idx) => {
      recorded = Object.fromEntries(Object.entries(idx).map(([lang, keys]) => [lang, new Set(keys)]));
    }).catch(() => {});
  }

  // FNV-1a over the UTF-16 code units, plus the length: a short, stable file name for a sentence.
  function recordingKey(text) {
    let h = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
    return `${h.toString(16).padStart(8, '0')}-${text.length}`;
  }

  function recordingUrl(text, lang) {
    const key = recordingKey(text);
    return recorded[lang] && recorded[lang].has(key) ? `${RECORDINGS_DIR}/${lang}/${key}.mp3` : '';
  }

  // A "sentence" with nothing to say, such as the closing quote left after "…end.'", has no recording.
  const isSpeakable = (sentence) => /[\p{L}\p{N}]/u.test(sentence);

  function isRecorded(text, lang) {
    const sentences = splitSentences(text);
    return sentences.some(isSpeakable) && sentences.every(s => !isSpeakable(s) || recordingUrl(s, lang));
  }

  const ambient = {
    ctx: null,
    masterGain: null,
    nodes: [],
    isOn: false,
    volume: 0.4,
    profile: 'warm-interior'
  };

  const SOUNDSCAPES = {
    'night-cosmos': {
      freqs: [130.81, 196.0, 246.94, 293.66],
      wave: 'sine',
      noise: 'brown',
      filterFreq: 260,
      noiseGain: 0.14
    },
    'ocean-wave': {
      freqs: [110.0, 164.81, 220.0, 246.94],
      wave: 'sine',
      noise: 'pink',
      filterFreq: 420,
      noiseGain: 0.32,
      lfoRate: 0.14
    },
    'serene-water': {
      freqs: [174.61, 220.0, 261.63, 329.63],
      wave: 'sine',
      noise: 'pink',
      filterFreq: 310,
      noiseGain: 0.12,
      lfoRate: 0.08
    },
    'tension-expression': {
      freqs: [146.83, 174.61, 207.65, 293.66],
      wave: 'triangle',
      noise: 'brown',
      filterFreq: 220,
      noiseGain: 0.18
    },
    'warm-interior': {
      freqs: [164.81, 207.65, 246.94, 329.63],
      wave: 'sine',
      noise: null
    },
    'golden-luminous': {
      freqs: [196.0, 246.94, 293.66, 369.99],
      wave: 'sine',
      noise: null
    },
    'monochrome-somber': {
      freqs: [110.0, 130.81, 164.81, 220.0],
      wave: 'sine',
      noise: 'brown',
      filterFreq: 180,
      noiseGain: 0.15
    },
    'coastal-breeze': {
      freqs: [146.83, 220.0, 277.18, 329.63],
      wave: 'sine',
      noise: 'pink',
      filterFreq: 480,
      noiseGain: 0.22,
      lfoRate: 0.11
    },
    'renaissance-air': {
      freqs: [146.83, 185.0, 220.0, 293.66],
      wave: 'sine',
      noise: null
    }
  };

  function scoreVoice(v, lang) {
    const n = v.name.toLowerCase();
    let score = 0;
    if (v.lang.toLowerCase().startsWith(lang)) score += 200;
    if (n.includes('natural') || n.includes('neural')) score += 100;
    if (n.includes('online')) score += 50;
    if (lang === 'en') {
      if (n.includes('google uk english female') || n.includes('google us english')) score += 40;
      if (/(samantha|daniel|serena|ava|aria|jenny|libby|sonia)/.test(n)) score += 35;
      if (n.includes('microsoft') && !n.includes('david') && !n.includes('zira')) score += 20;
    } else if (lang === 'tr') {
      if (/(emel|ahmet|yelda|tolga|google türkçe|turkish)/.test(n)) score += 45;
    }
    return score;
  }

  function getVoicesForLang(lang) {
    if (!synth) return [];
    const all = synth.getVoices();
    if (!all.length) return [];
    const filtered = all.filter(v => v.lang.toLowerCase().startsWith(lang));
    state.voices = filtered.sort((a, b) => scoreVoice(b, lang) - scoreVoice(a, lang));
    return state.voices;
  }

  function splitSentences(text) {
    const cleaned = String(text || '').replace(/\s+/g, ' ').trim();
    if (!cleaned) return [];
    const matches = cleaned.match(/[^.!?]+[.!?]+(?:\s|$)|[^.!?]+$/g);
    return (matches || [cleaned]).map(s => s.trim()).filter(Boolean);
  }

  function estimateRemainingSeconds() {
    const remainingWords = state.sentences
      .slice(state.index)
      .join(' ')
      .split(/\s+/)
      .filter(Boolean).length;
    const wordsPerSec = 2.4 * state.rate;
    return Math.max(1, Math.round(remainingWords / wordsPerSec));
  }

  function notify(status) {
    if (typeof state.onStateChange === 'function') {
      state.onStateChange({
        status,
        index: state.index,
        total: state.sentences.length,
        rate: state.rate,
        isReading: state.isReading,
        isPaused: state.isPaused,
        remainingSec: estimateRemainingSeconds(),
        label: state.label
      });
    }
  }

  function clearTimer() {
    if (state.timer) {
      clearTimeout(state.timer);
      state.timer = null;
    }
  }

  function stopHTMLAudio() {
    if (state.activeAudioEl) {
      try {
        state.activeAudioEl.pause();
        state.activeAudioEl.src = '';
      } catch {}
      state.activeAudioEl = null;
    }
  }

  function stop(silent = false) {
    clearTimer();
    state.requestId++;
    state.loadingFallback = false;
    stopHTMLAudio();
    state.isReading = false;
    state.isPaused = false;
    if (synth && (synth.speaking || synth.pending)) {
      synth.cancel();
    }
    if (!silent) notify('stopped');
  }

  function speakCurrentSentence() {
    clearTimer();
    if (!state.isReading || state.isPaused) return;

    if (state.index >= state.sentences.length) {
      state.isReading = false;
      state.isPaused = false;
      notify('finished');
      const doneCb = state.onComplete;
      state.onComplete = null;
      if (typeof doneCb === 'function') doneCb();
      return;
    }

    const sentence = state.sentences[state.index];
    if (typeof state.onSentence === 'function') {
      state.onSentence(state.index, state.sentences.length);
    }

    if (state.clips) {
      playClip(sentence);
      return;
    }

    if (!synth) {
      notify('unsupported');
      return;
    }

    const utterance = new SpeechSynthesisUtterance(sentence);
    const voices = getVoicesForLang(state.lang);
    const chosen = voices.find(v => v.name === state.voiceName) || voices[0];
    if (chosen) {
      utterance.voice = chosen;
      utterance.lang = chosen.lang;
    } else {
      utterance.lang = state.lang === 'tr' ? 'tr-TR' : 'en-US';
    }

    utterance.rate = Math.max(0.5, Math.min(2.0, state.rate * 0.96));
    utterance.pitch = 0.99;
    utterance.volume = state.voiceVolume;

    const myIndex = state.index;

    utterance.onstart = () => {
      if (!state.isReading || state.isPaused || state.index !== myIndex) return;
      notify('playing');
    };

    utterance.onend = () => {
      if (!state.isReading || state.isPaused || state.index !== myIndex) return;
      state.index++;
      state.timer = setTimeout(() => {
        if (state.isReading && !state.isPaused) {
          speakCurrentSentence();
        }
      }, 260);
    };

    utterance.onerror = (ev) => {
      if (ev.error === 'interrupted' || ev.error === 'canceled') return;
      state.isReading = false;
      state.isPaused = false;
      notify('error');
    };

    synth.speak(utterance);
  }

  // Plays the current sentence's recording, then moves to the next sentence. The recordings keep a short
  // silence at each end, so they follow each other without the gap the device voice needs.
  function playClip(sentence) {
    if (!isSpeakable(sentence)) {
      state.index++;
      speakCurrentSentence();
      return;
    }
    const url = recordingUrl(sentence, state.lang);
    const audio = state.preloaded && state.preloaded.src.endsWith(url) ? state.preloaded : new Audio(url);
    const next = state.sentences[state.index + 1];
    state.preloaded = next ? Object.assign(new Audio(recordingUrl(next, state.lang)), { preload: 'auto' }) : null;
    audio.playbackRate = state.rate;
    audio.volume = state.voiceVolume;
    state.activeAudioEl = audio;
    const myIndex = state.index;
    const mine = () => state.activeAudioEl === audio && state.isReading && state.index === myIndex;

    audio.onplaying = () => { if (mine() && !state.isPaused) notify('playing'); };
    audio.onended = () => {
      if (!mine() || state.isPaused) return;
      state.activeAudioEl = null;
      state.index++;
      speakCurrentSentence();
    };
    // Recording missing or unplayable: the device voice reads the rest.
    const toVoice = () => {
      if (!mine()) return;
      state.activeAudioEl = null;
      state.clips = false;
      speakCurrentSentence();
    };
    audio.onerror = toVoice;
    audio.play().catch((e) => { if (e && e.name !== 'AbortError') toVoice(); });
  }

  function playUrl(audioUrl, autoplay = true) {
    const audio = new Audio(audioUrl);
    audio.playbackRate = state.rate;
    audio.volume = state.voiceVolume;
    state.activeAudioEl = audio;
    state.isReading = true;
    state.isPaused = false;

    audio.ontimeupdate = () => {
      if (!audio.duration) return;
      const approxIdx = Math.min(
        state.sentences.length - 1,
        Math.floor((audio.currentTime / audio.duration) * state.sentences.length)
      );
      if (approxIdx !== state.index) {
        state.index = approxIdx;
        if (state.onSentence) state.onSentence(state.index, state.sentences.length);
        notify('playing');
      }
    };
    audio.onended = () => {
      state.isReading = false;
      notify('finished');
      const cb = state.onComplete;
      state.onComplete = null;
      if (typeof cb === 'function') cb();
    };
    audio.onerror = () => {

      stopHTMLAudio();
      speakCurrentSentence();
    };
    if (!autoplay) { state.isPaused = true; notify('paused'); return; }
    audio.play().then(() => notify('playing')).catch(() => {
      stopHTMLAudio();
      speakCurrentSentence();
    });
  }

  function speak(options) {
    const {
      text,
      label = '',
      lang = state.lang,
      audioUrl = '',
      startIndex = 0,
      onSentence = null,
      onStateChange = null,
      onComplete = null
    } = options;

    stop(true);
    state.lang = lang;
    state.label = label;
    state.text = text || '';
    state.sentences = splitSentences(text);
    state.index = Math.max(0, Math.min(startIndex, Math.max(0, state.sentences.length - 1)));
    state.onSentence = onSentence;
    state.onStateChange = onStateChange;
    state.onComplete = onComplete;
    state.clips = !audioUrl && isRecorded(state.text, lang);

    if (!state.sentences.length) {
      notify('finished');
      return [];
    }

    if (audioUrl) {
      playUrl(audioUrl);
      return state.sentences;
    }

    if (state.clips) {
      state.isReading = true;
      state.isPaused = false;
      speakCurrentSentence();
      return state.sentences;
    }

    if (state.missingVoiceFallback && synth && synth.getVoices().length && !getVoicesForLang(lang).length) {
      const myRequest = state.requestId;
      state.isReading = true;
      state.isPaused = false;
      state.loadingFallback = true;
      notify('loading');
      Promise.resolve()
        .then(() => state.missingVoiceFallback(state.text, lang))
        .catch(() => '')
        .then((url) => {
          if (myRequest !== state.requestId || !state.isReading) return;
          state.loadingFallback = false;
          // No service reachable: a wrong-language voice still beats silence.
          if (url) playUrl(url, !state.isPaused); else if (!state.isPaused) speakCurrentSentence();
        });
      return state.sentences;
    }

    state.isReading = true;
    state.isPaused = false;
    speakCurrentSentence();
    return state.sentences;
  }

  function pause() {
    if (!state.isReading || state.isPaused) return;
    clearTimer();
    state.isPaused = true;
    if (state.activeAudioEl) {
      state.activeAudioEl.pause();
    } else if (synth) {

      synth.cancel();
    }
    notify('paused');
  }

  function resume() {
    if (!state.isPaused) return;
    state.isPaused = false;
    if (state.activeAudioEl) {
      state.activeAudioEl.play();
      notify('playing');
    } else {
      state.isReading = true;
      speakCurrentSentence();
    }
  }

  function togglePauseResume() {
    if (state.isPaused) {
      resume();
      return 'playing';
    }
    if (state.isReading) {
      pause();
      return 'paused';
    }
    return 'idle';
  }

  function jumpToSentence(idx) {
    if (!state.sentences.length || state.loadingFallback) return;
    const clamped = Math.max(0, Math.min(idx, state.sentences.length - 1));
    clearTimer();
    state.index = clamped;
    if (state.clips) {
      stopHTMLAudio();
      state.isReading = true;
      state.isPaused = false;
      speakCurrentSentence();
      return;
    }
    if (state.activeAudioEl && state.activeAudioEl.duration) {
      state.activeAudioEl.currentTime = (clamped / state.sentences.length) * state.activeAudioEl.duration;
      if (state.isPaused) resume();
      if (state.onSentence) state.onSentence(clamped, state.sentences.length);
      notify('playing');
      return;
    }
    if (synth) synth.cancel();
    state.isReading = true;
    state.isPaused = false;
    speakCurrentSentence();
  }

  function stepSentence(delta) {
    if (!state.sentences.length) return;
    jumpToSentence(state.index + delta);
  }

  function setRate(rate) {
    state.rate = rate;
    if (state.activeAudioEl) {
      state.activeAudioEl.playbackRate = rate;
      notify(state.isPaused ? 'paused' : 'playing');
      return;
    }
    if (state.isReading && !state.isPaused) {

      jumpToSentence(state.index);
    }
  }

  function setVoice(voiceName) {
    state.voiceName = voiceName;
    if (state.isReading && !state.isPaused && !state.activeAudioEl) {
      jumpToSentence(state.index);
    }
  }

  function setVoiceVolume(vol) {
    state.voiceVolume = Math.max(0, Math.min(1, vol));
    if (state.activeAudioEl) state.activeAudioEl.volume = state.voiceVolume;
  }

  function createNoiseBuffer(ctx, type) {
    const len = ctx.sampleRate * 3;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const out = buf.getChannelData(0);
    let lastOut = 0;
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      if (type === 'brown') {
        out[i] = (lastOut + 0.02 * white) / 1.02;
        lastOut = out[i];
        out[i] *= 2.5;
      } else {
        b0 = 0.99765 * b0 + white * 0.099046;
        b1 = 0.96300 * b1 + white * 0.2965164;
        b2 = 0.57000 * b2 + white * 1.0526913;
        out[i] = (b0 + b1 + b2 + white * 0.1848) * 0.08;
      }
    }
    return buf;
  }

  function teardownAmbientNodes() {
    ambient.nodes.forEach(node => {
      try { if (node.stop) node.stop(); } catch {}
      try { node.disconnect(); } catch {}
    });
    ambient.nodes = [];
  }

  function startAmbient(profileName) {
    if (profileName) ambient.profile = profileName;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return false;
    if (!ambient.ctx) ambient.ctx = new AudioCtx();
    if (ambient.ctx.state === 'suspended') ambient.ctx.resume();

    teardownAmbientNodes();

    const spec = SOUNDSCAPES[ambient.profile] || SOUNDSCAPES['warm-interior'];
    const ctx = ambient.ctx;
    const now = ctx.currentTime;

    const master = ctx.createGain();
    const targetGain = Math.max(0.002, ambient.volume * 0.045);
    master.gain.setValueAtTime(0.0005, now);
    master.gain.exponentialRampToValueAtTime(targetGain, now + 1.4);
    master.connect(ctx.destination);
    ambient.masterGain = master;
    ambient.nodes.push(master);

    spec.freqs.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const oscGain = ctx.createGain();
      osc.type = spec.wave || 'sine';
      osc.frequency.setValueAtTime(freq, now);
      oscGain.gain.setValueAtTime(i === 0 ? 0.35 : 0.2, now);
      osc.connect(oscGain);
      oscGain.connect(master);
      osc.start(now);
      ambient.nodes.push(osc, oscGain);
    });

    if (spec.noise) {
      const noiseSrc = ctx.createBufferSource();
      noiseSrc.buffer = createNoiseBuffer(ctx, spec.noise);
      noiseSrc.loop = true;

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(spec.filterFreq || 320, now);

      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(spec.noiseGain || 0.15, now);

      if (spec.lfoRate) {
        const lfo = ctx.createOscillator();
        const lfoGain = ctx.createGain();
        lfo.frequency.setValueAtTime(spec.lfoRate, now);
        lfoGain.gain.setValueAtTime((spec.filterFreq || 320) * 0.45, now);
        lfo.connect(lfoGain);
        lfoGain.connect(filter.frequency);
        lfo.start(now);
        ambient.nodes.push(lfo, lfoGain);
      }

      noiseSrc.connect(filter);
      filter.connect(nGain);
      nGain.connect(master);
      noiseSrc.start(now);
      ambient.nodes.push(noiseSrc, filter, nGain);
    }

    ambient.isOn = true;
    return true;
  }

  function stopAmbient() {
    if (!ambient.isOn) return;
    ambient.isOn = false;
    if (ambient.ctx && ambient.masterGain) {
      const now = ambient.ctx.currentTime;
      try {
        ambient.masterGain.gain.cancelScheduledValues(now);
        ambient.masterGain.gain.setValueAtTime(Math.max(0.0005, ambient.masterGain.gain.value), now);
        ambient.masterGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.45);
      } catch {}
      setTimeout(() => {
        if (!ambient.isOn) teardownAmbientNodes();
      }, 480);
    } else {
      teardownAmbientNodes();
    }
  }

  function setAmbientProfile(profileName) {
    ambient.profile = profileName || 'warm-interior';
    if (ambient.isOn) {
      startAmbient(ambient.profile);
    }
  }

  function setAmbientVolume(vol) {
    ambient.volume = Math.max(0, Math.min(1, vol));
    if (ambient.isOn && ambient.ctx && ambient.masterGain) {
      const now = ambient.ctx.currentTime;
      ambient.masterGain.gain.setTargetAtTime(Math.max(0.001, ambient.volume * 0.045), now, 0.08);
    }
  }

  function toggleAmbient(profileName) {
    if (ambient.isOn) {
      stopAmbient();
      return false;
    }
    return startAmbient(profileName);
  }

  window.ArtifactAudio = {
    getVoicesForLang,
    splitSentences,
    recordingKey,
    recordingUrl,
    isSpeakable,
    isRecorded,
    setMissingVoiceFallback: (fn) => { state.missingVoiceFallback = fn; },
    speak,
    stop,
    pause,
    resume,
    togglePauseResume,
    jumpToSentence,
    stepSentence,
    setRate,
    setVoice,
    setVoiceVolume,
    toggleAmbient,
    stopAmbient,
    setAmbientProfile,
    setAmbientVolume,
    isAmbientOn: () => ambient.isOn,
    getState: () => ({ ...state })
  };
})();
