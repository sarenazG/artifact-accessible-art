
(function () {
  function normalize(str) {
    return String(str || '')
      .toLowerCase()
      .replace(/ı/g, 'i')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9ğüşıöç\s]/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function getSuggestedQuestions(art, lang) {
    if (lang === 'tr') {
      return [
        'Bu eser ne kadar büyük ve hangi malzemeyle yapıldı?',
        'Şu an hangi müzede sergileniyor?',
        'Renk paleti nasıl bir atmosfer yaratıyor?',
        'Sanatçı bu eseri yaparken neler yaşıyordu?',
        'Tablodaki en önemli semboller neler?'
      ];
    }
    return [
      'How large is it and what materials were used?',
      'Which museum is it in today?',
      'How do the colors shape the mood?',
      'What was happening in the artist’s life?',
      'What are the key symbols or meanings?'
    ];
  }

  function answerOffline(rawArt, question, lang) {
    const art = window.ArtifactI18n.getArt(rawArt);
    const q = normalize(question);
    const isTr = lang === 'tr';

    if (/\b(size|big|large|small|dimension|cm|meter|boyut|buyuk|kucuk|olcu|santim)/.test(q)) {
      const dim = art.dimensions || (isTr ? 'kayıtlı değil' : 'not listed');
      const med = art.medium || '';
      return {
        confident: true,
        answer: isTr
          ? `${art.title} yaklaşık ${dim} boyutlarındadır ve ${med} tekniğiyle üretilmiştir. ${art.transcripts.technique.split('.')[0]}.`
          : `${art.title} measures ${dim} and was created with ${med}. ${art.transcripts.technique.split('.')[0]}.`
      };
    }

    if (/\b(where|museum|location|city|see it|nerede|muze|sehir|sergilen|hangi muze)/.test(q)) {
      return {
        confident: true,
        answer: isTr
          ? `${art.title} günümüzde ${art.location} koleksiyonunda sergilenmektedir.`
          : `${art.title} is currently held at ${art.location}.`
      };
    }

    if (/\b(when|year|date|century|old|ne zaman|yil|tarih|yuzyil|kac yilinda)/.test(q)) {
      return {
        confident: true,
        answer: isTr
          ? `${art.artist}, ${art.title} eserini ${art.year} döneminde (${art.movement}) yarattı. ${art.transcripts.context.split('.')[0]}.`
          : `${art.artist} created ${art.title} in ${art.year}, associated with ${art.movement}. ${art.transcripts.context.split('.')[0]}.`
      };
    }

    if (/\b(color|colour|palette|blue|yellow|gold|red|black|renk|palet|mavi|sari|altin|kirmizi|siyah)/.test(q)) {
      const cols = (art.colors || [])
        .map(c => isTr ? `${c.nameTr} (${c.senseTr.toLowerCase()})` : `${c.name} (${c.sense.toLowerCase()})`)
        .join('; ');
      return {
        confident: true,
        answer: isTr
          ? `${art.title} şu baskın duyusal renklere dayanır: ${cols}.`
          : `${art.title} centers on these sensory colors: ${cols}.`
      };
    }

    if (/\b(how|paint|brush|material|technique|made|medium|nasil|boya|firca|malzeme|teknik|yapild)/.test(q)) {
      return { confident: true, answer: art.transcripts.technique };
    }

    if (/\b(why|story|history|life|context|who|artist|neden|hikaye|tarih|hayat|kim|baglam|yas)/.test(q)) {
      return { confident: true, answer: art.transcripts.context };
    }

    if (/\b(mean|symbol|feel|mood|interpret|message|anlam|sembol|his|yorum|mesaj|duygu)/.test(q)) {
      return { confident: true, answer: art.transcripts.interpretation };
    }

    const queryWords = q.split(' ').filter(w => w.length >= 3);
    const corpus = [];
    Object.values(art.transcripts || {}).forEach(txt => {
      (txt.match(/[^.!?]+[.!?]+/g) || [txt]).forEach(s => corpus.push(s.trim()));
    });
    (art.hotspots || []).forEach(h => {
      corpus.push(isTr ? `${h.labelTr}: ${h.textTr}` : `${h.label}: ${h.text}`);
    });

    let bestScore = 0;
    let bestSentences = [];
    corpus.forEach(sent => {
      const ns = normalize(sent);
      let score = 0;
      queryWords.forEach(w => {
        if (ns.includes(w)) score += w.length > 5 ? 3 : 2;
      });
      if (score > 0) bestSentences.push({ sent, score });
      if (score > bestScore) bestScore = score;
    });

    if (bestSentences.length > 0) {
      bestSentences.sort((a, b) => b.score - a.score);
      const unique = [];
      for (const item of bestSentences) {
        if (!unique.includes(item.sent)) unique.push(item.sent);
        if (unique.length === 2) break;
      }
      return { confident: bestScore >= 4, answer: unique.join(' ') };
    }

    return {
      confident: false,
      answer: isTr
        ? `Arşiv notlarında bu soruya doğrudan karşılık gelen ayrıntı sınırlı; ancak ${art.title} (${art.artist}, ${art.year}) hakkında şunu paylaşabilirim: ${art.transcripts.observation.split('.').slice(0, 2).join('.')}.`
        : `Our museum archive notes don't cover that exact detail directly, but here is key verified context for ${art.title} (${art.artist}, ${art.year}): ${art.transcripts.observation.split('.').slice(0, 2).join('.')}.`
    };
  }

  async function ask(rawArt, question, lang) {
    const localized = window.ArtifactI18n.getArt(rawArt);

    const offline = answerOffline(rawArt, question, lang);
    if (offline.confident) {
      return offline.answer;
    }

    if (window.ArtifactAI && typeof window.ArtifactAI.askLiveDocent === 'function') {
      const liveAns = await window.ArtifactAI.askLiveDocent(localized, question, lang);
      if (liveAns) return liveAns;
    }

    const cfg = window.ARTIFACT_CONFIG || {};
    if (cfg.aiDocentEndpoint) {
      try {
        const res = await fetch(cfg.aiDocentEndpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ artwork: localized, question, lang })
        });
        if (res.ok) {
          const data = await res.json();
          if (data && data.answer) return data.answer;
        }
      } catch (e) {
        console.warn('External AI docent fallback to offline engine:', e);
      }
    }

    return offline.answer;
  }

  window.ArtifactDocent = { ask, getSuggestedQuestions };
})();
