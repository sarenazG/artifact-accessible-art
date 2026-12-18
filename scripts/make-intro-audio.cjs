// Records the entry notice's spoken text once, with Microsoft Edge's neural voices, into assets/audio/.
// The page plays these files, so the notice costs no API call per visit. Rerun after changing introWelcome
// or introNoticeText in js/i18n.js, then bump CACHE_NAME in sw.js (audio is served cache-first).
// Run: npm i --no-save msedge-tts && node scripts/make-intro-audio.cjs
const fs = require('fs');
const path = require('path');
const { MsEdgeTTS, OUTPUT_FORMAT } = require('msedge-tts');

const OUT = path.join(__dirname, '..', 'assets', 'audio');
const LINES = [
  { file: 'intro-tr.mp3', voice: 'tr-TR-EmelNeural', text: "ARTIFACT'a hoş geldiniz. Kısayollar hakkında bilgi almak için H tuşuna basın." },
  { file: 'intro-en.mp3', voice: 'en-US-AriaNeural', text: 'Welcome to ARTIFACT. Press H to hear the keyboard shortcuts.' }
];
// 96 kbit/s, 24 kHz MPEG-2 layer III: every frame is 288 bytes and 24 ms, so whole frames can be cut out.
const FRAME_BYTES = 288;
const FRAME_MS = 24;
const KEEP_BEFORE_MS = 30;  // silence kept before the first word
const KEEP_AFTER_MS = 250;  // and after the last, so the voice does not sound clipped

// The service pads about 0.1 s of silence before the speech and about 1 s after it: drop it, so the voice
// starts as soon as the notice shows and the notice closes as soon as the voice stops.
function trimSilence(mp3, words) {
  for (let i = 0; i < mp3.length; i += FRAME_BYTES) {
    if (mp3[i] !== 0xff || mp3[i + 1] !== 0xf3 || mp3[i + 2] !== 0xa4) throw new Error(`Not a 96k/24kHz CBR frame at byte ${i}`);
  }
  if (mp3.length % FRAME_BYTES) throw new Error('MP3 is not whole frames');
  const ms = (ticks) => ticks / 10000; // offsets come in 100 ns units
  const startMs = ms(words[0].Offset);
  const last = words[words.length - 1];
  const endMs = ms(last.Offset + last.Duration);
  const first = Math.max(0, Math.floor((startMs - KEEP_BEFORE_MS) / FRAME_MS));
  const end = Math.min(mp3.length / FRAME_BYTES, Math.ceil((endMs + KEEP_AFTER_MS) / FRAME_MS));
  return mp3.subarray(first * FRAME_BYTES, end * FRAME_BYTES);
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  for (const { file, voice, text } of LINES) {
    const tts = new MsEdgeTTS();
    await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3, { wordBoundaryEnabled: true });
    const tmp = fs.mkdtempSync(path.join(OUT, '.tmp-'));
    try {
      const { audioFilePath, metadataFilePath } = await tts.toFile(tmp, text, { rate: '-5%' });
      const words = JSON.parse(fs.readFileSync(metadataFilePath, 'utf8')).Metadata
        .filter((m) => m.Type === 'WordBoundary').map((m) => m.Data);
      if (!words.length) throw new Error(`No word timings for ${file}`);
      const mp3 = trimSilence(fs.readFileSync(audioFilePath), words);
      fs.writeFileSync(path.join(OUT, file), mp3);
      console.log(`${file}  ${mp3.length} bytes  ${(mp3.length / FRAME_BYTES * FRAME_MS / 1000).toFixed(2)} s  (${voice})`);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
      tts.close();
    }
  }
})().catch((e) => { console.error(e); process.exit(1); });
