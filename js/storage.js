
(function () {
  const KEYS = {
    prefs: 'artifact_prefs_v2',
    progress: 'artifact_progress_v2',
    favorites: 'artifact_favorites_v2',
    research: 'artifact_research_v2',
    feedback: 'artifact_feedback_v2',
    customArtworks: 'artifact_custom_artworks_v1'
  };

  const DEFAULT_PREFS = {
    lang: 'en',
    theme: 'default',
    textScale: 1,
    dyslexiaFont: false,
    extraSpacing: false,
    reducedMotion: window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    rate: 1.0,
    voiceName: '',
    voiceVolume: 1.0,
    ambientVolume: 0.4,
    defaultMode: 'traditional',
    audioFirstDefault: false,
    visionFilter: 'none',
    lastArtworkId: null
  };

  const DEFAULT_RESEARCH = {
    sessions: 0,
    artworksOpened: {},
    modeUsage: { traditional: 0, explore: 0 },
    layerPlays: { traditional: 0, observation: 0, context: 0, technique: 0, interpretation: 0 },
    audioFirstReveals: 0,
    hotspotInteractions: 0,
    docentQuestions: 0,
    voiceCommandsUsed: 0,
    reflectionsAdded: 0,
    a11yToggles: {}
  };

  const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('artifact_sync') : null;

  function safeParse(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return typeof fallback === 'object' ? JSON.parse(JSON.stringify(fallback)) : fallback;
      const parsed = JSON.parse(raw);
      if (fallback && typeof fallback === 'object' && !Array.isArray(fallback)) {
        return { ...fallback, ...parsed };
      }
      return parsed;
    } catch {
      return typeof fallback === 'object' ? JSON.parse(JSON.stringify(fallback)) : fallback;
    }
  }

  function safeSave(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (e) {
      console.warn('Storage save skipped:', e);
    }
  }

  function getPrefs() {
    return safeParse(KEYS.prefs, DEFAULT_PREFS);
  }

  function updatePrefs(patch) {
    const next = { ...getPrefs(), ...patch };
    safeSave(KEYS.prefs, next);
    return next;
  }

  function resetPrefs() {
    safeSave(KEYS.prefs, DEFAULT_PREFS);
    return { ...DEFAULT_PREFS };
  }

  function getProgress() {
    return safeParse(KEYS.progress, {});
  }

  function markLayerHeard(artworkId, layer) {
    const prog = getProgress();
    if (!prog[artworkId]) prog[artworkId] = { layers: [], lastAt: Date.now() };
    if (!prog[artworkId].layers.includes(layer)) {
      prog[artworkId].layers.push(layer);
    }
    prog[artworkId].lastAt = Date.now();
    safeSave(KEYS.progress, prog);
    return prog;
  }

  function getFavorites() {
    return safeParse(KEYS.favorites, []);
  }

  function toggleFavorite(artworkId) {
    const favs = getFavorites();
    const idx = favs.indexOf(artworkId);
    if (idx >= 0) favs.splice(idx, 1);
    else favs.push(artworkId);
    safeSave(KEYS.favorites, favs);
    return favs.includes(artworkId);
  }

  function getCustomArtworks() {
    return safeParse(KEYS.customArtworks, []);
  }

  function saveCustomArtwork(art) {
    const list = getCustomArtworks().filter(a => a.id !== art.id);
    list.push(art);
    safeSave(KEYS.customArtworks, list);
    return list;
  }

  function getResearch() {
    const r = safeParse(KEYS.research, DEFAULT_RESEARCH);
    r.modeUsage = { ...DEFAULT_RESEARCH.modeUsage, ...(r.modeUsage || {}) };
    r.layerPlays = { ...DEFAULT_RESEARCH.layerPlays, ...(r.layerPlays || {}) };
    r.artworksOpened = r.artworksOpened || {};
    r.a11yToggles = r.a11yToggles || {};
    return r;
  }

  function track(event, detail) {
    const r = getResearch();
    if (event === 'session') r.sessions += 1;
    else if (event === 'open_artwork' && detail) r.artworksOpened[detail] = (r.artworksOpened[detail] || 0) + 1;
    else if (event === 'mode' && detail) r.modeUsage[detail] = (r.modeUsage[detail] || 0) + 1;
    else if (event === 'layer' && detail) r.layerPlays[detail] = (r.layerPlays[detail] || 0) + 1;
    else if (event === 'audio_first_reveal') r.audioFirstReveals += 1;
    else if (event === 'hotspot') r.hotspotInteractions += 1;
    else if (event === 'docent') r.docentQuestions += 1;
    else if (event === 'voice_cmd') r.voiceCommandsUsed += 1;
    else if (event === 'reflection') r.reflectionsAdded += 1;
    else if (event === 'a11y' && detail) r.a11yToggles[detail] = (r.a11yToggles[detail] || 0) + 1;
    safeSave(KEYS.research, r);
  }

  function getFeedbackList() {
    return safeParse(KEYS.feedback, []);
  }

  function saveFeedback(entry) {
    const list = getFeedbackList();
    list.unshift({ ...entry, createdAt: new Date().toISOString() });
    safeSave(KEYS.feedback, list);
    return list;
  }

  function reflectionKey(artworkId) {
    return `artifact_reflections_${artworkId}`;
  }

  function getLocalReflections(artworkId) {
    return safeParse(reflectionKey(artworkId), []);
  }

  async function fetchReflections(artworkId) {
    const local = getLocalReflections(artworkId);
    const cfg = window.ARTIFACT_CONFIG || {};
    if (cfg.supabaseUrl && cfg.supabaseAnonKey) {
      try {
        const url = `${cfg.supabaseUrl.replace(/\/$/, '')}/rest/v1/${cfg.supabaseTable || 'artifact_reflections'}?artwork_id=eq.${encodeURIComponent(artworkId)}&order=created_at.desc&limit=50`;
        const res = await fetch(url, {
          headers: {
            apikey: cfg.supabaseAnonKey,
            Authorization: `Bearer ${cfg.supabaseAnonKey}`
          }
        });
        if (res.ok) {
          const remote = await res.json();
          const mapped = remote.map(row => ({
            id: String(row.id),
            name: row.visitor_name || 'Visitor',
            text: row.thought || '',
            mood: row.mood || '',
            date: new Date(row.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }),
            remote: true
          }));
          return mapped.length ? mapped : local;
        }
      } catch (e) {
        console.warn('Supabase reflections fallback to local:', e);
      }
    }
    return local;
  }

  async function addReflection(artworkId, item) {
    const record = {
      id: 'ref_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
      name: item.name || 'Visitor',
      text: item.text,
      mood: item.mood || '',
      date: new Date().toLocaleDateString(window.ArtifactI18n.getLang() === 'tr' ? 'tr-TR' : 'en-US', {
        month: 'short', day: 'numeric', year: 'numeric'
      }),
      mine: true
    };
    const list = getLocalReflections(artworkId);
    list.unshift(record);
    safeSave(reflectionKey(artworkId), list);
    track('reflection');

    const cfg = window.ARTIFACT_CONFIG || {};
    if (cfg.supabaseUrl && cfg.supabaseAnonKey) {
      try {
        const url = `${cfg.supabaseUrl.replace(/\/$/, '')}/rest/v1/${cfg.supabaseTable || 'artifact_reflections'}`;
        await fetch(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            apikey: cfg.supabaseAnonKey,
            Authorization: `Bearer ${cfg.supabaseAnonKey}`
          },
          body: JSON.stringify({
            artwork_id: artworkId,
            visitor_name: record.name,
            thought: record.text,
            mood: record.mood
          })
        });
      } catch (e) {
        console.warn('Supabase post failed, saved locally:', e);
      }
    }

    if (channel) channel.postMessage({ type: 'reflections_updated', artworkId });
    return record;
  }

  function updateLocalReflection(artworkId, id, newText) {
    const list = getLocalReflections(artworkId);
    const target = list.find(i => i.id === id);
    if (target) {
      target.text = newText;
      safeSave(reflectionKey(artworkId), list);
      if (channel) channel.postMessage({ type: 'reflections_updated', artworkId });
    }
  }

  function deleteLocalReflection(artworkId, id) {
    const list = getLocalReflections(artworkId).filter(i => i.id !== id);
    safeSave(reflectionKey(artworkId), list);
    if (channel) channel.postMessage({ type: 'reflections_updated', artworkId });
  }

  function onSyncMessage(cb) {
    if (channel) {
      channel.onmessage = (e) => cb(e.data);
    }
  }

  function downloadFile(filename, content, mime = 'text/plain;charset=utf-8') {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function exportMuseumJournal(artworks) {
    const favs = getFavorites();
    const prog = getProgress();
    const lines = [
      'ARTIFACT — PERSONAL MUSEUM JOURNAL',
      'Exported: ' + new Date().toLocaleString(),
      '========================================',
      ''
    ];
    artworks.forEach(art => {
      const refs = getLocalReflections(art.id);
      const isFav = favs.includes(art.id);
      const heard = prog[art.id]?.layers || [];
      if (!refs.length && !isFav && !heard.length) return;
      lines.push(`${art.title} — ${art.artist} (${art.year})`);
      lines.push(`Location: ${art.location}`);
      if (isFav) lines.push('★ Saved to Favorites');
      if (heard.length) lines.push(`Layers explored: ${heard.join(', ')}`);
      if (refs.length) {
        lines.push('Reflections:');
        refs.forEach(r => {
          const moodStr = r.mood ? ` [${r.mood}]` : '';
          lines.push(`  - (${r.date})${moodStr} ${r.name}: ${r.text}`);
        });
      }
      lines.push('');
    });
    if (lines.length <= 4) {
      lines.push('No saved artworks, explored layers, or reflections recorded yet.');
    }
    downloadFile('artifact-museum-journal.txt', lines.join('\n'));
  }

  function exportResearchJSON() {
    const payload = {
      exportedAt: new Date().toISOString(),
      metrics: getResearch(),
      feedback: getFeedbackList(),
      preferences: getPrefs()
    };
    downloadFile('artifact-research-data.json', JSON.stringify(payload, null, 2), 'application/json');
  }

  function exportResearchCSV() {
    const r = getResearch();
    const rows = [
      ['Metric', 'Key', 'Count'],
      ['Sessions', 'total', r.sessions],
      ['Mode', 'traditional', r.modeUsage.traditional],
      ['Mode', 'explore', r.modeUsage.explore],
      ['Layer', 'traditional', r.layerPlays.traditional],
      ['Layer', 'observation', r.layerPlays.observation],
      ['Layer', 'context', r.layerPlays.context],
      ['Layer', 'technique', r.layerPlays.technique],
      ['Layer', 'interpretation', r.layerPlays.interpretation],
      ['Feature', 'audioFirstReveals', r.audioFirstReveals],
      ['Feature', 'hotspotInteractions', r.hotspotInteractions],
      ['Feature', 'docentQuestions', r.docentQuestions],
      ['Feature', 'voiceCommandsUsed', r.voiceCommandsUsed],
      ['Feature', 'reflectionsAdded', r.reflectionsAdded]
    ];
    Object.entries(r.artworksOpened || {}).forEach(([k, v]) => rows.push(['ArtworkOpened', k, v]));
    const csv = rows.map(row => row.map(c => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
    downloadFile('artifact-research-data.csv', csv, 'text/csv;charset=utf-8');
  }

  window.ArtifactStore = {
    DEFAULT_PREFS,
    getPrefs,
    updatePrefs,
    resetPrefs,
    getProgress,
    markLayerHeard,
    getFavorites,
    toggleFavorite,
    getCustomArtworks,
    saveCustomArtwork,
    getResearch,
    track,
    getFeedbackList,
    saveFeedback,
    fetchReflections,
    addReflection,
    updateLocalReflection,
    deleteLocalReflection,
    onSyncMessage,
    downloadFile,
    exportMuseumJournal,
    exportResearchJSON,
    exportResearchCSV
  };
})();
