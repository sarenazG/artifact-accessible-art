let artworks = [];
let currentArtwork = null;
let slideIndex = 0;

const grid = document.getElementById('artGrid');
const detail = document.getElementById('detail');
const collection = document.getElementById('collection');
const playerWrap = document.getElementById('playerWrap');
const transcriptText = document.getElementById('transcriptText');
const audioStatus = document.getElementById('audioStatus');
const pauseResumeBtn = document.getElementById('pauseResumeButton');

const synth = window.speechSynthesis;
let currentUtterance = null;
let isPaused = false;

const layerNames = {
  traditional: 'Traditional audio description',
  observation: 'Visual description',
  context: 'Historical context',
  technique: 'Artistic techniques',
  interpretation: 'Mood and interpretation'
};

async function init() {
  try {
    const response = await fetch('data/artworks.json');
    if (!response.ok) throw new Error('Could not load artwork data');

    artworks = await response.json();
    renderGallery();
    showSlide(0);
  } catch (error) {
    grid.innerHTML =
      '<p>Artwork data could not be loaded. Please open the project using VS Code Live Server or GitHub Pages.</p>';
  }
}

// Tarayıcıdaki en doğal sesi seçme
function getBestVoice(text) {
  const voices = synth.getVoices();
  if (!voices.length) return null;

  // Metinde Türkçe karakter varsa Türkçe ses seç, yoksa İngilizce seç
  const isTurkish = /[ğüşöçıİĞÜŞÖÇ]/.test(text);
  const langPrefix = isTurkish ? 'tr' : 'en';

  const matchingVoices = voices.filter(v => v.lang.toLowerCase().startsWith(langPrefix));
  
  // Öncelik: Google / Natural / Premium sesler
  return (
    matchingVoices.find(v => v.name.includes('Natural') || v.name.includes('Google') || v.name.includes('Samantha') || v.name.includes('Daniel')) ||
    matchingVoices[0] ||
    voices[0]
  );
}

// Tarayıcı sesleri geç yüklerse hazır tut
if (speechSynthesis.onvoiceschanged !== undefined) {
  speechSynthesis.onvoiceschanged = () => synth.getVoices();
}

// ANA SAYFA SLAYTI
function showSlide(index) {
  if (!artworks.length) return;

  slideIndex = (index + artworks.length) % artworks.length;
  const artwork = artworks[slideIndex];

  const image = document.getElementById('slideImage');
  const sliderBox = document.getElementById('heroSlider');
  const caption = document.getElementById('slideCaption');
  const counter = document.getElementById('slideCounter');

  image.classList.add('slide-fade');

  setTimeout(() => {
    image.src = artwork.image;
    image.alt = `${artwork.title} by ${artwork.artist}`;
    caption.textContent = `${artwork.title} — ${artwork.artist}`;
    counter.textContent = `${String(slideIndex + 1).padStart(2, '0')} / ${String(artworks.length).padStart(2, '0')}`;
    
    sliderBox.style.setProperty('--slider-bg', `color-mix(in srgb, ${artwork.accent} 35%, #1e1d1a)`);
    image.classList.remove('slide-fade');
  }, 180);
}

document.getElementById('slidePrev').addEventListener('click', () => showSlide(slideIndex - 1));
document.getElementById('slideNext').addEventListener('click', () => showSlide(slideIndex + 1));

// ESER KARTLARI
function renderGallery() {
  grid.innerHTML = '';

  artworks.forEach((art, index) => {
    const button = document.createElement('button');
    button.className = 'art-card';
    button.type = 'button';
    button.style.setProperty('--card', art.accent);
    button.setAttribute('aria-label', `Explore ${art.title} by ${art.artist}`);

    button.innerHTML = `
      <div class="card-art">
        <img src="${art.image}" alt="" loading="lazy">
        <span class="card-number">
          ${String(index + 1).padStart(2, '0')} / ${String(artworks.length).padStart(2, '0')}
        </span>
      </div>
      <div class="card-meta">
        <strong>${art.title}</strong>
        <span>${art.year}</span>
      </div>
      <p class="card-artist">${art.artist} · ${art.movement}</p>
    `;

    button.addEventListener('click', () => openArtwork(art.id));
    grid.appendChild(button);
  });
}

// ESER DETAY SAYFASI
function openArtwork(id) {
  currentArtwork = artworks.find(item => item.id === id);
  if (!currentArtwork) return;

  stopAudio();

  detail.style.setProperty('--active-accent', currentArtwork.accent);

  document.getElementById('artworkTitle').textContent = currentArtwork.title;
  document.getElementById('artworkArtist').textContent =
    `${currentArtwork.artist} · ${currentArtwork.year}`;
  document.getElementById('artworkLocation').textContent = currentArtwork.location;
  document.getElementById('artworkDescription').textContent = currentArtwork.description;

  document.getElementById('detailNumber').textContent =
    `${String(artworks.indexOf(currentArtwork) + 1).padStart(2, '0')} / ${String(artworks.length).padStart(2, '0')}`;

  document.getElementById('visualLabel').textContent =
    `${currentArtwork.title.toUpperCase()} — ${currentArtwork.artist.toUpperCase()}`;

  const img = document.getElementById('artworkImage');
  const placeholder = document.getElementById('imagePlaceholder');

  img.hidden = true;
  placeholder.hidden = false;

  img.onload = () => {
    img.hidden = false;
    placeholder.hidden = true;
  };

  img.onerror = () => {
    img.hidden = true;
    placeholder.hidden = false;
  };

  img.src = currentArtwork.image;
  img.alt = `${currentArtwork.title} by ${currentArtwork.artist}`;

  setMode('traditional');

  detail.hidden = false;
  collection.hidden = true;
  detail.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// OTOMATİK SESLENDİRME MOTORU
function stopAudio() {
  if (synth.speaking || synth.pending) {
    synth.cancel();
  }
  isPaused = false;
  pauseResumeBtn.textContent = 'Pause';
  playerWrap.hidden = true;
  audioStatus.textContent = '';
}

function playLayer(layer) {
  if (!currentArtwork) return;

  stopAudio();

  const textToSpeak = currentArtwork.transcripts && currentArtwork.transcripts[layer]
    ? currentArtwork.transcripts[layer]
    : 'No description text has been added for this section yet.';

  playerWrap.hidden = false;
  document.getElementById('nowPlaying').textContent =
    `NOW READING · ${layerNames[layer].toUpperCase()}`;
  transcriptText.textContent = textToSpeak;

  if (!('speechSynthesis' in window)) {
    audioStatus.textContent = 'Your browser does not support automatic voice narration. Please read the transcript below.';
    return;
  }

  currentUtterance = new SpeechSynthesisUtterance(textToSpeak);
  const selectedVoice = getBestVoice(textToSpeak);
  if (selectedVoice) {
    currentUtterance.voice = selectedVoice;
    currentUtterance.lang = selectedVoice.lang;
  }
  
  currentUtterance.rate = 0.96; // Müze rehberi tonunda sakin ve anlaşılır hız
  currentUtterance.pitch = 1.0;

  currentUtterance.onstart = () => {
    audioStatus.textContent = 'Narrating artwork description...';
  };

  currentUtterance.onend = () => {
    audioStatus.textContent = 'Narration finished.';
    isPaused = false;
    pauseResumeBtn.textContent = 'Replay';
  };

  currentUtterance.onerror = () => {
    audioStatus.textContent = 'Narration stopped.';
  };

  synth.speak(currentUtterance);
}

// Duraklat / Devam Et Butonu
pauseResumeBtn.addEventListener('click', () => {
  if (!currentUtterance) return;

  if (pauseResumeBtn.textContent === 'Replay') {
    synth.cancel();
    synth.speak(currentUtterance);
    pauseResumeBtn.textContent = 'Pause';
    audioStatus.textContent = 'Narrating artwork description...';
    return;
  }

  if (synth.speaking && !isPaused) {
    synth.pause();
    isPaused = true;
    pauseResumeBtn.textContent = 'Resume';
    audioStatus.textContent = 'Narration paused.';
  } else if (isPaused) {
    synth.resume();
    isPaused = false;
    pauseResumeBtn.textContent = 'Pause';
    audioStatus.textContent = 'Narrating artwork description...';
  }
});

document.querySelectorAll('[data-layer]').forEach(button => {
  button.addEventListener('click', () => {
    playLayer(button.dataset.layer);
  });
});

// DENEYİM SEÇENEKLERİ GEÇİŞİ
function setMode(mode) {
  const isTraditional = mode === 'traditional';

  document.getElementById('traditionalMode').classList.toggle('active', isTraditional);
  document.getElementById('traditionalMode').setAttribute('aria-pressed', String(isTraditional));

  document.getElementById('exploreMode').classList.toggle('active', !isTraditional);
  document.getElementById('exploreMode').setAttribute('aria-pressed', String(!isTraditional));

  document.getElementById('traditionalPanel').hidden = !isTraditional;
  document.getElementById('explorePanel').hidden = isTraditional;

  stopAudio();
}

document.getElementById('traditionalMode').addEventListener('click', () => setMode('traditional'));
document.getElementById('exploreMode').addEventListener('click', () => setMode('explore'));
document.getElementById('stopButton').addEventListener('click', stopAudio);

document.getElementById('backButton').addEventListener('click', () => {
  stopAudio();
  detail.hidden = true;
  collection.hidden = false;
  collection.scrollIntoView({ behavior: 'smooth', block: 'start' });
});

// Sayfa kapanırken sesi sustur
window.addEventListener('beforeunload', () => synth.cancel());

init();
