import { checkRateLimit } from './_guard.js';

// 16 kHz mono 16-bit WAV is 32 KB/s; base64 adds a third. Dictation clips are capped at 20 s (~850 KB).
const MAX_BASE64_LENGTH = 1200 * 1024;

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }
  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  if (!apiKey) {
    return res.status(503).json({ error: 'GEMINI_API_KEY not configured on server' });
  }

  try {
    const { audioBase64, mimeType = 'audio/wav', lang = 'en' } = req.body || {};
    if (typeof audioBase64 !== 'string' || !audioBase64) {
      return res.status(400).json({ error: 'Missing audioBase64' });
    }
    if (audioBase64.length > MAX_BASE64_LENGTH) {
      return res.status(413).json({ error: 'Audio clip too long' });
    }
    if (!/^audio\/[a-z0-9.+-]+$/i.test(mimeType)) {
      return res.status(400).json({ error: 'Unsupported mimeType' });
    }

    const rl = checkRateLimit(req, 'transcribe', 150);
    if (!rl.allowed) {
      return res.status(429).json({ error: 'Hourly voice transcription limit reached.' });
    }

    const prompt = lang === 'tr'
      ? 'Bu ses kaydındaki Türkçe konuşmayı aynen yazıya dök. Sadece söylenenleri döndür; açıklama veya tırnak ekleme. Konuşma yoksa boş döndür.'
      : 'Transcribe the English speech in this clip exactly. Return only the spoken words, with no explanation or quotes. If there is no speech, return nothing.';

    const resp = await fetch('https://generativelanguage.googleapis.com/v1/interactions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify({
        model: 'gemini-3.5-flash-lite',
        input: [
          { type: 'text', text: prompt },
          { type: 'audio', data: audioBase64, mime_type: mimeType }
        ]
      })
    });

    if (!resp.ok) return res.status(502).json({ error: await resp.text() });
    const data = await resp.json();
    let text = data.output_text || '';
    if (!text) {
      const steps = data.steps || [];
      for (let i = steps.length - 1; i >= 0; i--) {
        if (steps[i].type === 'model_output' && Array.isArray(steps[i].content)) {
          text = steps[i].content.filter(c => c.type === 'text').map(c => c.text).join(' ');
          if (text) break;
        }
      }
    }
    return res.status(200).json({ text: text.trim().slice(0, 2000) });
  } catch (e) {
    return res.status(500).json({ error: String(e.message || e) });
  }
}
