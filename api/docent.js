
import { checkRateLimit, getCached, setCached } from './_guard.js';
import { groqChat, groqLastError, hasGroq } from './_groq.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }
  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  if (!apiKey && !hasGroq()) {
    return res.status(503).json({ error: 'No GEMINI_API_KEY or GROQ_API_KEY_* configured on server' });
  }

  try {
    const { artwork, question, lang = 'en' } = req.body || {};
    if (!artwork || !question) return res.status(400).json({ error: 'Missing artwork or question' });

    const cacheKey = `docent:${lang}:${artwork.id || artwork.title}:${String(question).toLowerCase().trim()}`;
    const hit = getCached(cacheKey);
    if (hit) return res.status(200).json({ answer: hit, cached: true });

    const rl = checkRateLimit(req, 'docent', 12);
    if (!rl.allowed) {
      return res.status(429).json({ error: 'Hourly docent limit reached; falling back to archive.' });
    }

    const sys = lang === 'tr'
      ? `Sen ARTIFACT kapsayıcı sanat platformunun müze rehberisin. Ziyaretçinin "${artwork.title}" (${artwork.artist}, ${artwork.year}) hakkındaki sorusunu en fazla 3-4 akıcı, sıcak ve sanat tarihi açısından doğru Türkçe cümleyle yanıtla. Sesli okunacağı için markdown, yıldız veya madde işareti kullanma.`
      : `You are an inclusive museum docent for ARTIFACT. Answer the visitor's question about "${artwork.title}" (${artwork.artist}, ${artwork.year}) in 3-4 warm, clear, art-historically accurate sentences suitable to be read aloud. Do not use markdown or bullet points.`;

    const input = `Artwork notes: ${artwork.description || ''} ${artwork.transcripts?.context || ''} ${artwork.transcripts?.technique || ''}\nVisitor question: ${question}`;
    // Groq first: the Gemini quota is kept for Turkish narration, which only Gemini can voice.
    let answer = hasGroq() ? (await groqChat(sys, input)) || '' : '';
    const provider = answer ? 'groq' : 'gemini';
    const groqError = answer ? '' : groqLastError();
    let geminiError = '';

    if (!answer.trim() && apiKey) {
      const resp = await fetch('https://generativelanguage.googleapis.com/v1/interactions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify({ model: 'gemini-3.5-flash-lite', system_instruction: sys, input })
      });
      if (resp.ok) {
        const data = await resp.json();
        answer = data.output_text || '';
        if (!answer) {
          const steps = data.steps || [];
          for (let i = steps.length - 1; i >= 0; i--) {
            if (steps[i].type === 'model_output' && Array.isArray(steps[i].content)) {
              answer = steps[i].content.filter(c => c.type === 'text').map(c => c.text).join('\n');
              if (answer) break;
            }
          }
        }
      } else {
        geminiError = await resp.text();
      }
    }


    const finalAns = answer.trim();
    if (!finalAns) return res.status(502).json({ error: geminiError || 'No answer from Gemini or Groq', groqError });
    setCached(cacheKey, finalAns);
    return res.status(200).json({ answer: finalAns, provider, groqError });
  } catch (e) {
    return res.status(500).json({ error: String(e.message || e) });
  }
}
