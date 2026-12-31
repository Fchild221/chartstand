/* ChartStand: song charts, sets and transposing for iPad. All data stays on the device (IndexedDB). */
'use strict';

// Shown at the bottom of Settings, so you can see which version the iPad is running. Keep in step with VERSION in sw.js.
const APP_VERSION = 16;
const DEFAULT_TAGS = ['Solo', 'Duo', 'Trio', 'BSR Band', 'FC&MSB'];
const DEFAULT_SETTINGS = {
  theme: 'dark', fontSize: 22, columns: 'auto', showChords: true,
  pedalNext: ['ArrowRight', 'ArrowDown', 'PageDown', ' '],
  pedalPrev: ['ArrowLeft', 'ArrowUp', 'PageUp'],
  sort: 'title',
  // Chart formatting. Chord and label sizes are a share of the lyric size, so A−/A+ on a song scales them too.
  chordScale: 0.9, labelScale: 0.8, lineHeight: 1.25, sectionGap: 0.7, showLabels: true,
  labels: {},
};
// Section label groups, in the order they show in the formatting controls.
const LABEL_GROUPS = [['verse', 'Verse'], ['prechorus', 'Pre-chorus'], ['chorus', 'Chorus'], ['bridge', 'Bridge'], ['other', 'Other (intro, solo, outro…)']];
const LABEL_COLORS = [['', 'Default'], ['#e5604f', 'Red'], ['#f08c2e', 'Orange'], ['#e0b81f', 'Yellow'], ['#5cb85c', 'Green'],
  ['#3fb8af', 'Teal'], ['#4a90e2', 'Blue'], ['#9b6ce0', 'Purple'], ['#e05fa8', 'Pink'], ['#9a9a9a', 'Gray']];
const labelPref = g => ({ show: true, color: '', ...((S.settings.labels || {})[g] || {}) });
const S = { songs: [], sets: [], tags: [...DEFAULT_TAGS], settings: { ...DEFAULT_SETTINGS } };
const ui = { search: '', tagFilter: null, starFilter: '', colorFilter: null, showArchived: false, setSelect: null, setEdit: null };

/* ================= storage ================= */
const DB = {
  db: null,
  open() {
    return new Promise((res, rej) => {
      const r = indexedDB.open('chartstand', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('kv');
      r.onsuccess = () => { this.db = r.result; res(); };
      r.onerror = () => rej(r.error);
    });
  },
  get(k) {
    return new Promise((res, rej) => {
      const r = this.db.transaction('kv').objectStore('kv').get(k);
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    });
  },
  put(k, v) {
    return new Promise((res, rej) => {
      const tx = this.db.transaction('kv', 'readwrite');
      tx.objectStore('kv').put(v, k);
      tx.oncomplete = res; tx.onerror = () => rej(tx.error);
    });
  },
};
async function load() {
  await DB.open();
  S.songs = (await DB.get('songs')) || [];
  S.sets = (await DB.get('sets')) || [];
  S.tags = (await DB.get('tags')) || [...DEFAULT_TAGS];
  S.settings = { ...DEFAULT_SETTINGS, ...((await DB.get('settings')) || {}) };
  S.settings.labels = { ...(S.settings.labels || {}) };
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
}
let saveTimer;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    try {
      await DB.put('songs', S.songs); await DB.put('sets', S.sets);
      await DB.put('tags', S.tags); await DB.put('settings', S.settings);
    } catch (e) { toast('Could not save: ' + e.message); }
  }, 150);
}

/* ================= helpers ================= */
const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const songById = id => S.songs.find(s => s.id === id);
const setById = id => S.sets.find(s => s.id === id);
const byTitle = (a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base' });
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), 2200);
}
function download(name, text, type = 'text/plain') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}
const safeName = s => (s || 'song').replace(/[\\/:*?"<>|]+/g, '').trim() || 'song';
function newSong(fields = {}) {
  return { id: uid(), title: 'Untitled', artist: '', key: '', capo: 0, tempo: '', tags: [], body: '', notes: '',
    transpose: 0, fontSize: null, rating: 0, starColor: 'orange', created: Date.now(), updated: Date.now(), ...fields };
}

/* ================= star ratings ================= */
// The six colors OnSong offers for its song stars. Orange is OnSong's default.
const STAR_COLORS = [['orange', '#f5a623', 'Orange'], ['red', '#ef4444', 'Red'], ['yellow', '#f5d90a', 'Yellow'],
  ['green', '#22c55e', 'Green'], ['blue', '#3b82f6', 'Blue'], ['fuchsia', '#e040fb', 'Fuchsia']];
const starColorOf = s => (STAR_COLORS.some(c => c[0] === s.starColor) ? s.starColor : 'orange');
const starHex = c => (STAR_COLORS.find(x => x[0] === c) || STAR_COLORS[0])[1];
const starsHtml = s => s.rating ? `<span class="stars" style="color:${starHex(starColorOf(s))}" title="${s.rating} star${s.rating === 1 ? '' : 's'}">${'★'.repeat(s.rating)}</span>` : '';
// Five stars and the color swatches. Tapping the current star count again clears it.
function starPicker(rating, color) {
  return `<div class="starpick" style="color:${starHex(color)}">${[1, 2, 3, 4, 5].map(n =>
      `<button type="button" class="star ${n <= rating ? 'on' : ''}" data-r="${n}" title="${n} star${n === 1 ? '' : 's'}">${n <= rating ? '★' : '☆'}</button>`).join('')}
    <button type="button" class="btn small" data-r="0" ${rating ? '' : 'disabled'}>Clear</button></div>
    <div class="swatches">${STAR_COLORS.map(([k, hex, name]) =>
      `<button type="button" class="swatch ${k === color ? 'on' : ''}" data-c="${k}" style="color:${hex}" title="${name}">★</button>`).join('')}</div>`;
}
function bindStarPicker(box, state, onChange = () => {}) {
  const draw = () => { box.innerHTML = starPicker(state.rating, state.starColor); };
  box.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.r !== undefined) { const r = +b.dataset.r; state.rating = r === state.rating ? 0 : r; }
    else if (b.dataset.c) { state.starColor = b.dataset.c; if (!state.rating) state.rating = 1; }
    else return;
    draw(); onChange();
  });
  draw();
}

/* ================= music theory ================= */
const SHARPS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const FLATS = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
const NOTE_IX = { C: 0, 'B#': 0, 'C#': 1, Db: 1, D: 2, 'D#': 3, Eb: 3, E: 4, Fb: 4, F: 5, 'E#': 5, 'F#': 6, Gb: 6, G: 7, 'G#': 8, Ab: 8, A: 9, 'A#': 10, Bb: 10, B: 11, Cb: 11 };
// Strict chord pattern, used to recognise chord lines in pasted text.
const CHORD_STRICT = /^\(?([A-G](?:#|b|♯|♭)?)((?:maj|min|mi|m|M|sus|add|dim|aug|alt|\+|°|ø|Δ|\^|\d|b|#|-|\(|\)|,)*)(?:\/([A-G](?:#|b|♯|♭)?))?\)?$/;
// Lenient chord pattern, used to transpose anything in [brackets].
const CHORD_LOOSE = /^([A-G](?:#|b|♯|♭)?)([^/]*)(?:\/([A-G](?:#|b|♯|♭)?))?$/;
const normAcc = n => n.replace('♯', '#').replace('♭', 'b');

function keyPrefersFlats(key) {
  const m = /^([A-G](?:#|b)?)(m(?!aj))?/.exec(normAcc(key || ''));
  if (!m) return null;
  const ix = NOTE_IX[m[1]];
  if (m[1].length === 2) return m[1][1] === 'b';
  return m[2] ? [2, 7, 0, 5].includes(ix) : [5].includes(ix); // Dm Gm Cm Fm / F
}
function transposeNote(n, steps, flats) {
  const ix = NOTE_IX[normAcc(n)];
  if (ix === undefined) return n;
  return (flats ? FLATS : SHARPS)[(((ix + steps) % 12) + 12) % 12];
}
function transposeChord(ch, steps, flats) {
  if (!steps) return ch;
  const lead = ch.match(/^\(?/)[0], trail = ch.match(/\)?$/)[0];
  const core = ch.slice(lead.length, ch.length - trail.length || undefined);
  const m = CHORD_LOOSE.exec(core);
  if (!m) return ch;
  return lead + transposeNote(m[1], steps, flats) + m[2] + (m[3] ? '/' + transposeNote(m[3], steps, flats) : '') + trail;
}
// Decide sharps or flats for the transposed chart.
function flatsFor(song, steps) {
  if (song.key) {
    const target = transposeChord(song.key, steps, false);
    const pf = keyPrefersFlats(target);
    if (pf !== null) {
      // For sharp-or-flat keys (C#/Db, F#/Gb...), pick the common spelling.
      const root = /^[A-G]#?/.exec(target)[0];
      const isMinor = /^[A-G]#?m(?!aj)/.test(target);
      const flatMajors = ['C#', 'D#', 'G#', 'A#'], flatMinors = ['A#', 'D#'];
      if ((!isMinor && flatMajors.includes(root)) || (isMinor && flatMinors.includes(root))) return true;
      return pf;
    }
  }
  const flats = (song.body.match(/\[[A-G]b/g) || []).length, sharps = (song.body.match(/\[[A-G]#/g) || []).length;
  return flats > sharps;
}
const displayKey = (song, steps) => song.key ? transposeChord(song.key, steps, flatsFor(song, steps)) : '';

/* ================= parsing & import ================= */
const SECTION_RE = /^\s*[\[(]?\s*((?:intro|verse|chorus|pre[- ]?chorus|bridge|outro|tag|instrumental|interlude|solo|refrain|coda|ending|hook|breakdown|turnaround|vamp|post[- ]?chorus|riff)\b[^\]):]{0,20})[\])]?\s*:?\s*$/i;

function isChordToken(t) {
  t = normAcc(t);
  return CHORD_STRICT.test(t) || /^(N\.?C\.?|\|+|x\d+|\d+x|-+|\/+|%|\.\.\.?)$/i.test(t);
}
function isChordLine(line) {
  const toks = line.trim().split(/\s+/).filter(Boolean);
  if (!toks.length) return false;
  const real = toks.filter(t => CHORD_STRICT.test(normAcc(t))).length;
  return real > 0 && toks.every(isChordToken);
}
function chordLineToInline(chordLine, lyric) {
  const chords = []; const re = /\S+/g; let m;
  while ((m = re.exec(chordLine))) chords.push({ pos: m.index, ch: m[0] });
  if (lyric == null) return chordLine.replace(/\S+/g, c => isChordToken(c) && CHORD_STRICT.test(normAcc(c)) ? `[${c}]` : c).trimEnd();
  let s = lyric;
  const maxPos = chords.length ? chords[chords.length - 1].pos : 0;
  if (s.length < maxPos) s = s.padEnd(maxPos, ' ');
  for (let i = chords.length - 1; i >= 0; i--) s = s.slice(0, chords[i].pos) + `[${chords[i].ch}]` + s.slice(chords[i].pos);
  return s.trimEnd();
}
// Convert "chords over lyrics" text into inline [C]hord format. Leaves inline-chord text alone.
function convertChordsOverLyrics(text) {
  const lines = text.replace(/\r\n?/g, '\n').replace(/\t/g, '    ').replace(/\u00a0/g, ' ').split('\n');
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*\{.*\}\s*$/.test(line)) { out.push(line); continue; }
    if (isChordLine(line)) {
      const next = lines[i + 1];
      if (next != null && next.trim() && !isChordLine(next) && !SECTION_RE.test(next) && !/^\s*\{/.test(next)) {
        out.push(chordLineToInline(line, next)); i++;
      } else out.push(chordLineToInline(line, null));
    } else {
      const sm = SECTION_RE.exec(line);
      out.push(sm ? sm[1].trim().replace(/^\w/, c => c.toUpperCase()) + ':' : line.trimEnd());
    }
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}
const looksInline = t => /\[[A-G][^\]\s]{0,8}\]/.test(t) && !/^\s*\[(verse|chorus|intro|bridge)/im.test(t.replace(/\[[A-G][^\]]*\][^\n]*\S/g, ''));

// Parse ChordPro, OnSong-style or plain pasted text into song fields.
function parseSongText(text, filename = '') {
  text = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const f = { title: '', artist: '', key: '', capo: 0, tempo: '', tags: [] };
  const directive = (name, val) => {
    name = name.toLowerCase().trim(); val = (val || '').trim();
    if (['title', 't'].includes(name)) f.title = val;
    else if (['artist', 'subtitle', 'st', 'su', 'composer'].includes(name)) f.artist = f.artist || val;
    else if (name === 'key') f.key = val;
    else if (name === 'capo') f.capo = parseInt(val) || 0;
    else if (['tempo', 'bpm'].includes(name)) f.tempo = val;
    else if (['tags', 'keywords', 'category', 'topics', 'topic'].includes(name)) f.tags = val.split(/[,;]/).map(s => s.trim()).filter(Boolean);
    else return false;
    return true;
  };
  let lines = text.split('\n').filter(l => {
    const m = /^\s*\{\s*([a-z_]+)\s*[:\s]\s*(.*?)\s*\}\s*$/i.exec(l);
    return !(m && directive(m[1], m[2]));
  });
  // OnSong-style header: metadata lines before the first blank line.
  let i = 0;
  while (i < lines.length && !lines[i].trim()) i++;
  const head = [];
  while (i < lines.length && lines[i].trim() && !isChordLine(lines[i]) && !SECTION_RE.test(lines[i]) && !/\[[A-G]/.test(lines[i]) && head.length < 8) {
    head.push(lines[i]); i++;
  }
  const keep = [];
  const metaRe = /^\s*(title|artist|by|key|capo|tempo|bpm|time|tags|keywords|topics?|category|copyright|ccli|duration|flow|book|affiliation|number)\s*:/i;
  if (head.length && (head.length <= 2 || (head.length <= 8 && head.some(l => metaRe.test(l))))) {
    head.forEach((l, n) => {
      const m = /^\s*(title|artist|by|key|capo|tempo|bpm|time|tags|keywords|topics?|category|copyright|ccli|duration|flow|book|affiliation|number)\s*:\s*(.*)$/i.exec(l);
      if (m) directive(m[1] === 'by' ? 'artist' : m[1], m[2]);
      else if (n === 0 && !f.title && l.trim().length < 70) f.title = l.trim();
      else if (n === 1 && !f.artist && l.trim().length < 60) f.artist = l.trim().replace(/^by\s+/i, '');
      else keep.push(l);
    });
    lines = [...lines.slice(0, i - head.length), ...keep, ...lines.slice(i)];
  }
  if (!f.title) f.title = filename.replace(/\.[^.]+$/, '') || 'Untitled';
  let body = lines.join('\n').trim();
  if (!looksInline(body)) body = convertChordsOverLyrics(body);
  else body = body.split('\n').map(l => { const sm = SECTION_RE.exec(l); return sm && !/\[[A-G]/.test(l.replace(/^\s*\[/, '')) ? sm[1].trim() + ':' : l; }).join('\n');
  if (!f.key) { const fc = /\[([A-G][#b]?m?)(?![a-z])/.exec(body); if (fc) f.key = fc[1]; }
  return { ...f, body };
}

/* ================= chart rendering ================= */
// A line like "Verse 2:", "Guitar Solo:" or "Repeat Chorus:" is a section label when it names a section.
const LABEL_WORD_RE = /(?:^|[^a-z])(pre[- ]?chorus|post[- ]?chorus|chorus|refrain|ref|hook|bridge|verses?|intro(?:duction)?|outro|tag|instrumental|interlude|solo|lead|coda|ending|breakdown|break|turnaround|vamp|riff)(?![a-z])/i;
const isSectionLabel = t => SECTION_RE.test(t) || LABEL_WORD_RE.test(t);
function labelGroup(label) {
  const m = LABEL_WORD_RE.exec(label || ''); if (!m) return 'other';
  const w = m[1].toLowerCase();
  if (/^(pre|post)/.test(w)) return 'prechorus';
  if (/^(chorus|refrain|ref|hook)$/.test(w)) return 'chorus';
  if (w === 'bridge') return 'bridge';
  if (/^verse/.test(w)) return 'verse';
  return 'other';
}
function renderChart(song, steps, opts = {}) {
  const flats = flatsFor(song, steps);
  const lines = (song.body || '').replace(/\r\n?/g, '\n').split('\n');
  let html = '', inSec = false, inChorus = false, secHasContent = false, blanks = 0;
  const closeSec = () => { if (inSec) html += '</div>'; inSec = false; blanks = 0; };
  const openSec = (label, chorus, group) => {
    closeSec();
    const g = group || (label ? labelGroup(label) : '');
    html += `<div class="sec${chorus ? ' chorus' : ''}${g ? ' g-' + g : ''}">` + (label ? `<div class="lab g-${g}">${esc(label)}</div>` : '');
    inSec = true; secHasContent = false;
  };
  // Blank lines become gaps, but not at the start or end of a section, so labelled sections aren't spaced twice.
  const add = h => {
    if (!inSec) openSec('', false);
    if (secHasContent) html += '<div class="ln blank"></div>'.repeat(blanks);
    blanks = 0; secHasContent = true; html += h;
  };
  for (const raw of lines) {
    const line = raw.replace(/\s+$/, '');
    const dm = /^\s*\{\s*([a-z_]+)\s*(?::\s*(.*?))?\s*\}\s*$/i.exec(line);
    if (dm) {
      const d = dm[1].toLowerCase(), v = dm[2] || '';
      if (['soc', 'start_of_chorus'].includes(d)) { openSec(v || 'Chorus', true, 'chorus'); inChorus = true; }
      else if (['eoc', 'end_of_chorus', 'eov', 'end_of_verse', 'eob', 'end_of_bridge', 'eot', 'end_of_tab'].includes(d)) { closeSec(); inChorus = false; }
      else if (['sov', 'start_of_verse'].includes(d)) openSec(v || 'Verse', false, 'verse');
      else if (['sob', 'start_of_bridge'].includes(d)) openSec(v || 'Bridge', false, 'bridge');
      else if (['sot', 'start_of_tab'].includes(d)) openSec(v || 'Tab', false, 'other');
      else if (['c', 'comment', 'ci', 'comment_italic', 'cb', 'comment_box', 'highlight'].includes(d)) add(`<div class="ln cmt">${esc(v)}</div>`);
      continue;
    }
    if (/^\s*#/.test(line)) continue;
    const sm = /^\s*([^\[\]{}]{1,30}):\s*$/.exec(line);
    if (sm && isSectionLabel(sm[1])) { const g = labelGroup(sm[1]); openSec(sm[1].trim(), g === 'chorus', g); continue; }
    if (!line.trim()) { blanks++; continue; }
    if (!/\[[^\]]*\]/.test(line)) { add(`<div class="ln">${esc(line)}</div>`); continue; }
    const parts = line.split(/\[([^\]]*)\]/);
    // parts: lyric0, chord1, lyric1, chord2, lyric2...
    const lyricOnly = parts.filter((_, n) => n % 2 === 0).join('');
    const chordOnly = !lyricOnly.trim();
    let segs = '';
    if (parts[0]) segs += `<span class="sg"><span class="ch"></span><span class="ly">${esc(parts[0])}</span></span>`;
    for (let n = 1; n < parts.length; n += 2) {
      const ch = transposeChord(parts[n].trim(), steps, flats);
      const ly = parts[n + 1] || '';
      segs += `<span class="sg"><span class="ch">${esc(ch)}</span><span class="ly">${chordOnly ? '' : esc(ly)}</span></span>`;
      if (chordOnly && ly.length > 1) segs += `<span class="sg"><span class="ch">${' '.repeat(Math.min(ly.length - 1, 8))}</span></span>`;
    }
    add(`<div class="ln cl${chordOnly ? ' conly' : ''}">${segs}</div>`);
  }
  closeSec();
  return html;
}

/* ================= cursor buttons (Edit song) ================= */
// Tapping the exact spot in a text box is hard on the iPad, so while you type in Edit song's chart or Notes box
// a bar of buttons sits just above the keyboard: move the cursor one letter left or right, one line up or down,
// or delete the letter before it. Hold a button to keep going.
const lineStart = (v, p) => p <= 0 ? 0 : v.lastIndexOf('\n', p - 1) + 1;
const lineEnd = (v, p) => { const i = v.indexOf('\n', p); return i < 0 ? v.length : i; };
// Where the cursor goes for each button. Up and down keep the column you started from, so moving through a short
// line doesn't pull the cursor to the left. goal = { col, pos } from the last up/down, used only if the cursor is still there.
function caretMove(v, s, e, k, goal) {
  if (k === 'left') return { pos: s !== e ? s : Math.max(0, s - 1) };
  if (k === 'right') return { pos: s !== e ? e : Math.min(v.length, e + 1) };
  const pos = k === 'up' ? s : e, ls = lineStart(v, pos);
  const col = goal && goal.pos === pos ? goal.col : pos - ls;
  if (k === 'up') {
    if (ls === 0) return { pos: 0, col };
    const ps = lineStart(v, ls - 1);
    return { pos: Math.min(ps + col, ls - 1), col };
  }
  const le = lineEnd(v, pos);
  if (le >= v.length) return { pos: v.length, col };
  return { pos: Math.min(le + 1 + col, lineEnd(v, le + 1)), col };
}
let navTa = null, navGoal = null, navHold = 0, navRepeat = 0;
function navBar() {
  let bar = $('#navbar');
  if (bar) return bar;
  bar = document.createElement('div');
  bar.id = 'navbar'; bar.hidden = true;
  bar.innerHTML = `<button data-k="left" aria-label="Left one letter">◀</button><button data-k="up" aria-label="Up one line">▲</button>
    <button data-k="down" aria-label="Down one line">▼</button><button data-k="right" aria-label="Right one letter">▶</button>
    <button data-k="del" class="del" aria-label="Delete the letter before the cursor">⌫ Delete</button>`;
  document.body.appendChild(bar);
  const stop = () => { clearTimeout(navHold); clearInterval(navRepeat); navHold = navRepeat = 0; };
  // Keep the text box focused (and the keyboard up) when a button is pressed.
  bar.addEventListener('touchstart', e => e.preventDefault(), { passive: false });
  bar.addEventListener('mousedown', e => e.preventDefault());
  bar.addEventListener('pointerdown', e => {
    e.preventDefault();
    const b = e.target.closest('button');
    if (!b || !navTa) return;
    stop();
    const k = b.dataset.k;
    navDo(k);
    navHold = setTimeout(() => { navRepeat = setInterval(() => navDo(k), 70); }, 400);
  });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach(t => bar.addEventListener(t, stop));
  bar.stop = stop;
  const vv = window.visualViewport;
  if (vv) { vv.addEventListener('resize', placeNav); vv.addEventListener('scroll', placeNav); }
  addEventListener('resize', placeNav);
  return bar;
}
// Put the bar at the bottom of what you can see, which is just above the on-screen keyboard when it's up.
function placeNav() {
  const bar = $('#navbar');
  if (!bar || bar.hidden) return;
  const vv = window.visualViewport;
  const top = vv ? vv.offsetTop + vv.height : innerHeight;
  bar.style.left = (vv ? vv.offsetLeft : 0) + 'px';
  bar.style.width = (vv ? vv.width : innerWidth) + 'px';
  bar.style.top = (top - bar.offsetHeight) + 'px';
}
function hideNav() {
  const bar = $('#navbar');
  if (bar) { bar.stop(); bar.hidden = true; }
  document.body.classList.remove('navon');
  navTa = null;
}
function attachNav(ta) {
  ta.addEventListener('focus', () => {
    navTa = ta; navGoal = null;
    navBar().hidden = false; document.body.classList.add('navon'); placeNav();
  });
  ta.addEventListener('blur', () => setTimeout(() => { if (navTa === ta && document.activeElement !== ta) hideNav(); }, 150));
}
function navDo(k) {
  const ta = navTa;
  if (!ta || document.activeElement !== ta) return;
  const v = ta.value, s = ta.selectionStart, e = ta.selectionEnd;
  if (k === 'del') {
    if (s === e && s === 0) return;
    ta.setSelectionRange(s === e ? s - 1 : s, e);
    let ok = false;
    try { ok = document.execCommand('delete'); } catch (err) {}
    if (!ok) { ta.setRangeText('', ta.selectionStart, ta.selectionEnd, 'end'); ta.dispatchEvent(new Event('input', { bubbles: true })); }
    navGoal = null;
  } else {
    const m = caretMove(v, s, e, k, navGoal);
    ta.setSelectionRange(m.pos, m.pos);
    navGoal = m.col != null ? { col: m.col, pos: m.pos } : null;
  }
  revealCaret(ta);
}
// Where the cursor sits inside the text box, in pixels from its top-left corner (a hidden copy of the box measures it).
function caretXY(ta) {
  const cs = getComputedStyle(ta), m = document.createElement('div');
  ['boxSizing', 'width', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'borderTopWidth', 'borderRightWidth',
    'borderBottomWidth', 'borderLeftWidth', 'fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'letterSpacing',
    'tabSize', 'whiteSpace', 'wordBreak', 'overflowWrap'].forEach(p => { m.style[p] = cs[p]; });
  if (ta.getAttribute('wrap') === 'off' || cs.whiteSpace === 'pre') m.style.whiteSpace = 'pre';
  else { m.style.whiteSpace = 'pre-wrap'; m.style.overflowWrap = 'break-word'; m.style.width = ta.clientWidth + parseFloat(cs.borderLeftWidth) + parseFloat(cs.borderRightWidth) + 'px'; }
  Object.assign(m.style, { position: 'absolute', visibility: 'hidden', top: '0', left: '-9999px', height: 'auto', overflow: 'hidden' });
  m.textContent = ta.value.slice(0, ta.selectionStart);
  const sp = document.createElement('span'); sp.textContent = ta.value.slice(ta.selectionStart, ta.selectionStart + 1) || '.';
  m.appendChild(sp); document.body.appendChild(m);
  const r = { x: sp.offsetLeft - parseFloat(cs.borderLeftWidth), y: sp.offsetTop - parseFloat(cs.borderTopWidth),
    lh: parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.45 };
  m.remove();
  return r;
}
// After a move, scroll so the cursor is in view: inside the text box, and on the page above the button bar.
function revealCaret(ta) {
  const c = caretXY(ta), cs = getComputedStyle(ta);
  const pt = parseFloat(cs.paddingTop), pb = parseFloat(cs.paddingBottom), pl = parseFloat(cs.paddingLeft);
  if (c.y - pt < ta.scrollTop) ta.scrollTop = c.y - pt;
  else if (c.y + c.lh + pb > ta.scrollTop + ta.clientHeight) ta.scrollTop = c.y + c.lh + pb - ta.clientHeight;
  if (c.x - pl < ta.scrollLeft) ta.scrollLeft = Math.max(0, c.x - pl - 40);
  else if (c.x + 40 > ta.scrollLeft + ta.clientWidth) ta.scrollLeft = c.x + 40 - ta.clientWidth;
  const box = ta.closest('.content'), bar = $('#navbar');
  if (!box || !bar || bar.hidden) return;
  const tr = ta.getBoundingClientRect(), vv = window.visualViewport;
  const y = tr.top + ta.clientTop + c.y - ta.scrollTop;
  const bottom = bar.getBoundingClientRect().top - 8, top = Math.max(box.getBoundingClientRect().top, vv ? vv.offsetTop : 0) + 8;
  if (y + c.lh > bottom) box.scrollTop += y + c.lh - bottom;
  else if (y < top) box.scrollTop -= top - y;
}

/* ================= chords over lyrics (Edit song) ================= */
// Edit song can show chords on their own line over the lyrics, like the chart. Songs are still stored with
// chords in brackets; these functions convert between the two. A line you didn't change converts back
// exactly as it was, because inlineToOver remembers where each shown line came from.
const isPlainLabel = t => { const m = /^\s*([^\[\]{}]{1,30}):\s*$/.exec(t); return !!(m && isSectionLabel(m[1])) || SECTION_RE.test(t); };
const isSpecialLine = t => /^\s*[{#]/.test(t);
// One bracketed line -> [chord line, lyric line], or [chord line] when it has no lyrics. null = show it as it is.
function inlineLineToOver(line) {
  if (!line.includes('[') || isSpecialLine(line)) return null;
  const parts = line.split(/\[([^\]]*)\]/);
  for (let n = 0; n < parts.length; n++) {
    if (n % 2) { if (!/^\S+$/.test(parts[n]) || !isChordToken(parts[n])) return null; }
    else if (/[\[\]]/.test(parts[n])) return null;
  }
  if (!parts.some((p, n) => n % 2 && CHORD_STRICT.test(normAcc(p)))) return null;
  let lyric = parts[0], chords = '';
  for (let n = 1; n < parts.length; n += 2) {
    // Keep a space between chords: a chord wider than its syllable pushes the rest of the lyric along.
    if (chords.length && lyric.length < chords.length + 1) lyric = lyric.padEnd(chords.length + 1);
    chords = chords.padEnd(lyric.length) + parts[n];
    lyric += parts[n + 1];
  }
  lyric = lyric.trimEnd();
  if (!lyric.trim()) return [chords];
  // A lyric that would be read back as chords, a label or a directive stays in brackets.
  if (isChordLine(lyric) || isPlainLabel(lyric) || isSpecialLine(lyric)) return null;
  return [chords, lyric];
}
function inlineToOver(body) {
  const memo = new Map(), out = [];
  const remember = (k, v) => { if (!memo.has(k)) memo.set(k, []); memo.get(k).push(v); };
  for (const line of String(body || '').replace(/\r\n?/g, '\n').split('\n')) {
    const o = inlineLineToOver(line);
    if (o) { out.push(...o); remember(o.join('\n'), line); }
    else { out.push(line); if (!line.includes('[') && isChordLine(line)) remember(line, line); }
  }
  return { text: out.join('\n'), memo };
}
function overToInline(text, memo) {
  const lines = String(text).replace(/\r\n?/g, '\n').split('\n'), out = [], used = new Map();
  const take = k => { const a = memo.get(k), n = used.get(k) || 0; used.set(k, n + 1); return a[Math.min(n, a.length - 1)]; };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i], next = lines[i + 1];
    if (memo && next != null && memo.has(line + '\n' + next)) { out.push(take(line + '\n' + next)); i++; continue; }
    if (memo && memo.has(line)) { out.push(take(line)); continue; }
    if (line.includes('[') || !isChordLine(line)) { out.push(line); continue; }
    if (next != null && next.trim() && !next.includes('[') && !isChordLine(next) && !isPlainLabel(next) && !isSpecialLine(next)) {
      out.push(chordLineToInline(line, next)); i++;
    } else out.push(chordLineToInline(line, null));
  }
  return out.join('\n');
}

/* ================= chart formatting ================= */
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const round2 = v => Math.round(v * 100) / 100;
// Puts the formatting settings into CSS variables. fontSize is the lyric size in px (a song's own size, if it has one).
function applyFormat(fontSize) {
  const st = S.settings, root = document.documentElement;
  root.style.setProperty('--font-size', (fontSize || st.fontSize) + 'px');
  root.style.setProperty('--chord-em', st.chordScale + 'em');
  root.style.setProperty('--label-em', st.labelScale + 'em');
  root.style.setProperty('--line-h', st.lineHeight);
  root.style.setProperty('--sec-gap', st.sectionGap + 'em');
  root.classList.toggle('nolabels', !st.showLabels);
  for (const [g] of LABEL_GROUPS) {
    const p = labelPref(g);
    if (p.color) root.style.setProperty('--lab-' + g, p.color); else root.style.removeProperty('--lab-' + g);
    root.classList.toggle('hide-' + g, !p.show);
  }
}
const FORMAT_SAMPLE = `Verse 1:
[G]Amazing [G7]grace how [C]sweet the [G]sound
That [G]saved a wretch like [D]me

Chorus:
[G]I once was [G7]lost but [C]now am [G]found
Was [Em]blind but [D]now I [G]see

Bridge:
[Em] [C] [G] [D]`;
// The formatting controls, used in Settings and in the Format sheet of an open song.
// song: the open song, if any (its own text size is shown and can be reset). onChange redraws whatever shows the chart.
function formatControlsHtml(song) {
  const st = S.settings;
  const lyr = (song && song.fontSize) || st.fontSize;
  const stepper = (id, label, value, sub) => `<div class="fmtrow"><div class="fmtlab">${label}${sub ? `<div class="s">${sub}</div>` : ''}</div>
    <div class="stepper"><button class="btn icon small" data-step="${id}" data-d="-1" aria-label="Smaller">−</button><b id="v_${id}">${value}</b><button class="btn icon small" data-step="${id}" data-d="1" aria-label="Larger">+</button></div></div>`;
  const pct = v => Math.round(v * 100) + '%';
  return `<div class="fmt">
    ${stepper('lyrics', 'Lyric size', st.fontSize, song && song.fontSize ? `This song has its own size, ${song.fontSize}. <a href="#" id="fmtUseDefault">Use the default</a>` : 'Default for all songs')}
    ${stepper('chords', 'Chord size', `${pct(st.chordScale)} · ${Math.round(lyr * st.chordScale)}`, 'Share of the lyric size')}
    ${stepper('lineh', 'Line spacing', st.lineHeight.toFixed(2))}
    ${stepper('gap', 'Space between sections', st.sectionGap.toFixed(1))}
    <h4>Section labels</h4>
    <div class="fmtrow"><div class="fmtlab">Show section labels</div><button class="btn small toggle${st.showLabels ? ' on' : ''}" id="fmtLabels">${st.showLabels ? 'On' : 'Off'}</button></div>
    ${stepper('labels', 'Label size', `${pct(st.labelScale)} · ${Math.round(lyr * st.labelScale)}`, 'Share of the lyric size')}
    <div class="lgroups${st.showLabels ? '' : ' off'}">${LABEL_GROUPS.map(([g, name]) => {
      const p = labelPref(g);
      return `<div class="lgroup" data-g="${g}"><div class="lghead"><span class="lgname" style="color:${p.color || 'var(--label)'}">${esc(name)}</span>
        <button class="btn small toggle${p.show ? ' on' : ''}" data-show="${g}">${p.show ? 'Shown' : 'Hidden'}</button></div>
        <div class="lcolors">${LABEL_COLORS.map(([c, cn]) => `<button class="lcolor${p.color === c ? ' on' : ''}" data-color="${c}" title="${cn}" aria-label="${cn}" style="${c ? 'background:' + c : ''}">${c ? '' : 'A'}</button>`).join('')}
          <label class="lcolor custom${p.color && !LABEL_COLORS.some(x => x[0] === p.color) ? ' on' : ''}" title="Pick any color" style="${p.color && !LABEL_COLORS.some(x => x[0] === p.color) ? 'background:' + p.color : ''}">+<input type="color" data-custom="${g}" value="${p.color || '#7fc4d8'}"></label></div></div>`;
    }).join('')}</div>
    <div class="row" style="margin-top:12px"><button class="btn" id="fmtReset">Reset formatting</button></div>
  </div>`;
}
function bindFormatControls(box, song, onChange) {
  const st = S.settings;
  const redraw = () => { box.innerHTML = formatControlsHtml(song); applyFormat(song && song.fontSize); save(); onChange && onChange(); };
  const setLabel = (g, patch) => { st.labels = { ...st.labels, [g]: { ...labelPref(g), ...patch } }; };
  box.innerHTML = formatControlsHtml(song);
  box.addEventListener('click', e => {
    const t = e.target;
    if (t.id === 'fmtUseDefault') { e.preventDefault(); song.fontSize = null; return redraw(); }
    const b = t.closest('button'); if (!b) return;
    if (b.dataset.step) {
      const d = +b.dataset.d;
      if (b.dataset.step === 'lyrics') st.fontSize = clamp(st.fontSize + d, 12, 60);
      if (b.dataset.step === 'chords') st.chordScale = round2(clamp(st.chordScale + d * 0.05, 0.5, 2));
      if (b.dataset.step === 'labels') st.labelScale = round2(clamp(st.labelScale + d * 0.05, 0.4, 2));
      if (b.dataset.step === 'lineh') st.lineHeight = round2(clamp(st.lineHeight + d * 0.05, 0.9, 2.5));
      if (b.dataset.step === 'gap') st.sectionGap = round2(clamp(st.sectionGap + d * 0.1, 0, 4));
    } else if (b.id === 'fmtLabels') st.showLabels = !st.showLabels;
    else if (b.dataset.show) setLabel(b.dataset.show, { show: !labelPref(b.dataset.show).show });
    else if (b.dataset.color !== undefined) setLabel(b.closest('.lgroup').dataset.g, { color: b.dataset.color });
    else if (b.id === 'fmtReset') {
      ['chordScale', 'labelScale', 'lineHeight', 'sectionGap', 'showLabels'].forEach(k => { st[k] = DEFAULT_SETTINGS[k]; });
      st.fontSize = DEFAULT_SETTINGS.fontSize; st.labels = {};
    } else return;
    redraw();
  });
  box.addEventListener('change', e => {
    const g = e.target.dataset && e.target.dataset.custom; if (!g) return;
    setLabel(g, { color: e.target.value }); redraw();
  });
}

/* ================= routing ================= */
function route() {
  const h = location.hash.replace(/^#\/?/, '') || 'library';
  const [view, a, b] = h.split('/').map(decodeURIComponent);
  releaseWake();
  closeSheet();
  hideNav();
  applyFormat();
  if (view !== 'sets') ui.setSelect = null;
  if (view !== 'set' || a !== ui.setEdit) ui.setEdit = null; // a set always opens read-only
  ({ library: viewLibrary, sets: viewSets, set: () => viewSet(a), song: () => viewPerform({ songId: a }),
    play: () => viewPerform({ setId: a, index: +b || 0 }), edit: () => viewEdit(a), import: viewImport,
    settings: viewSettings }[view] || viewLibrary)();
}
const go = h => { location.hash = h; };
function shell(active, title, actions, body) {
  return `<div class="shell"><div class="topbar"><h1>${esc(title)}</h1>
    <nav class="tabs">${[['library', 'Songs'], ['sets', 'Sets'], ['import', 'Import'], ['settings', 'Settings']]
      .map(([k, l]) => `<a href="#/${k}" class="${k === active ? 'on' : ''}">${l}</a>`).join('')}</nav>
    <span class="spacer"></span>${actions || ''}</div><div class="content"><div class="wrap">${body}</div></div></div>`;
}
const tagBadges = tags => (tags || []).map(t => `<span class="tag">${esc(t)}</span>`).join('');

/* ================= library ================= */
function filteredSongs() {
  const q = ui.search.trim().toLowerCase();
  const sf = ui.starFilter;
  let list = S.songs.filter(s => (!ui.tagFilter || (ui.tagFilter === '__none' ? !s.tags.length : s.tags.includes(ui.tagFilter))) &&
    (!sf || (sf === 'none' ? !s.rating : (s.rating || 0) >= +sf)) &&
    (!ui.colorFilter || (s.rating && starColorOf(s) === ui.colorFilter)) &&
    (!q || s.title.toLowerCase().includes(q) || (s.artist || '').toLowerCase().includes(q) || (q.length > 3 && s.body.toLowerCase().includes(q))));
  const colorIx = s => STAR_COLORS.findIndex(c => c[0] === starColorOf(s));
  list.sort(S.settings.sort === 'artist' ? (a, b) => (a.artist || '').localeCompare(b.artist || '') || byTitle(a, b)
    : S.settings.sort === 'recent' ? (a, b) => b.updated - a.updated
    : S.settings.sort === 'stars' ? (a, b) => (b.rating || 0) - (a.rating || 0) || colorIx(a) - colorIx(b) || byTitle(a, b) : byTitle);
  return list;
}
function tagChips(active, includeNone = true) {
  return `<div class="chips"><button class="chip ${!active ? 'on' : ''}" data-tag="">All</button>` +
    S.tags.map(t => `<button class="chip ${active === t ? 'on' : ''}" data-tag="${esc(t)}">${esc(t)}</button>`).join('') +
    (includeNone ? `<button class="chip ${active === '__none' ? 'on' : ''}" data-tag="__none">Untagged</button>` : '') + '</div>';
}
function songRows(list, extra = () => '') {
  if (!list.length) return '<div class="empty">No songs here yet.</div>';
  return '<div class="list">' + list.map(s => `<div class="item tap" data-id="${s.id}">
      <div class="main"><div class="t">${esc(s.title)}</div><div class="s">${esc(s.artist || '')} ${tagBadges(s.tags)}</div></div>
      ${starsHtml(s)}<div class="key">${esc(displayKey(s, s.transpose || 0))}</div>${extra(s)}</div>`).join('') + '</div>';
}
function viewLibrary() {
  const app = $('#app');
  app.innerHTML = shell('library', 'ChartStand', `<button class="btn primary" id="newSong">+ New song</button>`,
    `<div class="row"><input type="search" id="q" placeholder="Search ${S.songs.length} songs (title, artist, lyrics)" value="${esc(ui.search)}">
      <select id="sort"><option value="title">Sort: Title</option><option value="artist">Sort: Artist</option><option value="recent">Sort: Recently edited</option><option value="stars">Sort: Stars</option></select>
      <select id="starf"><option value="">Stars: Any</option><option value="1">★ or more</option><option value="2">★★ or more</option><option value="3">★★★ or more</option><option value="4">★★★★ or more</option><option value="5">★★★★★</option><option value="none">No stars</option></select></div>
     <div id="chips"></div><div id="colorChips"></div><div id="rows"></div>`);
  $('#sort').value = S.settings.sort;
  $('#starf').value = ui.starFilter;
  const draw = () => {
    $('#chips').innerHTML = tagChips(ui.tagFilter);
    const used = STAR_COLORS.filter(([k]) => S.songs.some(s => s.rating && starColorOf(s) === k));
    if (ui.colorFilter && !used.some(c => c[0] === ui.colorFilter)) ui.colorFilter = null;
    $('#colorChips').innerHTML = used.length ? `<div class="chips"><button class="chip ${!ui.colorFilter ? 'on' : ''}" data-c="">All colors</button>` +
      used.map(([k, hex, name]) => `<button class="chip ${ui.colorFilter === k ? 'on' : ''}" data-c="${k}"><span style="color:${hex}">★</span> ${name}</button>`).join('') + '</div>' : '';
    const list = filteredSongs();
    $('#rows').innerHTML = songRows(list);
  };
  draw();
  $('#q').addEventListener('input', e => { ui.search = e.target.value; draw(); });
  $('#sort').addEventListener('change', e => { S.settings.sort = e.target.value; save(); draw(); });
  $('#starf').addEventListener('change', e => { ui.starFilter = e.target.value; draw(); });
  $('#colorChips').addEventListener('click', e => { const c = e.target.closest('.chip'); if (c) { ui.colorFilter = c.dataset.c || null; draw(); } });
  $('#chips').addEventListener('click', e => { const c = e.target.closest('.chip'); if (c) { ui.tagFilter = c.dataset.tag || null; draw(); } });
  $('#rows').addEventListener('click', e => { const r = e.target.closest('.item'); if (r) go('/song/' + r.dataset.id); });
  $('#newSong').addEventListener('click', () => go('/edit/new'));
}

/* ================= song editor ================= */
function tagPicker(selected) {
  return `<div class="chips" id="tagpick">${S.tags.map(t => `<button type="button" class="chip ${selected.includes(t) ? 'on' : ''}" data-tag="${esc(t)}">${esc(t)}</button>`).join('')}
    <button type="button" class="chip" id="addTag">+ New tag</button></div>`;
}
function bindTagPicker(selected, root = document) {
  const pick = $('#tagpick', root);
  pick.addEventListener('click', e => {
    const c = e.target.closest('.chip'); if (!c) return;
    if (c.id === 'addTag') {
      const t = (prompt('New tag name (for example "Christmas" or "Acoustic")') || '').trim();
      if (!t) return;
      if (!S.tags.includes(t)) { S.tags.push(t); save(); }
      if (!selected.includes(t)) selected.push(t);
      pick.outerHTML = tagPicker(selected); bindTagPicker(selected, root); return;
    }
    const t = c.dataset.tag, i = selected.indexOf(t);
    i >= 0 ? selected.splice(i, 1) : selected.push(t);
    c.classList.toggle('on', i < 0);
  });
}
function viewEdit(id) {
  const isNew = id === 'new';
  const song = isNew ? newSong() : songById(id);
  if (!song) return go('/library');
  const tags = [...song.tags];
  const stars = { rating: song.rating || 0, starColor: starColorOf(song) };
  const startKey = song.key;
  let steps = song.transpose || 0, keyTouched = false; // the key you play in, kept only when you tap Save
  $('#app').innerHTML = shell('library', isNew ? 'New song' : 'Edit song',
    `<button class="btn" id="cancel">Cancel</button><button class="btn primary" id="save">Save</button>`,
    `<div class="grid">
      <label class="field wide">Title<input type="text" id="title" value="${esc(song.title === 'Untitled' && isNew ? '' : song.title)}"></label>
      <label class="field wide">Artist<input type="text" id="artist" value="${esc(song.artist)}"></label>
      <label class="field">Key<input type="text" id="key" value="${esc(song.key)}" placeholder="e.g. G or Em"></label>
      <label class="field">Capo<input type="number" id="capo" min="0" max="11" value="${song.capo || 0}"></label>
      <label class="field">Tempo<input type="text" id="tempo" value="${esc(song.tempo)}" placeholder="BPM"></label>
      <div class="field wide">Play in key
        <div class="row keyrow"><div class="keybox"><button class="btn icon small" id="tDown" title="Transpose down">−</button><b id="keyLbl"></b><button class="btn icon small" id="tUp" title="Transpose up">+</button></div>
        <button class="btn small" id="bake">Rewrite chords in this key</button></div>
        <span class="hint" id="keyHint"></span>
      </div>
    </div>
    <h2>Stars</h2><div id="starBox"></div>
    <h2>Band situations and tags</h2>${tagPicker(tags)}
    <h2>Chart</h2>
    <div class="row" style="margin-bottom:8px"><button class="btn small toggle" id="vOver">Chords over lyrics</button><button class="btn small toggle" id="vInline">Chords in lyrics</button></div>
    <p class="muted" id="bodyHelp" style="margin-top:0"></p>
    <textarea id="body" spellcheck="false" autocapitalize="off" autocorrect="off"></textarea>
    <div class="row" style="margin-top:10px">
      <button class="btn" id="convert">Convert chords-over-lyrics</button>
      <button class="btn" id="preview">Preview</button>
      ${isNew ? '' : '<button class="btn" id="export">Export .cho</button><span class="spacer" style="flex:1"></span><button class="btn danger" id="del">Delete song</button>'}
    </div>
    <h2>Notes</h2><textarea id="notes" style="min-height:90px">${esc(song.notes || '')}</textarea>
    <div id="pv"></div>`);
  bindTagPicker(tags);
  bindStarPicker($('#starBox'), stars);
  // The chart box shows chords over the lyrics (default) or in brackets inside them. The song is saved the same way either way.
  let view = S.settings.editView === 'inline' ? 'inline' : 'over', memo = null;
  const getBody = () => view === 'over' ? overToInline($('#body').value, memo) : $('#body').value;
  const setBody = text => {
    if (view === 'over') { const o = inlineToOver(text); memo = o.memo; $('#body').value = o.text; }
    else { memo = null; $('#body').value = text; }
  };
  const drawView = () => {
    $('#vOver').classList.toggle('on', view === 'over'); $('#vInline').classList.toggle('on', view === 'inline');
    $('#body').classList.toggle('over', view === 'over');
    $('#body').setAttribute('wrap', view === 'over' ? 'off' : 'soft');
    $('#convert').hidden = view === 'over';
    $('#bodyHelp').innerHTML = view === 'over'
      ? 'Type chords on the line above the lyrics, lined up over the syllable they go with. Section names end with a colon, like <code>Chorus:</code>.'
      : 'Put chords in brackets before the syllable: <code>Amazing [G]grace how [C]sweet</code>. Section names end with a colon, like <code>Chorus:</code>. Pasted chords-over-lyrics can be converted with the button below.';
  };
  const switchView = v => {
    if (v === view) return;
    const text = getBody(); view = v; setBody(text); drawView();
    S.settings.editView = v; save();
  };
  $('#vOver').onclick = () => switchView('over'); $('#vInline').onclick = () => switchView('inline');
  setBody(song.body || ''); drawView();
  attachNav($('#body')); attachNav($('#notes'));
  const formKey = () => ({ key: $('#key').value.trim(), body: getBody() });
  const drawKey = () => {
    const kl = displayKey(formKey(), steps);
    $('#keyLbl').textContent = (kl || (steps ? '' : 'Key')) + (steps ? ` (${steps > 0 ? '+' : ''}${steps})` : '');
    $('#bake').disabled = !steps;
    $('#keyHint').textContent = steps ? 'The chart shows chords moved to this key. Rewrite makes it the chart\'s own key.' : 'The chart plays in its own key.';
  };
  const tr = d => { steps = (((steps + d + 18) % 12) - 6); keyTouched = true; drawKey(); };
  $('#tDown').onclick = () => tr(-1); $('#tUp').onclick = () => tr(1);
  $('#key').addEventListener('input', drawKey);
  $('#bake').onclick = () => {
    if (!steps) return;
    const k = formKey(), flats = flatsFor(k, steps);
    setBody(getBody().replace(/\[([^\]]*)\]/g, (m, c) => '[' + transposeChord(c.trim(), steps, flats) + ']'));
    if (k.key) $('#key').value = displayKey(k, steps);
    steps = 0; keyTouched = true; drawKey(); toast('Chords rewritten. Tap Save to keep them.');
  };
  drawKey();
  const collect = () => {
    const keyEdited = $('#key').value.trim() !== startKey;
    Object.assign(song, {
      title: $('#title').value.trim() || 'Untitled', artist: $('#artist').value.trim(), key: $('#key').value.trim(),
      capo: parseInt($('#capo').value) || 0, tempo: $('#tempo').value.trim(), tags: [...tags],
      body: getBody(), notes: $('#notes').value, rating: stars.rating, starColor: stars.starColor, updated: Date.now(),
    });
    // Typing a new key relabels the chart, so an old transpose no longer fits (unless you also moved it here).
    song.transpose = keyEdited && !keyTouched ? 0 : steps;
  };
  $('#convert').onclick = () => { $('#body').value = convertChordsOverLyrics($('#body').value); toast('Converted'); };
  $('#preview').onclick = () => { const tmp = { ...song, body: getBody(), key: $('#key').value.trim() }; $('#pv').innerHTML = `<div class="preview chart">${renderChart(tmp, steps)}</div>`; };
  $('#cancel').onclick = () => history.back();
  $('#save').onclick = () => {
    collect();
    if (isNew) S.songs.push(song);
    save(); toast('Saved');
    location.replace('#/song/' + song.id);
  };
  if (!isNew) {
    $('#export').onclick = () => { collect(); download(safeName(song.title) + '.cho', toChordPro(song)); };
    $('#del').onclick = () => {
      const inSets = S.sets.filter(st => st.songIds.includes(song.id));
      if (!confirm(`Delete "${song.title}"?` + (inSets.length ? ` It will also be removed from ${inSets.length} set(s).` : ''))) return;
      S.songs = S.songs.filter(s => s.id !== song.id);
      inSets.forEach(st => (st.songIds = st.songIds.filter(x => x !== song.id)));
      save(); go('/library');
    };
  }
}
function toChordPro(s) {
  const head = [`{title: ${s.title}}`];
  if (s.artist) head.push(`{artist: ${s.artist}}`);
  if (s.key) head.push(`{key: ${s.key}}`);
  if (s.capo) head.push(`{capo: ${s.capo}}`);
  if (s.tempo) head.push(`{tempo: ${s.tempo}}`);
  if (s.tags.length) head.push(`{tags: ${s.tags.join(', ')}}`);
  return head.join('\n') + '\n\n' + s.body + '\n';
}

/* ================= performance view ================= */
let perf = null, wakeLock = null;
async function requestWake() { try { if ('wakeLock' in navigator) wakeLock = await navigator.wakeLock.request('screen'); } catch (e) {} }
function releaseWake() { try { wakeLock && wakeLock.release(); } catch (e) {} wakeLock = null; perf = null; }
document.addEventListener('visibilitychange', () => { if (perf && document.visibilityState === 'visible') requestWake(); });

// Pages of an open song: each page is one screen of columns (1 in portrait, 2 in landscape by default).
// The song flows to fill each column and page before going on to the next, so verses and choruses may split
// across columns and pages. Single lines never split, and a section label stays with the line after it.
const PAGE_GAP = 48;
// Pages are counted from where the song's last line ends up, and shown by sliding the columns sideways.
// (Scrolling can't go past the last column, so with an odd number of columns the last page used to show
// the column before it again.)
function countPages(el) {
  const items = el.querySelectorAll('.pagehead, .lab, .ln:not(.blank)');
  let right = 0;
  // The last line that shows (hidden labels and chord lines have no box).
  for (let i = items.length - 1; i >= 0 && !right; i--) { const r = items[i].getBoundingClientRect(); if (r.width || r.height) right = r.right; }
  if (!right) return 1;
  const extent = right - el.getBoundingClientRect().left;
  return Math.max(1, Math.ceil((extent + PAGE_GAP) / (el.clientWidth + PAGE_GAP) - 0.01));
}
const fitPages = countPages;
function viewPerform({ songId, setId, index = 0 }) {
  let set = null, song;
  if (setId) {
    set = setById(setId); if (!set) return go('/sets');
    set.songIds = set.songIds.filter(id => songById(id));
    if (!set.songIds.length) return go('/set/' + setId);
    index = Math.max(0, Math.min(index, set.songIds.length - 1));
    song = songById(set.songIds[index]);
  } else song = songById(songId);
  if (!song) return go('/library');
  perf = { song, set, index, page: 0, pages: 1, startAtEnd: perf && perf.startAtEnd };
  const st = S.settings;
  const nextSong = set && set.songIds[index + 1] ? songById(set.songIds[index + 1]) : null;
  $('#app').innerHTML = `<div class="shell perf"><div class="topbar">
      <button class="btn icon" id="back" title="Back">‹</button>
      <h1>${set ? `<span class="muted">${index + 1}/${set.songIds.length}</span> ` : ''}${esc(song.title)}</h1>
      <span class="spacer"></span>
      <div class="keybox ro" title="Change the key in Edit song"><b id="keyLbl"></b></div>
      <button class="btn icon small" id="fDown" title="Smaller text">A−</button><button class="btn icon small" id="fUp" title="Larger text">A+</button>
      <button class="btn small" id="cols"></button>
      <button class="btn small" id="chordsBtn"></button>
      <button class="btn small" id="fmtBtn" title="Text size, spacing and section labels" aria-label="Format">Aa</button>
      <button class="btn small" id="more">•••</button>
    </div>
    <div class="stage"><div class="pages" id="pages"></div>
      <div class="tapzone l" id="tzL"></div><div class="tapzone c" id="tzC"></div><div class="tapzone r" id="tzR"></div></div>
    <div class="footer"><span class="pgnav"><button class="btn small" id="pgPrev" title="Previous page">◀</button><span id="pg"></span><button class="btn small" id="pgNext" title="Next page">▶</button></span><span class="next" id="nextLbl">${nextSong ? 'Next: ' + esc(nextSong.title) : ''}</span>
      ${set ? `<span><button class="btn small" id="prevSong" ${index ? '' : 'disabled'}>◀ Song</button> <button class="btn small" id="nextSong" ${nextSong ? '' : 'disabled'}>Song ▶</button></span>` : '<span></span>'}</div></div>`;
  const draw = () => {
    const steps = song.transpose || 0;
    applyFormat(song.fontSize || st.fontSize);
    const kl = displayKey(song, steps);
    $('#keyLbl').textContent = kl ? 'Key ' + kl : (steps ? `${steps > 0 ? '+' : ''}${steps}` : 'No key');
    $('#cols').textContent = { auto: 'Cols: Auto', 1: '1 Col', 2: '2 Cols' }[st.columns];
    $('#chordsBtn').textContent = st.showChords ? 'Chords: On' : 'Chords: Off';
    const meta = [song.artist, song.key && 'Key ' + kl, song.capo && 'Capo ' + song.capo, song.tempo && song.tempo + ' BPM'].filter(Boolean).join(' · ');
    const pages = $('#pages');
    pages.className = 'pages chart' + (st.showChords ? '' : ' nochords');
    pages.innerHTML = `<div class="pagehead"><div class="ttl">${esc(song.title)} ${starsHtml(song)}</div><div class="meta">${esc(meta)}</div></div>` +
      renderChart(song, steps) + (song.notes ? `<div class="ln cmt" style="margin-top:1em">${esc(song.notes)}</div>` : '');
    layout();
    // Safari can still report the old column layout straight after the text size changes (A−, A+, Aa),
    // so lay the pages out again once the new size has drawn, as turning the iPad does.
    clearTimeout(perf.rt);
    requestAnimationFrame(() => requestAnimationFrame(layout));
    perf.rt = setTimeout(settle, 150);
  };
  const me = perf;
  const layout = () => {
    const pages = $('#pages'); if (!pages || perf !== me) return;
    const landscape = innerWidth > innerHeight;
    const n = st.columns === 'auto' ? (landscape && innerWidth >= 700 ? 2 : 1) : +st.columns;
    // Drop the columns and set them again, so the browser builds them fresh for the current text size.
    pages.style.columnCount = '';
    void pages.offsetHeight;
    pages.style.columnCount = n;
    pages.style.columnWidth = 'auto';
    pages.style.transform = '';
    perf.pages = fitPages(pages);
    if (perf.startAtEnd) perf.page = perf.pages - 1; // cleared once the last layout after drawing has run
    perf.page = Math.min(perf.page, perf.pages - 1);
    showPage();
  };
  // The last layout after drawing (or after turning the iPad) also stops a song opened "from the end" jumping there again.
  const settle = () => { layout(); if (perf === me) perf.startAtEnd = false; };
  perf.layout = settle;
  const showPage = () => {
    const pages = $('#pages');
    pages.style.transform = perf.page ? `translateX(${-perf.page * (pages.clientWidth + PAGE_GAP)}px)` : '';
    $('#pg').textContent = perf.pages > 1 ? `${perf.page + 1} / ${perf.pages}` : '1 / 1';
    $('#nextLbl').style.visibility = !nextSong || perf.page === perf.pages - 1 ? 'visible' : 'hidden';
  };
  perf.next = () => {
    if (perf.page < perf.pages - 1) { perf.page++; showPage(); }
    else if (set && nextSong) location.replace(`#/play/${set.id}/${index + 1}`);
  };
  perf.prev = () => {
    if (perf.page > 0) { perf.page--; showPage(); }
    else if (set && index > 0) { perf.startAtEnd = true; location.replace(`#/play/${set.id}/${index - 1}`); }
  };
  const fsz = d => { song.fontSize = Math.max(12, Math.min(60, (song.fontSize || st.fontSize) + d)); save(); draw(); };
  $('#fDown').onclick = () => fsz(-2); $('#fUp').onclick = () => fsz(2);
  $('#cols').onclick = () => { st.columns = { auto: '1', 1: '2', 2: 'auto' }[st.columns]; save(); draw(); };
  $('#chordsBtn').onclick = () => { st.showChords = !st.showChords; save(); draw(); };
  $('#fmtBtn').onclick = () => openSheet(`<header><h3>Format</h3><button class="btn" data-close>Done</button></header>
    <div class="body"><p class="muted" style="margin-top:0">These apply to all songs. A− and A+ make just this song bigger or smaller.</p><div id="fmtBox"></div></div>`,
    sh => { sh.classList.add('fmtsheet'); bindFormatControls($('#fmtBox', sh), song, draw); });
  $('#back').onclick = () => go(set ? '/set/' + set.id : '/library');
  $('#pgPrev').onclick = () => perf.prev(); $('#pgNext').onclick = () => perf.next();
  $('#tzL').onclick = () => perf.prev(); $('#tzR').onclick = () => perf.next();
  // Hiding the top bar gives the chart more room, so lay it out again.
  $('#tzC').onclick = () => { $('.perf').classList.toggle('bare'); layout(); };
  if (set) {
    $('#prevSong').onclick = () => location.replace(`#/play/${set.id}/${index - 1}`);
    $('#nextSong').onclick = () => location.replace(`#/play/${set.id}/${index + 1}`);
  }
  $('#more').onclick = () => openSheet(`<header><h3>${esc(song.title)}</h3><button class="btn" data-close>Done</button></header><div class="body">
      <div id="mStars" class="card"></div>
      <div class="list">
        <div class="item tap" id="mEdit"><div class="main"><div class="t">Edit song</div><div class="s">Change the key, chart and details</div></div></div>
        <div class="item tap" id="mReset"><div class="main"><div class="t">Reset text size</div></div></div>
        ${set ? '' : '<div class="item tap" id="mAdd"><div class="main"><div class="t">Add to a set…</div></div></div>'}
        <div class="item tap" id="mExport"><div class="main"><div class="t">Export as ChordPro (.cho)</div></div></div>
      </div></div>`, sh => {
    const stars = { rating: song.rating || 0, starColor: starColorOf(song) };
    bindStarPicker($('#mStars', sh), stars, () => { Object.assign(song, stars); save(); draw(); });
    $('#mEdit', sh).onclick = () => go('/edit/' + song.id);
    $('#mReset', sh).onclick = () => { song.fontSize = null; save(); closeSheet(); draw(); };
    if ($('#mAdd', sh)) $('#mAdd', sh).onclick = () => addToSetSheet(song);
    $('#mExport', sh).onclick = () => download(safeName(song.title) + '.cho', toChordPro(song));
  });
  draw();
  requestWake();
}
function addToSetSheet(song) {
  const active = S.sets.filter(s => !s.archived);
  openSheet(`<header><h3>Add to set</h3><button class="btn" data-close>Cancel</button></header><div class="body">
    ${active.length ? '<div class="list">' + active.map(s => `<div class="item tap" data-id="${s.id}"><div class="main"><div class="t">${esc(s.name)}</div><div class="s">${s.songIds.length} songs</div></div></div>`).join('') + '</div>' : '<div class="empty">No active sets. Make one in the Sets tab.</div>'}
    </div>`, sh => sh.addEventListener('click', e => {
    const r = e.target.closest('.item'); if (!r) return;
    const st = setById(r.dataset.id); st.songIds.push(song.id); save(); closeSheet(); toast('Added to ' + st.name);
  }));
}
addEventListener('resize', () => { if (perf && perf.layout) { clearTimeout(perf.rt); perf.rt = setTimeout(perf.layout, 120); } });

/* ---- Bluetooth pedal / keyboard ---- */
let pedalLearn = null;
document.addEventListener('keydown', e => {
  const tag = (e.target.tagName || '').toLowerCase();
  if (pedalLearn) { e.preventDefault(); pedalLearn(e.key); return; }
  const tst = $('#pedalTest'); if (tst) tst.textContent = `Pedal sent: ${e.key === ' ' ? 'Space' : e.key}`;
  if (['input', 'textarea', 'select'].includes(tag) || !perf || !$('#overlay').hidden) return;
  if (S.settings.pedalNext.includes(e.key)) { e.preventDefault(); perf.next(); }
  else if (S.settings.pedalPrev.includes(e.key)) { e.preventDefault(); perf.prev(); }
});

/* ================= sets ================= */
function viewSets() {
  const active = S.sets.filter(s => !s.archived).sort((a, b) => (b.date || '').localeCompare(a.date || '') || b.created - a.created);
  const archived = S.sets.filter(s => s.archived).sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  const sel = ui.setSelect; // null, or a Set of chosen set ids while picking several
  const rows = list => '<div class="list">' + list.map(s => `<div class="item tap" data-id="${s.id}">
      ${sel ? `<span class="check ${sel.has(s.id) ? 'on' : ''}">${sel.has(s.id) ? '✓' : ''}</span>` : ''}
      <div class="main"><div class="t">${esc(s.name)}</div><div class="s">${esc(s.date || '')} ${s.band ? `<span class="tag">${esc(s.band)}</span>` : ''} · ${s.songIds.length} songs</div></div>
      ${sel ? '' : `<button class="btn small" data-toggle="${s.id}">${s.archived ? 'Unarchive' : 'Archive'}</button><div class="muted">›</div>`}</div>`).join('') + '</div>';
  const pickedActive = sel ? active.filter(s => sel.has(s.id)).length : 0;
  const pickedArchived = sel ? archived.filter(s => sel.has(s.id)).length : 0;
  const actions = sel
    ? `<button class="btn primary" id="selDone">Done</button>`
    : `<button class="btn" id="selStart" ${S.sets.length ? '' : 'disabled'}>Select</button><button class="btn primary" id="newSet">+ New set</button>`;
  const selBar = sel ? `<div class="card"><div class="row">
      <span style="flex:1">${sel.size ? `${sel.size} selected` : 'Tap sets to select them.'}</span>
      <button class="btn" id="selArch" ${pickedActive ? '' : 'disabled'}>Archive${pickedActive ? ' ' + pickedActive : ''}</button>
      <button class="btn" id="selUnarch" ${pickedArchived ? '' : 'disabled'}>Unarchive${pickedArchived ? ' ' + pickedArchived : ''}</button></div></div>` : '';
  const showArch = ui.showArchived;
  $('#app').innerHTML = shell('sets', 'Sets', actions,
    `${selBar}
     ${sel && active.length ? `<h2 class="row"><span style="flex:1">Active sets</span><button class="btn small" id="allActive">Select all</button></h2>` : ''}
     ${active.length ? rows(active) : '<div class="empty">No active sets. Tap "+ New set" to build one.</div>'}
     <h2 class="row"><button class="btn" id="arch">${showArch ? 'Hide' : 'Show'} archived sets (${archived.length})</button>
       ${sel && showArch && archived.length ? '<span style="flex:1"></span><button class="btn small" id="allArch">Select all</button>' : ''}</h2>
     ${showArch ? (archived.length ? rows(archived) : '<div class="empty">No archived sets.</div>') : ''}`);
  const setArchived = (ids, value) => { S.sets.forEach(s => { if (ids.has(s.id)) s.archived = value; }); save(); };
  if (sel) {
    $('#selDone').onclick = () => { ui.setSelect = null; viewSets(); };
    const pickAll = list => { const all = list.every(s => sel.has(s.id)); list.forEach(s => (all ? sel.delete(s.id) : sel.add(s.id))); viewSets(); };
    if ($('#allActive')) $('#allActive').onclick = () => pickAll(active);
    if ($('#allArch')) $('#allArch').onclick = () => pickAll(archived);
    $('#selArch').onclick = () => {
      const ids = new Set(active.filter(s => sel.has(s.id)).map(s => s.id));
      setArchived(ids, true); ui.setSelect = null; toast(`Archived ${ids.size} set${ids.size === 1 ? '' : 's'}`); viewSets();
    };
    $('#selUnarch').onclick = () => {
      const ids = new Set(archived.filter(s => sel.has(s.id)).map(s => s.id));
      setArchived(ids, false); ui.setSelect = null; toast(`Unarchived ${ids.size} set${ids.size === 1 ? '' : 's'}`); viewSets();
    };
  } else {
    $('#newSet').onclick = () => {
      const st = { id: uid(), name: 'New set', date: new Date().toISOString().slice(0, 10), band: '', songIds: [], archived: false, created: Date.now() };
      S.sets.push(st); save(); ui.setEdit = st.id; go('/set/' + st.id);
    };
    $('#selStart').onclick = () => { ui.setSelect = new Set(); viewSets(); };
  }
  $('#arch').onclick = () => { ui.showArchived = !ui.showArchived; viewSets(); };
  $$('.item').forEach(r => (r.onclick = e => {
    const id = r.dataset.id;
    if (sel) { if (sel.has(id)) sel.delete(id); else sel.add(id); return viewSets(); }
    if (e.target.closest('[data-toggle]')) {
      const st = setById(id); st.archived = !st.archived; save();
      toast(`${st.archived ? 'Archived' : 'Unarchived'} "${st.name}"`); return viewSets();
    }
    go('/set/' + id);
  }));
}
function viewSet(id) {
  const st = setById(id); if (!st) return go('/sets');
  st.songIds = st.songIds.filter(x => songById(x));
  // A set is read-only unless Edit is on, so nothing can be reordered or removed by accident on stage.
  const editing = ui.setEdit === st.id;
  $('#app').innerHTML = shell('sets', editing ? 'Editing set' : st.archived ? 'Archived set' : 'Set',
    editing
      ? `<button class="btn" id="archive">${st.archived ? 'Unarchive' : 'Archive'}</button><button class="btn primary" id="done">Done</button>`
      : `<button class="btn" id="edit">Edit</button><button class="btn primary" id="play" ${st.songIds.length ? '' : 'disabled'}>▶ Play set</button>`,
    (editing ? `<div class="grid">
      <label class="field wide">Set name<input type="text" id="name" value="${esc(st.name)}"></label>
      <label class="field">Date<input type="date" id="date" value="${esc(st.date || '')}"></label>
      <label class="field">Band situation<select id="band"><option value="">(any)</option>${S.tags.map(t => `<option ${st.band === t ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>
    </div>` : `<div class="setinfo"><div class="setname">${esc(st.name)}</div>${st.date || st.band ? `<div class="s">${esc(st.date || '')}${st.band ? (st.date ? ' · ' : '') + `<span class="tag">${esc(st.band)}</span>` : ''}</div>` : ''}</div>`) +
    `<h2 class="row"><span style="flex:1" id="cnt"></span>${editing ? '<button class="btn" id="add">+ Add songs</button>' : ''}</h2>
    <div id="songs"></div>
    <h2>Set actions</h2>
    <div class="row"><button class="btn" id="dup">Duplicate as new set</button><button class="btn" id="exp">Export set</button>
      ${editing ? '<button class="btn danger" id="del">Delete set</button>' : ''}</div>
    ${editing ? '' : '<p class="muted">Tap Edit to rename, add, remove or reorder songs.</p>'}`);
  const drawSongs = () => {
    $('#songs').innerHTML = st.songIds.length ? '<div class="list">' + st.songIds.map((sid, i) => {
      const s = songById(sid);
      return `<div class="item${editing ? '' : ' tap'}" data-i="${i}" ${editing ? '' : `data-play="${i}"`}><span class="num">${i + 1}</span>
        <div class="main"><div class="t">${esc(s.title)}</div><div class="s">${esc(s.artist || '')} ${tagBadges(s.tags)}</div></div>
        ${starsHtml(s)}<div class="key">${esc(displayKey(s, s.transpose || 0))}</div>
        ${editing ? `<button class="btn icon small" data-up="${i}" ${i ? '' : 'disabled'}>▲</button>
        <button class="btn icon small" data-down="${i}" ${i < st.songIds.length - 1 ? '' : 'disabled'}>▼</button>
        <button class="btn icon small danger" data-rm="${i}">✕</button>` : '<div class="muted">›</div>'}</div>`;
    }).join('') + '</div>' : `<div class="empty">${editing ? 'No songs yet. Tap "+ Add songs".' : 'No songs yet. Tap Edit to add some.'}</div>`;
    if ($('#play')) $('#play').disabled = !st.songIds.length;
    $('#cnt').textContent = `${st.songIds.length} song${st.songIds.length === 1 ? '' : 's'}`;
  };
  drawSongs();
  $('#songs').onclick = e => {
    const t = e.target.closest('[data-up],[data-down],[data-rm],[data-play]'); if (!t) return;
    if (t.dataset.play != null) return go(`/play/${st.id}/${t.dataset.play}`);
    if (!editing) return;
    const ids = st.songIds;
    if (t.dataset.up != null) { const i = +t.dataset.up; [ids[i - 1], ids[i]] = [ids[i], ids[i - 1]]; }
    if (t.dataset.down != null) { const i = +t.dataset.down; [ids[i + 1], ids[i]] = [ids[i], ids[i + 1]]; }
    if (t.dataset.rm != null) ids.splice(+t.dataset.rm, 1);
    save(); drawSongs();
  };
  $('#dup').onclick = () => {
    const copy = { ...st, id: uid(), name: st.name + ' (copy)', songIds: [...st.songIds], archived: false, created: Date.now(), date: new Date().toISOString().slice(0, 10) };
    S.sets.push(copy); save(); ui.setEdit = copy.id; go('/set/' + copy.id);
  };
  $('#exp').onclick = () => download(safeName(st.name) + '.txt',
    `${st.name}\n${st.date || ''}${st.band ? ' · ' + st.band : ''}\n\n` + st.songIds.map((sid, i) => { const s = songById(sid); return `${i + 1}. ${s.title}${s.key ? ' (' + displayKey(s, s.transpose || 0) + ')' : ''}`; }).join('\n'));
  if (!editing) {
    $('#edit').onclick = () => { ui.setEdit = st.id; viewSet(id); };
    $('#play').onclick = () => go(`/play/${st.id}/0`);
    return;
  }
  $('#done').onclick = () => { if (!st.name.trim()) { st.name = 'Untitled set'; save(); } ui.setEdit = null; viewSet(id); };
  $('#name').oninput = e => { st.name = e.target.value; save(); };
  $('#date').onchange = e => { st.date = e.target.value; save(); };
  $('#band').onchange = e => { st.band = e.target.value; save(); };
  $('#add').onclick = () => songPicker(st, drawSongs);
  $('#archive').onclick = () => { st.archived = !st.archived; save(); toast(st.archived ? 'Set archived' : 'Set unarchived'); viewSet(id); };
  $('#del').onclick = () => { if (confirm(`Delete set "${st.name}"? Songs are kept.`)) { S.sets = S.sets.filter(x => x.id !== st.id); ui.setEdit = null; save(); go('/sets'); } };
}
function songPicker(st, done) {
  let q = '', tag = st.band || null;
  const picked = new Set();
  openSheet(`<header><h3>Add songs</h3><button class="btn" data-close>Cancel</button><button class="btn primary" id="pAdd">Add</button></header>
    <div class="body"><input type="search" id="pq" placeholder="Search songs" style="width:100%"><div id="pchips"></div><div id="plist"></div></div>`, sh => {
    const draw = () => {
      $('#pchips', sh).innerHTML = tagChips(tag, false);
      const list = S.songs.filter(s => (!tag || s.tags.includes(tag)) && (!q || (s.title + ' ' + s.artist).toLowerCase().includes(q))).sort(byTitle);
      $('#plist', sh).innerHTML = list.length ? '<div class="list">' + list.map(s => `<div class="item tap" data-id="${s.id}">
        <span class="check ${picked.has(s.id) ? 'on' : ''}">${picked.has(s.id) ? '✓' : ''}</span>
        <div class="main"><div class="t">${esc(s.title)}</div><div class="s">${esc(s.artist || '')} ${st.songIds.includes(s.id) ? '· already in set' : ''}</div></div>
        ${starsHtml(s)}<div class="key">${esc(displayKey(s, s.transpose || 0))}</div></div>`).join('') + '</div>' : '<div class="empty">No matching songs.</div>';
      $('#pAdd', sh).textContent = picked.size ? `Add ${picked.size}` : 'Add';
    };
    draw();
    $('#pq', sh).oninput = e => { q = e.target.value.toLowerCase(); draw(); };
    $('#pchips', sh).onclick = e => { const c = e.target.closest('.chip'); if (c) { tag = c.dataset.tag || null; draw(); } };
    $('#plist', sh).onclick = e => { const r = e.target.closest('.item'); if (!r) return; picked.has(r.dataset.id) ? picked.delete(r.dataset.id) : picked.add(r.dataset.id); draw(); };
    $('#pAdd', sh).onclick = () => { st.songIds.push(...picked); save(); closeSheet(); done(); };
  });
}

/* ================= import ================= */
function viewImport() {
  const tags = [];
  $('#app').innerHTML = shell('import', 'Import', '',
    `<div class="card"><b>From OnSong:</b> in OnSong make a backup (Utilities › Backup) and save it to Files, then pick the <code>.backup</code> file here.
      Songs, topics (as tags) and sets are added to what's already in ChartStand. Songs you already have are skipped.
      <div class="row" style="margin-top:10px"><label class="btn primary">Choose OnSong backup<input type="file" id="osb" hidden></label><span id="osbStatus" class="muted"></span></div></div>
    <div class="card"><b>From a web page:</b> in Safari, select the chords and lyrics on the page, tap Copy, then come back here and tap <b>Paste</b>.
      Chords written above the lyrics are converted automatically.</div>
    <div class="row"><button class="btn primary" id="paste">Paste from clipboard</button><button class="btn" id="clear">Clear</button></div>
    <textarea id="src" placeholder="…or paste / type the song here" spellcheck="false" autocapitalize="off" autocorrect="off" style="margin-top:10px;min-height:220px"></textarea>
    <div class="grid" style="margin-top:10px">
      <label class="field wide">Title<input type="text" id="title"></label>
      <label class="field wide">Artist<input type="text" id="artist"></label>
      <label class="field">Key<input type="text" id="key"></label>
    </div>
    <h2>Tags for imported songs</h2>${tagPicker(tags)}
    <div class="row" style="margin-top:12px"><button class="btn primary" id="saveOne">Save song</button><button class="btn" id="saveEdit">Save and edit</button></div>
    <div id="pv"></div>
    <h2>Import files</h2>
    <p class="muted">ChordPro (.cho, .chopro, .crd, .pro), OnSong (.onsong) or plain text (.txt) files, many at once. The tags chosen above are added to every imported song.</p>
    <input type="file" id="files" multiple accept=".txt,.cho,.chopro,.chordpro,.crd,.pro,.onsong,text/plain">`);
  bindTagPicker(tags);
  let parsed = null;
  const reparse = () => {
    const txt = $('#src').value;
    if (!txt.trim()) { $('#pv').innerHTML = ''; parsed = null; return; }
    parsed = parseSongText(txt);
    $('#title').value = parsed.title; $('#artist').value = parsed.artist; $('#key').value = parsed.key;
    $('#pv').innerHTML = `<h2>Preview</h2><div class="preview chart">${renderChart(newSong(parsed), 0)}</div>`;
  };
  $('#src').addEventListener('input', () => { clearTimeout(reparse.t); reparse.t = setTimeout(reparse, 300); });
  $('#paste').onclick = async () => {
    try { $('#src').value = await navigator.clipboard.readText(); reparse(); }
    catch (e) { toast('Tap in the box and paste instead'); $('#src').focus(); }
  };
  $('#clear').onclick = () => { $('#src').value = ''; reparse(); };
  const commit = () => {
    if (!parsed) reparse(); if (!parsed) { toast('Nothing to import'); return null; }
    const s = newSong({ ...parsed, title: $('#title').value.trim() || parsed.title, artist: $('#artist').value.trim(), key: $('#key').value.trim(),
      tags: [...new Set([...tags, ...parsed.tags.filter(t => S.tags.includes(t))])] });
    S.songs.push(s); save(); return s;
  };
  $('#saveOne').onclick = () => { const s = commit(); if (s) { toast(`Saved "${s.title}"`); $('#src').value = ''; reparse(); $('#title').value = $('#artist').value = $('#key').value = ''; } };
  $('#saveEdit').onclick = () => { const s = commit(); if (s) go('/edit/' + s.id); };
  $('#osb').onchange = async e => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    const status = $('#osbStatus');
    try { importOnSongBackup(await readOnSongBackup(f, m => (status.textContent = m))); status.textContent = ''; }
    catch (err) { status.textContent = ''; toast('Could not read backup: ' + err.message); console.error(err); }
  };
  $('#files').onchange = async e => {
    let n = 0;
    for (const file of e.target.files) {
      const p = parseSongText(await file.text(), file.name);
      S.songs.push(newSong({ ...p, tags: [...new Set([...tags, ...p.tags.filter(t => S.tags.includes(t))])] })); n++;
    }
    save(); toast(`Imported ${n} song${n === 1 ? '' : 's'}`); e.target.value = '';
  };
}

function importOnSongBackup(data) {
  const norm = x => (x || '').toLowerCase().replace(/\s+/g, ' ').trim();
  const have = new Map(S.songs.map(s => [norm(s.title) + '|' + norm(s.artist), s]));
  const dupes = data.songs.filter(s => have.has(norm(s.title) + '|' + norm(s.artist)));
  // Songs already here get their OnSong stars if they have none yet.
  const starFill = dupes.filter(s => s.rating && !have.get(norm(s.title) + '|' + norm(s.artist)).rating);
  const starredN = data.songs.filter(s => s.rating).length;
  const tagCounts = {};
  data.songs.forEach(s => s.tags.forEach(t => (tagCounts[t] = (tagCounts[t] || 0) + 1)));
  // OnSong set folders become each set's band situation (and are offered as tags too).
  data.sets.forEach(s => { if (s.folder && !(s.folder in tagCounts)) tagCounts[s.folder] = 0; });
  const tagNames = Object.keys(tagCounts).sort((a, b) => tagCounts[b] - tagCounts[a]);
  const haveSets = new Set(S.sets.map(s => norm(s.name) + '|' + (s.date || '')));
  const newSets = data.sets.filter(s => s.items.length && !haveSets.has(norm(s.name) + '|' + (s.date || '')));
  const archivedN = newSets.filter(s => s.archived).length;
  if (!data.songs.length) {
    openSheet(`<header><h3>OnSong backup</h3><button class="btn" data-close>Close</button></header><div class="body">
      <p>No songs were found in this file.</p><button class="btn" id="rep">Download a report for Claude</button></div>`,
      sh => ($('#rep', sh).onclick = () => download('onsong-import-report.json', JSON.stringify(data.report, null, 1), 'application/json')));
    return;
  }
  openSheet(`<header><h3>OnSong backup</h3><button class="btn" data-close>Cancel</button><button class="btn primary" id="go">Import</button></header><div class="body">
    <p><b>${data.songs.length - dupes.length}</b> new songs${dupes.length ? ` (${dupes.length} you already have will be skipped)` : ''}.<br>
    ${starredN ? `<b>${starredN}</b> songs have an OnSong star${starFill.length ? `, and ${starFill.length} songs you already have will get theirs` : ''}.<br>` : ''}
    <b>${newSets.length}</b> sets${archivedN ? `, ${archivedN} of them archived` : ''}${data.sets.length - newSets.length ? ` (${data.sets.length - newSets.length} empty or already here, skipped)` : ''}.</p>
    ${tagNames.length ? `<h2>Topics to bring in as tags</h2><p class="muted" style="margin-top:-4px">Tap to leave a topic out.</p>
      <div class="chips" id="ttags">${tagNames.map(t => `<button class="chip on" data-tag="${esc(t)}">${esc(t)}${tagCounts[t] ? ' · ' + tagCounts[t] : ' · set folder'}</button>`).join('')}</div>` : '<p class="muted">No topics were found on these songs.</p>'}
    <label class="row" style="margin-top:12px"><input type="checkbox" id="oldArch"> Also archive sets dated before today</label>
    <p style="margin-top:14px"><button class="btn small" id="rep">Download import report</button> <span class="muted">(table names only, for troubleshooting)</span></p></div>`, sh => {
    const keep = new Set(tagNames);
    $('#ttags', sh) && ($('#ttags', sh).onclick = e => { const c = e.target.closest('.chip'); if (!c) return; const t = c.dataset.tag; keep.has(t) ? keep.delete(t) : keep.add(t); c.classList.toggle('on'); });
    $('#rep', sh).onclick = () => download('onsong-import-report.json', JSON.stringify(data.report, null, 1), 'application/json');
    $('#go', sh).onclick = () => {
      const lowerTags = new Map(S.tags.map(t => [t.toLowerCase(), t]));
      const mapTag = t => { const k = t.toLowerCase(); if (!lowerTags.has(k)) { S.tags.push(t); lowerTags.set(k, t); } return lowerTags.get(k); };
      const idMap = new Map(); let added = 0, starred = 0;
      for (const s of data.songs) {
        const existing = have.get(norm(s.title) + '|' + norm(s.artist));
        if (existing) {
          if (s.rating && !existing.rating) { existing.rating = s.rating; existing.starColor = s.starColor; starred++; }
          idMap.set(s.srcId, existing.id); continue;
        }
        const { srcId, ...fields } = s;
        const song = newSong({ ...fields, tags: [...new Set(s.tags.filter(t => keep.has(t)).map(mapTag))] });
        // Songs that share a title inside one backup are separate OnSong charts, so all of them come in.
        S.songs.push(song); idMap.set(srcId, song.id); added++;
      }
      const today = new Date().toISOString().slice(0, 10), archOld = $('#oldArch', sh).checked;
      for (const st of newSets) {
        S.sets.push({ id: uid(), name: st.name, date: st.date, band: st.folder && keep.has(st.folder) ? mapTag(st.folder) : '', created: Date.now(),
          archived: st.archived || (archOld && st.date && st.date < today),
          songIds: st.items.map(it => idMap.get(it.songId)).filter(Boolean) });
      }
      save(); closeSheet(); toast(`Imported ${added} songs and ${newSets.length} sets` + (starred ? `, stars added to ${starred} songs` : '')); go('/library');
    };
  });
}

/* ================= settings ================= */
function viewSettings() {
  const st = S.settings;
  const keyName = k => k === ' ' ? 'Space' : k;
  $('#app').innerHTML = shell('settings', 'Settings', '',
    `<div class="card"><div class="grid">
      <label class="field">Theme<select id="theme"><option value="dark">Dark (stage)</option><option value="light">Light</option><option value="sepia">Sepia</option></select></label>
      <label class="field">Columns<select id="cols"><option value="auto">Auto (2 in landscape)</option><option value="1">1</option><option value="2">2</option></select></label>
    </div></div>
    <h2>Chart formatting</h2>
    <div class="card fmtcard"><div id="fmtBox"></div><div class="preview chart" id="fmtPreview"></div></div>
    <h2>Bluetooth page-turn pedal</h2>
    <div class="card">
      <p class="muted" style="margin-top:0">Pair the pedal in iPad Settings › Bluetooth, set it to its keyboard / arrow-key mode, then press it here to test.
      At the end of a song in a set, "next" moves to the next song. Tapping the left or right side of the chart also turns pages.</p>
      <div class="pedaltest" id="pedalTest">Press your pedal…</div>
      <p>Next page: <b>${st.pedalNext.map(keyName).join(', ')}</b><br>Previous page: <b>${st.pedalPrev.map(keyName).join(', ')}</b></p>
      <div class="row"><button class="btn" id="learnNext">Learn "next" pedal</button><button class="btn" id="learnPrev">Learn "previous" pedal</button><button class="btn" id="resetPedal">Reset to defaults</button></div>
    </div>
    <h2>Tags and band situations</h2>
    <div class="list" id="tagList">${S.tags.map((t, i) => `<div class="item"><div class="main"><div class="t">${esc(t)}</div><div class="s">${S.songs.filter(s => s.tags.includes(t)).length} songs</div></div>
      <button class="btn small" data-ren="${i}">Rename</button><button class="btn small danger" data-del="${i}">Delete</button></div>`).join('')}</div>
    <div class="row" style="margin-top:8px"><button class="btn" id="addTag2">+ Add tag</button></div>
    <h2>Backup</h2>
    <div class="card"><p class="muted" style="margin-top:0">Your songs live only on this iPad. Make a backup now and then and save it to Files or iCloud Drive.
      ${S.songs.length} songs, ${S.sets.length} sets.</p>
      <div class="row"><button class="btn primary" id="backup">Download backup</button>
      <label class="btn">Restore backup<input type="file" id="restore" accept=".json,application/json" hidden></label>
      <button class="btn" id="exportAll">Export all as ChordPro</button></div></div>
    <p class="muted" style="text-align:center;margin-top:24px">ChartStand version ${APP_VERSION}</p>`);
  $('#theme').value = st.theme; $('#cols').value = st.columns;
  $('#theme').onchange = e => { st.theme = e.target.value; applyTheme(); save(); };
  const fmtPreview = () => { $('#fmtPreview').innerHTML = renderChart({ body: FORMAT_SAMPLE, key: 'G' }, 0); };
  bindFormatControls($('#fmtBox'), null, fmtPreview); fmtPreview();
  $('#cols').onchange = e => { st.columns = e.target.value; save(); };
  const learn = which => {
    $('#pedalTest').textContent = `Press the pedal for "${which}" now…`;
    pedalLearn = key => {
      pedalLearn = null;
      const other = which === 'next' ? 'pedalPrev' : 'pedalNext';
      st[other] = st[other].filter(k => k !== key);
      st[which === 'next' ? 'pedalNext' : 'pedalPrev'] = [key];
      save(); viewSettings(); toast(`"${which}" is now ${keyName(key)}`);
    };
  };
  $('#learnNext').onclick = () => learn('next');
  $('#learnPrev').onclick = () => learn('previous');
  $('#resetPedal').onclick = () => { st.pedalNext = [...DEFAULT_SETTINGS.pedalNext]; st.pedalPrev = [...DEFAULT_SETTINGS.pedalPrev]; save(); viewSettings(); };
  $('#tagList').onclick = e => {
    const r = e.target.closest('[data-ren]'), d = e.target.closest('[data-del]');
    if (r) {
      const old = S.tags[+r.dataset.ren], nu = (prompt('Rename tag', old) || '').trim();
      if (!nu || nu === old) return;
      S.tags[+r.dataset.ren] = nu;
      S.songs.forEach(s => (s.tags = [...new Set(s.tags.map(t => (t === old ? nu : t)))]));
      S.sets.forEach(s => { if (s.band === old) s.band = nu; });
      save(); viewSettings();
    } else if (d) {
      const t = S.tags[+d.dataset.del];
      if (!confirm(`Delete tag "${t}"? It is removed from songs, the songs stay.`)) return;
      S.tags.splice(+d.dataset.del, 1);
      S.songs.forEach(s => (s.tags = s.tags.filter(x => x !== t)));
      save(); viewSettings();
    }
  };
  $('#addTag2').onclick = () => { const t = (prompt('New tag name') || '').trim(); if (t && !S.tags.includes(t)) { S.tags.push(t); save(); viewSettings(); } };
  $('#backup').onclick = () => download(`ChartStand-backup-${new Date().toISOString().slice(0, 10)}.json`,
    JSON.stringify({ app: 'ChartStand', version: 1, exported: new Date().toISOString(), songs: S.songs, sets: S.sets, tags: S.tags, settings: S.settings }, null, 1), 'application/json');
  $('#restore').onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    try {
      const data = JSON.parse(await f.text());
      if (!Array.isArray(data.songs)) throw new Error('not a ChartStand backup');
      const mode = confirm(`Backup has ${data.songs.length} songs and ${(data.sets || []).length} sets.\n\nOK = merge into this iPad (keeps current songs)\nCancel = choose replace instead`);
      if (!mode && !confirm('Replace ALL songs and sets on this iPad with the backup?')) return;
      if (mode) {
        const have = new Set(S.songs.map(s => s.id)), haveSets = new Set(S.sets.map(s => s.id));
        S.songs.push(...data.songs.filter(s => !have.has(s.id)));
        S.sets.push(...(data.sets || []).filter(s => !haveSets.has(s.id)));
        S.tags = [...new Set([...S.tags, ...(data.tags || [])])];
      } else { S.songs = data.songs; S.sets = data.sets || []; S.tags = data.tags || [...DEFAULT_TAGS]; }
      save(); toast('Backup restored'); viewSettings();
    } catch (err) { toast('Could not read backup: ' + err.message); }
  };
  $('#exportAll').onclick = () => download('ChartStand-songs.cho', S.songs.slice().sort(byTitle).map(toChordPro).join('\n\n{new_song}\n'));
}

/* ================= sheet / theme / boot ================= */
function openSheet(html, bind) {
  const o = $('#overlay');
  o.innerHTML = `<div class="sheet">${html}</div>`; o.hidden = false;
  o.onclick = e => { if (e.target === o || e.target.closest('[data-close]')) closeSheet(); };
  bind && bind($('.sheet', o));
}
function closeSheet() { const o = $('#overlay'); if (o) { o.hidden = true; o.innerHTML = ''; } }
function applyTheme() { document.body.className = S.settings.theme === 'dark' ? '' : S.settings.theme; }

function seedIfEmpty() {
  if (S.songs.length) return;
  S.songs.push(newSong({ title: 'Welcome to ChartStand', artist: 'Sample song', key: 'G', tags: ['Solo'], body:
`Verse 1:
[G]This is a sample [C]chart, you can [G]delete it any [D]time
[G]In Edit song the [C]chords sit over the [D]words, like [G]here

Chorus:
[C]Change the key in [G]Edit song, it [D]stays where you [Em]put it
[C]Step on your pedal to [D]turn the page for [G]me

Bridge:
[Em] [C] [G] [D]
{c: Tap the middle of the chart to hide the toolbar}` }));
  save();
}

(async function boot() {
  try { await load(); } catch (e) { document.body.innerHTML = '<p style="padding:20px">Storage is unavailable: ' + esc(e.message) + '</p>'; return; }
  applyTheme(); seedIfEmpty();
  addEventListener('hashchange', route); route();
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
})();
