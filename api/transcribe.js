import { checkRateLimit } from './_guard.js';
import { groqLastError, groqTranscribe, hasGroq } from './_groq.js';

// 16 kHz mono 16-bit WAV is 32 KB/s; base64 adds a third. Dictation clips are capped at 20 s (~850 KB).
const MAX_BASE64_LENGTH = 1200 * 1024;

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }
  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  if (!apiKey && !hasGroq()) {
    return res.status(503).json({ error: 'No GEMINI_API_KEY or GROQ_API_KEY_* configured on server' });
  }

  try {
    const { audioBase64, mimeType = 'audio/wav', lang = 'en', hint = '' } = req.body || {};
    if (typeof audioBase64 !== 'string' || !audioBase64) {
      return res.status(400).json({ error: 'Missing audioBase64' });
    }
    if (audioBase64.length > MAX_BASE64_LENGTH) {
      return res.status(413).json({ error: 'Audio clip too long' });
    }
    if (!/^audio\/[a-z0-9.+-]+$/i.test(mimeType)) {
      return res.status(400).json({ error: 'Unsupported mimeType' });
    }
    const vocab = String(hint).slice(0, 300);

    const rl = checkRateLimit(req, 'transcribe', 150);
    if (!rl.allowed) {
      return res.status(429).json({ error: 'Hourly voice transcription limit reached.' });
    }

    // Whisper (Groq) first: a dedicated speech model, more accurate than a general LLM, and it keeps the Gemini quota free.
    if (hasGroq()) {
      const text = await groqTranscribe(audioBase64, mimeType, lang, vocab);
      if (text !== null) return res.status(200).json({ text: text.slice(0, 2000), provider: 'groq' });
    }
    const groqError = hasGroq() ? groqLastError() : 'no GROQ_API_KEY_* set';
    if (!apiKey) return res.status(502).json({ error: 'Groq transcription failed', groqError });

    const prompt = `Transcribe the speech in this clip exactly, word for word, in the language it is spoken (Turkish or English). Do not translate, summarize or correct it. Return only the spoken words, with no explanation or quotes. If there is no speech, return nothing.${vocab ? ` Names that may be mentioned: ${vocab}.` : ''}`;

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

    if (!resp.ok) return res.status(502).json({ error: await resp.text(), groqError });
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
    return res.status(200).json({ text: text.trim().slice(0, 2000), provider: 'gemini', groqError });
  } catch (e) {
    return res.status(500).json({ error: String(e.message || e) });
  }
}
