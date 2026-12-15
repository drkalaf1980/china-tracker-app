'use strict';
// Reads a shopping list from an Excel file (.xlsx) or a CSV file, with no extra packages.
// Gives back the rows of the first sheet, and the pictures found on each row:
//  - pictures floating over the cells (Insert > Picture)
//  - pictures placed inside a cell (Excel 365 "Place in cell", or IMAGE())
//  - pictures inside a cell from WPS Office (=DISPIMG(...))
const zlib = require('zlib');

const MAX_UNZIPPED = 150 * 1024 * 1024; // stop zip bombs

// ---------- zip ----------
function unzip(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('not_zip');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const entries = new Map();
  for (let n = 0; n < count && p + 46 <= buf.length && buf.readUInt32LE(p) === 0x02014b50; n++) {
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20), usize = buf.readUInt32LE(p + 24);
    const nlen = buf.readUInt16LE(p + 28), xlen = buf.readUInt16LE(p + 30), clen = buf.readUInt16LE(p + 32), off = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nlen).toString('utf8').replace(/\\/g, '/');
    entries.set(name.toLowerCase(), { name, method, csize, usize, off });
    p += 46 + nlen + xlen + clen;
  }
  let used = 0;
  const cache = new Map();
  const get = (name) => {
    const key = String(name || '').replace(/^\/+/, '').toLowerCase();
    if (cache.has(key)) return cache.get(key);
    const e = entries.get(key);
    if (!e || e.off + 30 > buf.length || buf.readUInt32LE(e.off) !== 0x04034b50) return null;
    const start = e.off + 30 + buf.readUInt16LE(e.off + 26) + buf.readUInt16LE(e.off + 28);
    const raw = buf.subarray(start, start + e.csize);
    let out;
    if (e.method === 0) out = raw;
    else if (e.method === 8) out = zlib.inflateRawSync(raw, { maxOutputLength: Math.max(1, MAX_UNZIPPED - used) });
    else return null;
    used += out.length;
    if (used > MAX_UNZIPPED) throw new Error('too_large');
    cache.set(key, out);
    return out;
  };
  return { get, text: (n) => { const b = get(n); return b ? b.toString('utf8') : null; }, has: (n) => entries.has(String(n).replace(/^\/+/, '').toLowerCase()) };
}

// ---------- tiny XML helpers (Office files are regular enough for this) ----------
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unesc = (s) => String(s).replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : (ENT[e] ?? m));
const attr = (tag, name) => { const m = new RegExp('\\s' + name + '="([^"]*)"').exec(tag); return m ? unesc(m[1]) : null; };
const tags = (xml, name) => xml.match(new RegExp('<(?:\\w+:)?' + name + '(?:\\s[^>]*)?(?:/>|>[\\s\\S]*?</(?:\\w+:)?' + name + '>)', 'g')) || [];
const textOf = (xml) => tags(xml.replace(/<(?:\w+:)?rPh\b[\s\S]*?<\/(?:\w+:)?rPh>/g, ''), 't').map(t => unesc(t.replace(/^<[^>]*>|<\/[^>]*>$/g, '').replace(/^<[^>]*\/>$/, ''))).join('');
const dirOf = (p) => p.includes('/') ? p.slice(0, p.lastIndexOf('/') + 1) : '';
function resolve(base, target) {
  if (target.startsWith('/')) return target.slice(1);
  const parts = (dirOf(base) + target).split('/'), out = [];
  for (const s of parts) { if (s === '..') out.pop(); else if (s !== '.' && s !== '') out.push(s); }
  return out.join('/');
}
// Relationship id -> file path, for one part
function rels(z, part) {
  const xml = z.text(dirOf(part) + '_rels/' + part.slice(dirOf(part).length) + '.rels');
  const map = {};
  if (xml) for (const r of tags(xml, 'Relationship')) { const id = attr(r, 'Id'), t = attr(r, 'Target'); if (id && t && attr(r, 'TargetMode') !== 'External') map[id] = { path: resolve(part, t), type: attr(r, 'Type') || '' }; }
  return map;
}
const colNum = (ref) => { const m = /^([A-Z]+)/.exec(ref || ''); let n = 0; if (m) for (const ch of m[1]) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };
const rowNum = (ref) => { const m = /(\d+)$/.exec(ref || ''); return m ? Number(m[1]) - 1 : -1; };

// ---------- xlsx ----------
function readXlsx(buf) {
  const z = unzip(buf);
  const wb = z.text('xl/workbook.xml');
  if (!wb) throw new Error('not_xlsx');
  const wbRels = rels(z, 'xl/workbook.xml');
  const sheets = tags(wb, 'sheet').filter(s => attr(s, 'state') !== 'hidden' && attr(s, 'state') !== 'veryHidden');
  const first = sheets[0] || tags(wb, 'sheet')[0];
  const sheetPath = (first && wbRels[attr(first, 'r:id')] || {}).path || 'xl/worksheets/sheet1.xml';
  const xml = z.text(sheetPath);
  if (!xml) throw new Error('no_sheet');

  const ssXml = z.text('xl/sharedStrings.xml');
  const shared = ssXml ? tags(ssXml, 'si').map(textOf) : [];

  const grid = []; // grid[row][col] = text
  const pics = new Map(); // row -> [{ col, buf }]
  const addPic = (r, c, path) => { const b = path && z.get(path); if (!b) return; if (!pics.has(r)) pics.set(r, []); pics.get(r).push({ col: c, buf: b }); };

  const inCell = inCellPictures(z);
  const wps = wpsPictures(z);
  let rIdx = -1;
  for (const row of tags(xml, 'row')) {
    const rAttr = attr(row.slice(0, row.indexOf('>') + 1), 'r');
    rIdx = rAttr ? Number(rAttr) - 1 : rIdx + 1;
    let cIdx = -1;
    for (const c of row.match(/<c\b[^>]*?(?:\/>|>[\s\S]*?<\/c>)/g) || []) {
      const open = c.slice(0, c.indexOf('>') + 1);
      const ref = attr(open, 'r');
      cIdx = ref ? colNum(ref) : cIdx + 1;
      const t = attr(open, 't'), vm = attr(open, 'vm');
      const v = /<v>([\s\S]*?)<\/v>/.exec(c), f = /<f[^>]*>([\s\S]*?)<\/f>/.exec(c);
      let val = '';
      if (t === 's') val = shared[Number(v && v[1])] || '';
      else if (t === 'inlineStr') val = textOf(c);
      else if (t === 'b') val = v && v[1] === '1' ? 'TRUE' : 'FALSE';
      else if (t === 'e') val = '';
      else val = v ? unesc(v[1]) : '';
      if (vm && inCell[Number(vm) - 1]) addPic(rIdx, cIdx, inCell[Number(vm) - 1]);
      const disp = f && /DISPIMG\(\s*(?:&quot;|")([^"&]+)/.exec(f[1]);
      if (disp && wps[disp[1]]) { addPic(rIdx, cIdx, wps[disp[1]]); val = ''; }
      if (val !== '') { (grid[rIdx] ||= [])[cIdx] = String(val).trim(); }
    }
  }

  // Pictures floating over the sheet: put each on the row where its top-left corner sits
  const sRels = rels(z, sheetPath);
  for (const id of (xml.match(/<drawing\b[^>]*>/g) || []).map(t => attr(t, 'r:id'))) {
    const dPath = sRels[id] && sRels[id].path;
    const dXml = dPath && z.text(dPath);
    if (!dXml) continue;
    const dRels = rels(z, dPath);
    for (const a of [...tags(dXml, 'twoCellAnchor'), ...tags(dXml, 'oneCellAnchor')]) {
      const from = tags(a, 'from')[0] || '';
      const r = Number((/<(?:\w+:)?row>(\d+)</.exec(from) || [])[1]), c = Number((/<(?:\w+:)?col>(\d+)</.exec(from) || [])[1]);
      const row = r;
      for (const b of a.match(/<a:blip\b[^>]*>/g) || []) { const rid = attr(b, 'r:embed'); if (rid && dRels[rid] && !isNaN(row)) addPic(row, isNaN(c) ? 0 : c, dRels[rid].path); }
    }
  }
  return { grid, pics };
}

// Excel 365 pictures inside a cell: cell vm="n" -> rich value -> picture file
function inCellPictures(z) {
  const rvXml = z.text('xl/richData/rdrichvalue.xml');
  if (!rvXml) return [];
  const relXml = z.text('xl/richData/richValueRel.xml') || '';
  const relMap = rels(z, 'xl/richData/richValueRel.xml');
  const relPaths = tags(relXml, 'rel').map(r => (relMap[attr(r, 'r:id')] || {}).path || null);
  // Which value in each rich value is the picture number
  const stXml = z.text('xl/richData/rdrichvaluestructure.xml') || '';
  const keyAt = tags(stXml, 's').map(s => { const ks = tags(s, 'k').map(k => attr(k, 'n')); const i = ks.indexOf('_rvRel:LocalImageIdentifier'); return i < 0 ? 0 : i; });
  const values = tags(rvXml, 'rv').map(rv => {
    const s = Number(attr(rv.slice(0, rv.indexOf('>') + 1), 's') || 0);
    const vs = (rv.match(/<v\b[^>]*>([\s\S]*?)<\/v>/g) || []).map(v => v.replace(/<[^>]+>/g, ''));
    return relPaths[Number(vs[keyAt[s] ?? 0])] || null;
  });
  // vm (1-based) -> valueMetadata block -> rich value index (usually the same order)
  const md = z.text('xl/metadata.xml');
  if (!md) return values;
  const types = tags(tags(md, 'metadataTypes')[0] || '', 'metadataType').map(t => attr(t, 'name'));
  const fm = tags(md, 'futureMetadata').find(f => attr(f.slice(0, f.indexOf('>') + 1), 'name') === 'XLRICHVALUE');
  const fmIdx = fm ? tags(fm, 'bk').map(bk => Number(attr((/<(?:\w+:)?rvb\b[^>]*>/.exec(bk) || [''])[0], 'i'))) : [];
  const vmBlocks = tags(tags(md, 'valueMetadata')[0] || '', 'bk');
  if (!vmBlocks.length) return values;
  return vmBlocks.map(bk => {
    const rc = (/<rc\b[^>]*>/.exec(bk) || [''])[0];
    const t = Number(attr(rc, 't')), v = Number(attr(rc, 'v'));
    if (types[t - 1] && types[t - 1] !== 'XLRICHVALUE') return null;
    const i = fmIdx.length ? fmIdx[v] : v;
    return values[i] ?? null;
  });
}

// WPS Office pictures inside a cell: =DISPIMG("ID_...") -> xl/cellimages.xml
function wpsPictures(z) {
  const xml = z.text('xl/cellimages.xml');
  if (!xml) return {};
  const r = rels(z, 'xl/cellimages.xml'), out = {};
  for (const ci of tags(xml, 'cellImage')) {
    const name = attr((/<(?:\w+:)?cNvPr\b[^>]*>/.exec(ci) || [''])[0], 'name');
    const rid = attr((/<a:blip\b[^>]*>/.exec(ci) || [''])[0], 'r:embed');
    if (name && rid && r[rid]) out[name] = r[rid].path;
  }
  return out;
}

// ---------- csv ----------
function readCsv(buf) {
  let s = buf.toString('utf8').replace(/^﻿/, '');
  const firstLine = s.slice(0, s.indexOf('\n') >>> 0);
  const sep = [',', ';', '\t'].map(c => [c, firstLine.split(c).length]).sort((a, b) => b[1] - a[1])[0][0];
  const grid = []; let row = [], cell = '', q = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (q) { if (ch === '"' && s[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') q = false; else cell += ch; continue; }
    if (ch === '"') q = true;
    else if (ch === sep) { row.push(cell.trim()); cell = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && s[i + 1] === '\n') i++; row.push(cell.trim()); grid.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell || row.length) { row.push(cell.trim()); grid.push(row); }
  return { grid, pics: new Map() };
}

// ---------- turn the sheet into items ----------
const WORDS = {
  name: /^(name|item|items|product|part|part ?name|component|components|description|desc|title|اسم|الاسم|القطع[ةه]|اسم القطع[ةه]|الصنف|اسم الصنف|المنتج|اسم المنتج|البيان|الوصف|المكون|名称|品名|商品|物料|物料名称|产品|描述|元件)$/i,
  model: /^(model|part ?(no|number|#)|mpn|p\/?n|sku|code|الموديل|موديل|رقم القطع[ةه]|الكود|كود|型号|编号|料号)$/i,
  qty: /^(qty|qty\.|quantity|count|pcs|amount|no\.? of pcs|عدد|العدد|الكمي[ةه]|كمي[ةه]|数量|个数)$/i,
  photo: /^(photo|photos|image|images|picture|pic|pics|img|صور[ةه]?|الصور[ةه]?|图片|照片|图)$/i,
  link: /^(link|url|links|website|لينك|اللينك|رابط|الرابط|链接|网址)$/i,
  spec: /^(spec|specs|specification|package|footprint|value|note|notes|details|remark|remarks|مواصفات|المواصفات|ملاحظات|ملاحظ[ةه]|تفاصيل|规格|封装|参数|备注|说明)$/i,
};
const clean = (s) => String(s || '').replace(/[\s:：*]+$/g, '').replace(/^[\s*]+/, '').trim();
const arDigits = (s) => String(s).replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 0x660)).replace(/[۰-۹]/g, d => String(d.charCodeAt(0) - 0x6F0));
const parseQty = (s) => { const m = /(\d+(?:[.,]\d+)?)\s*(k)?/i.exec(arDigits(s).replace(/,(?=\d{3}\b)/g, '')); if (!m) return null; const n = Math.round(Number(m[1].replace(',', '.')) * (m[2] ? 1000 : 1)); return n > 0 ? Math.min(n, 10_000_000) : null; };
const isUrl = (s) => /^https?:\/\/\S+$/i.test(String(s || '').trim());

function itemsFrom({ grid, pics }) {
  const rows = grid.length;
  // Find the title row: the first of the first 15 rows with 2 or more known column names
  let head = -1, cols = {};
  for (let r = 0; r < Math.min(rows, 15) && head < 0; r++) {
    const found = {};
    (grid[r] || []).forEach((v, c) => { const k = clean(v); for (const [key, re] of Object.entries(WORDS)) if (re.test(k) && found[key] == null) { found[key] = c; break; } });
    if (Object.keys(found).length >= 2 || (found.name != null && Object.keys(found).length >= 1 && (grid[r] || []).filter(Boolean).length <= 2)) { head = r; cols = found; }
  }
  if (head < 0) {
    // No title row: guess from the data. Name = the most "wordy" column, qty = the column of whole numbers
    const width = Math.max(0, ...grid.map(r => (r || []).length));
    const score = Array.from({ length: width }, (_, c) => {
      const vals = grid.map(r => (r || [])[c]).filter(Boolean);
      return { c, n: vals.length, num: vals.filter(v => /^\s*[\d٠-٩]+(\.0+)?\s*(pcs|pc|个)?\s*$/i.test(v)).length, url: vals.filter(isUrl).length };
    });
    const text = score.filter(s => s.n && s.num / s.n < 0.5 && s.url / s.n < 0.5).sort((a, b) => b.n - a.n || a.c - b.c)[0];
    const num = score.filter(s => s.n && s.num / s.n >= 0.6 && (!text || s.c !== text.c)).sort((a, b) => b.n - a.n || a.c - b.c)[0];
    const url = score.filter(s => s.n && s.url / s.n >= 0.5).sort((a, b) => b.n - a.n)[0];
    if (text) cols.name = text.c;
    if (num) cols.qty = num.c;
    if (url) cols.link = url.c;
  }
  const out = [];
  const last = Math.max(rows - 1, ...pics.keys());
  for (let r = head + 1; r <= last; r++) {
    const g = grid[r] || [];
    const pick = (k) => cols[k] != null ? (g[cols[k]] || '') : '';
    let name = pick('name'), model = pick('model');
    if (!name && cols.name == null && !model) { // no name column known: first text cell that isn't a number or a link
      name = g.find((v, c) => v && c !== cols.qty && c !== cols.link && !isUrl(v) && !/^[\d.,\s]+$/.test(arDigits(v))) || '';
    }
    let title = [model, name].filter(Boolean).join(' — ');
    const spec = pick('spec');
    if (spec && title) title += ' (' + spec + ')'; else if (spec) title = spec;
    const linkCell = pick('link') || g.find(isUrl) || '';
    const photoCell = pick('photo');
    const photoUrl = isUrl(photoCell) ? photoCell : (/\.(jpe?g|png|webp|gif)(\?|$)/i.test(linkCell) ? linkCell : '');
    const rowPics = (pics.get(r) || []).slice().sort((a, b) => Math.abs(a.col - (cols.photo ?? a.col)) - Math.abs(b.col - (cols.photo ?? b.col)));
    if (!title && !rowPics.length && !photoUrl) continue;
    if (/^(total|المجموع|الإجمالي|الاجمالي|إجمالي|合计|总计)$/i.test(clean(title))) continue;
    out.push({
      row: r + 1,
      title: title.slice(0, 120),
      qty: parseQty(pick('qty')) || 1,
      link: isUrl(linkCell) && linkCell !== photoUrl ? linkCell.trim() : '',
      picture: rowPics.length ? rowPics[0].buf : null,
      photo_url: !rowPics.length && photoUrl ? photoUrl.trim() : '',
    });
  }
  return { rows: out, columns: cols, header_row: head + 1 };
}

function readSheet(buf, name = '') {
  if (buf.length >= 4 && buf.readUInt32LE(0) === 0x04034b50) return itemsFrom(readXlsx(buf));
  if (buf.length >= 8 && buf.readUInt32LE(0) === 0xE011CFD0) throw Object.assign(new Error('old_xls'), { code: 'old_xls' });
  if (/\.csv$/i.test(name) || !buf.subarray(0, 512).includes(0)) return itemsFrom(readCsv(buf));
  throw new Error('unknown');
}

module.exports = { readSheet, readXlsx, unzip };
