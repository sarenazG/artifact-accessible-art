// Records everything the site narrates from fixed text, once, with Microsoft Edge's neural voices, so the
// page plays files instead of a robotic device voice or a paid speech API call:
//   assets/audio/intro-{lang}.mp3                 the entry notice
//   assets/audio/narration/{lang}/{key}.mp3       one file per sentence (or shortcut line), key = recordingKey
//   assets/audio/narration/index.json             the keys recorded per language
// Texts come from js/i18n.js and data/artworks.json, split into sentences by js/audio-engine.js itself.
// Narration built at run time (docent answers, comparisons, visitors' reflections) is not recorded.
// Only sentences without a file are recorded, and files no text uses any more are deleted, so a rerun after
// editing texts is quick. Then bump CACHE_NAME in sw.js (audio is served cache-first).
// Run: npm i --no-save msedge-tts && node scripts/make-narration-audio.cjs
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { MsEdgeTTS, OUTPUT_FORMAT } = require('msedge-tts');

const ROOT = path.join(__dirname, '..');
const AUDIO = path.join(ROOT, 'assets', 'audio');
const NARRATION = path.join(AUDIO, 'narration');
const VOICES = { tr: 'tr-TR-EmelNeural', en: 'en-US-AriaNeural' };
const PARALLEL = 4;
// 48 kbit/s, 24 kHz MPEG-2 layer III: plenty for speech, and every frame is 144 bytes and 24 ms, so whole
// frames can be cut out.
const FORMAT = OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3;
const FRAME_HEADER = [0xff, 0xf3, 0x64];
const FRAME_BYTES = 144;
const FRAME_MS = 24;
const KEEP_BEFORE_MS = 30;  // silence kept before the first word
const KEEP_AFTER_MS = 250;  // and after the last: the pause between consecutive sentences

const sandbox = { window: {} };
vm.createContext(sandbox);
for (const file of ['js/i18n.js', 'js/audio-engine.js']) {
  vm.runInContext(fs.readFileSync(path.join(ROOT, file), 'utf8'), sandbox);
}
const { DICT, TOURS, SAMPLE_REFLECTIONS } = sandbox.window.ArtifactI18n;
const { splitSentences, recordingKey, isSpeakable } = sandbox.window.ArtifactAudio;
const artworks = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'artworks.json'), 'utf8'));

// Each builds the text exactly as the page does; see the function named in the comment.
function textsFor(lang) {
  const isTr = lang === 'tr';
  const d = DICT[lang];
  const texts = [];
  // Mission: the readIntroBtn handler reads #missionText.
  texts.push(['missionP1', 'missionP2', 'missionP3', 'missionP4'].map(k => d[k]).join(' '));
  // Tour intros: startTour().
  for (const tour of TOURS) texts.push((tour[lang] || tour.en).intro);
  for (const raw of artworks) {
    // I18n.getArt()
    const art = isTr && raw.tr ? { ...raw, title: raw.tr.title || raw.title, transcripts: { ...raw.transcripts, ...(raw.tr.transcripts || {}) } } : raw;
    // Layers: playLayer().
    texts.push(...Object.values(art.transcripts || {}));
    // Regions: activateHotspot().
    for (const h of raw.hotspots || []) {
      texts.push(`${isTr ? (h.labelTr || h.label) : h.label}. ${isTr ? (h.textTr || h.text) : h.text}`);
    }
    // Palette: speakPalette().
    if (raw.colors && raw.colors.length) {
      const desc = raw.colors.map(c => isTr ? `${c.nameTr}: ${c.senseTr}` : `${c.name}: ${c.sense}`).join('. ');
      texts.push((isTr ? `${art.title} duyusal renk paleti. ` : `Sensory color palette of ${art.title}. `) + desc);
    }
  }
  // Sample reflections (written in English, so only the English page gets a matching voice): renderReflections().
  if (!isTr) {
    for (const items of Object.values(SAMPLE_REFLECTIONS)) {
      for (const item of items) texts.push(`${item.name || 'A visitor'} shared: ${item.text}`);
    }
  }
  const units = new Set(texts.flatMap(splitSentences).filter(isSpeakable));
  // Shortcut lines, each played whole: readShortcuts().
  [d.shortcutsTitle + '.'].concat(d.shortcuts.map(([key, desc, spoken]) =>
    `${spoken || key}: ${desc.replace(/ \/ /g, isTr ? ' veya ' : ' or ')}.`)).forEach(l => units.add(l));
  // Entry notice: showIntroNotice(), from the #introNoticeTitle and #introNoticeText text.
  const intro = `${d.introWelcome}. ${d.introNoticeText.replace(/<[^>]+>/g, '')}`;
  return { intro, units: [...units] };
}

// What the voice reads: the text as XML for the service's SSML, with "&" said as a word.
const toSpeech = (text, lang) => text.replace(/ & /g, lang === 'tr' ? ' ve ' : ' and ')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// The service pads about 0.1 s of silence before the speech and about 1 s after it: cut it down.
function trimSilence(mp3, words) {
  if (mp3.length % FRAME_BYTES) throw new Error('MP3 is not whole frames');
  for (let i = 0; i < mp3.length; i += FRAME_BYTES) {
    if (FRAME_HEADER.some((b, j) => mp3[i + j] !== b)) throw new Error(`Unexpected MP3 frame at byte ${i}`);
  }
  if (!words.length) return mp3; // nothing spoken to measure against: keep it whole
  const ms = (ticks) => ticks / 10000; // offsets come in 100 ns units
  const last = words[words.length - 1];
  const first = Math.max(0, Math.floor((ms(words[0].Offset) - KEEP_BEFORE_MS) / FRAME_MS));
  const end = Math.min(mp3.length / FRAME_BYTES, Math.ceil((ms(last.Offset + last.Duration) + KEEP_AFTER_MS) / FRAME_MS));
  return mp3.subarray(first * FRAME_BYTES, end * FRAME_BYTES);
}

async function record(outFile, text, lang) {
  for (let attempt = 1; ; attempt++) {
    const tts = new MsEdgeTTS();
    const tmp = fs.mkdtempSync(path.join(AUDIO, '.tmp-'));
    try {
      await tts.setMetadata(VOICES[lang], FORMAT, { wordBoundaryEnabled: true });
      const { audioFilePath, metadataFilePath } = await tts.toFile(tmp, toSpeech(text, lang), { rate: '-5%' });
      const words = JSON.parse(fs.readFileSync(metadataFilePath, 'utf8')).Metadata
        .filter((m) => m.Type === 'WordBoundary').map((m) => m.Data);
      fs.writeFileSync(outFile, trimSilence(fs.readFileSync(audioFilePath), words));
      return;
    } catch (e) {
      if (attempt >= 4) throw new Error(`${path.basename(outFile)} (${text}): ${e.message || e}`);
      await new Promise(r => setTimeout(r, 2000 * attempt));
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
      tts.close();
    }
  }
}

// Records every job, PARALLEL at a time; returns the errors instead of stopping at the first one.
async function runAll(jobs) {
  let next = 0;
  let done = 0;
  const errors = [];
  await Promise.all(Array.from({ length: PARALLEL }, async () => {
    while (next < jobs.length) {
      const job = jobs[next++];
      await record(job.file, job.text, job.lang).catch(e => errors.push(e.message));
      if (++done % 25 === 0 || done === jobs.length) console.log(`  ${done}/${jobs.length}`);
    }
  }));
  return errors;
}

(async () => {
  const index = {};
  const jobs = [];
  for (const lang of Object.keys(VOICES)) {
    const { intro, units } = textsFor(lang);
    const dir = path.join(NARRATION, lang);
    fs.mkdirSync(dir, { recursive: true });
    jobs.push({ file: path.join(AUDIO, `intro-${lang}.mp3`), text: intro, lang });
    const wanted = new Map(units.map(t => [`${recordingKey(t)}.mp3`, t]));
    if (wanted.size !== units.length) throw new Error(`Two ${lang} sentences share a file name: change recordingKey`);
    for (const f of fs.readdirSync(dir)) if (!wanted.has(f)) fs.rmSync(path.join(dir, f));
    for (const [f, text] of wanted) if (!fs.existsSync(path.join(dir, f))) jobs.push({ file: path.join(dir, f), text, lang });
    index[lang] = { dir, files: [...wanted.keys()] };
    console.log(`${lang}: ${units.length} sentences`);
  }
  console.log(`Recording ${jobs.length} files...`);
  const errors = await runAll(jobs);
  // Only files that exist go in the index: a sentence that failed is spoken live until a rerun records it.
  const out = Object.fromEntries(Object.entries(index).map(([lang, { dir, files }]) =>
    [lang, files.filter(f => fs.existsSync(path.join(dir, f))).map(f => f.slice(0, -4)).sort()]));
  fs.writeFileSync(path.join(NARRATION, 'index.json'), JSON.stringify(out) + '\n');
  if (errors.length) { console.error(`${errors.length} failed:\n${errors.join('\n')}`); process.exit(1); }
})().catch((e) => { console.error(e); process.exit(1); });
