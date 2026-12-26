/* ChartStand: import an OnSong backup (.backup / .zip).
   An OnSong backup is a ZIP archive holding an OnSong.sqlite3 database and/or loose song files.
   The database schema isn't published, so tables and columns are found by name at run time. */
'use strict';

/* ---------- ZIP reader (stored + deflate) ---------- */
async function unzip(buf) {
  const dv = new DataView(buf), u8 = new Uint8Array(buf);
  let eocd = -1;
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 70000); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('this is not a ZIP/backup file');
  let count = dv.getUint16(eocd + 10, true), cdOff = dv.getUint32(eocd + 16, true);
  if (cdOff === 0xffffffff || count === 0xffff) { // ZIP64
    const loc = eocd - 20;
    if (dv.getUint32(loc, true) === 0x07064b50) {
      const z64 = Number(dv.getBigUint64(loc + 8, true));
      count = Number(dv.getBigUint64(z64 + 32, true)); cdOff = Number(dv.getBigUint64(z64 + 48, true));
    }
  }
  const entries = []; let p = cdOff;
  for (let n = 0; n < count && dv.getUint32(p, true) === 0x02014b50; n++) {
    const method = dv.getUint16(p + 10, true), flags = dv.getUint16(p + 8, true);
    let csize = dv.getUint32(p + 20, true), usize = dv.getUint32(p + 24, true);
    const nlen = dv.getUint16(p + 28, true), xlen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true);
    let lho = dv.getUint32(p + 42, true);
    const nameBytes = u8.subarray(p + 46, p + 46 + nlen);
    const name = new TextDecoder(flags & 0x800 ? 'utf-8' : 'utf-8').decode(nameBytes);
    // ZIP64 extra field
    let x = p + 46 + nlen; const xend = x + xlen;
    while (x + 4 <= xend) {
      const id = dv.getUint16(x, true), sz = dv.getUint16(x + 2, true); let q = x + 4;
      if (id === 1) {
        if (usize === 0xffffffff) { usize = Number(dv.getBigUint64(q, true)); q += 8; }
        if (csize === 0xffffffff) { csize = Number(dv.getBigUint64(q, true)); q += 8; }
        if (lho === 0xffffffff) { lho = Number(dv.getBigUint64(q, true)); }
      }
      x += 4 + sz;
    }
    entries.push({ name, method, csize, usize, lho });
    p += 46 + nlen + xlen + clen;
  }
  for (const e of entries) {
    e.read = async () => {
      const start = e.lho + 30 + dv.getUint16(e.lho + 26, true) + dv.getUint16(e.lho + 28, true);
      const data = u8.subarray(start, start + e.csize);
      if (e.method === 0) return data;
      if (e.method === 8) {
        if (typeof DecompressionStream === 'undefined') throw new Error('this iPad needs iOS 16.4 or newer to open backups');
        const ds = new DecompressionStream('deflate-raw');
        const out = new Response(new Blob([data]).stream().pipeThrough(ds));
        return new Uint8Array(await out.arrayBuffer());
      }
      throw new Error(`unsupported compression in ${e.name}`);
    };
  }
  return entries;
}

function decodeText(bytes) {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
  catch (e) { try { return new TextDecoder('macintosh').decode(bytes); } catch (e2) { return new TextDecoder('utf-8').decode(bytes); } }
}

/* ---------- sql.js loader ---------- */
let sqlPromise = null;
function loadSql() {
  if (!sqlPromise) sqlPromise = new Promise((res, rej) => {
    const s = document.createElement('script'); s.src = 'lib/sql-wasm.js';
    s.onload = () => initSqlJs({ locateFile: f => 'lib/' + f }).then(res, rej);
    s.onerror = () => rej(new Error('could not load the database reader (open the app once while online)'));
    document.head.appendChild(s);
  });
  return sqlPromise;
}

/* ---------- read the OnSong database ---------- */
function rows(db, sql, params) {
  const st = db.prepare(sql); if (params) st.bind(params);
  const out = []; while (st.step()) out.push(st.getAsObject()); st.free(); return out;
}
const pickCol = (cols, ...cands) => {
  for (const c of cands) { const hit = cols.find(x => x.toLowerCase() === c.toLowerCase()); if (hit) return hit; }
  return null;
};
const truthy = v => v === 1 || v === '1' || v === true || v === 'true' || v === 'YES';
// OnSong keeps "archived" as the time it was archived (and "unarchived" as the time it was brought back).
const archivedFlag = (v, unarchived) => {
  if (typeof v === 'number' && v > 1) return !(typeof unarchived === 'number' && unarchived > v);
  return truthy(v);
};
// Semitone steps from one key to another, by root note only (OnSong may drop the "m").
function keySteps(from, to) {
  const root = k => { const m = /^\s*([A-G](?:#|b|♯|♭)?)/.exec(k || ''); return m ? NOTE_IX[normAcc(m[1])] : undefined; };
  const a = root(from), b = root(to);
  if (a === undefined || b === undefined || a === b) return 0;
  return (((b - a + 18) % 12) + 12) % 12 - 6;
}
function sqlDate(v) {
  if (v == null || v === '') return '';
  if (typeof v === 'number') {
    // Core Data stores seconds since 2001-01-01; Unix seconds are much larger.
    const ms = v > 1e12 ? v : v > 1e9 + 4e8 ? v * 1000 : (v + 978307200) * 1000;
    const d = new Date(ms); return isNaN(d) ? '' : d.toISOString().slice(0, 10);
  }
  const d = new Date(v); return isNaN(d) ? '' : d.toISOString().slice(0, 10);
}

function readOnSongDb(SQL, bytes) {
  const db = new SQL.Database(bytes);
  try {
    const tables = rows(db, "SELECT name FROM sqlite_master WHERE type='table'").map(r => r.name);
    const colsOf = t => rows(db, `PRAGMA table_info("${t}")`).map(r => r.name);
    const findTable = (...names) => tables.find(t => names.some(n => t.toLowerCase() === n.toLowerCase()));
    const report = { tables: Object.fromEntries(tables.map(t => [t, colsOf(t)])) };

    // Songs
    const songT = findTable('Song', 'Songs', 'ZSONG');
    if (!songT) throw new Error('no song table found in OnSong.sqlite3');
    const sc = colsOf(songT);
    const C = {
      id: pickCol(sc, 'ID', 'Z_PK', 'uuid', 'songID'), title: pickCol(sc, 'title', 'ZTITLE', 'name'),
      artist: pickCol(sc, 'byline', 'artist', 'ZBYLINE', 'ZARTIST'), key: pickCol(sc, 'key', 'ZKEY'),
      content: pickCol(sc, 'content', 'ZCONTENT', 'text', 'body'), tempo: pickCol(sc, 'tempo', 'ZTEMPO', 'bpm'),
      capo: pickCol(sc, 'capo', 'ZCAPO'), topics: pickCol(sc, 'topics', 'keywords', 'tags', 'ZTOPICS', 'ZKEYWORDS'),
      deleted: pickCol(sc, 'deleted', 'isDeleted', 'trashed', 'ZDELETED'),
      transposedKey: pickCol(sc, 'transposedKey', 'ZTRANSPOSEDKEY'),
      // OnSong's song icon (0 none, 1 star, 2 dot, 3 arrow, 4 check, 5 heart, 6 flag) and its color.
      mark: pickCol(sc, 'favorite', 'ZFAVORITE'), markColor: pickCol(sc, 'favoriteColor', 'ZFAVORITECOLOR'),
    };
    const songs = new Map();
    for (const r of rows(db, `SELECT * FROM "${songT}"`)) {
      if (C.deleted && truthy(r[C.deleted])) continue;
      const content = C.content ? r[C.content] : '';
      if (!content && !(C.title && r[C.title])) continue;
      songs.set(String(r[C.id]), {
        content: typeof content === 'string' ? content : content ? decodeText(content) : '',
        title: C.title ? r[C.title] || '' : '', artist: C.artist ? r[C.artist] || '' : '', key: C.key ? r[C.key] || '' : '',
        tempo: C.tempo && r[C.tempo] ? String(r[C.tempo]) : '', capo: C.capo ? parseInt(r[C.capo]) || 0 : 0,
        topics: C.topics && r[C.topics] ? String(r[C.topics]).split(/[,;\n]/).map(s => s.trim()).filter(Boolean) : [],
        transpose: C.key && C.transposedKey ? keySteps(r[C.key], r[C.transposedKey]) : 0,
        mark: C.mark ? parseInt(r[C.mark]) || 0 : 0, markColor: C.markColor ? r[C.markColor] || '' : '',
      });
    }

    // Books (OnSong's song groups, often one per band) come in as tags
    const bookT = findTable('OSBook', 'Book', 'Books'), bookSongT = findTable('OSBookSong', 'BookSong', 'BookSongs');
    if (bookT && bookSongT) {
      const bc = colsOf(bookT), bsc = colsOf(bookSongT);
      const bid = pickCol(bc, 'ID'), bname = pickCol(bc, 'name', 'title'), bdel = pickCol(bc, 'deleted');
      const bsBook = pickCol(bsc, 'bookID'), bsSong = pickCol(bsc, 'songID');
      if (bid && bname && bsBook && bsSong) {
        const books = new Map(rows(db, `SELECT * FROM "${bookT}"`).filter(r => !(bdel && truthy(r[bdel])))
          .map(r => [String(r[bid]), String(r[bname] || '').trim()]));
        for (const r of rows(db, `SELECT "${bsBook}" AS b, "${bsSong}" AS s FROM "${bookSongT}"`)) {
          const song = songs.get(String(r.s)), name = books.get(String(r.b));
          if (song && name && !song.topics.includes(name)) song.topics.push(name);
        }
      }
    }

    // Set folders: set ID -> folder name
    const folderOf = new Map();
    const folderT = findTable('SongSetFolder'), folderItemT = findTable('SongSetFolderItem');
    if (folderT && folderItemT) try {
      const names = new Map(rows(db, `SELECT "ID" AS i, "title" AS n FROM "${folderT}"`).map(r => [String(r.i), String(r.n || '').trim()]));
      for (const r of rows(db, `SELECT "folderID" AS f, "setID" AS s FROM "${folderItemT}"`)) {
        const n = names.get(String(r.f)); if (n) folderOf.set(String(r.s), n);
      }
    } catch (e) { report.folderError = e.message; }

    // Topics / tags via join tables
    for (const t of tables) {
      if (!/topic|tag|keyword|categor/i.test(t)) continue;
      const jc = colsOf(t);
      const songRef = jc.find(c => /^(z)?song(id)?$/i.test(c) || /songid$/i.test(c));
      const tagRef = jc.find(c => c !== songRef && /(topic|tag|keyword|categor)\w*id$|^z?(topic|tag|keyword|category)$/i.test(c));
      if (!songRef || !tagRef) continue;
      const tagT = tables.find(x => x !== t && /^(z)?(topic|tag|keyword|category)s?$/i.test(x));
      let names = null;
      if (tagT) {
        const tc = colsOf(tagT), tid = pickCol(tc, 'ID', 'Z_PK'), tname = pickCol(tc, 'title', 'name', 'ZTITLE', 'ZNAME');
        if (tid && tname) names = new Map(rows(db, `SELECT "${tid}" AS i, "${tname}" AS n FROM "${tagT}"`).map(r => [String(r.i), r.n]));
      }
      for (const r of rows(db, `SELECT "${songRef}" AS s, "${tagRef}" AS t FROM "${t}"`)) {
        const song = songs.get(String(r.s)); if (!song) continue;
        const name = names ? names.get(String(r.t)) : (typeof r.t === 'string' ? r.t : null);
        if (name && !song.topics.includes(name)) song.topics.push(String(name).trim());
      }
    }

    // Sets
    const sets = [];
    const setT = findTable('SongSet', 'SongSets', 'SetList', 'Setlist', 'ZSONGSET', 'Sets', 'Set');
    const itemT = findTable('SongSetItem', 'SongSetItems', 'SetListItem', 'ZSONGSETITEM', 'SetItem');
    if (setT && itemT) {
      const stc = colsOf(setT), itc = colsOf(itemT);
      const S_ = { id: pickCol(stc, 'ID', 'Z_PK', 'uuid'), title: pickCol(stc, 'title', 'name', 'ZTITLE'),
        date: pickCol(stc, 'date', 'dateTime', 'eventDate', 'scheduled', 'ZDATE', 'created', 'dateCreated'),
        archived: pickCol(stc, 'archived', 'isArchived', 'ZARCHIVED'), unarchived: pickCol(stc, 'unarchived'),
        deleted: pickCol(stc, 'deleted', 'isDeleted') };
      const I_ = { set: pickCol(itc, 'setID', 'songSetID', 'ZSET', 'ZSONGSET', 'set'), song: pickCol(itc, 'songID', 'ZSONG', 'song'),
        order: pickCol(itc, 'orderIndex', 'order', 'position', 'sortOrder', 'ZORDERINDEX', 'ID'), key: pickCol(itc, 'key', 'ZKEY') };
      if (S_.id && I_.set && I_.song) {
        for (const r of rows(db, `SELECT * FROM "${setT}"`)) {
          if (S_.deleted && truthy(r[S_.deleted])) continue;
          const items = rows(db, `SELECT * FROM "${itemT}" WHERE "${I_.set}" = ?${I_.order ? ` ORDER BY "${I_.order}"` : ''}`, [r[S_.id]])
            .map(it => ({ songId: String(it[I_.song]), key: I_.key ? it[I_.key] || '' : '' })).filter(it => songs.has(it.songId));
          sets.push({ name: (S_.title && r[S_.title]) || 'Imported set', date: S_.date ? sqlDate(r[S_.date]) : '',
            archived: S_.archived ? archivedFlag(r[S_.archived], S_.unarchived ? r[S_.unarchived] : null) : false,
            folder: folderOf.get(String(r[S_.id])) || '', items });
        }
      }
    }
    report.found = { songTable: songT, songCols: C, setTable: setT, itemTable: itemT };
    return { songs, sets, report };
  } finally { db.close(); }
}

// Some charts that came into OnSong from web pages still hold HTML escapes such as &amp;.
const unescapeHtml = t => t.replace(/&(amp|lt|gt|quot|#39|apos);/g, (m, e) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", apos: "'" }[e]));

// OnSong sometimes saves the chart's second line ("Intro", "Verse 1", a chord line, a note) as the artist.
function cleanArtist(a) {
  a = String(a || '').replace(/&amp;/g, '&').trim().replace(/^(as recorded )?by\s+/i, '');
  if (!a || a.length > 60 || !/[a-z]/i.test(a) || SECTION_RE.test(a) || isChordLine(a) || /^capo\b/i.test(a)) return '';
  return a;
}

/* ---------- main entry ---------- */
// Returns { songs: [{fields..., srcId}], sets: [{name,date,archived,items}], report }
// Nearest of ChartStand's star colors to an OnSong hex color. No color means OnSong's default orange.
function onsongStarColor(hex) {
  const m = /^#?([0-9a-f]{6})/i.exec(String(hex || '').trim());
  if (!m) return 'orange';
  const n = parseInt(m[1], 16), rgb = [n >> 16, (n >> 8) & 255, n & 255];
  const ref = { orange: [255, 149, 0], red: [255, 0, 0], yellow: [255, 255, 0], green: [0, 255, 0], blue: [0, 0, 255], fuchsia: [255, 0, 255] };
  let best = 'orange', bd = Infinity;
  for (const [k, v] of Object.entries(ref)) { const d = v.reduce((a, x, i) => a + (x - rgb[i]) ** 2, 0); if (d < bd) { bd = d; best = k; } }
  return best;
}

async function readOnSongBackup(file, onProgress = () => {}) {
  onProgress('Opening backup…');
  const entries = await unzip(await file.arrayBuffer());
  const dbEntry = entries.find(e => /(^|\/)OnSong\.sqlite3?$/i.test(e.name)) || entries.find(e => /\.sqlite3?$/i.test(e.name));
  const songs = [], sets = [];
  let report = { entries: entries.map(e => e.name).slice(0, 200) };
  if (dbEntry) {
    onProgress('Reading song database…');
    const SQL = await loadSql();
    const r = readOnSongDb(SQL, await dbEntry.read());
    report = { ...report, ...r.report };
    for (const [srcId, s] of r.songs) {
      const parsed = s.content ? parseSongText(unescapeHtml(s.content), s.title) : { title: s.title, artist: '', key: '', capo: 0, tempo: '', tags: [], body: '' };
      songs.push({ srcId, title: s.title || parsed.title, artist: cleanArtist(s.artist) || cleanArtist(parsed.artist), key: s.key || parsed.key,
        capo: s.capo || parsed.capo, tempo: s.tempo || parsed.tempo, body: parsed.body, transpose: s.transpose || 0,
        tags: [...new Set([...s.topics, ...parsed.tags])],
        // Any OnSong icon comes in as one star in the same color.
        rating: s.mark > 0 ? 1 : 0, starColor: onsongStarColor(s.markColor) });
    }
    sets.push(...r.sets);
  }
  // Loose song files (older backups, or files kept alongside the database)
  const loose = entries.filter(e => /\.(onsong|cho|chopro|chordpro|crd|pro|txt)$/i.test(e.name) && !/(^|\/)(__MACOSX|\.)/.test(e.name));
  if (!dbEntry || !songs.length) {
    let n = 0;
    for (const e of loose) {
      onProgress(`Reading song files… ${++n}/${loose.length}`);
      const name = e.name.split('/').pop();
      const p = parseSongText(decodeText(await e.read()), name);
      songs.push({ srcId: 'file:' + e.name, ...p });
    }
  }
  return { songs, sets, report };
}
