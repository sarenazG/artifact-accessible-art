let artworks = [];
let currentArtwork = null;
let slideIndex = 0;

const grid = document.getElementById('artGrid');
const detail = document.getElementById('detail');
const collection = document.getElementById('collection');
const player = document.getElementById('audioPlayer');
const playerWrap = document.getElementById('playerWrap');
const transcriptText = document.getElementById('transcriptText');
const audioStatus = document.getElementById('audioStatus');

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
      '<p>Artwork data could not be loaded. Please open the project using a local server (like VS Code Live Server) or GitHub Pages.</p>';
  }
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
    
    // Slayt kutusunun arka planını da eserin rengine hafifçe uyarla
    sliderBox.style.setProperty('--slider-bg', `color-mix(in srgb, ${artwork.accent} 35%, #1e1d1a)`);
    image.classList.remove('slide-fade');
  }, 180);
}

// Slayt okları ve klavye kontrolü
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

  // Tüm detay bölümünün renk paletini eserin rengine göre güncelle
  detail.style.setProperty('--active-accent', currentArtwork.accent);

  document.getElementById('artworkTitle').textContent = currentArtwork.title;
  document.getElementById('artworkArtist').textContent =
    `${currentArtwork.artist} · ${currentArtwork.year}`;
  document.getElementById('artworkLocation').textContent = currentArtwork.location;
  document.getElementById('artworkMovement').textContent = currentArtwork.movement;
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

  // Varsayılan olarak Traditional sekmesini aç
  setMode('traditional');

  detail.hidden = false;
  collection.hidden = true;
  detail.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// SES DOSYALARI VE TRANSKRİPT
function stopAudio() {
  player.pause();
  player.removeAttribute('src');
  player.load();
  playerWrap.hidden = true;
  audioStatus.textContent = '';
}

function playLayer(layer) {
  if (!currentArtwork) return;

  const file = `assets/audio/${currentArtwork.id}/${layer}.mp3`;

  player.pause();
  player.src = file;
  player.load();

  playerWrap.hidden = false;

  document.getElementById('nowPlaying').textContent =
    `NOW PLAYING · ${layerNames[layer].toUpperCase()}`;

  // JSON dosyasından ilgili katmanın yazılı metnini çek
  const customTranscript = currentArtwork.transcripts && currentArtwork.transcripts[layer];
  transcriptText.textContent = customTranscript
    ? customTranscript
    : 'Transcript text for this section has not been added yet.';

  audioStatus.textContent = 'Loading audio...';

  player.play().then(() => {
    audioStatus.textContent = 'Playing audio.';
  }).catch(() => {
    audioStatus.textContent =
      `Audio file not found (${file}). You can still read the transcript above.`;
  });
}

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

init();
