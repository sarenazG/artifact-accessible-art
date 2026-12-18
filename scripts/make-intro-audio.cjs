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

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  for (const { file, voice, text } of LINES) {
    const tts = new MsEdgeTTS();
    await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3);
    const tmp = fs.mkdtempSync(path.join(OUT, '.tmp-'));
    const { audioFilePath } = await tts.toFile(tmp, text, { rate: '-5%' });
    fs.renameSync(audioFilePath, path.join(OUT, file));
    fs.rmSync(tmp, { recursive: true, force: true });
    tts.close();
    console.log(`${file}  ${fs.statSync(path.join(OUT, file)).size} bytes  (${voice})`);
  }
})().catch((e) => { console.error(e); process.exit(1); });
