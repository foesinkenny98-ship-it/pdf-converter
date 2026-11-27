'use strict';

/* PDF TTD – konversi dokumen ke PDF + tanda tangan visual.
   Semua proses berjalan di browser. Lisensi MIT. */

const $ = (sel) => document.querySelector(sel);
const A4 = [595.28, 841.89];
const STORE_KEY = 'pdfttd.signatures';

const state = {
  pdfBytes: null,
  fileName: 'dokumen',
  placements: [],
  nextId: 1,
};

if (window.pdfjsLib) {
  pdfjsLib.GlobalWorkerOptions.workerSrc =
    'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
}

/* ---------- Util UI ---------- */

function setStatus(msg, kind = '') {
  const el = $('#status');
  if (!msg) { el.hidden = true; return; }
  el.hidden = false;
  el.textContent = msg;
  el.className = kind;
}

function clamp(v, min, max) { return Math.min(Math.max(v, min), max); }

if (!window.PDFLib || !window.pdfjsLib || !window.mammoth || !window.html2pdf || !window.DOMPurify) {
  setStatus('Sebagian pustaka gagal dimuat. Periksa koneksi internet lalu muat ulang halaman.', 'error');
}

/* ---------- Konversi ke PDF ---------- */

async function toPdfBytes(file) {
  const ext = file.name.split('.').pop().toLowerCase();
  const buf = await file.arrayBuffer();

  switch (ext) {
    case 'pdf':
      return new Uint8Array(buf);
    case 'txt':
    case 'md':
      return textToPdf(new TextDecoder('utf-8').decode(buf));
    case 'jpg':
    case 'jpeg':
    case 'png':
      return imageToPdf(buf, ext);
    case 'docx': {
      const { value } = await mammoth.convertToHtml({ arrayBuffer: buf });
      return htmlToPdf(value);
    }
    case 'html':
    case 'htm':
      return htmlToPdf(new TextDecoder('utf-8').decode(buf));
    default:
      throw new Error(`Format .${ext} belum didukung.`);
  }
}

async function textToPdf(text) {
  const { PDFDocument, StandardFonts } = PDFLib;
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const size = 11;
  const lead = 15;
  const margin = 56;
  const maxW = A4[0] - margin * 2;

  // Helvetica standar hanya mendukung WinAnsi; karakter lain diganti '?'.
  const okCache = new Map();
  const safeChar = (ch) => {
    if (okCache.has(ch)) return okCache.get(ch);
    let out = ch;
    try { font.widthOfTextAtSize(ch, size); } catch { out = '?'; }
    okCache.set(ch, out);
    return out;
  };
  const clean = (s) => Array.from(s.replace(/\t/g, '    ')).map(safeChar).join('');
  const width = (s) => font.widthOfTextAtSize(s, size);

  const lines = [];
  for (const rawPara of text.split(/\r?\n/)) {
    const para = clean(rawPara);
    if (!para.trim()) { lines.push(''); continue; }
    let line = '';
    for (const word of para.split(' ')) {
      const test = line ? `${line} ${word}` : word;
      if (width(test) <= maxW) { line = test; continue; }
      if (line) lines.push(line);
      line = '';
      // Kata yang lebih panjang dari satu baris dipotong per karakter.
      let chunk = '';
      for (const ch of word) {
        if (width(chunk + ch) > maxW) { lines.push(chunk); chunk = ch; } else { chunk += ch; }
      }
      line = chunk;
    }
    lines.push(line);
  }

  let page = doc.addPage(A4);
  let y = A4[1] - margin - size;
  for (const line of lines) {
    if (y < margin) {
      page = doc.addPage(A4);
      y = A4[1] - margin - size;
    }
    if (line) page.drawText(line, { x: margin, y, size, font });
    y -= lead;
  }
  return doc.save();
}

async function imageToPdf(buf, ext) {
  const { PDFDocument } = PDFLib;
  const doc = await PDFDocument.create();
  const img = ext === 'png' ? await doc.embedPng(buf) : await doc.embedJpg(buf);
  const margin = 28;
  const scale = Math.min((A4[0] - margin * 2) / img.width, (A4[1] - margin * 2) / img.height);
  const w = img.width * scale;
  const h = img.height * scale;
  const page = doc.addPage(A4);
  page.drawImage(img, { x: (A4[0] - w) / 2, y: (A4[1] - h) / 2, width: w, height: h });
  return doc.save();
}

async function htmlToPdf(rawHtml) {
  const safe = DOMPurify.sanitize(rawHtml);
  const box = document.createElement('div');
  box.className = 'render-box';
  box.innerHTML = safe;
  document.body.appendChild(box);
  try {
    const out = await html2pdf()
      .set({
        margin: [15, 15, 15, 15],
        image: { type: 'jpeg', quality: 0.95 },
        html2canvas: { scale: 2, useCORS: true },
        jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' },
        pagebreak: { mode: ['css', 'legacy'] },
      })
      .from(box)
      .outputPdf('arraybuffer');
    return new Uint8Array(out);
  } finally {
    box.remove();
  }
}

/* ---------- Penampil PDF ---------- */

async function showPdf(bytes) {
  state.pdfBytes = bytes;
  state.placements = [];

  const host = $('#pages');
  host.innerHTML = '';

  const pdf = await pdfjsLib.getDocument({ data: bytes.slice() }).promise;
  const cssWidth = Math.min(host.clientWidth || 800, 820);
  const dpr = window.devicePixelRatio || 1;
  let rotated = false;

  for (let i = 1; i <= pdf.numPages; i++) {
    setStatus(`Menampilkan halaman ${i} dari ${pdf.numPages}…`, 'busy');
    const page = await pdf.getPage(i);
    if (page.rotate) rotated = true;

    const base = page.getViewport({ scale: 1 });
    const k = cssWidth / base.width;
    const vp = page.getViewport({ scale: k * dpr });

    const wrap = document.createElement('div');
    wrap.className = 'page';
    wrap.dataset.index = String(i - 1);
    wrap.style.aspectRatio = `${base.width} / ${base.height}`;

    const canvas = document.createElement('canvas');
    canvas.width = Math.floor(vp.width);
    canvas.height = Math.floor(vp.height);
    wrap.appendChild(canvas);
    host.appendChild(wrap);

    await page.render({ canvasContext: canvas.getContext('2d'), viewport: vp }).promise;
  }
  return { pages: pdf.numPages, rotated };
}

/* ---------- Penempatan tanda tangan ---------- */

function addPlacement(dataUrl, aspect) {
  const wraps = [...document.querySelectorAll('.page')];
  if (!wraps.length) return;

  // Pilih halaman yang paling dekat dengan tengah layar.
  const mid = window.innerHeight / 2;
  let best = wraps[0];
  let bestDist = Infinity;
  for (const w of wraps) {
    const r = w.getBoundingClientRect();
    const d = Math.abs((r.top + r.bottom) / 2 - mid);
    if (d < bestDist) { bestDist = d; best = w; }
  }

  const p = {
    id: state.nextId++,
    page: Number(best.dataset.index),
    dataUrl,
    aspect,
    w: 0.28,
    x: 0.6,
    y: 0.78,
  };
  state.placements.push(p);
  mountPlacement(p);
}

function mountPlacement(p) {
  const wrap = document.querySelector(`.page[data-index="${p.page}"]`);
  const el = document.createElement('div');
  el.className = 'sig';
  el.tabIndex = 0;
  el.setAttribute('aria-label', 'Tanda tangan. Gunakan tombol panah untuk memindahkan, Delete untuk menghapus.');

  const img = new Image();
  img.src = p.dataUrl;
  img.alt = '';
  img.draggable = false;

  const del = document.createElement('button');
  del.type = 'button';
  del.className = 'sig-del';
  del.textContent = '✕';
  del.title = 'Hapus tanda tangan';

  const grip = document.createElement('div');
  grip.className = 'sig-grip';

  el.append(img, del, grip);
  wrap.appendChild(el);

  const place = () => {
    const W = wrap.clientWidth;
    const H = wrap.clientHeight;
    p.w = clamp(p.w, 0.06, 1);
    const w = p.w * W;
    const h = w / p.aspect;
    p.x = clamp(p.x, 0, 1 - p.w);
    p.y = clamp(p.y, 0, Math.max(0, 1 - h / H));
    Object.assign(el.style, {
      left: `${p.x * W}px`,
      top: `${p.y * H}px`,
      width: `${w}px`,
      height: `${h}px`,
    });
  };
  p.relayout = place;
  place();

  const remove = () => {
    state.placements = state.placements.filter((x) => x !== p);
    el.remove();
  };
  del.addEventListener('click', remove);

  // Geser
  el.addEventListener('pointerdown', (e) => {
    if (e.target === del || e.target === grip) return;
    e.preventDefault();
    el.focus();
    el.setPointerCapture(e.pointerId);
    const sx = e.clientX, sy = e.clientY, ox = p.x, oy = p.y;
    const move = (ev) => {
      p.x = ox + (ev.clientX - sx) / wrap.clientWidth;
      p.y = oy + (ev.clientY - sy) / wrap.clientHeight;
      place();
    };
    const up = () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  });

  // Ubah ukuran
  grip.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    grip.setPointerCapture(e.pointerId);
    const sx = e.clientX, ow = p.w;
    const move = (ev) => {
      p.w = ow + (ev.clientX - sx) / wrap.clientWidth;
      place();
    };
    const up = () => {
      grip.removeEventListener('pointermove', move);
      grip.removeEventListener('pointerup', up);
      grip.removeEventListener('pointercancel', up);
    };
    grip.addEventListener('pointermove', move);
    grip.addEventListener('pointerup', up);
    grip.addEventListener('pointercancel', up);
  });

  // Keyboard
  el.addEventListener('keydown', (e) => {
    const step = e.shiftKey ? 0.02 : 0.005;
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); remove(); return; }
    if (e.key === 'ArrowLeft') p.x -= step;
    else if (e.key === 'ArrowRight') p.x += step;
    else if (e.key === 'ArrowUp') p.y -= step;
    else if (e.key === 'ArrowDown') p.y += step;
    else return;
    e.preventDefault();
    place();
  });
}

window.addEventListener('resize', () => state.placements.forEach((p) => p.relayout && p.relayout()));

/* ---------- Ekspor PDF ---------- */

async function buildSignedPdf() {
  if (!state.placements.length) return state.pdfBytes;

  const { PDFDocument } = PDFLib;
  const doc = await PDFDocument.load(state.pdfBytes);
  const pages = doc.getPages();
  const embedded = new Map();

  for (const p of state.placements) {
    const page = pages[p.page];
    if (!page) continue;
    if (!embedded.has(p.dataUrl)) embedded.set(p.dataUrl, await doc.embedPng(p.dataUrl));

    const box = page.getMediaBox();
    const W = box.width;
    const H = box.height;
    const w = p.w * W;
    const h = w / p.aspect;
    page.drawImage(embedded.get(p.dataUrl), {
      x: box.x + p.x * W,
      y: box.y + H - p.y * H - h,
      width: w,
      height: h,
    });
  }
  return doc.save();
}

function downloadBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

$('#btn-download').addEventListener('click', async () => {
  try {
    setStatus('Menyiapkan PDF…', 'busy');
    const out = await buildSignedPdf();
    const suffix = state.placements.length ? '-ttd' : '';
    downloadBlob(new Blob([out], { type: 'application/pdf' }), `${state.fileName}${suffix}.pdf`);
    setStatus('PDF siap diunduh.', 'ok');
  } catch (err) {
    console.error(err);
    setStatus(`Gagal membuat PDF: ${err.message}`, 'error');
  }
});

/* ---------- Unggah & alur utama ---------- */

async function handleFile(file) {
  if (!file) return;
  setStatus(`Mengonversi ${file.name}…`, 'busy');
  try {
    const bytes = await toPdfBytes(file);
    state.fileName = file.name.replace(/\.[^.]+$/, '') || 'dokumen';
    $('#upload').hidden = true;
    $('#workspace').hidden = false;
    const { pages, rotated } = await showPdf(bytes);
    if (rotated) {
      setStatus(`${pages} halaman dimuat. Ada halaman yang dirotasi, posisi tanda tangan di halaman itu bisa meleset.`, 'warn');
    } else {
      setStatus(`${pages} halaman siap. Klik “Tambah tanda tangan” bila perlu.`, 'ok');
    }
  } catch (err) {
    console.error(err);
    $('#workspace').hidden = true;
    $('#upload').hidden = false;
    setStatus(`Gagal memproses file: ${err.message}`, 'error');
  }
}

const dz = $('#dropzone');
$('#file-input').addEventListener('change', (e) => {
  handleFile(e.target.files[0]);
  e.target.value = '';
});
['dragenter', 'dragover'].forEach((ev) =>
  dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.add('over'); }));
['dragleave', 'drop'].forEach((ev) =>
  dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.remove('over'); }));
dz.addEventListener('drop', (e) => handleFile(e.dataTransfer.files[0]));

$('#btn-reset').addEventListener('click', () => {
  state.pdfBytes = null;
  state.placements = [];
  $('#pages').innerHTML = '';
  $('#workspace').hidden = true;
  $('#upload').hidden = false;
  setStatus('');
});

/* ---------- Dialog tanda tangan ---------- */

const dlg = $('#sig-dialog');
let mode = 'draw';

function inkColor() {
  return document.querySelector('input[name="ink"]:checked').value;
}

// Potong area kosong di sekitar goresan supaya kotak tanda tangan pas.
function trimCanvas(src) {
  const { width, height } = src;
  const data = src.getContext('2d').getImageData(0, 0, width, height).data;
  let minX = width, minY = height, maxX = -1, maxY = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] > 8) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0) return null;
  const m = 6;
  minX = Math.max(0, minX - m);
  minY = Math.max(0, minY - m);
  maxX = Math.min(width - 1, maxX + m);
  maxY = Math.min(height - 1, maxY + m);
  const w = maxX - minX + 1;
  const h = maxY - minY + 1;
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  out.getContext('2d').drawImage(src, minX, minY, w, h, 0, 0, w, h);
  return out;
}

// Tab
document.querySelectorAll('.tab').forEach((btn) =>
  btn.addEventListener('click', () => {
    mode = btn.dataset.tab;
    document.querySelectorAll('.tab').forEach((b) => b.setAttribute('aria-selected', String(b === btn)));
    document.querySelectorAll('.panel').forEach((p) => { p.hidden = p.dataset.panel !== mode; });
  }));

// Gambar
const pad = $('#pad');
const pctx = pad.getContext('2d');
let drawing = false;
let last = null;

function padPos(e) {
  const r = pad.getBoundingClientRect();
  return {
    x: ((e.clientX - r.left) * pad.width) / r.width,
    y: ((e.clientY - r.top) * pad.height) / r.height,
  };
}
function strokeStyle() {
  pctx.strokeStyle = inkColor();
  pctx.fillStyle = inkColor();
  pctx.lineWidth = 4;
  pctx.lineCap = 'round';
  pctx.lineJoin = 'round';
}
pad.addEventListener('pointerdown', (e) => {
  pad.setPointerCapture(e.pointerId);
  drawing = true;
  last = padPos(e);
  strokeStyle();
  pctx.beginPath();
  pctx.arc(last.x, last.y, 2, 0, Math.PI * 2);
  pctx.fill();
});
pad.addEventListener('pointermove', (e) => {
  if (!drawing) return;
  const p = padPos(e);
  strokeStyle();
  pctx.beginPath();
  pctx.moveTo(last.x, last.y);
  pctx.lineTo(p.x, p.y);
  pctx.stroke();
  last = p;
});
['pointerup', 'pointercancel'].forEach((ev) => pad.addEventListener(ev, () => { drawing = false; }));
$('#pad-clear').addEventListener('click', () => pctx.clearRect(0, 0, pad.width, pad.height));

// Ketik
function typedCanvas() {
  const text = $('#type-text').value.trim();
  if (!text) return null;
  const font = $('#type-font').value === 'serif'
    ? 'italic 64px Georgia, "Times New Roman", serif'
    : 'italic 72px "Segoe Script", "Brush Script MT", "Lucida Handwriting", "Snell Roundhand", cursive';
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d');
  ctx.font = font;
  c.width = Math.ceil(ctx.measureText(text).width) + 40;
  c.height = 160;
  ctx.font = font; // ukuran canvas direset saat width diubah
  ctx.fillStyle = inkColor();
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 20, 80);
  return trimCanvas(c);
}

// Unggah
let uploadImg = null;
let uploadCanvas = null;

function processUpload() {
  if (!uploadImg) return;
  const s = Math.min(1, 800 / uploadImg.naturalWidth);
  const c = document.createElement('canvas');
  c.width = Math.round(uploadImg.naturalWidth * s);
  c.height = Math.round(uploadImg.naturalHeight * s);
  const ctx = c.getContext('2d');
  ctx.drawImage(uploadImg, 0, 0, c.width, c.height);

  if ($('#rm-white').checked) {
    const id = ctx.getImageData(0, 0, c.width, c.height);
    const d = id.data;
    for (let i = 0; i < d.length; i += 4) {
      const lum = (d[i] + d[i + 1] + d[i + 2]) / 3;
      const k = clamp((240 - lum) / 60, 0, 1);
      d[i + 3] = Math.round(d[i + 3] * k);
    }
    ctx.putImageData(id, 0, 0);
  }
  uploadCanvas = c;
  const prev = $('#upload-preview');
  prev.src = c.toDataURL('image/png');
  prev.hidden = false;
}

$('#upload-file').addEventListener('change', (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const url = URL.createObjectURL(file);
  const im = new Image();
  im.onload = () => { uploadImg = im; processUpload(); URL.revokeObjectURL(url); };
  im.onerror = () => { URL.revokeObjectURL(url); setStatus('Gambar tanda tangan tidak bisa dibaca.', 'error'); };
  im.src = url;
});
$('#rm-white').addEventListener('change', processUpload);

function currentCanvas() {
  if (mode === 'draw') return trimCanvas(pad);
  if (mode === 'type') return typedCanvas();
  if (mode === 'upload') return uploadCanvas ? trimCanvas(uploadCanvas) : null;
  return null;
}

// Tersimpan di browser (localStorage)
function loadSaved() {
  try { return JSON.parse(localStorage.getItem(STORE_KEY)) || []; } catch { return []; }
}
function storeSaved(list) {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(list.slice(0, 5))); } catch { /* penyimpanan penuh/diblokir */ }
}

function useDataUrl(url) {
  const im = new Image();
  im.onload = () => addPlacement(url, im.naturalWidth / im.naturalHeight);
  im.src = url;
}

function renderSaved() {
  const list = loadSaved();
  const box = $('#saved');
  box.innerHTML = '';
  $('#saved-wrap').hidden = list.length === 0;
  list.forEach((url, idx) => {
    const item = document.createElement('div');
    item.className = 'saved-item';

    const use = document.createElement('button');
    use.type = 'button';
    use.className = 'thumb';
    use.title = 'Pakai tanda tangan ini';
    const im = new Image();
    im.src = url;
    im.alt = 'Tanda tangan tersimpan';
    use.appendChild(im);
    use.addEventListener('click', () => { dlg.close(); useDataUrl(url); });

    const rm = document.createElement('button');
    rm.type = 'button';
    rm.className = 'rm';
    rm.textContent = '✕';
    rm.title = 'Hapus dari penyimpanan';
    rm.addEventListener('click', () => {
      const cur = loadSaved();
      cur.splice(idx, 1);
      storeSaved(cur);
      renderSaved();
    });

    item.append(use, rm);
    box.appendChild(item);
  });
}

$('#btn-add-sig').addEventListener('click', () => {
  pctx.clearRect(0, 0, pad.width, pad.height);
  renderSaved();
  dlg.showModal();
});
$('#sig-cancel').addEventListener('click', () => dlg.close());

$('#sig-use').addEventListener('click', () => {
  const canvas = currentCanvas();
  if (!canvas) { setStatus('Tanda tangan masih kosong.', 'warn'); dlg.close(); return; }
  const url = canvas.toDataURL('image/png');
  if ($('#sig-save').checked) storeSaved([url, ...loadSaved().filter((u) => u !== url)]);
  dlg.close();
  useDataUrl(url);
});
