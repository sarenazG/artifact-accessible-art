
import { checkRateLimit, getCached, setCached } from './_guard.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }
  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  if (!apiKey) {
    return res.status(503).json({ error: 'GEMINI_API_KEY not configured on server' });
  }

  try {
    const {
      text,
      voice = 'Kore',
      style = 'warm, calm, unhurried museum curator guiding a visitor'
    } = req.body || {};

    if (!text) return res.status(400).json({ error: 'Missing text' });
    const trimmed = String(text).slice(0, 1800);

    const cacheKey = `tts:${voice}:${trimmed}`;
    const hit = getCached(cacheKey);
    if (hit) return res.status(200).json(hit);

    // Also the fallback narrator for visitors whose device has no voice in the page language.
    const rl = checkRateLimit(req, 'tts', 40);
    if (!rl.allowed) {
      return res.status(429).json({ error: 'Hourly TTS limit reached; falling back to browser voice.' });
    }

    const resp = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify({
        model: 'gemini-3.8-flash-lite-tts',
        input: [{
          type: 'user_input',
          content: [{
            type: 'text',
            text: trimmed,
            annotations: [{ type: 'speech_metadata', style }]
          }]
        }],
        response_format: { type: 'audio' },
        generation_config: {
          speech_config: [{ voice }]
        }
      })
    });

    if (!resp.ok) return res.status(resp.status).json({ error: await resp.text() });
    const data = await resp.json();

    let audio = data.output_audio || null;
    if (!audio) {
      const steps = data.steps || [];
      for (let i = steps.length - 1; i >= 0; i--) {
        if (steps[i].type === 'model_output' && Array.isArray(steps[i].content)) {
          audio = steps[i].content.find(c => c.type === 'audio' && c.data);
          if (audio) break;
        }
      }
    }

    if (!audio || !audio.data) {
      return res.status(502).json({ error: 'No audio returned by Gemini TTS' });
    }

    const payload = {
      audioBase64: audio.data,
      mimeType: audio.mime_type || 'audio/wav'
    };
    setCached(cacheKey, payload);
    return res.status(200).json(payload);
  } catch (e) {
    return res.status(500).json({ error: String(e.message || e) });
  }
}
