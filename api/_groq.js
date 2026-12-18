// Groq fallback for when the Gemini key is missing or out of quota.
// Keys: GROQ_API_KEY_1, GROQ_API_KEY_2, GROQ_API_KEY_3 (GROQ_API_KEY also accepted). Each is tried in turn.
const GROQ_BASE = 'https://api.groq.com/openai/v1';

export function groqKeys() {
  const keys = [
    process.env.GROQ_API_KEY_1,
    process.env.GROQ_API_KEY_2,
    process.env.GROQ_API_KEY_3,
    process.env.GROQ_API_KEY
  ].filter(Boolean);
  return [...new Set(keys)];
}

export function hasGroq() {
  return groqKeys().length > 0;
}

// Fallback order: each model with every key, then the next model. Groq limits are per model,
// so a model that is out of quota on all keys still leaves the next model.
export const CHAT_MODELS = ['llama-3.3-70b-versatile', 'openai/gpt-oss-120b', 'openai/gpt-oss-20b', 'llama-3.1-8b-instant'];
export const STT_MODELS = ['whisper-large-v3-turbo', 'whisper-large-v3'];
export const TTS_MODELS = ['canopylabs/orpheus-v1-english'];

// Calls makeInit(key, model) for each model × key until one answers. accept(resp) may reject an
// OK response (empty answer) to move on. Returns { resp, value } of the first accepted call, or null.
let lastError = '';

// Why the last Groq call failed, for error responses (Groq error bodies never contain the key).
export function groqLastError() {
  return lastError;
}

async function groqTry(path, models, makeInit, accept = async () => true) {
  lastError = groqKeys().length ? '' : 'no GROQ_API_KEY_* set';
  for (const model of models) {
    for (const key of groqKeys()) {
      let resp;
      try {
        resp = await fetch(`${GROQ_BASE}${path}`, makeInit(key, model));
      } catch (e) {
        console.warn(`Groq ${model} request failed:`, e);
        lastError = `${model}: ${e.message || e}`;
        continue;
      }
      if (resp.ok) {
        const value = await accept(resp);
        if (value !== undefined && value !== null) return { resp, value, model };
        lastError = `${model}: empty answer`;
        break; // this model gave an empty answer: try the next model
      }
      const body = await resp.text().catch(() => '');
      console.warn(`Groq ${model} ${resp.status}: ${body.slice(0, 200)}`);
      lastError = `${model} ${resp.status}: ${body.slice(0, 300)}`;
      if (resp.status === 413) return null; // input too large for any model
      // Terms acceptance and model access are per Groq account: another key may still have the model.
      const perAccount = resp.status === 404 || /model_terms_required|model_permission|model_not_found/.test(body);
      if (resp.status === 400 && !perAccount) break; // this model rejects the request itself: next model
      // 401/403 (bad key), 429 (quota), 5xx or a model this account cannot use: next key
    }
  }
  return null;
}

export async function groqChat(system, user) {
  const hit = await groqTry('/chat/completions', CHAT_MODELS, (key, model) => {
    const reasoning = model.startsWith('openai/gpt-oss');
    return {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model,
        temperature: 0.4,
        // gpt-oss spends tokens on reasoning first: keep that short and leave room for the answer.
        max_tokens: reasoning ? 1200 : 400,
        ...(reasoning ? { reasoning_effort: 'low' } : {}),
        messages: [{ role: 'system', content: system }, { role: 'user', content: user }]
      })
    };
  }, async (resp) => {
    const data = await resp.json();
    return String(data.choices?.[0]?.message?.content || '').trim() || null;
  });
  return hit ? hit.value : null;
}

function langCode(name) {
  const n = String(name || '').toLowerCase();
  if (n === 'tr' || n.startsWith('turk')) return 'tr';
  if (n === 'en' || n.startsWith('engl')) return 'en';
  return n;
}

// Whisper often hallucinates these on silence or breath noise (subtitle credits from its training data).
// Matched only when they are the whole transcript, so a real sentence containing them is kept.
const HALLUCINATIONS = /^(altyaz[ıi]\s*m\.?k\.?|abone olmay[ıi] unutmay[ıi]n\.?|izledi[ğg]iniz i[çc]in te[şs]ekk[üu]rler\.?|thank you\.?|thanks for watching!?|you\.?|\.+)$/i;

// lang: the page language, used when the clip's language is not Turkish or English.
// hint: words likely to be spoken (artwork title, artist), passed to Whisper as vocabulary.
// Returns the transcript ('' when nothing was said), or null when every model and key failed.
export async function groqTranscribe(audioBase64, mimeType, lang, hint = '') {
  const bytes = Buffer.from(audioBase64, 'base64');
  const ext = (mimeType.split('/')[1] || 'wav').split(/[;+]/)[0];
  const run = (language) => groqTry('/audio/transcriptions', STT_MODELS, (key, model) => {
    const form = new FormData();
    form.append('file', new Blob([bytes], { type: mimeType }), `clip.${ext}`);
    form.append('model', model);
    form.append('temperature', '0');
    form.append('response_format', 'verbose_json');
    if (language) form.append('language', language);
    if (hint) form.append('prompt', hint.slice(0, 600));
    return { method: 'POST', headers: { Authorization: `Bearer ${key}` }, body: form };
  }, async (resp) => resp.json());

  // Visitors speak Turkish or English whatever the page language: let Whisper detect it,
  // and only force the page language when it hears something else (short clips are sometimes misdetected).
  let hit = await run('');
  if (hit && !['tr', 'en'].includes(langCode(hit.value.language))) hit = (await run(lang === 'tr' ? 'tr' : 'en')) || hit;
  if (!hit) return null;
  const text = String(hit.value.text || '').trim();
  // Turkish lower-casing turns "İ" into "i", which the regex's /i flag alone does not match.
  return HALLUCINATIONS.test(text.toLocaleLowerCase('tr')) ? '' : text;
}

// Orpheus takes at most 200 characters per request: split on sentence, then word boundaries.
function splitForTts(text, max = 200) {
  const parts = [];
  const sentences = String(text).match(/[^.!?]+[.!?]*\s*/g) || [String(text)];
  let cur = '';
  const push = () => { if (cur.trim()) parts.push(cur.trim()); cur = ''; };
  for (const s of sentences) {
    if ((cur + s).length <= max) { cur += s; continue; }
    push();
    if (s.length <= max) { cur = s; continue; }
    for (const w of s.split(/\s+/)) {
      if ((cur + ' ' + w).trim().length > max) push();
      cur = cur ? `${cur} ${w}` : w;
    }
  }
  push();
  return parts;
}

// Returns the bytes of the WAV "data" chunk plus the header up to it.
function wavParts(buf) {
  let off = 12;
  while (off + 8 <= buf.length) {
    const id = buf.toString('ascii', off, off + 4);
    const size = buf.readUInt32LE(off + 4);
    if (id === 'data') return { header: buf.subarray(0, off + 8), data: buf.subarray(off + 8, off + 8 + size) };
    off += 8 + size + (size % 2);
  }
  return null;
}

// English only (Groq has no Turkish voice). Returns { audioBase64, mimeType } or null.
export async function groqSpeech(text, voice = 'hannah') {
  const chunks = splitForTts(text);
  const clips = [];
  for (const input of chunks) {
    const hit = await groqTry('/audio/speech', TTS_MODELS, (key, model) => ({
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({ model, voice, input, response_format: 'wav' })
    }), async (resp) => wavParts(Buffer.from(await resp.arrayBuffer())));
    if (!hit) return null;
    clips.push(hit.value);
  }
  if (!clips.length) return null;

  // All clips share one format: keep the first header and join the samples.
  const data = Buffer.concat(clips.map(c => c.data));
  const header = Buffer.from(clips[0].header);
  header.writeUInt32LE(header.length - 8 + data.length, 4);
  header.writeUInt32LE(data.length, header.length - 4);
  return { audioBase64: Buffer.concat([header, data]).toString('base64'), mimeType: 'audio/wav' };
}

export const _test = { splitForTts, wavParts };
