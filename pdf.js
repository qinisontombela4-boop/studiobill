/* FixBill: builds a real PDF file (A4, standard Helvetica fonts) with no libraries, so it works offline. */
(function (root) {
  var HELV = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];
  var BOLD = [278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611, 975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556, 333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584];

  function w(str, bold, size) {
    var t = bold ? BOLD : HELV, s = 0;
    for (var i = 0; i < str.length; i++) { var c = str.charCodeAt(i); s += (c >= 32 && c <= 126) ? t[c - 32] : 556; }
    return s * size / 1000;
  }
  function clean(s) {
    s = String(s == null ? '' : s)
      .replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-')
      .replace(/…/g, '...').replace(/ /g, ' ').replace(/\t/g, ' ').replace(/\r\n?/g, '\n');
    return s.replace(/[^\n\x20-\x7e\xa1-\xff]/g, '?');
  }
  function esc(s) { return s.replace(/[\\()]/g, '\\$&'); }
  function n(v) { return (Math.round(v * 100) / 100).toString(); }

  function wrap(text, bold, size, maxW) {
    var out = [];
    clean(text).split('\n').forEach(function (para) {
      if (para === '') { out.push(''); return; }
      var line = '';
      para.split(' ').forEach(function (word) {
        while (w(word, bold, size) > maxW && word.length > 1) { // break a very long word
          var k = word.length - 1; while (k > 1 && w(word.slice(0, k), bold, size) > maxW) k--;
          if (line) { out.push(line); line = ''; }
          out.push(word.slice(0, k)); word = word.slice(k);
        }
        var test = line ? line + ' ' + word : word;
        if (line && w(test, bold, size) > maxW) { out.push(line); line = word; } else line = test;
      });
      out.push(line);
    });
    return out;
  }

  /* d: {biz, no, dateText, client, lines:[{d, sub, amt}], totals:[[label, value]], grand:[label, value], notes, title} */
  function build(d) {
    var PW = 595.28, PH = 841.89, M = 48, CW = PW - 2 * M;
    var ACC = [0.231, 0.184, 0.561], INK = [0.1, 0.12, 0.13], GREY = [0.4, 0.43, 0.45], LINE = [0.8, 0.82, 0.82];
    var pages = [], cur = null, y = 0;

    function newPage() { cur = []; pages.push(cur); y = M; }
    function col(c, stroke) { return n(c[0]) + ' ' + n(c[1]) + ' ' + n(c[2]) + (stroke ? ' RG' : ' rg'); }
    function text(str, x, base, size, bold, color, align) {
      str = clean(str); if (!str) return;
      var xx = align === 'right' ? x - w(str, bold, size) : x;
      cur.push('BT ' + col(color) + ' /' + (bold ? 'F2' : 'F1') + ' ' + n(size) + ' Tf ' + n(xx) + ' ' + n(PH - base) + ' Td (' + esc(str) + ') Tj ET');
    }
    function rule(yy, width, color, x1, x2) {
      cur.push(col(color, true) + ' ' + n(width) + ' w ' + n(x1 == null ? M : x1) + ' ' + n(PH - yy) + ' m ' + n(x2 == null ? PW - M : x2) + ' ' + n(PH - yy) + ' l S');
    }
    function need(h) { if (y + h > PH - M) newPage(); }

    newPage();
    // Logo (a JPEG, drawn at the top left, scaled to fit a 150 x 56 pt box)
    if (d.logo && d.logo.bytes && d.logo.w > 0 && d.logo.h > 0) {
      var sc = Math.min(150 / d.logo.w, 56 / d.logo.h), lw = d.logo.w * sc, lh = d.logo.h * sc;
      cur.push('q ' + n(lw) + ' 0 0 ' + n(lh) + ' ' + n(M) + ' ' + n(PH - (y + lh)) + ' cm /Im1 Do Q');
      y += lh + 16;
    }
    // Header
    var NOW = 150; // width reserved for number/date on the right
    text('INVOICE', M, y + 22, 24, true, ACC);
    text(d.no, PW - M, y + 12, 12, true, INK, 'right');
    text(d.dateText, PW - M, y + 28, 10, false, GREY, 'right');
    y += 44;
    wrap(d.biz || 'Your Business Name', true, 13, CW - NOW).forEach(function (l) { text(l, M, y + 10, 13, true, INK); y += 17; });
    y += 8; rule(y, 1.6, INK); y += 22;

    // Billed to
    text('BILLED TO', M, y, 8, true, GREY); y += 16;
    wrap(d.client || 'Client name', false, 12, CW).forEach(function (l) { text(l, M, y, 12, false, INK); y += 16; });
    y += 14;

    // Table
    var AMTW = 100, DESCW = CW - AMTW - 14;
    text('DESCRIPTION', M, y, 8, true, GREY); text('AMOUNT', PW - M, y, 8, true, GREY, 'right');
    y += 7; rule(y, 0.8, LINE); y += 6;
    d.lines.forEach(function (l) {
      if (l.head) { // a heading for a project, the beats or other charges
        var hl = wrap(l.d, true, 11, CW);
        need(hl.length * 14 + 60); // keep the heading with its first line
        y += 10;
        hl.forEach(function (t) { text(t, M, y + 12, 11, true, ACC); y += 14; });
        y += 4;
        return;
      }
      var dl = wrap(l.d, false, 11, DESCW), sl = l.sub ? wrap(l.sub, false, 8.5, DESCW) : [];
      var h = dl.length * 14 + sl.length * 11.5 + 14;
      need(h + 20);
      var top = y + 14;
      text(l.amt, PW - M, top, 11, false, INK, 'right');
      dl.forEach(function (t) { text(t, M, top, 11, false, INK); top += 14; });
      sl.forEach(function (t) { text(t, M, top - 2, 8.5, false, GREY); top += 11.5; });
      y += h; rule(y - 4, 0.6, LINE);
    });

    // Totals
    y += 14; need(100);
    var TX = PW - M - 230;
    d.totals.forEach(function (t) { text(t[0], TX, y, 10, false, INK); text(t[1], PW - M, y, 10, false, INK, 'right'); y += 17; });
    y += 2; rule(y, 1.4, INK, TX, PW - M); y += 20;
    text(d.grand[0], TX, y, 14, true, INK); text(d.grand[1], PW - M, y, 14, true, INK, 'right'); y += 30;

    // Banking details: label and value in two columns
    if (d.bank && d.bank.length) {
      need(60);
      rule(y - 10, 0.6, LINE); y += 8;
      text('BANKING DETAILS', M, y, 8, true, GREY); y += 18;
      var VX = M + 125;
      d.bank.forEach(function (r) {
        var vl = wrap(r[1], true, 10.5, PW - M - VX);
        need(vl.length * 15 + 4);
        text(r[0], M, y, 9.5, false, GREY);
        vl.forEach(function (t) { text(t, VX, y, 10.5, true, INK); y += 15; });
      });
      y += 16;
    }

    // Notes and terms
    if (d.notes && String(d.notes).trim()) {
      need(40);
      text('NOTES', M, y, 8, true, GREY); y += 15;
      wrap(String(d.notes).trim(), false, 10, CW).forEach(function (l) { need(16); text(l, M, y, 10, false, INK); y += 14; });
    }

    // Assemble the file. Every character is below 256, so string length equals byte length.
    var objs = [];
    objs[1] = '<< /Type /Catalog /Pages 2 0 R >>';
    var kids = pages.map(function (_, i) { return (5 + 2 * i) + ' 0 R'; }).join(' ');
    objs[2] = '<< /Type /Pages /Kids [' + kids + '] /Count ' + pages.length + ' >>';
    objs[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
    objs[4] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>';
    var hasLogo = !!(d.logo && d.logo.bytes && d.logo.w > 0 && d.logo.h > 0);
    var imgId = 5 + 2 * pages.length + 1; // after the pages and the info object
    var xobj = hasLogo ? ' /XObject << /Im1 ' + imgId + ' 0 R >>' : '';
    pages.forEach(function (ops, i) {
      var stream = ops.join('\n');
      objs[5 + 2 * i] = '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + n(PW) + ' ' + n(PH) + '] /Resources << /Font << /F1 3 0 R /F2 4 0 R >>' + xobj + ' >> /Contents ' + (6 + 2 * i) + ' 0 R >>';
      objs[6 + 2 * i] = '<< /Length ' + stream.length + ' >>\nstream\n' + stream + '\nendstream';
    });
    var info = objs.length;
    objs[info] = '<< /Title (' + esc(clean(d.title || 'Invoice')) + ') /Producer (FixBill) >>';
    if (hasLogo) {
      var bin = '';
      for (var p = 0; p < d.logo.bytes.length; p += 8192) bin += String.fromCharCode.apply(null, d.logo.bytes.subarray(p, p + 8192));
      objs[imgId] = '<< /Type /XObject /Subtype /Image /Width ' + d.logo.w + ' /Height ' + d.logo.h +
        ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + bin.length + ' >>\nstream\n' + bin + '\nendstream';
    }

    var out = '%PDF-1.4\n', offs = [];
    for (var k = 1; k < objs.length; k++) { offs[k] = out.length; out += k + ' 0 obj\n' + objs[k] + '\nendobj\n'; }
    var xref = out.length;
    out += 'xref\n0 ' + objs.length + '\n0000000000 65535 f \n';
    for (k = 1; k < objs.length; k++) out += ('0000000000' + offs[k]).slice(-10) + ' 00000 n \n';
    out += 'trailer\n<< /Size ' + objs.length + ' /Root 1 0 R /Info ' + info + ' 0 R >>\nstartxref\n' + xref + '\n%%EOF';

    var bytes = new Uint8Array(out.length);
    for (var i = 0; i < out.length; i++) bytes[i] = out.charCodeAt(i) & 255;
    return bytes;
  }

  var api = { build: build, clean: clean };
  root.FBPDF = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
