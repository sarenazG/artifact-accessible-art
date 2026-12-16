
import fs from 'node:fs';
import path from 'node:path';

const API_KEY = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
if (!API_KEY) {
  console.error('Please set GEMINI_API_KEY before running this script.');
  process.exit(1);
}

const ROOT = process.cwd();
const JSON_PATH = path.join(ROOT, 'data', 'artworks.json');
const FALLBACK_PATH = path.join(ROOT, 'data', 'artworks-fallback.js');
const LAYERS = ['traditional', 'observation', 'context', 'technique', 'interpretation'];
const LANGS = [
  { code: 'en', voice: 'Kore', style: 'warm, calm, unhurried museum curator guiding a visitor' },
  { code: 'tr', voice: 'Kore', style: 'warm, calm, articulate Turkish museum curator guiding a visitor' }
];

async function generateOne(text, voice, style) {
  const res = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': API_KEY },
    body: JSON.stringify({
      model: process.env.GEMINI_TTS_MODEL || 'gemini-3.8-flash-lite-tts',
      input: [{
        type: 'user_input',
        content: [{
          type: 'text',
          text,
          annotations: [{ type: 'speech_metadata', style }]
        }]
      }],
      response_format: { type: 'audio' },
      generation_config: { speech_config: [{ voice }] }
    })
  });
  if (!res.ok) throw new Error(`TTS HTTP ${res.status}: ${await res.text()}`);
  const data = await res.json();
  const steps = data.steps || [];
  let audio = data.output_audio || null;
  if (!audio) {
    for (let i = steps.length - 1; i >= 0; i--) {
      if (steps[i].type === 'model_output' && Array.isArray(steps[i].content)) {
        audio = steps[i].content.find(c => c.type === 'audio' && c.data);
        if (audio) break;
      }
    }
  }
  if (!audio?.data) throw new Error('No audio returned');
  return Buffer.from(audio.data, 'base64');
}

async function main() {
  const artworks = JSON.parse(fs.readFileSync(JSON_PATH, 'utf8'));

  for (const { code, voice, style } of LANGS) {
    const outDir = path.join(ROOT, 'assets', 'audio', code);
    fs.mkdirSync(outDir, { recursive: true });

    for (const art of artworks) {
      art.audio = art.audio || {};
      art.audio[code] = art.audio[code] || {};
      const transcripts = code === 'tr' ? art.tr?.transcripts : art.transcripts;
      if (!transcripts) continue;

      for (const layer of LAYERS) {
        const text = transcripts[layer];
        if (!text) continue;
        const relPath = `assets/audio/${code}/${art.id}-${layer}.wav`;
        const absPath = path.join(ROOT, relPath);
        if (fs.existsSync(absPath)) {
          art.audio[code][layer] = relPath;
          continue;
        }
        console.log(`Generating ${relPath}...`);
        const wavBuf = await generateOne(text, voice, style);
        fs.writeFileSync(absPath, wavBuf);
        art.audio[code][layer] = relPath;
      }
    }
  }

  fs.writeFileSync(JSON_PATH, JSON.stringify(artworks, null, 2), 'utf8');
  fs.writeFileSync(
    FALLBACK_PATH,
    'window.ARTIFACT_FALLBACK_DATA = ' +
      JSON.stringify(artworks) + ';\n',
    'utf8'
  );
  console.log('All studio narration files generated and linked!');
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
