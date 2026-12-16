
import { checkRateLimit } from './_guard.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }
  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  if (!apiKey) {
    return res.status(503).json({ error: 'GEMINI_API_KEY not configured on server' });
  }
  const rl = checkRateLimit(req, 'analyze', 4);
  if (!rl.allowed) {
    return res.status(429).json({ error: 'Hourly upload analysis quota reached; using local analyzer.' });
  }

  try {
    const { imageBase64, mimeType = 'image/jpeg', title = '' } = req.body || {};
    if (!imageBase64) return res.status(400).json({ error: 'Missing imageBase64' });

    const prompt = `You are an inclusive museum audio-description curator for ARTIFACT (accessible art for blind and sighted visitors).
Analyze this uploaded artwork${title ? ` titled "${title}"` : ''} and return ONLY valid JSON (no markdown fences) with this exact shape:
{
  "title": "Artwork title",
  "artist": "Identified artist or 'Uploaded Artwork'",
  "year": "Estimated year or 'Contemporary'",
  "movement": "Style or movement",
  "location": "Museum if famous, else 'Personal Collection'",
  "dimensions": "Estimated or 'Custom Upload'",
  "medium": "Apparent medium",
  "accent": "#hex dominant color",
  "soundscape": "one of: night-cosmos, ocean-wave, serene-water, tension-expression, warm-interior, golden-luminous, monochrome-somber, coastal-breeze, renaissance-air",
  "description": "1-sentence concise summary in English",
  "colors": [{"hex":"#xxxxxx","name":"Name EN","nameTr":"Name TR","sense":"Sensory EN","senseTr":"Sensory TR"}],
  "hotspots": [{"id":"h1","x":25,"y":35,"label":"Region EN","labelTr":"Region TR","text":"Spatial description EN","textTr":"Spatial description TR"}],
  "reflectionPrompt": {"en":"Open question EN","tr":"Open question TR"},
  "transcripts": {
    "traditional": "Objective 3-4 sentence layout description EN",
    "observation": "Detailed foreground-to-background tour EN",
    "context": "Historical/visual context EN",
    "technique": "Materials & technique EN",
    "interpretation": "Mood & interpretation EN"
  },
  "tr": {
    "title": "Turkish title",
    "movement": "Turkish movement",
    "location": "Turkish location",
    "medium": "Turkish medium",
    "description": "1-sentence summary TR",
    "transcripts": {
      "traditional": "Turkish traditional description",
      "observation": "Turkish detailed observation",
      "context": "Turkish context",
      "technique": "Turkish technique",
      "interpretation": "Turkish interpretation"
    }
  }
}
Provide 4 colors and 4 spatial hotspots (x,y in 10..90).`;

    const resp = await fetch('https://generativelanguage.googleapis.com/v1/interactions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify({
        model: 'gemini-3.5-flash-lite',
        input: [
          { type: 'text', text: prompt },
          { type: 'image', data: imageBase64, mime_type: mimeType }
        ]
      })
    });

    if (!resp.ok) {
      const errText = await resp.text();
      return res.status(resp.status).json({ error: errText });
    }

    const data = await resp.json();
    const steps = data.steps || [];
    let rawText = data.output_text || '';
    if (!rawText) {
      for (let i = steps.length - 1; i >= 0; i--) {
        if (steps[i].type === 'model_output' && Array.isArray(steps[i].content)) {
          rawText = steps[i].content.filter(c => c.type === 'text').map(c => c.text).join('\n');
          if (rawText) break;
        }
      }
    }

    const cleaned = rawText.replace(/^```json\s*/i, '').replace(/```\s*$/i, '').trim();
    return res.status(200).json(JSON.parse(cleaned));
  } catch (e) {
    return res.status(500).json({ error: String(e.message || e) });
  }
}
