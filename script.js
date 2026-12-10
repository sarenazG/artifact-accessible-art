let artworks = [];
let currentArtwork = null;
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
  } catch (error) {
    grid.innerHTML = '<p>Artwork data could not be loaded. Open the project using VS Code Live Server rather than directly as a file.</p>';
  }
}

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
        <span class="card-number">${String(index + 1).padStart(2,'0')} / 15</span>
        <span class="card-symbol" aria-hidden="true">${art.title.split(' ').map(w=>w[0]).slice(0,2).join('')}</span>
      </div>
      <div class="card-meta"><strong>${art.title}</strong><span>${art.year}</span></div>
      <p class="card-artist">${art.artist} · ${art.movement}</p>`;
    button.addEventListener('click', () => openArtwork(art.id));
    grid.appendChild(button);
  });
}

function openArtwork(id) {
  currentArtwork = artworks.find(item => item.id === id);
  if (!currentArtwork) return;
  stopAudio();
  document.getElementById('artworkTitle').textContent = currentArtwork.title;
  document.getElementById('artworkArtist').textContent = `${currentArtwork.artist} · ${currentArtwork.year}`;
  document.getElementById('artworkMovement').textContent = currentArtwork.movement;
  document.getElementById('artworkDescription').textContent = currentArtwork.description;
  document.getElementById('detailNumber').textContent = `${String(artworks.indexOf(currentArtwork)+1).padStart(2,'0')} / 15`;
  document.getElementById('visualLabel').textContent = `${currentArtwork.title.toUpperCase()} — ${currentArtwork.artist.toUpperCase()}`;
  document.getElementById('artworkVisual').style.setProperty('--art-accent', currentArtwork.accent);
  const img = document.getElementById('artworkImage');
  const placeholder = document.getElementById('imagePlaceholder');
  img.src = currentArtwork.image;
  img.alt = `${currentArtwork.title} by ${currentArtwork.artist}`;
  img.onload = () => { img.hidden = false; placeholder.hidden = true; };
  img.onerror = () => { img.hidden = true; placeholder.hidden = false; };
  document.getElementById('traditionalMode').click();
  detail.hidden = false;
  collection.hidden = true;
  detail.scrollIntoView({behavior:'smooth', block:'start'});
}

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
  document.getElementById('nowPlaying').textContent = `NOW PLAYING · ${layerNames[layer].toUpperCase()}`;
  transcriptText.textContent = 'Add the matching written narration in script.js or in a future transcript data file. The transcript should contain the full spoken content.';
  audioStatus.textContent = 'Audio is ready. Press Play to listen.';
  player.play().then(() => {
    audioStatus.textContent = 'Audio is playing.';
  }).catch(() => {
    audioStatus.textContent = 'The audio file is not added yet, or playback could not start. Add the MP3 file to the matching folder, then press Play.';
  });
}

document.querySelectorAll('[data-layer]').forEach(button => {
  button.addEventListener('click', () => playLayer(button.dataset.layer));
});

document.getElementById('traditionalMode').addEventListener('click', () => {
  document.getElementById('traditionalMode').classList.add('active');
  document.getElementById('traditionalMode').setAttribute('aria-pressed','true');
  document.getElementById('exploreMode').classList.remove('active');
  document.getElementById('exploreMode').setAttribute('aria-pressed','false');
  document.getElementById('traditionalPanel').hidden = false;
  document.getElementById('explorePanel').hidden = true;
  stopAudio();
});
document.getElementById('exploreMode').addEventListener('click', () => {
  document.getElementById('exploreMode').classList.add('active');
  document.getElementById('exploreMode').setAttribute('aria-pressed','true');
  document.getElementById('traditionalMode').classList.remove('active');
  document.getElementById('traditionalMode').setAttribute('aria-pressed','false');
  document.getElementById('traditionalPanel').hidden = true;
  document.getElementById('explorePanel').hidden = false;
  stopAudio();
});
document.getElementById('stopButton').addEventListener('click', stopAudio);
document.getElementById('backButton').addEventListener('click', () => {
  stopAudio();
  detail.hidden = true;
  collection.hidden = false;
  collection.scrollIntoView({behavior:'smooth', block:'start'});
});
init();
