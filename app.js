/* صوّرلي — من صورة لمستند: OCR في المتصفح + تصدير txt / docx / xlsx */
(function () {
  'use strict';

  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));

  const LANG_LABEL = {
    'ara+eng': 'عربي + إنجليزي',
    ara: 'عربي',
    eng: 'إنجليزي'
  };

  const state = {
    images: [],      // {id, name, blob, url, w, h}
    text: '',
    lang: 'ara+eng',
    mode: 'auto',
    enhance: true,
    busy: false,
    sep: 'auto',
    rows: [],
    ocrText: '',
    geoRows: null,
    geoIsTable: false,
    history: []
  };

  const els = {
    cameraInput: $('#cameraInput'),
    galleryInput: $('#galleryInput'),
    dropZone: $('#dropZone'),
    thumbs: $('#thumbs'),
    pickHint: $('#pickHint'),
    langSel: $('#langSel'),
    modeSel: $('#modeSel'),
    enhanceChk: $('#enhanceChk'),
    ocrBtn: $('#ocrBtn'),
    ocrBtnLabel: $('#ocrBtnLabel'),
    progressWrap: $('#progressWrap'),
    barFill: $('#barFill'),
    progressTxt: $('#progressTxt'),
    resultCard: $('#resultCard'),
    result: $('#result'),
    counts: $('#counts'),
    copyBtn: $('#copyBtn'),
    tablePanel: $('#tablePanel'),
    sepSel: $('#sepSel'),
    previewTable: $('#previewTable'),
    tableInfo: $('#tableInfo'),
    txtBtn: $('#txtBtn'),
    docxBtn: $('#docxBtn'),
    xlsxBtn: $('#xlsxBtn'),
    shareBtn: $('#shareBtn'),
    installBtn: $('#installBtn'),
    histCard: $('#histCard'),
    histList: $('#histList'),
    clearHistBtn: $('#clearHistBtn'),
    toast: $('#toast')
  };

  /* ---------------------------------------------------------------- utils */

  function uid() {
    return 'i' + Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
  }

  function stamp() {
    const d = new Date();
    const p = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}`;
  }

  let toastTimer = null;
  function toast(msg) {
    els.toast.textContent = msg;
    els.toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { els.toast.hidden = true; }, 2600);
  }

  function downloadBlob(blob, filename) {
    const a = document.createElement('a');
    const url = URL.createObjectURL(blob);
    a.href = url;
    a.download = filename;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 2000);
  }

  function xmlEscape(s) {
    return String(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      if (document.querySelector(`script[data-src="${src}"]`)) return resolve();
      const s = document.createElement('script');
      s.src = src;
      s.dataset.src = src;
      s.onload = () => resolve();
      s.onerror = () => reject(new Error('فشل تحميل ' + src));
      document.head.appendChild(s);
    });
  }

  /* --------------------------------------------------------- image intake */

  function loadImage(blob) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(blob);
      const img = new Image();
      img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('الصورة مش مقروءة')); };
      img.src = url;
    });
  }

  async function addFiles(fileList) {
    const files = Array.from(fileList || []).filter(f => /^image\//.test(f.type));
    if (!files.length) {
      if (fileList && fileList.length) toast('اختار صورة (jpg أو png أو webp)');
      return;
    }
    for (const file of files) {
      if (state.images.length >= 10) { toast('الحد الأقصى 10 صور في المرة'); break; }
      try {
        const img = await loadImage(file);
        state.images.push({
          id: uid(),
          name: file.name || 'صورة',
          blob: file,
          url: URL.createObjectURL(file),
          w: img.naturalWidth,
          h: img.naturalHeight
        });
      } catch (e) {
        toast('مش قادر أفتح صورة: ' + (file.name || ''));
      }
    }
    renderThumbs();
  }

  function renderThumbs() {
    els.thumbs.innerHTML = '';
    state.images.forEach((im, idx) => {
      const d = document.createElement('div');
      d.className = 'thumb';
      const img = document.createElement('img');
      img.src = im.url;
      img.alt = im.name;
      const tag = document.createElement('span');
      tag.className = 'tag';
      tag.textContent = (idx + 1) + ' — ' + im.name;
      const del = document.createElement('button');
      del.type = 'button';
      del.setAttribute('aria-label', 'امسح الصورة');
      del.textContent = '×';
      del.addEventListener('click', () => {
        state.images = state.images.filter(x => x.id !== im.id);
        URL.revokeObjectURL(im.url);
        renderThumbs();
      });
      d.appendChild(img);
      d.appendChild(tag);
      d.appendChild(del);
      els.thumbs.appendChild(d);
    });
    els.ocrBtn.disabled = state.busy || state.images.length === 0;
    els.pickHint.textContent = state.images.length
      ? `مختار ${state.images.length} صورة — جاهز للتحويل.`
      : 'تقدر تختار أكتر من صورة، والنص بيتجمع في نتيجة واحدة.';
  }

  /* ---------------------------------------------------------- preprocessing */

  async function preprocess(im, enhance) {
    const img = await loadImage(im.blob);
    let w = img.naturalWidth;
    let h = img.naturalHeight;
    const MAX = 2400;
    const MIN = 1100;
    const scale = Math.min(MAX / Math.max(w, h), 1);
    let tw = Math.round(w * scale);
    let th = Math.round(h * scale);
    if (Math.max(tw, th) < MIN) {
      const up = MIN / Math.max(tw, th);
      tw = Math.round(tw * up);
      th = Math.round(th * up);
    }
    const canvas = document.createElement('canvas');
    canvas.width = tw;
    canvas.height = th;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, tw, th);

    if (enhance) {
      const data = ctx.getImageData(0, 0, tw, th);
      const px = data.data;
      // grayscale
      let min = 255, max = 0;
      const lum = new Uint8ClampedArray(px.length / 4);
      for (let i = 0, j = 0; i < px.length; i += 4, j++) {
        const g = (px[i] * 0.299 + px[i + 1] * 0.587 + px[i + 2] * 0.114) | 0;
        lum[j] = g;
        if (g < min) min = g;
        if (g > max) max = g;
      }
      // ignore extreme outliers (1%)
      const hist = new Uint32Array(256);
      for (let j = 0; j < lum.length; j++) hist[lum[j]]++;
      const total = lum.length;
      let acc = 0, lo = 0, hi = 255;
      for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc > total * 0.01) { lo = v; break; } }
      acc = 0;
      for (let v = 255; v >= 0; v--) { acc += hist[v]; if (acc > total * 0.01) { hi = v; break; } }
      const span = Math.max(1, hi - lo);
      const lut = new Uint8ClampedArray(256);
      for (let v = 0; v < 256; v++) {
        const nv = ((v - lo) * 255) / span;
        lut[v] = nv < 0 ? 0 : nv > 255 ? 255 : nv;
      }
      for (let i = 0, j = 0; i < px.length; i += 4, j++) {
        const g = lut[lum[j]];
        px[i] = px[i + 1] = px[i + 2] = g;
        px[i + 3] = 255;
      }
      ctx.putImageData(data, 0, 0);
    }
    return canvas;
  }

  /* ------------------------------------------------------------------- OCR */

  let workerPromise = null;
  let workerLang = null;

  function setProgress(pct, label) {
    els.progressWrap.hidden = false;
    els.barFill.style.width = Math.max(0, Math.min(100, pct)).toFixed(1) + '%';
    if (label) els.progressTxt.textContent = label;
  }

  const STATUS_AR = {
    'loading tesseract core': 'تحميل محرّك القراءة…',
    'initializing tesseract': 'تهيئة المحرّك…',
    'loading language traineddata': 'تحميل بيانات اللغة…',
    'initializing api': 'تجهيز القراءة…',
    'recognizing text': 'جاري قراءة النص…'
  };

  function getWorker(lang) {
    if (workerPromise && workerLang === lang) return workerPromise;
    if (workerPromise) {
      const old = workerPromise;
      workerPromise = null;
      old.then(w => w.terminate()).catch(() => {});
    }
    workerLang = lang;
    const abs = p => new URL(p, document.baseURI).href;
    workerPromise = Tesseract.createWorker(lang, 1, {
      workerPath: abs('./vendor/worker.min.js'),
      corePath: abs('./vendor'),
      langPath: abs('./tessdata'),
      gzip: false,
      lstmOnly: true,
      cacheMethod: 'write',
      logger: m => {
        if (!m) return;
        const status = STATUS_AR[m.status] || m.status;
        const p = typeof m.progress === 'number' ? m.progress : 0;
        setProgress(p * 100, status + ' ' + Math.round(p * 100) + '%');
      }
    }).then(async w => {
      await w.setParameters({
        preserve_interword_spaces: '1',
        tessedit_pageseg_mode: '3'
      });
      return w;
    });
    return workerPromise;
  }

  async function runOCR() {
    if (state.busy || !state.images.length) return;
    state.busy = true;
    els.ocrBtn.disabled = true;
    if (els.ocrBtnLabel) els.ocrBtnLabel.textContent = 'جاري التحويل…';
    els.resultCard.hidden = true;
    setProgress(0, 'جاري التحضير…');

    try {
      const worker = await getWorker(state.lang);
      try {
        await worker.setParameters({
          preserve_interword_spaces: '1',
          tessedit_pageseg_mode: state.mode === 'table' ? '6' : '3'
        });
      } catch (e) { /* older builds */ }
      const parts = [];
      const geoRows = [];
      let anyTable = false;
      for (let i = 0; i < state.images.length; i++) {
        const im = state.images[i];
        setProgress((i / state.images.length) * 100, `صورة ${i + 1} من ${state.images.length}: تجهيز…`);
        const canvas = await preprocess(im, state.enhance);
        setProgress((i / state.images.length) * 100, `صورة ${i + 1} من ${state.images.length}: جاري القراءة…`);
        const res = await worker.recognize(canvas);
        const analysis = (window.GeoOCR && window.GeoOCR.analyze)
          ? window.GeoOCR.analyze(res.data, canvas.width, state.mode)
          : { text: ((res && res.data && res.data.text) || '').trim(), rows: null, isTable: false };
        const txt = cleanText((analysis.text || '').replace(/\r/g, ''));
        if (txt) parts.push(txt);
        if (analysis.rows && analysis.rows.length) {
          if (geoRows.length) geoRows.push(['']);
          analysis.rows.forEach(r => geoRows.push(r.map(c => cleanText(c))));
        }
        if (analysis.isTable) anyTable = true;
      }
      state.text = parts.join('\n\n').trim();
      state.ocrText = state.text;
      state.geoRows = geoRows.length ? geoRows : null;
      state.geoIsTable = anyTable;
      els.result.value = state.text;
      els.resultCard.hidden = false;
      els.result.scrollTop = 0;
      updateCounts();
      refreshTable(true);
      setProgress(100, 'خلصنا ✓');
      setTimeout(() => { els.progressWrap.hidden = true; }, 1200);
      if (!state.text) {
        toast('مفيش نص واضح في الصورة — جرّب صورة أوضح أو قرّب أكتر');
      } else {
        els.resultCard.scrollIntoView({ behavior: 'smooth', block: 'start' });
        saveHistory(state.text);
      }
    } catch (err) {
      console.error(err);
      setProgress(0, 'حصلت مشكلة');
      els.progressTxt.textContent = 'حصلت مشكلة في القراءة: ' + (err && err.message ? err.message : 'حاول تاني');
      toast('حصلت مشكلة في القراءة، جرّب تاني');
    } finally {
      state.busy = false;
      els.ocrBtn.disabled = state.images.length === 0;
      if (els.ocrBtnLabel) els.ocrBtnLabel.textContent = 'ابدأ التحويل';
    }
  }

  function cleanText(t) {
    return String(t || '')
      .replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '')
      .replace(/(\d)[\[\]]{1,3}(?=\d)/g, '$1/')
      .replace(/[ \t]+$/gm, '')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  /* ---------------------------------------------------------- table parsing */

  function splitBySep(line, sep) {
    switch (sep) {
      case 'tab': return line.split(/\t+/).map(s => s.trim());
      case 'pipe': return line.split(/\s*\|\s*/).map(s => s.trim());
      case 'semi': return line.split(/\s*;\s*/).map(s => s.trim());
      case 'comma': return line.split(/\s*,\s*/).map(s => s.trim());
      case 'spaces': return line.split(/\s{2,}/).map(s => s.trim());
      case 'none': return [line.trim()];
      default: return line.split(/\t+|\s*\|\s*|\s{2,}/).map(s => s.trim());
    }
  }

  function scoreSep(lines, sep) {
    if (sep === 'none') return 0;
    let good = 0, total = 0;
    lines.forEach(l => {
      if (!l.trim()) return;
      total++;
      if (splitBySep(l, sep).filter(c => c !== '').length >= 2) good++;
    });
    return total ? good / total : 0;
  }

  function detectSep(text) {
    const lines = String(text || '').split('\n');
    const cands = ['tab', 'pipe', 'spaces', 'semi', 'comma'];
    let best = 'none', bestScore = 0;
    cands.forEach(sep => {
      const sc = scoreSep(lines, sep);
      if (sc > bestScore) { bestScore = sc; best = sep; }
    });
    return bestScore >= 0.5 ? best : 'none';
  }

  function buildRows(text, sep) {
    const lines = String(text || '').split('\n');
    const useSep = sep === 'auto' ? detectSep(text) : sep;
    const rows = [];
    lines.forEach(l => {
      if (!l.trim()) return;
      const cells = splitBySep(l, useSep);
      while (cells.length && cells[cells.length - 1] === '') cells.pop();
      rows.push(cells.length ? cells : ['']);
    });
    const width = rows.reduce((m, r) => Math.max(m, r.length), 0);
    return rows.map(r => {
      const copy = r.slice();
      while (copy.length < width) copy.push('');
      return copy;
    });
  }

  function renderPreview(rows) {
    const table = els.previewTable;
    table.innerHTML = '';
    if (!rows.length) {
      els.tableInfo.textContent = 'مفيش صفوف تتقسم كجدول — هيتصدّر كعمود واحد.';
      return;
    }
    const head = document.createElement('tr');
    for (let c = 0; c < rows[0].length; c++) {
      const th = document.createElement('th');
      th.textContent = 'عمود ' + (c + 1);
      head.appendChild(th);
    }
    table.appendChild(head);
    rows.slice(0, 60).forEach(r => {
      const tr = document.createElement('tr');
      r.forEach(cell => {
        const td = document.createElement('td');
        td.textContent = cell;
        tr.appendChild(td);
      });
      table.appendChild(tr);
    });
    els.tableInfo.textContent = `الجدول: ${rows.length} صف × ${rows[0].length} عمود` +
      (rows.length > 60 ? ' (المعاينة بتعرض أول 60 صف)' : '') +
      ' — تقدر تغيّر طريقة التقسيم من فوق.';
  }

  function computeRows() {
    const text = els.result ? els.result.value : state.text;
    const sep = els.sepSel.value;
    const untouched = text === state.ocrText;
    if (sep === 'auto') {
      if (untouched && state.geoRows && state.geoRows.length) return state.geoRows;
      return buildRows(text, detectSep(text));
    }
    return buildRows(text, sep);
  }

  function refreshTable(auto) {
    if (auto) els.sepSel.value = 'auto';
    const rows = computeRows();
    state.rows = rows;
    renderPreview(rows);
    if (auto) {
      const looksTable = els.sepSel.value === 'auto'
        ? (state.geoIsTable || (state.geoRows === null && detectSep(state.text) !== 'none'))
        : rows.some(r => r.length > 1);
      setTab(state.mode === 'table' || looksTable ? 'table' : 'text');
    }
  }

  function setTab(name) {
    $$('.tab').forEach(t => t.classList.toggle('active', t.dataset.tab === name));
    els.tablePanel.hidden = name !== 'table';
  }

  /* --------------------------------------------------------------- exports */

  function buildTxt(text) {
    return new Blob(['\ufeff' + text], { type: 'text/plain;charset=utf-8' });
  }

  const DOCX_STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:docDefaults>
<w:rPrDefault><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/><w:sz w:val="24"/><w:szCs w:val="24"/><w:lang w:bidi="ar-EG"/></w:rPr></w:rPrDefault>
<w:pPrDefault><w:pPr><w:bidi/><w:jc w:val="right"/></w:pPr></w:pPrDefault>
</w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal">
<w:name w:val="Normal"/><w:pPr><w:bidi/><w:jc w:val="right"/><w:spacing w:after="80" w:line="300" w:lineRule="auto"/></w:pPr>
<w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/><w:sz w:val="24"/><w:szCs w:val="24"/></w:rPr>
</w:style>
</w:styles>`;

  function docxParagraph(line) {
    const parts = String(line).split('\t');
    let runs = '';
    parts.forEach((p, i) => {
      if (i > 0) runs += '<w:r><w:rPr><w:rtl/></w:rPr><w:tab/></w:r>';
      if (p === '') return;
      runs += '<w:r><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/><w:rtl/><w:sz w:val="24"/><w:szCs w:val="24"/></w:rPr>' +
        '<w:t xml:space="preserve">' + xmlEscape(p) + '</w:t></w:r>';
    });
    return '<w:p><w:pPr><w:bidi/><w:jc w:val="right"/></w:pPr>' + runs + '</w:p>';
  }

  async function buildDocx(text) {
    await loadScript('./vendor/jszip.min.js');
    const lines = String(text || '').replace(/\r/g, '').split('\n');
    const body = lines.map(docxParagraph).join('');
    const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<w:body>${body}<w:sectPr><w:bidi/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="709" w:footer="709" w:gutter="0"/></w:sectPr></w:body>
</w:document>`;

    const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>
<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>
</Types>`;

    const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>
<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>
</Relationships>`;

    const docRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

    const now = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
    const core = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
<dc:title>مستند من صوّرلي</dc:title>
<dc:creator>صوّرلي</dc:creator>
<cp:lastModifiedBy>صوّرلي</cp:lastModifiedBy>
<dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created>
<dcterms:modified xsi:type="dcterms:W3CDTF">${now}</dcterms:modified>
</cp:coreProperties>`;

    const app = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties">
<Application>صوّرلي</Application>
</Properties>`;

    const zip = new JSZip();
    zip.file('[Content_Types].xml', contentTypes);
    zip.folder('_rels').file('.rels', rels);
    zip.folder('docProps').file('core.xml', core);
    zip.folder('docProps').file('app.xml', app);
    const word = zip.folder('word');
    word.file('document.xml', documentXml);
    word.file('styles.xml', DOCX_STYLES);
    word.folder('_rels').file('document.xml.rels', docRels);

    const buf = await zip.generateAsync({ type: 'blob', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', compression: 'DEFLATE', compressionOptions: { level: 6 } });
    return buf;
  }

  async function buildXlsx(rows) {
    await loadScript('./vendor/xlsx.full.min.js');
    const data = rows && rows.length ? rows : [['']];
    const ws = XLSX.utils.aoa_to_sheet(data);
    // column widths from content length
    const widths = [];
    data.forEach(r => r.forEach((c, i) => {
      const len = String(c == null ? '' : c).length;
      widths[i] = Math.min(60, Math.max(widths[i] || 8, len + 2));
    }));
    ws['!cols'] = widths.map(w => ({ wch: w }));
    const wb = XLSX.utils.book_new();
    wb.Workbook = { Views: [{ RTL: true }] };
    XLSX.utils.book_append_sheet(wb, ws, 'ورقة1');
    const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
    return new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }

  function currentText() {
    return els.result.value;
  }

  function baseName() {
    const first = state.images[0] && state.images[0].name ? state.images[0].name.replace(/\.[a-z0-9]+$/i, '') : 'صورة';
    return ('sawwarly-' + first.replace(/[^\w\u0600-\u06FF-]+/g, '_').slice(0, 24) + '-' + stamp());
  }

  /* --------------------------------------------------------------- history */

  const HIST_KEY = 'sawwarly.history.v1';

  function loadHistory() {
    try {
      const raw = localStorage.getItem(HIST_KEY);
      state.history = raw ? JSON.parse(raw) : [];
    } catch (e) { state.history = []; }
    renderHistory();
  }

  function saveHistory(text) {
    if (!text || text.length < 3) return;
    try {
      state.history.unshift({ id: uid(), at: Date.now(), text: text.slice(0, 20000) });
      state.history = state.history.slice(0, 8);
      localStorage.setItem(HIST_KEY, JSON.stringify(state.history));
    } catch (e) { /* storage full: ignore */ }
    renderHistory();
  }

  function renderHistory() {
    els.histCard.hidden = !state.history.length;
    els.histList.innerHTML = '';
    state.history.forEach(h => {
      const li = document.createElement('li');
      const wrap = document.createElement('div');
      wrap.style.minWidth = '0';
      const snip = document.createElement('div');
      snip.className = 'snippet';
      snip.textContent = h.text.split('\n')[0] || '(فاضي)';
      const meta = document.createElement('div');
      meta.className = 'meta';
      meta.textContent = new Date(h.at).toLocaleString('ar-EG', { dateStyle: 'short', timeStyle: 'short' });
      wrap.appendChild(snip);
      wrap.appendChild(meta);
      const btn = document.createElement('button');
      btn.className = 'ghost-btn small';
      btn.type = 'button';
      btn.textContent = 'فتح';
      btn.addEventListener('click', () => {
        els.result.value = h.text;
        state.text = h.text;
        els.resultCard.hidden = false;
        updateCounts();
        refreshTable(true);
        els.resultCard.scrollIntoView({ behavior: 'smooth' });
      });
      li.appendChild(wrap);
      li.appendChild(btn);
      els.histList.appendChild(li);
    });
  }

  function updateCounts() {
    const t = currentText();
    const words = (t.trim().match(/\S+/g) || []).length;
    els.counts.textContent = `${words} كلمة · ${t.length} حرف`;
  }

  /* ----------------------------------------------------------------- events */

  els.cameraInput.addEventListener('change', e => { addFiles(e.target.files); e.target.value = ''; });
  els.galleryInput.addEventListener('change', e => { addFiles(e.target.files); e.target.value = ''; });

  ['dragenter', 'dragover'].forEach(ev => els.dropZone.addEventListener(ev, e => {
    e.preventDefault();
    els.dropZone.classList.add('over');
  }));
  ['dragleave', 'drop'].forEach(ev => els.dropZone.addEventListener(ev, e => {
    e.preventDefault();
    els.dropZone.classList.remove('over');
  }));
  els.dropZone.addEventListener('drop', e => {
    if (e.dataTransfer && e.dataTransfer.files) addFiles(e.dataTransfer.files);
  });
  els.dropZone.addEventListener('click', () => els.galleryInput.click());

  els.langSel.addEventListener('change', () => { state.lang = els.langSel.value; });
  els.modeSel.addEventListener('change', () => { state.mode = els.modeSel.value; refreshTable(true); });
  els.enhanceChk.addEventListener('change', () => { state.enhance = els.enhanceChk.checked; });
  els.ocrBtn.addEventListener('click', runOCR);
  els.result.addEventListener('input', () => { state.text = els.result.value; updateCounts(); });
  els.result.addEventListener('change', () => refreshTable(false));

  $$('.tab').forEach(t => t.addEventListener('click', () => setTab(t.dataset.tab)));
  els.sepSel.addEventListener('change', () => { state.sep = els.sepSel.value; refreshTable(false); });

  els.copyBtn.addEventListener('click', async () => {
    const t = currentText();
    if (!t) return;
    try {
      await navigator.clipboard.writeText(t);
      toast('اتنسخ ✓');
    } catch (e) {
      els.result.select();
      document.execCommand('copy');
      toast('اتنسخ ✓');
    }
  });

  els.txtBtn.addEventListener('click', () => {
    const t = currentText();
    if (!t.trim()) return toast('مفيش نص للتصدير');
    downloadBlob(buildTxt(t), baseName() + '.txt');
    toast('بننزّل ملف النص…');
  });

  els.docxBtn.addEventListener('click', async () => {
    const t = currentText();
    if (!t.trim()) return toast('مفيش نص للتصدير');
    els.docxBtn.disabled = true;
    try {
      const blob = await buildDocx(t);
      downloadBlob(blob, baseName() + '.docx');
      toast('بننزّل ملف الوورد…');
    } catch (e) {
      console.error(e);
      toast('حصلت مشكلة في إنشاء ملف الوورد');
    } finally {
      els.docxBtn.disabled = false;
    }
  });

  els.xlsxBtn.addEventListener('click', async () => {
    const t = currentText();
    if (!t.trim()) return toast('مفيش نص للتصدير');
    els.xlsxBtn.disabled = true;
    try {
      const rows = computeRows();
      const blob = await buildXlsx(rows);
      downloadBlob(blob, baseName() + '.xlsx');
      toast('بننزّل ملف الإكسل…');
    } catch (e) {
      console.error(e);
      toast('حصلت مشكلة في إنشاء ملف الإكسل');
    } finally {
      els.xlsxBtn.disabled = false;
    }
  });

  els.shareBtn.addEventListener('click', async () => {
    const t = currentText();
    if (!t.trim()) return toast('مفيش نص للمشاركة');
    try {
      if (navigator.share) {
        await navigator.share({ title: 'نص من صوّرلي', text: t });
      } else {
        await navigator.clipboard.writeText(t);
        toast('المشاركة مش متاحة — النص اتنسخ');
      }
    } catch (e) { /* cancelled */ }
  });

  els.clearHistBtn.addEventListener('click', () => {
    state.history = [];
    try { localStorage.removeItem(HIST_KEY); } catch (e) {}
    renderHistory();
    toast('اتمسح السجل');
  });

  /* ------------------------------------------------------------------ PWA */

  let deferredPrompt = null;
  window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault();
    deferredPrompt = e;
    els.installBtn.hidden = false;
  });
  els.installBtn.addEventListener('click', async () => {
    if (!deferredPrompt) {
      toast('من قائمة المتصفح: "إضافة إلى الشاشة الرئيسية"');
      return;
    }
    deferredPrompt.prompt();
    try { await deferredPrompt.userChoice; } catch (e) {}
    deferredPrompt = null;
    els.installBtn.hidden = true;
  });
  window.addEventListener('appinstalled', () => { els.installBtn.hidden = true; });

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(err => console.warn('SW failed', err));
    });
  }

  /* ------------------------------------------------------------------ init */

  loadHistory();
  renderThumbs();

  // hooks used for automated checks
  window.__app = {
    state,
    detectSep,
    buildRows,
    cleanText,
    computeRows,
    buildDocx,
    buildXlsx,
    buildTxt,
    runOCR,
    addFiles,
    setText(t) {
      els.result.value = t;
      state.text = t;
      els.resultCard.hidden = false;
      updateCounts();
      refreshTable(true);
    }
  };
})();
