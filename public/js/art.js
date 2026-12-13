'use strict';

/**
 * CardArena art: every picture in the app, drawn as SVG for this product.
 *   - CardArt.card(card, big)   a full card face (pips, court figures, jokers); `big`
 *                               draws a larger corner index, for cards shown small
 *   - CardArt.back(name)        a card back, as a CSS url() for backgrounds
 *   - CardArt.avatar(id)        one of twelve illustrated characters
 *   - CardArt.icon(name)        UI icons (24px grid, stroked)
 *   - CardArt.gameMark(type)    the mark for each game
 *   - CardArt.reaction(id)      table reactions
 *   - CardArt.pip(suit)         an inline suit symbol
 * Everything is flat-coloured (no gradients or pattern ids), so the same SVG can be
 * repeated on a page any number of times.
 */
(function () {
  // ─── Suits ──────────────────────────────────────────────────────────────────
  // Drawn on a 100×100 box.
  const SUIT_SHAPES = {
    spades: '<path d="M50 6C60 26 94 42 94 66c0 15-11 25-25 25-8 0-14-4-17-9l6 17H42l6-17c-3 5-9 9-17 9C17 91 6 81 6 66 6 42 40 26 50 6z"/>',
    hearts: '<path d="M50 94C40 80 6 60 6 32 6 17 17 7 30 7c9 0 16 5 20 13 4-8 11-13 20-13 13 0 24 10 24 25 0 28-34 48-44 62z"/>',
    diamonds: '<path d="M50 4C60 22 74 38 90 50 74 62 60 78 50 96 40 78 26 62 10 50 26 38 40 22 50 4z"/>',
    clubs: '<circle cx="50" cy="29" r="20"/><circle cx="27" cy="58" r="20"/><circle cx="73" cy="58" r="20"/><circle cx="50" cy="52" r="12"/><path d="M50 56l8 40H42z"/>',
  };
  const INK = '#1c1e26';
  const RED = '#c2303a';
  const FOUR = { spades: INK, hearts: RED, diamonds: '#1f63c6', clubs: '#1e8a4e' };
  let fourColour = false;
  const suitColour = (suit) => (fourColour ? FOUR[suit] : (suit === 'hearts' || suit === 'diamonds' ? RED : INK));

  function suitAt(suit, cx, cy, size, flip = false, colour = suitColour(suit)) {
    const s = size / 100;
    return `<g fill="${colour}" transform="translate(${cx} ${cy})${flip ? ' rotate(180)' : ''} translate(${-size / 2} ${-size / 2}) scale(${s})">${SUIT_SHAPES[suit]}</g>`;
  }

  /** An inline suit symbol for text. */
  function pip(suit, size = '1em') {
    if (!SUIT_SHAPES[suit]) return '';
    return `<svg class="pip pip-${suit}" viewBox="0 0 100 100" width="${size}" height="${size}" aria-hidden="true" focusable="false"><g fill="currentColor">${SUIT_SHAPES[suit]}</g></svg>`;
  }

  // ─── Card faces (200 × 280) ─────────────────────────────────────────────────
  const W = 200;
  const H = 280;
  const FACE = '#fbf8f1';
  const EDGE = '#d9d2c3';
  const GOLD = '#d9a93f';
  // Pip positions for 2–10 (x, y); those below the middle are drawn upside down.
  const L = 66; const C = 100; const R = 134;
  const PIPS = {
    2: [[C, 66], [C, 214]],
    3: [[C, 66], [C, 140], [C, 214]],
    4: [[L, 66], [R, 66], [L, 214], [R, 214]],
    5: [[L, 66], [R, 66], [C, 140], [L, 214], [R, 214]],
    6: [[L, 66], [R, 66], [L, 140], [R, 140], [L, 214], [R, 214]],
    7: [[L, 66], [R, 66], [C, 103], [L, 140], [R, 140], [L, 214], [R, 214]],
    8: [[L, 66], [R, 66], [C, 103], [L, 140], [R, 140], [C, 177], [L, 214], [R, 214]],
    9: [[L, 66], [R, 66], [L, 115], [R, 115], [C, 140], [L, 165], [R, 165], [L, 214], [R, 214]],
    10: [[L, 66], [R, 66], [C, 91], [L, 115], [R, 115], [L, 165], [R, 165], [C, 189], [L, 214], [R, 214]],
  };
  const FONT = "Inter, 'Segoe UI', system-ui, -apple-system, sans-serif";

  function corner(rank, suit, colour, big = false) {
    const narrow = rank === '10';
    const size = big ? (narrow ? 54 : 64) : (narrow ? 36 : 42);
    const label = `<text x="0" y="0" text-anchor="middle" font-family="${FONT}" font-weight="800" font-size="${size}" letter-spacing="${narrow ? -4 : 0}" fill="${colour}">${rank}</text>`;
    const one = big
      ? `<g transform="translate(33 62)">${label}</g>${suitAt(suit, 33, 92, 34, false, colour)}`
      : `<g transform="translate(24 46)">${label}</g>${suitAt(suit, 24, 66, 24, false, colour)}`;
    return `${one}<g transform="rotate(180 100 140)">${one}</g>`;
  }

  const ROBE = { spades: '#2d4a8a', hearts: '#b8323c', diamonds: '#d98b2b', clubs: '#2e7d4f' };
  const TINT = { spades: '#e9edf7', hearts: '#f7e7e6', diamonds: '#f8efe0', clubs: '#e6f1ea' };
  const SKIN = '#f1d1b0';
  const HAIR = { K: '#5b3b25', Q: '#7a4a24', J: '#3b2a20' };

  /** Half of a court figure (the top half; the card mirrors it). */
  function courtHalf(rank, suit) {
    const robe = ROBE[suit];
    const hair = HAIR[rank];
    let head = '';
    if (rank === 'K') {
      head = `
        <path d="M84 84c0 14 7 24 16 24s16-10 16-24z" fill="${hair}"/>
        <circle cx="100" cy="80" r="16" fill="${SKIN}"/>
        <path d="M90 92c4 6 16 6 20 0-3 10-17 10-20 0z" fill="${hair}"/>
        <path d="M82 66l3-20 8 10 7-15 7 15 8-10 3 20z" fill="${GOLD}"/>
        <circle cx="100" cy="58" r="2.6" fill="${robe}"/>`;
    } else if (rank === 'Q') {
      head = `
        <path d="M80 80c0-14 9-24 20-24s20 10 20 24v24H80z" fill="${hair}"/>
        <circle cx="100" cy="81" r="15" fill="${SKIN}"/>
        <path d="M86 73c4-8 24-8 28 0-6-4-22-4-28 0z" fill="${hair}"/>
        <path d="M86 62l6-9 8 6 8-6 6 9c-9-4-19-4-28 0z" fill="${GOLD}"/>
        <circle cx="100" cy="56" r="2.4" fill="${robe}"/>`;
    } else {
      head = `
        <circle cx="100" cy="82" r="15" fill="${SKIN}"/>
        <path d="M85 78c0-10 7-16 15-16s15 6 15 16c-4-5-10-7-15-7s-11 2-15 7z" fill="${hair}"/>
        <path d="M80 68c6-14 34-14 40 0-12-5-28-5-40 0z" fill="${robe}"/>
        <path d="M114 62c8-12 18-14 22-12-6 2-12 8-16 14z" fill="${GOLD}"/>`;
    }
    const eyes = '<circle cx="94" cy="81" r="1.6" fill="#2a1e1a"/><circle cx="106" cy="81" r="1.6" fill="#2a1e1a"/>';
    return `
      <path d="M54 140c2-20 20-32 46-32s44 12 46 32z" fill="${robe}"/>
      <path d="M86 110l14 18 14-18" fill="none" stroke="${GOLD}" stroke-width="4" stroke-linejoin="round"/>
      <path d="M62 140c3-10 9-17 18-21M138 140c-3-10-9-17-18-21" fill="none" stroke="${GOLD}" stroke-width="3"/>
      ${head}${eyes}
      ${suitAt(suit, 100, 126, 14, false, '#fff')}`;
  }

  function courtFace(rank, suit) {
    const ink = suitColour(suit);
    const half = courtHalf(rank, suit);
    return `
      <rect x="40" y="34" width="120" height="212" rx="8" fill="${TINT[suit]}" stroke="${ink}" stroke-opacity=".35" stroke-width="2"/>
      <svg x="40" y="34" width="120" height="212" viewBox="40 34 120 212"><g>${half}</g><g transform="rotate(180 100 140)">${half}</g></svg>
      <path d="M40 140h120" stroke="${ink}" stroke-opacity=".3" stroke-width="2"/>`;
  }

  function aceFace(suit) {
    const ink = suitColour(suit);
    const ring = suit === 'spades'
      ? `<circle cx="100" cy="140" r="64" fill="none" stroke="${ink}" stroke-opacity=".18" stroke-width="2"/><circle cx="100" cy="140" r="56" fill="none" stroke="${ink}" stroke-opacity=".12" stroke-width="8"/>`
      : `<circle cx="100" cy="140" r="60" fill="none" stroke="${ink}" stroke-opacity=".14" stroke-width="2"/>`;
    return `${ring}${suitAt(suit, 100, 140, suit === 'spades' ? 96 : 84)}`;
  }

  function jokerFace(colour) {
    const a = colour === 'red' ? RED : INK;
    const b = colour === 'red' ? GOLD : '#7a8699';
    const word = [...'JOKER'].map((ch, i) => `<text x="22" y="${40 + i * 26}" text-anchor="middle" font-family="${FONT}" font-weight="800" font-size="22" fill="${a}">${ch}</text>`).join('');
    return `
      ${word}<g transform="rotate(180 100 140)">${word}</g>
      <path d="M58 214c4-30 20-46 42-46s38 16 42 46z" fill="${a}"/>
      <path d="M60 172c8 8 16 10 20 4 6 8 14 8 20 0 6 8 14 8 20 0 4 6 12 4 20-4-6 14-18 20-40 20s-34-6-40-20z" fill="${b}"/>
      <circle cx="100" cy="132" r="26" fill="${SKIN}"/>
      <path d="M84 138c6 10 26 10 32 0" fill="none" stroke="#2a1e1a" stroke-width="3" stroke-linecap="round"/>
      <circle cx="91" cy="126" r="2.6" fill="#2a1e1a"/><circle cx="109" cy="126" r="2.6" fill="#2a1e1a"/>
      <path d="M74 118c2-20 14-34 26-34s24 14 26 34c-16-6-36-6-52 0z" fill="${b}"/>
      <path d="M74 118L52 80l30 18zM126 118l22-38-30 18zM100 84l-6-30 6 4 6-4z" fill="${a}"/>
      <circle cx="52" cy="80" r="6" fill="${GOLD}"/><circle cx="148" cy="80" r="6" fill="${GOLD}"/><circle cx="100" cy="52" r="6" fill="${GOLD}"/>`;
  }

  const cardCache = new Map();
  /** The face of `card` as an SVG string. `big`: a larger corner index (and the middle
   * drawn smaller to make room), so a card stays readable when shown small. */
  function card(c, big = false) {
    const key = `${c.rank}_${c.suit}|${fourColour}|${big}`;
    if (cardCache.has(key)) return cardCache.get(key);
    let inner;
    if (c.rank === 'JK') {
      inner = jokerFace(c.suit);
    } else {
      const colour = suitColour(c.suit);
      let middle;
      if (c.rank === 'A') middle = aceFace(c.suit);
      else if (c.rank === 'K' || c.rank === 'Q' || c.rank === 'J') middle = courtFace(c.rank, c.suit);
      else middle = (PIPS[c.rank] || []).map(([x, y]) => suitAt(c.suit, x, y, 40, y > 140)).join('');
      if (big) middle = `<g transform="translate(100 140) scale(0.74) translate(-100 -140)">${middle}</g>`;
      inner = `${corner(c.rank, c.suit, colour, big)}${middle}`;
    }
    const svg = `<svg class="face" viewBox="0 0 ${W} ${H}" aria-hidden="true" focusable="false"><rect x="1.5" y="1.5" width="${W - 3}" height="${H - 3}" rx="14" fill="${FACE}" stroke="${EDGE}" stroke-width="3"/>${inner}</svg>`;
    cardCache.set(key, svg);
    return svg;
  }

  // ─── Card backs (data URIs for CSS) ─────────────────────────────────────────
  function backSVG(name) {
    const themes = {
      lattice: { base: '#173b2d', line: '#e8c26a', ink: '#0f2a20' },
      crimson: { base: '#7a1f2b', line: '#f0c9a8', ink: '#5a1520' },
      midnight: { base: '#1b2a4a', line: '#9fb8e8', ink: '#132038' },
      ochre: { base: '#a8722b', line: '#fbe7c2', ink: '#7e541c' },
    };
    const t = themes[name] || themes.lattice;
    let pattern = '';
    if (name === 'crimson') {
      for (let r = 18; r < 170; r += 14) pattern += `<path d="M100 ${140 - r}L${100 + r * 0.72} 140 100 ${140 + r} ${100 - r * 0.72} 140z" fill="none" stroke="${t.line}" stroke-opacity=".35" stroke-width="2"/>`;
    } else if (name === 'midnight') {
      for (let y = 24; y < 270; y += 16) for (let x = 24 + ((y / 16) % 2) * 8; x < 186; x += 16) pattern += `<circle cx="${x}" cy="${y}" r="2.2" fill="${t.line}" fill-opacity=".45"/>`;
    } else if (name === 'ochre') {
      for (let y = 30; y < 260; y += 18) pattern += `<path d="M18 ${y}l20 9 20-9 20 9 20-9 20 9 20-9 20 9 20-9 20 9" fill="none" stroke="${t.line}" stroke-opacity=".45" stroke-width="2.5"/>`;
    } else {
      for (let i = -280; i < 280; i += 18) {
        pattern += `<path d="M${i} 0l280 280M${i + 280} 0L${i} 280" stroke="${t.line}" stroke-opacity=".28" stroke-width="1.6"/>`;
      }
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 280"><rect width="200" height="280" rx="14" fill="${t.base}"/><svg x="12" y="12" width="176" height="256" viewBox="12 12 176 256"><rect x="12" y="12" width="176" height="256" fill="${t.ink}"/>${pattern}</svg><rect x="12" y="12" width="176" height="256" rx="9" fill="none" stroke="${t.line}" stroke-width="3"/><rect x="20" y="20" width="160" height="240" rx="6" fill="none" stroke="${t.line}" stroke-opacity=".5" stroke-width="1.5"/><circle cx="100" cy="140" r="30" fill="${t.base}" stroke="${t.line}" stroke-width="3"/><g fill="${t.line}" transform="translate(84 124) scale(.32)">${SUIT_SHAPES.spades}</g></svg>`;
  }
  const backs = {};
  function back(name) {
    // Single quotes, so the value is safe inside a double-quoted style attribute.
    if (!backs[name]) backs[name] = `url('data:image/svg+xml,${encodeURIComponent(backSVG(name))}')`;
    return backs[name];
  }

  // ─── Characters (120 × 120) ─────────────────────────────────────────────────
  const SKINS = {
    1: ['#f6d7bc', '#e6bc9b'], 2: ['#ebbf96', '#d6a079'], 3: ['#cf9567', '#b67b4f'],
    4: ['#a86c43', '#8d5733'], 5: ['#7c4b2c', '#643a20'],
  };
  const CHARACTERS = {
    strategist: { label: 'The Strategist', bg: '#c75b72', skin: 2, hair: 'bun', hairC: '#2b1d17', shirt: '#2f3b5c', extra: ['glasses'] },
    bluffer: { label: 'The Bluffer', bg: '#2f8a7a', skin: 3, hair: 'short', hairC: '#2a1c14', shirt: '#e3a33b', extra: ['beard'] },
    shark: { label: 'The Shark', bg: '#6c5bb8', skin: 4, hair: 'curly', hairC: '#1f1410', shirt: '#e9e3d6', extra: ['earrings'] },
    veteran: { label: 'The Veteran', bg: '#5b6778', skin: 1, hair: 'receding', hairC: '#e8e4dc', shirt: '#8a3b3b', extra: ['glasses', 'mustache'] },
    rookie: { label: 'The Rookie', bg: '#2f86a6', skin: 1, hair: 'ponytail', hairC: '#d9a45a', shirt: '#f0c94a', extra: [] },
    joker: { label: 'The Joker', bg: '#c9932f', skin: 5, hair: 'beanie', hairC: '#24476b', shirt: '#1f2a44', extra: [] },
    captain: { label: 'The Captain', bg: '#d0703a', skin: 3, hair: 'turban', hairC: '#f2efe8', shirt: '#2e5d4a', extra: ['beard'] },
    calculator: { label: 'The Calculator', bg: '#3f8f5a', skin: 2, hair: 'hijab', hairC: '#6a4c93', shirt: '#6a4c93', extra: [] },
    closer: { label: 'The Closer', bg: '#9a6a3a', skin: 4, hair: 'bald', hairC: '#1a120d', shirt: '#26324a', extra: ['fullbeard'] },
    wildcard: { label: 'The Wildcard', bg: '#b23a4e', skin: 1, hair: 'wavy', hairC: '#b5482a', shirt: '#1f6e64', extra: ['freckles'] },
    lucky: { label: 'The Lucky One', bg: '#3b6fc4', skin: 3, hair: 'afro', hairC: '#1d1410', shirt: '#f08a5d', extra: [] },
    dealer: { label: 'The Dealer', bg: '#5e6b62', skin: 2, hair: 'sidepart', hairC: '#3a2a1e', shirt: '#2b2b2f', extra: ['vest', 'mustache'] },
  };

  function hairBack(style, c) {
    switch (style) {
      case 'bun': return `<circle cx="60" cy="24" r="11" fill="${c}"/>`;
      case 'curly': return [[38, 46], [82, 46], [36, 64], [84, 64], [44, 30], [76, 30], [60, 24], [40, 80], [80, 80]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="13" fill="${c}"/>`).join('');
      case 'ponytail': return `<path d="M76 40c16 4 22 22 16 40-4-12-10-18-18-22z" fill="${c}"/>`;
      case 'hijab': return `<path d="M30 60c0-24 13-40 30-40s30 16 30 40v30c-8 8-18 12-30 12s-22-4-30-12z" fill="${c}"/>`;
      case 'wavy': return `<path d="M34 54c0-20 11-32 26-32s26 12 26 32c0 16 6 26 4 40-8-6-12-14-14-22H48c-2 8-6 16-14 22-2-14 0-24 0-40z" fill="${c}"/>`;
      case 'afro': return `<circle cx="60" cy="46" r="32" fill="${c}"/>`;
      default: return '';
    }
  }

  function hairFront(style, c) {
    switch (style) {
      case 'bun': return `<path d="M38 52c0-16 10-26 22-26s22 10 22 26c-6-8-14-12-22-12s-16 4-22 12z" fill="${c}"/>`;
      case 'short': return `<path d="M38 52c-1-16 9-26 22-26 14 0 23 10 22 26-4-7-10-10-17-10-6 0-12-4-12-4s-9 6-15 14z" fill="${c}"/>`;
      case 'curly': return `<path d="M40 46c2-12 10-18 20-18s18 6 20 18c-6-4-12-6-20-4-8-2-14 0-20 4z" fill="${c}"/>`;
      case 'receding': return `<path d="M38 60c-2-10 0-18 6-22 2 6 2 12 0 22zM82 60c2-10 0-18-6-22-2 6-2 12 0 22z" fill="${c}"/>`;
      case 'ponytail': return `<path d="M38 52c0-16 10-26 22-26s22 10 22 26c-10-2-22-8-30-16-2 6-8 12-14 16z" fill="${c}"/>`;
      case 'beanie': return `<path d="M36 50c0-18 11-28 24-28s24 10 24 28z" fill="${c}"/><path d="M44 30v14M52 26v18M60 25v19M68 26v18M76 30v14" stroke="#000" stroke-opacity=".15" stroke-width="2"/><rect x="34" y="44" width="52" height="9" rx="4.5" fill="#e8643c"/>`;
      case 'turban': return `<path d="M36 50c0-18 11-30 24-30s24 12 24 30c-6-6-14-8-24-8s-18 2-24 8z" fill="${c}"/><path d="M40 40c8-8 26-12 40-2M42 48c10-8 28-10 38-2" fill="none" stroke="#d8d2c6" stroke-width="2.4"/>`;
      case 'hijab': return `<path d="M36 56c0-20 10-30 24-30s24 10 24 30c-4-10-12-16-24-16s-20 6-24 16z" fill="${c}"/><path d="M38 66c2 18 10 26 22 28 12-2 20-10 22-28 2 22-8 34-22 36-14-2-24-14-22-36z" fill="${c}"/>`;
      case 'wavy': return `<path d="M38 54c0-16 10-28 22-28s22 12 22 28c-8-10-18-14-30-12-6 2-10 6-14 12z" fill="${c}"/>`;
      case 'afro': return `<path d="M40 44c4-10 12-14 20-14s16 4 20 14c-6-4-14-6-20-6s-14 2-20 6z" fill="${c}"/>`;
      case 'sidepart': return `<path d="M38 52c-1-15 9-26 22-26 13 0 23 10 22 24-10-2-20-6-26-12-4 6-10 10-18 14z" fill="${c}"/>`;
      default: return '';
    }
  }

  function extras(list, ch) {
    const [, shade] = SKINS[ch.skin];
    let out = '';
    for (const e of list) {
      if (e === 'glasses') out += '<g fill="none" stroke="#1d1d22" stroke-width="2.2"><circle cx="51" cy="57" r="6"/><circle cx="69" cy="57" r="6"/><path d="M57 57h6"/></g>';
      if (e === 'beard') out += `<path d="M42 64c2 16 10 24 18 24s16-8 18-24c-4 8-10 10-18 10s-14-2-18-10z" fill="${ch.hairC === '#f2efe8' ? '#2a1c14' : ch.hairC}"/>`;
      if (e === 'fullbeard') out += `<path d="M40 58c0 22 9 32 20 32s20-10 20-32c-4 10-11 14-20 14s-16-4-20-14z" fill="${ch.hairC}"/>`;
      if (e === 'mustache') out += `<path d="M52 68c4-3 12-3 16 0-4 2-12 2-16 0z" fill="${ch.hairC === '#e8e4dc' ? '#cfc8bb' : ch.hairC}"/>`;
      if (e === 'earrings') out += '<circle cx="39" cy="66" r="2.6" fill="#e8c26a"/><circle cx="81" cy="66" r="2.6" fill="#e8c26a"/>';
      if (e === 'freckles') out += `<g fill="${shade}"><circle cx="48" cy="64" r="1"/><circle cx="52" cy="66" r="1"/><circle cx="68" cy="66" r="1"/><circle cx="72" cy="64" r="1"/></g>`;
      if (e === 'vest') out += '<path d="M44 120l8-26 8 12 8-12 8 26z" fill="#e9e3d6"/><path d="M58 104h4v16h-4z" fill="#b23a4e"/>';
    }
    return out;
  }

  const avatarCache = new Map();
  /** A character portrait. `id` is a key of CardArt.CHARACTERS. */
  function avatar(id) {
    if (avatarCache.has(id)) return avatarCache.get(id);
    const ch = CHARACTERS[id] || CHARACTERS.strategist;
    const [skin, shade] = SKINS[ch.skin];
    const covered = ch.hair === 'hijab';
    const svg = `<svg class="avatar-art" viewBox="0 0 120 120" aria-hidden="true" focusable="false">
      <circle cx="60" cy="60" r="60" fill="${ch.bg}"/>
      <path d="M60 4a56 56 0 0 1 0 112" fill="#000" fill-opacity=".06"/>
      ${hairBack(ch.hair, ch.hairC)}
      <path d="M16 120c2-22 20-34 44-34s42 12 44 34z" fill="${ch.shirt}"/>
      <rect x="52" y="74" width="16" height="16" rx="6" fill="${shade}"/>
      ${covered ? '' : `<circle cx="38.5" cy="59" r="5" fill="${skin}"/><circle cx="81.5" cy="59" r="5" fill="${skin}"/>`}
      <ellipse cx="60" cy="57" rx="21" ry="24" fill="${skin}"/>
      <path d="M68 34c10 6 14 18 12 30-2 10-8 16-16 18 8-8 10-30 4-48z" fill="${shade}" fill-opacity=".45"/>
      <path d="M48 50c2-2 6-2 8 0M64 50c2-2 6-2 8 0" fill="none" stroke="#3a2a22" stroke-width="2" stroke-linecap="round"/>
      <ellipse cx="52" cy="57" rx="2.3" ry="2.9" fill="#2a1e1a"/><ellipse cx="68" cy="57" rx="2.3" ry="2.9" fill="#2a1e1a"/>
      <path d="M60 60c-1 4-2 6 1 7" fill="none" stroke="${shade}" stroke-width="2" stroke-linecap="round"/>
      <path d="M53 71c4 4 10 4 14 0" fill="none" stroke="#7a3b32" stroke-width="2.4" stroke-linecap="round"/>
      <circle cx="47" cy="66" r="3.4" fill="#e66b6b" fill-opacity=".18"/><circle cx="73" cy="66" r="3.4" fill="#e66b6b" fill-opacity=".18"/>
      ${hairFront(ch.hair, ch.hairC)}
      ${extras(ch.extra, ch)}
    </svg>`;
    avatarCache.set(id, svg);
    return svg;
  }

  // ─── UI icons (24 × 24, stroked) ────────────────────────────────────────────
  const ICONS = {
    menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
    close: '<path d="M6 6l12 12M18 6L6 18"/>',
    back: '<path d="M15 5l-7 7 7 7"/>',
    next: '<path d="M9 5l7 7-7 7"/>',
    settings: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.6 9.2a2.5 2.5 0 1 1 3.4 2.4c-.7.3-1 .8-1 1.5v.6"/><path d="M12 17h.01"/>',
    chat: '<path d="M5 5h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-7l-4 3v-3H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z"/>',
    leave: '<path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4"/><path d="M10 16l-4-4 4-4M6 12h10"/>',
    users: '<circle cx="9" cy="8" r="3.2"/><path d="M3 19c.6-3.4 3-5.4 6-5.4s5.4 2 6 5.4"/><circle cx="17" cy="9" r="2.6"/><path d="M16 13.8c2.6 0 4.4 1.8 5 4.6"/>',
    bot: '<rect x="5" y="8" width="14" height="11" rx="3"/><path d="M12 4v4M9.5 13h.01M14.5 13h.01M9.5 16h5"/>',
    trophy: '<path d="M8 4h8v5a4 4 0 0 1-8 0zM8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M8.5 20h7M10 17h4"/>',
    log: '<path d="M9 7h11M9 12h11M9 17h11"/><path d="M4.5 7h.01M4.5 12h.01M4.5 17h.01"/>',
    copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
    link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
    share: '<path d="M12 4v11M8 8l4-4 4 4"/><path d="M6 12v6a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2v-6"/>',
    qr: '<rect x="4" y="4" width="6" height="6" rx="1"/><rect x="14" y="4" width="6" height="6" rx="1"/><rect x="4" y="14" width="6" height="6" rx="1"/><path d="M14 14h2v2h-2zM18 18h2v2h-2zM18 14h2M14 18h2v2"/>',
    play: '<path d="M8 5l11 7-11 7z"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>',
    refresh: '<path d="M20 11a8 8 0 0 0-14.6-4.5L4 8M4 4v4h4M4 13a8 8 0 0 0 14.6 4.5L20 16M20 20v-4h-4"/>',
    swap: '<path d="M7 7h12l-3-3M17 17H5l3 3"/>',
    clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
    sparkle: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM18.5 15.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z"/>',
    crown: '<path d="M4 17l-1-9 5 4 4-6 4 6 5-4-1 9zM5 20h14"/>',
    cards: '<rect x="3.5" y="6" width="10" height="14" rx="2"/><path d="M10 4.5l7.6 2a2 2 0 0 1 1.4 2.4l-2.8 10.6"/>',
    user: '<circle cx="12" cy="8.5" r="3.8"/><path d="M4.5 20c.8-4 3.7-6.5 7.5-6.5s6.7 2.5 7.5 6.5"/>',
    signin: '<path d="M10 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4"/><path d="M14 16l4-4-4-4M18 12H8"/>',
    pause: '<path d="M8 5v14M16 5v14"/>',
    volume: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M16 9a4 4 0 0 1 0 6M18.5 6.5a7.5 7.5 0 0 1 0 11"/>',
    deck: '<rect x="6" y="3.5" width="12" height="17" rx="2"/><path d="M9 7.5h6M9 16.5h6"/>',
    whatsapp: '<path d="M4 20l1.2-4A8 8 0 1 1 8 18.8z"/><path d="M9 9.5c.3 2.6 2.4 4.7 5 5l1.2-1.2-1.8-1-1 .8c-1-.4-1.8-1.2-2.2-2.2l.8-1-1-1.8z"/>',
  };
  function icon(name, cls = '') {
    return `<svg class="icon ${cls}" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${ICONS[name] || ''}</svg>`;
  }

  // ─── Game marks (64 × 64) ───────────────────────────────────────────────────
  const miniCard = (x, y, r, label, suit, fill = '#fbf8f1') =>
    `<g transform="translate(${x} ${y}) rotate(${r})"><rect x="-11" y="-15" width="22" height="30" rx="3.5" fill="${fill}" stroke="#d9d2c3" stroke-width="1"/>${label ? `<text x="0" y="-3" text-anchor="middle" font-family="${FONT}" font-weight="800" font-size="10" fill="${suit === 'hearts' || suit === 'diamonds' ? RED : INK}">${label}</text>` : ''}${suit ? suitAt(suit, 0, 7, 10) : ''}</g>`;
  const MARKS = {
    judgement: `${miniCard(24, 38, -10, 'K', 'spades')}${miniCard(40, 38, 10, '9', 'hearts')}<path d="M32 10v14M20 16h24" stroke="#e8c26a" stroke-width="3" stroke-linecap="round"/><path d="M20 16l-5 9h10zM44 16l-5 9h10z" fill="#e8c26a"/>`,
    dehla: `${miniCard(22, 34, -14, '10', 'spades')}${miniCard(32, 32, 0, '10', 'hearts')}${miniCard(42, 34, 14, '10', 'diamonds')}`,
    spades: `${suitAt('spades', 32, 36, 34, false, '#fbf8f1')}<path d="M22 16l3-8 4 5 3-7 3 7 4-5 3 8z" fill="#e8c26a"/>`,
    hearts: `${suitAt('hearts', 30, 34, 34, false, '#ff7a85')}${miniCard(44, 42, 12, 'Q', 'spades')}`,
    bridge: [0, 1, 2, 3, 4].map((i) => miniCard(32 + (i - 2) * 7, 42 - (2 - Math.abs(i - 2)) * 4, (i - 2) * 16, '', ['clubs', 'diamonds', 'hearts', 'spades', 'clubs'][i])).join('') + `<text x="32" y="16" text-anchor="middle" font-family="${FONT}" font-weight="800" font-size="11" fill="#e8c26a">NT</text>`,
    badam: `<g opacity=".9">${[14, 23, 32, 41, 50].map((x, i) => `<rect x="${x - 3.5}" y="46" width="7" height="9" rx="1.5" fill="${i === 2 ? '#e8c26a' : '#fbf8f1'}" fill-opacity="${i === 2 ? 1 : 0.55}"/>`).join('')}</g>${miniCard(32, 26, 0, '7', 'hearts')}`,
    cabo: `${miniCard(24, 38, -14, 'A', 'clubs')}${miniCard(34, 36, 0, '2', 'hearts')}<g transform="translate(46 36) rotate(14)"><rect x="-11" y="-15" width="22" height="30" rx="3.5" fill="#fbf8f1" stroke="#d9d2c3"/><path d="M-6 0l-3-7 5 3 4-6 4 6 5-3-3 7z" fill="${RED}"/><circle cx="0" cy="5" r="3" fill="${GOLD}"/></g><path d="M38 6h18a4 4 0 0 1 4 4v6a4 4 0 0 1-4 4h-9l-5 4v-4h-4a4 4 0 0 1-4-4v-6a4 4 0 0 1 4-4z" fill="#e8643c"/><text x="47" y="16.5" text-anchor="middle" font-family="${FONT}" font-weight="800" font-size="8" fill="#fff">≤9</text>`,
    teendopaanch: [['5', 14, '#e8643c'], ['3', 32, '#e8c26a'], ['2', 50, '#6fd3a8']].map(([n, x, c]) => `<circle cx="${x}" cy="32" r="8.5" fill="none" stroke="${c}" stroke-width="3.5"/><text x="${x}" y="36.5" text-anchor="middle" font-family="${FONT}" font-weight="800" font-size="12" fill="#fbf8f1">${n}</text>`).join(''),
  };
  const MARK_BG = {
    judgement: '#2b4a7a', dehla: '#7a3046', spades: '#22303f', hearts: '#8a2d3b',
    bridge: '#2e5d4a', badam: '#8a5a2b', cabo: '#4b3f7a', teendopaanch: '#2f6470',
  };
  function gameMark(type) {
    return `<svg class="game-mark" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><rect width="64" height="64" rx="16" fill="${MARK_BG[type] || '#2e5d4a'}"/>${MARKS[type] || ''}</svg>`;
  }

  // ─── Reactions (48 × 48) ────────────────────────────────────────────────────
  const face = (inner, fill = '#f2c14e') => `<circle cx="24" cy="24" r="20" fill="${fill}"/>${inner}`;
  const REACTIONS = {
    laugh: face('<path d="M14 20l4-3 4 3M26 20l4-3 4 3" fill="none" stroke="#3a2a10" stroke-width="2.4" stroke-linecap="round"/><path d="M14 27c2 8 18 8 20 0z" fill="#7a2f1f"/><path d="M9 22c-2 3-2 6 1 7M39 22c2 3 2 6-1 7" fill="none" stroke="#5ab3e6" stroke-width="2.4" stroke-linecap="round"/>'),
    cry: face('<circle cx="18" cy="21" r="2.2" fill="#3a2a10"/><circle cx="30" cy="21" r="2.2" fill="#3a2a10"/><path d="M17 33c3-4 11-4 14 0" fill="none" stroke="#3a2a10" stroke-width="2.4" stroke-linecap="round"/><path d="M16 25c-2 4-2 8 0 9 2-1 2-5 0-9z" fill="#5ab3e6"/>'),
    well_played: '<path d="M24 4l5.9 12 13.1 1.9-9.5 9.2 2.2 13.1L24 34l-11.7 6.2 2.2-13.1L5 17.9 18.1 16z" fill="#f2c14e" stroke="#c9932f" stroke-width="2" stroke-linejoin="round"/><path d="M18.5 23.5l4 4 7-8" fill="none" stroke="#7a4b10" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>',
    angry: face('<path d="M14 18l7 3M34 18l-7 3" stroke="#3a1010" stroke-width="2.6" stroke-linecap="round"/><circle cx="18" cy="23" r="2.2" fill="#3a1010"/><circle cx="30" cy="23" r="2.2" fill="#3a1010"/><path d="M17 33c3-3 11-3 14 0" fill="none" stroke="#3a1010" stroke-width="2.4" stroke-linecap="round"/>', '#e8643c'),
    fire: '<path d="M24 4c3 8 12 12 12 24a12 12 0 0 1-24 0c0-6 3-9 6-12 0 4 2 6 4 6-2-8 0-13 2-18z" fill="#e8643c"/><path d="M24 22c2 4 6 6 6 12a6 6 0 0 1-12 0c0-3 2-5 3-6 0 2 1 3 2 3-1-4 0-6 1-9z" fill="#f2c14e"/>',
    waiting: '<path d="M14 6h20M14 42h20M16 6c0 10 8 12 8 18s-8 8-8 18M32 6c0 10-8 12-8 18s8 8 8 18" fill="none" stroke="#e9e3d6" stroke-width="2.6" stroke-linecap="round"/><path d="M19 38c1-4 4-6 5-8 1 2 4 4 5 8z" fill="#f2c14e"/>',
  };
  function reaction(id) {
    return `<svg class="reaction-art" viewBox="0 0 48 48" aria-hidden="true" focusable="false">${REACTIONS[id] || ''}</svg>`;
  }

  // ─── Trophy (results) ───────────────────────────────────────────────────────
  const trophy = `<svg class="trophy-art" viewBox="0 0 120 120" aria-hidden="true"><path d="M38 18h44v30a22 22 0 0 1-44 0z" fill="${GOLD}"/><path d="M38 26H24a14 14 0 0 0 16 20M82 26h14a14 14 0 0 1-16 20" fill="none" stroke="${GOLD}" stroke-width="6"/><path d="M54 70h12v16H54z" fill="#b8892f"/><rect x="40" y="86" width="40" height="12" rx="3" fill="#8a6a2a"/><path d="M50 30l4 8 9 1-6 6 1.5 9L50 50l-8.5 4L43 45l-6-6 9-1z" fill="#fbe7c2" transform="translate(10 -2)"/></svg>`;

  window.CardArt = {
    CHARACTERS,
    card,
    back,
    avatar,
    icon,
    gameMark,
    reaction,
    pip,
    trophy,
    suitColour: (s) => suitColour(s),
    setFourColour(on) {
      fourColour = Boolean(on);
      cardCache.clear();
    },
  };
}());
