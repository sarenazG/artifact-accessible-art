
(function () {
  const KEY_STORAGE = 'artifact_ai_settings_v1';
  const ttsBlobCache = new Map();

  function getSettings() {
    try {
      const saved = JSON.parse(localStorage.getItem(KEY_STORAGE) || '{}');
      return {
        geminiApiKey: saved.geminiApiKey || '',
        studioVoiceEnabled: Boolean(saved.studioVoiceEnabled),
        studioVoiceName: saved.studioVoiceName || 'Kore'
      };
    } catch {
      return { geminiApiKey: '', studioVoiceEnabled: false, studioVoiceName: 'Kore' };
    }
  }

  function saveSettings(patch) {
    const next = { ...getSettings(), ...patch };
    try {
      localStorage.setItem(KEY_STORAGE, JSON.stringify(next));
    } catch {}
    return next;
  }

  function extractTextFromInteraction(data) {
    if (data.output_text) return data.output_text;
    const steps = data.steps || [];
    for (let i = steps.length - 1; i >= 0; i--) {
      if (steps[i].type === 'model_output' && Array.isArray(steps[i].content)) {
        const texts = steps[i].content.filter(c => c.type === 'text' && c.text).map(c => c.text);
        if (texts.length) return texts.join('\n');
      }
    }
    return '';
  }

  function extractAudioFromInteraction(data) {
    if (data.output_audio && data.output_audio.data) return data.output_audio;
    const steps = data.steps || [];
    for (let i = steps.length - 1; i >= 0; i--) {
      if (steps[i].type === 'model_output' && Array.isArray(steps[i].content)) {
        const aud = steps[i].content.find(c => c.type === 'audio' && c.data);
        if (aud) return aud;
      }
    }
    return null;
  }

  function base64ToBlobUrl(b64, mime = 'audio/wav') {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return URL.createObjectURL(new Blob([bytes], { type: mime }));
  }

  // force: used when the device has no voice for the language, even if studio voice is switched off.
  async function synthesizeStudioSpeech(text, lang = 'en', force = false) {
    const s = getSettings();
    if (!s.studioVoiceEnabled && !force) return '';
    const cacheKey = `${lang}:${s.studioVoiceName}:${text}`;
    if (ttsBlobCache.has(cacheKey)) return ttsBlobCache.get(cacheKey);

    const stylePrompt = lang === 'tr'
      ? 'warm, calm, articulate Turkish museum curator guiding a visitor'
      : 'warm, calm, unhurried museum curator guiding a visitor';

    if (window.location.protocol !== 'file:' && !s.geminiApiKey) {
      try {
        const res = await fetch('/api/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text, lang, voice: s.studioVoiceName, style: stylePrompt })
        });
        if (res.ok) {
          const data = await res.json();
          if (data.audioBase64) {
            const url = base64ToBlobUrl(data.audioBase64, data.mimeType || 'audio/wav');
            ttsBlobCache.set(cacheKey, url);
            return url;
          }
        }
      } catch {}
    }

    if (s.geminiApiKey) {
      try {
        const res = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': s.geminiApiKey
          },
          body: JSON.stringify({
            model: 'gemini-3.8-flash-lite-tts',
            input: [{
              type: 'user_input',
              content: [{
                type: 'text',
                text,
                annotations: [{ type: 'speech_metadata', style: stylePrompt }]
              }]
            }],
            response_format: { type: 'audio' },
            generation_config: {
              speech_config: [{ voice: s.studioVoiceName || 'Kore' }]
            }
          })
        });
        if (res.ok) {
          const data = await res.json();
          const aud = extractAudioFromInteraction(data);
          if (aud && aud.data) {
            const url = base64ToBlobUrl(aud.data, aud.mime_type || 'audio/wav');
            ttsBlobCache.set(cacheKey, url);
            return url;
          }
        }
      } catch (e) {
        console.warn('Direct Gemini TTS fallback to browser voice:', e);
      }
    }

    return '';
  }

  async function analyzeUploadedWithGemini(base64Data, mimeType, userTitle, lang = 'en') {
    const s = getSettings();

    if (window.location.protocol !== 'file:' && !s.geminiApiKey) {
      try {
        const res = await fetch('/api/analyze-artwork', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ imageBase64: base64Data, mimeType, title: userTitle, lang })
        });
        if (res.ok) {
          const parsed = await res.json();
          if (parsed && parsed.transcripts) return parsed;
        }
      } catch {}
    }

    if (!s.geminiApiKey) return null;

    const prompt = `You are an inclusive museum audio-description curator for ARTIFACT (accessible art for blind and sighted visitors).
Analyze this uploaded artwork/photograph${userTitle ? ` titled "${userTitle}"` : ''} and return ONLY valid JSON (no markdown fences) with this exact shape:
{
  "title": "Artwork title (or descriptive title)",
  "artist": "Identified artist or 'Uploaded Artwork'",
  "year": "Estimated year or 'Contemporary'",
  "movement": "Style or movement",
  "location": "Museum if famous, else 'Personal Collection'",
  "dimensions": "Estimated or 'Custom Upload'",
  "medium": "Apparent medium (e.g. Oil on canvas, Photograph, Drawing)",
  "accent": "#hex dominant mood color",
  "soundscape": "one of: night-cosmos, ocean-wave, serene-water, tension-expression, warm-interior, golden-luminous, monochrome-somber, coastal-breeze, renaissance-air",
  "description": "1-sentence concise summary in English",
  "colors": [
    {"hex":"#xxxxxx","name":"Sensory name EN","nameTr":"Sensory name TR","sense":"How it feels EN","senseTr":"How it feels TR"}
  ],
  "hotspots": [
    {"id":"h1","x":25,"y":35,"label":"Region EN","labelTr":"Region TR","text":"1-2 sentence spatial description EN","textTr":"1-2 sentence spatial description TR"}
  ],
  "reflectionPrompt": {"en":"Thoughtful open question EN","tr":"Thoughtful open question TR"},
  "transcripts": {
    "traditional": "Objective 3-4 sentence visual layout description in English",
    "observation": "Detailed foreground-to-background visual tour in English (4-5 sentences)",
    "context": "Art-historical or visual context in English (3-4 sentences)",
    "technique": "Apparent brushwork, lighting, composition and materials in English (3-4 sentences)",
    "interpretation": "Mood and emotional resonance in English (3-4 sentences)"
  },
  "tr": {
    "title": "Turkish title",
    "movement": "Turkish movement",
    "location": "Turkish location",
    "medium": "Turkish medium",
    "description": "1-sentence summary in Turkish",
    "transcripts": {
      "traditional": "Turkish traditional description (3-4 sentences)",
      "observation": "Turkish detailed observation (4-5 sentences)",
      "context": "Turkish context (3-4 sentences)",
      "technique": "Turkish technique (3-4 sentences)",
      "interpretation": "Turkish interpretation (3-4 sentences)"
    }
  }
}
Provide 4 colors and 4 accurate spatial hotspots (x,y percentages 10..90). Be vivid, objective, warm, and deeply accessible.`;

    try {
      const res = await fetch('https://generativelanguage.googleapis.com/v1/interactions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': s.geminiApiKey
        },
        body: JSON.stringify({
          model: 'gemini-3.5-flash-lite',
          input: [
            { type: 'text', text: prompt },
            { type: 'image', data: base64Data, mime_type: mimeType }
          ]
        })
      });
      if (!res.ok) return null;
      const data = await res.json();
      const rawText = extractTextFromInteraction(data);
      const cleaned = rawText.replace(/^```json\s*/i, '').replace(/```\s*$/i, '').trim();
      return JSON.parse(cleaned);
    } catch (e) {
      console.warn('Gemini Vision analysis fallback to local analyzer:', e);
      return null;
    }
  }

  async function askLiveDocent(artwork, question, lang = 'en') {
    const s = getSettings();

    if (window.location.protocol !== 'file:' && !s.geminiApiKey) {
      try {
        const res = await fetch('/api/docent', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ artwork, question, lang })
        });
        if (res.ok) {
          const data = await res.json();
          if (data && data.answer) return data.answer;
        }
      } catch {}
    }

    if (!s.geminiApiKey) return '';
    const sys = lang === 'tr'
      ? `Sen ARTIFACT kapsayıcı sanat platformunun müze rehberisin. Ziyaretçinin "${artwork.title}" (${artwork.artist}, ${artwork.year}) hakkındaki sorusunu en fazla 3-4 akıcı, sıcak ve sanat tarihi açısından doğru Türkçe cümleyle yanıtla (sesli okunacağı için markdown veya madde işareti kullanma).`
      : `You are an inclusive museum docent for ARTIFACT. Answer the visitor's question about "${artwork.title}" (${artwork.artist}, ${artwork.year}) in 3-4 warm, clear, art-historically accurate sentences suitable to be read aloud (no markdown or bullet points).`;

    try {
      const res = await fetch('https://generativelanguage.googleapis.com/v1/interactions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': s.geminiApiKey
        },
        body: JSON.stringify({
          model: 'gemini-3.5-flash-lite',
          system_instruction: sys,
          input: `Artwork context: ${artwork.description} ${artwork.transcripts?.context || ''} ${artwork.transcripts?.technique || ''}\nVisitor question: ${question}`
        })
      });
      if (!res.ok) return '';
      const data = await res.json();
      return extractTextFromInteraction(data).trim();
    } catch {
      return '';
    }
  }

  // Returns the transcript ('' when nothing was said), or null when no transcription service is reachable.
  async function transcribeAudio(base64Data, mimeType, lang = 'en', hint = '') {
    const s = getSettings();

    if (window.location.protocol !== 'file:' && !s.geminiApiKey) {
      try {
        const res = await fetch('/api/transcribe', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ audioBase64: base64Data, mimeType, lang, hint })
        });
        if (res.ok) return String((await res.json()).text || '');
      } catch {}
      return null;
    }

    if (!s.geminiApiKey) return null;
    const prompt = `Transcribe the speech in this clip exactly, word for word, in the language it is spoken (Turkish or English). Do not translate, summarize or correct it. Return only the spoken words, with no explanation or quotes. If there is no speech, return nothing.${hint ? ` Names that may be mentioned: ${hint}.` : ''}`;
    try {
      const res = await fetch('https://generativelanguage.googleapis.com/v1/interactions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': s.geminiApiKey },
        body: JSON.stringify({
          model: 'gemini-3.5-flash-lite',
          input: [
            { type: 'text', text: prompt },
            { type: 'audio', data: base64Data, mime_type: mimeType }
          ]
        })
      });
      if (!res.ok) return null;
      return extractTextFromInteraction(await res.json()).trim();
    } catch {
      return null;
    }
  }

  window.ArtifactAI = {
    getSettings,
    saveSettings,
    synthesizeStudioSpeech,
    analyzeUploadedWithGemini,
    askLiveDocent,
    transcribeAudio
  };
})();
