// Records what the page says aloud for the entry notice and the shortcuts list once, with Microsoft Edge's
// neural voices, into assets/audio/. The page plays these files, so neither costs an API call per visit.
// Texts come from js/i18n.js: rerun after changing introWelcome, introNoticeText, shortcutsTitle or
// shortcuts, then bump CACHE_NAME in sw.js (audio is served cache-first). shortcuts.json records the text of
// each shortcut file; the page speaks a line itself when its text no longer matches.
// Run: npm i --no-save msedge-tts && node scripts/make-intro-audio.cjs
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { MsEdgeTTS, OUTPUT_FORMAT } = require('msedge-tts');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'assets', 'audio');
const VOICES = { tr: 'tr-TR-EmelNeural', en: 'en-US-AriaNeural' };
// 96 kbit/s, 24 kHz MPEG-2 layer III: every frame is 288 bytes and 24 ms, so whole frames can be cut out.
const FRAME_BYTES = 288;
const FRAME_MS = 24;
const KEEP_BEFORE_MS = 30;  // silence kept before the first word
const KEEP_AFTER_MS = 250;  // and after the last, so the voice does not sound clipped

const sandbox = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'js', 'i18n.js'), 'utf8'), sandbox);
const { DICT } = sandbox.window.ArtifactI18n;

// Must build the same lines as readShortcuts() and showIntroNotice() in script.js.
function linesFor(lang) {
  const d = DICT[lang];
  const intro = `${d.introWelcome}. ${d.introNoticeText.replace(/<[^>]+>/g, '')}`;
  const shortcuts = [d.shortcutsTitle + '.'].concat(d.shortcuts.map(([key, desc, spoken]) =>
    `${spoken || key}: ${desc.replace(/ \/ /g, lang === 'tr' ? ' veya ' : ' or ')}.`));
  return { intro, shortcuts };
}

// What the voice reads: the line as XML text for the service's SSML, with "&" said as a word.
const toSpeech = (text, lang) => text.replace(/ & /g, lang === 'tr' ? ' ve ' : ' and ')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// The service pads about 0.1 s of silence before the speech and about 1 s after it: drop it, so the voice
// starts at once and the next line or the notice's closing follows as soon as it stops.
function trimSilence(mp3, words) {
  if (mp3.length % FRAME_BYTES) throw new Error('MP3 is not whole frames');
  for (let i = 0; i < mp3.length; i += FRAME_BYTES) {
    if (mp3[i] !== 0xff || mp3[i + 1] !== 0xf3 || mp3[i + 2] !== 0xa4) throw new Error(`Not a 96k/24kHz CBR frame at byte ${i}`);
  }
  const ms = (ticks) => ticks / 10000; // offsets come in 100 ns units
  const last = words[words.length - 1];
  const first = Math.max(0, Math.floor((ms(words[0].Offset) - KEEP_BEFORE_MS) / FRAME_MS));
  const end = Math.min(mp3.length / FRAME_BYTES, Math.ceil((ms(last.Offset + last.Duration) + KEEP_AFTER_MS) / FRAME_MS));
  return mp3.subarray(first * FRAME_BYTES, end * FRAME_BYTES);
}

async function record(file, text, lang) {
  const tts = new MsEdgeTTS();
  const tmp = fs.mkdtempSync(path.join(OUT, '.tmp-'));
  try {
    await tts.setMetadata(VOICES[lang], OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3, { wordBoundaryEnabled: true });
    const { audioFilePath, metadataFilePath } = await tts.toFile(tmp, toSpeech(text, lang), { rate: '-5%' });
    const words = JSON.parse(fs.readFileSync(metadataFilePath, 'utf8')).Metadata
      .filter((m) => m.Type === 'WordBoundary').map((m) => m.Data);
    if (!words.length) throw new Error(`No word timings for ${file}`);
    const mp3 = trimSilence(fs.readFileSync(audioFilePath), words);
    fs.writeFileSync(path.join(OUT, file), mp3);
    console.log(`${file}  ${(mp3.length / FRAME_BYTES * FRAME_MS / 1000).toFixed(2)} s  ${text}`);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
    tts.close();
  }
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const manifest = {};
  for (const lang of Object.keys(VOICES)) {
    const { intro, shortcuts } = linesFor(lang);
    await record(`intro-${lang}.mp3`, intro, lang);
    for (let i = 0; i < shortcuts.length; i++) await record(`shortcuts-${lang}-${i}.mp3`, shortcuts[i], lang);
    manifest[lang] = shortcuts;
  }
  fs.writeFileSync(path.join(OUT, 'shortcuts.json'), JSON.stringify(manifest, null, 2) + '\n');
})().catch((e) => { console.error(e); process.exit(1); });
