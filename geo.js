/* geo.js — تحويل نتيجة Tesseract إلى أسطر وخلايا جدول اعتمادًا على مكان الكلمات */
(function (root) {
  'use strict';

  var MIN_COL_PX = 12;

  var AR_RE = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;
  var LAT_RE = /[A-Za-z\u00C0-\u024F]/;

  function countScript(text) {
    var ar = 0, la = 0;
    for (var i = 0; i < text.length; i++) {
      var ch = text[i];
      if (AR_RE.test(ch)) ar++;
      else if (LAT_RE.test(ch)) la++;
    }
    return { ar: ar, la: la };
  }

  function lineDir(text) {
    var c = countScript(text || '');
    return c.ar >= c.la ? 'rtl' : 'ltr';
  }

  function num(v) { return typeof v === 'number' && isFinite(v) ? v : 0; }

  /* يحوّل data.lines إلى أسطر مرتبة منطقيًا مع إحداثيات كل كلمة */
  function parseOCR(data) {
    var lines = [];
    var src = data && data.lines && data.lines.length ? data.lines : null;

    if (src) {
      for (var i = 0; i < src.length; i++) {
        var ln = src[i];
        var raw = ln.words || [];
        var words = [];
        for (var j = 0; j < raw.length; j++) {
          var w = raw[j];
          if (!w || !w.text || !String(w.text).trim() || !w.bbox) continue;
          words.push({
            text: String(w.text).trim(),
            x0: num(w.bbox.x0), x1: num(w.bbox.x1),
            y0: num(w.bbox.y0), y1: num(w.bbox.y1),
            conf: typeof w.confidence === 'number' ? w.confidence : null
          });
        }
        if (!words.length) continue;
        var dir = lineDir(ln.text || words.map(function (x) { return x.text; }).join(' '));
        var ordered = words.slice().sort(function (a, b) {
          return dir === 'rtl' ? b.x0 - a.x0 : a.x0 - b.x0;
        });
        var y0 = Infinity, y1 = -Infinity;
        ordered.forEach(function (x) { y0 = Math.min(y0, x.y0); y1 = Math.max(y1, x.y1); });
        lines.push({
          text: ordered.map(function (x) { return x.text; }).join(' '),
          words: ordered,
          dir: dir,
          y0: y0, y1: y1,
          height: Math.max(1, y1 - y0)
        });
      }
    } else {
      String((data && data.text) || '').split('\n').forEach(function (t) {
        if (t.trim()) lines.push({ text: t.trim(), words: [], dir: lineDir(t), y0: 0, y1: 0, height: 0 });
      });
    }
    return lines;
  }

  /* يبحث عن أعمدة رأسية فاضية في معظم الأسطر (فواصل جدول) */
  function detectColumns(lines, imgWidth) {
    var withWords = lines.filter(function (l) { return l.words && l.words.length; });
    if (withWords.length < 3 || !imgWidth) return null;

    var RES = 2;
    var W = Math.max(2, Math.ceil(imgWidth / RES));
    var cover = new Uint16Array(W);

    withWords.forEach(function (l) {
      var mask = new Uint8Array(W);
      l.words.forEach(function (w) {
        var a = Math.max(0, Math.floor(w.x0 / RES));
        var b = Math.min(W - 1, Math.ceil(w.x1 / RES));
        for (var i = a; i <= b; i++) mask[i] = 1;
      });
      for (var i = 0; i < W; i++) if (mask[i]) cover[i]++;
    });

    var allowedCover = Math.floor(withWords.length * 0.35); // مسموح يغطيها 35% من الأسطر
    var minGutterPx = Math.max(22, Math.round(imgWidth * 0.015));

    var gutters = [];
    var start = -1;
    for (var i = 0; i <= W; i++) {
      var empty = i < W ? cover[i] <= allowedCover : false;
      if (empty && start < 0) start = i;
      if (!empty && start >= 0) {
        var end = i - 1;
        if ((end - start + 1) * RES >= minGutterPx) gutters.push([start * RES, (end + 1) * RES]);
        start = -1;
      }
    }
    if (!gutters.length) return null;

    var cols = [];
    var x = 0;
    gutters.forEach(function (g) {
      if (g[0] - x >= MIN_COL_PX) cols.push([x, g[0]]);
      x = Math.max(x, g[1]);
    });
    if (imgWidth - x >= MIN_COL_PX) cols.push([x, imgWidth]);
    return cols.length >= 2 && cols.length <= 12 ? cols : null;
  }

  /* صفوف من الأعمدة المكتشفة */
  function rowsFromColumns(lines, cols, docDir) {
    var rows = [];
    lines.forEach(function (l) {
      if (!l.words || !l.words.length) { rows.push(['']); return; }
      var cells = cols.map(function () { return []; });
      l.words.forEach(function (w) {
        var idx = -1, best = 0;
        for (var c = 0; c < cols.length; c++) {
          var ov = Math.min(w.x1, cols[c][1]) - Math.max(w.x0, cols[c][0]);
          if (ov > best) { best = ov; idx = c; }
        }
        if (idx < 0) {
          var cx = (w.x0 + w.x1) / 2, dist = Infinity;
          for (var c2 = 0; c2 < cols.length; c2++) {
            var mid = (cols[c2][0] + cols[c2][1]) / 2;
            var d = Math.abs(cx - mid);
            if (d < dist) { dist = d; idx = c2; }
          }
        }
        if (idx < 0) idx = 0;
        cells[idx].push(w.text);
      });
      var out = cells.map(function (parts) { return parts.join(' ').trim(); });
      var lineRtl = l.dir ? l.dir === 'rtl' : docDir === 'rtl';
      if (lineRtl) out.reverse();
      rows.push(out);
    });
    return rows;
  }

  /* الدالة الرئيسية: نتيجة OCR → { text, rows, isTable, cols }
     mode: 'auto' | 'doc' | 'table' */
  function analyze(data, imgWidth, mode) {
    var lines = parseOCR(data);
    var text = lines.map(function (l) { return l.text; }).join('\n').trim();

    var rtlCount = 0, ltrCount = 0;
    lines.forEach(function (l) {
      var c = countScript(l.text);
      if (c.ar >= c.la) rtlCount++; else ltrCount++;
    });
    var docDir = rtlCount >= ltrCount ? 'rtl' : 'ltr';

    var cols = null;
    var rows = null;
    var isTable = false;

    if (mode !== 'doc') {
      cols = detectColumns(lines, imgWidth);
      if (cols) {
        rows = rowsFromColumns(lines, cols, docDir);
        var multi = rows.filter(function (r) {
          return r.filter(function (c) { return c !== ''; }).length >= 2;
        }).length;
        if (rows.length >= 2 && multi >= Math.max(2, Math.ceil(rows.length * 0.5))) {
          isTable = true;
        } else {
          rows = null;
          cols = null;
        }
      }
    }

    if (!rows) rows = lines.map(function (l) { return [l.text]; });

    return {
      text: text,
      rows: rows,
      isTable: isTable,
      cols: cols ? cols.length : 1,
      dir: docDir,
      lineCount: lines.length
    };
  }

  var api = { analyze: analyze, parseOCR: parseOCR, detectColumns: detectColumns, rowsFromColumns: rowsFromColumns, lineDir: lineDir };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.GeoOCR = api;
})(typeof window !== 'undefined' ? window : this);
