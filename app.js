/* 035 Records billing app. Data lives in localStorage on the phone. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var KEY = 'studiobill.v1';
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var MONTHS_FULL = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

  var DEFAULTS = {
    biz: '035 Records', notes: '', vat: false, invPrefix: 'INV-', nextNo: 1, numbering: 'month', counters: {}, logo: null,
    bank: { holder: '', bank: '', type: '', acc: '', branch: '', other: '', useRef: true },
    sessionMin: 180, sessionPrice: 750, otRate: 300, otStep: 15, leasePrice: 300, exclusivePrice: 1500
  };

  var state = { settings: clone(DEFAULTS), invoices: [], lastBackup: null };
  var period = 'month';
  var openId = null;
  var form = { projects: [], beats: [], extras: [] }; // what is being typed into the Invoice tab
  var memStore = null; // fallback if localStorage is blocked

  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function todayISO() { var t = new Date(); return t.getFullYear() + '-' + pad(t.getMonth() + 1) + '-' + pad(t.getDate()); }
  function fmtDate(v) {
    if (!v) return '';
    var p = v.split('-'); if (p.length !== 3) return v;
    return parseInt(p[2], 10) + ' ' + MONTHS[parseInt(p[1], 10) - 1] + ' ' + p[0];
  }

  /* ---------- storage ---------- */
  function load() {
    try {
      var raw = localStorage.getItem(KEY);
      if (raw) merge(JSON.parse(raw));
    } catch (e) { if (memStore) merge(memStore); }
  }
  function merge(d) {
    if (!d || typeof d !== 'object') return;
    if (d.settings) {
      var s = d.settings;
      Object.keys(DEFAULTS).forEach(function (k) {
        if (k === 'bank') {
          if (s.bank && typeof s.bank === 'object') Object.keys(DEFAULTS.bank).forEach(function (f) { if (s.bank[f] !== undefined) state.settings.bank[f] = s.bank[f]; });
        } else if (s[k] !== undefined) state.settings[k] = s[k];
      });
    }
    if (d.settings && d.settings.sessionMin === undefined && +d.settings.sessionHours > 0) state.settings.sessionMin = Math.round(+d.settings.sessionHours * 60);
    if (Array.isArray(d.invoices)) state.invoices = d.invoices;
    if (d.lastBackup) state.lastBackup = d.lastBackup;
  }
  function save() {
    memStore = clone(state);
    try { localStorage.setItem(KEY, JSON.stringify(state)); return true; } catch (e) { return false; }
  }

  /* ---------- toast ---------- */
  var toastTimer;
  function toast(msg) {
    var t = $('toast'); t.textContent = msg; t.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.classList.remove('show'); }, 2600);
  }

  /* ---------- invoice numbering ---------- */
  // Three ways to number invoices (Rates tab):
  //   month: INV-2026-12-001, a fresh sequence each month (by the invoice date)
  //   year:  INV-2026-0001, a fresh sequence each year
  //   all:   INV-0001, one running number
  // The sequence moves on every time an invoice is saved, and a number is never handed out twice.
  var noTouched = false; // true once the user types their own number into the form
  function padN(n, width) { var s = String(n); while (s.length < width) s = '0' + s; return s; }
  function numberHead(mode, dateISO) {
    var prefix = state.settings.invPrefix || '';
    if (mode === 'month') return { key: dateISO.slice(0, 7), head: prefix + dateISO.slice(0, 7) + '-', width: 3 };
    if (mode === 'year') return { key: dateISO.slice(0, 4), head: prefix + dateISO.slice(0, 4) + '-', width: 4 };
    return null;
  }
  function maxSeq(head) {
    var max = 0;
    state.invoices.forEach(function (i) {
      if (i.no && String(i.no).indexOf(head) === 0) { var rest = String(i.no).slice(head.length); if (/^\d+$/.test(rest)) max = Math.max(max, parseInt(rest, 10)); }
    });
    return max;
  }
  function nextNumber(dateISO) {
    var st = state.settings, prefix = st.invPrefix || '';
    var d = dateISO || ($('j-date') && $('j-date').value) || todayISO();
    var used = {}; state.invoices.forEach(function (i) { used[i.no] = 1; });
    var h = numberHead(st.numbering, d), n;
    if (h) {
      n = Math.max(+(st.counters || {})[h.key] || 0, maxSeq(h.head)) + 1;
      while (used[h.head + padN(n, h.width)]) n++;
      return h.head + padN(n, h.width);
    }
    n = Math.max(1, Math.floor(+st.nextNo || 1));
    while (used[prefix + padN(n, 4)]) n++;
    return prefix + padN(n, 4);
  }
  function bumpCounter(no, dateISO) {
    var st = state.settings, prefix = st.invPrefix || '';
    var m = /(\d+)$/.exec(no || '');
    if (!m) return;
    var seq = parseInt(m[1], 10), h = numberHead(st.numbering, dateISO || todayISO());
    if (h) {
      if (String(no).indexOf(h.head) !== 0) return;
      if (!st.counters) st.counters = {};
      if (seq > (+st.counters[h.key] || 0)) st.counters[h.key] = seq;
    } else {
      if (String(no).indexOf(prefix) !== 0) return;
      if (seq + 1 > (+st.nextNo || 1)) st.nextNo = seq + 1;
    }
  }
  function refreshNumber() { if (!noTouched) $('j-no').value = nextNumber(); }
  function updateNumberingUI() {
    $('f-nextno').hidden = state.settings.numbering !== 'all';
    $('num-hint').textContent = 'Next invoice number: ' + nextNumber();
  }

  /* ---------- invoice rendering ---------- */
  // Banking details as label/value rows. A saved invoice keeps the details it was made with.
  function bankRows(inv) {
    var b = inv.bank != null ? inv.bank : state.settings.bank, r = [];
    if (!b) return r;
    [['Account holder', b.holder], ['Bank', b.bank], ['Account type', b.type], ['Account number', b.acc], ['Branch code', b.branch]].forEach(function (x) {
      if (String(x[1] || '').trim()) r.push([x[0], String(x[1]).trim()]);
    });
    if (r.length && b.useRef !== false && inv.no) r.push(['Payment reference', inv.no]);
    if (String(b.other || '').trim()) r.push(['Other payment option', String(b.other).trim()]);
    return r;
  }

  function sheetHTML(inv) {
    var biz = inv.biz || state.settings.biz;
    var notes = inv.notes != null ? inv.notes : state.settings.notes;
    var logo = state.settings.logo;
    var h = '<div class="sheet">' + (logo && logo.data ? '<div class="sheet-logo"><img alt="" src="' + logo.data + '"></div>' : '') +
      '<div class="sheet-head"><div><h3>INVOICE</h3><div class="biz">' + esc(biz || 'Your Studio Name') +
      '</div></div><div class="meta">' + esc(inv.no) + '<br>' + esc(fmtDate(inv.date)) + '</div></div>' +
      '<div class="billto"><span class="k">Billed to</span>' + esc(inv.client || 'Artist or client name') + '</div>' +
      '<div class="tbl-wrap"><table><thead><tr><th>Description</th><th class="n">Amount</th></tr></thead><tbody>';
    inv.lines.forEach(function (l) {
      if (l.head) { h += '<tr class="head"><td colspan="2">' + esc(l.d) + '</td></tr>'; return; }
      h += '<tr><td>' + esc(l.d) + (l.sub ? '<span class="d">' + esc(l.sub) + '</span>' : '') + '</td><td class="n">' + FB.money(l.amt) + '</td></tr>';
    });
    h += '</tbody></table></div><div class="totals"><div><span>Subtotal</span><span>' + FB.money(inv.sub) + '</span></div>';
    if (inv.vat) h += '<div><span>VAT 15%</span><span>' + FB.money(inv.vat) + '</span></div>';
    h += '<div class="grand"><span>Total due</span><span>' + FB.money(inv.total) + '</span></div></div>';
    var bank = bankRows(inv);
    if (bank.length) {
      h += '<div class="bank"><span class="k">Banking details</span><dl>' +
        bank.map(function (r) { return '<dt>' + esc(r[0]) + '</dt><dd>' + esc(r[1]) + '</dd>'; }).join('') + '</dl></div>';
    }
    h += '<div class="notes">' + esc(notes) + '</div></div>';
    return h;
  }

  function taskSummary(c) {
    var names = form.projects.filter(function (p) { return p.sessions.length; }).map(function (p, i) { return String(p.name || '').trim() || 'Project ' + (i + 1); });
    var parts = [];
    if (names.length) parts.push(names.slice(0, 2).join(', ') + (names.length > 2 ? ' +' + (names.length - 2) : ''));
    if (c.sessions) parts.push(c.sessions + (c.sessions === 1 ? ' session' : ' sessions'));
    if (c.beats) parts.push(c.beats + (c.beats === 1 ? ' beat' : ' beats'));
    return parts.join(' · ');
  }

  function buildInvoice() {
    var c = FB.compute(form, state.settings);
    var date = $('j-date').value || todayISO();
    var inv = {
      id: null, no: $('j-no').value.trim() || nextNumber(date), date: date, client: $('j-client').value.trim(), task: taskSummary(c),
      billedMin: c.studioMin, overtimeMin: c.overtimeMin, sessions: c.sessions, beats: c.beats, lines: c.lines,
      sub: c.sub, vat: c.vat, total: c.total, paid: false,
      biz: state.settings.biz, notes: state.settings.notes, bank: clone(state.settings.bank), src: clone(form)
    };
    return { inv: inv, c: c };
  }
  function currentInvoice() { return buildInvoice().inv; }

  function renderPreview() {
    var r = buildInvoice(), inv = r.inv, c = r.c;
    $('preview').innerHTML = sheetHTML(inv);
    $('t-amount').textContent = FB.money(inv.total);
    var parts = [];
    if (c.sessions) parts.push(c.sessions + (c.sessions === 1 ? ' session' : ' sessions'));
    if (c.overtimeMin) parts.push(c.overtimeMin + ' min overtime');
    if (c.beats) parts.push(c.beats + (c.beats === 1 ? ' beat' : ' beats'));
    if (c.extras) parts.push(c.extras + (c.extras === 1 ? ' extra charge' : ' extra charges'));
    $('t-cap').textContent = parts.length ? parts.join(' · ') : 'Add a studio project or a beat to start';
    c.sessionInfo.forEach(function (si) {
      var el = document.querySelector('#projects .proj[data-p="' + si.pi + '"] .sess[data-s="' + si.si + '"] .sess-calc');
      if (el) el.textContent = si.text;
    });
  }

  function plainText(inv) {
    var o = ['INVOICE ' + inv.no, inv.biz || state.settings.biz || 'Your Studio Name', 'Date: ' + fmtDate(inv.date), 'Billed to: ' + (inv.client || 'Artist or client name'), ''];
    inv.lines.forEach(function (l) {
      if (l.head) { o.push(''); o.push(String(l.d).toUpperCase()); return; }
      o.push(l.d + ' ... ' + FB.money(l.amt)); if (l.sub) o.push('   ' + l.sub);
    });
    o.push(''); o.push('Subtotal: ' + FB.money(inv.sub));
    if (inv.vat) o.push('VAT 15%: ' + FB.money(inv.vat));
    o.push('TOTAL DUE: ' + FB.money(inv.total));
    var bank = bankRows(inv);
    if (bank.length) { o.push(''); o.push('Banking details:'); bank.forEach(function (r) { o.push(r[0] + ': ' + r[1]); }); }
    var n = (inv.notes != null ? inv.notes : state.settings.notes) || '';
    if (n.trim()) { o.push(''); o.push(n.trim()); }
    return o.join('\n');
  }

  /* ---------- actions on an invoice ---------- */
  function copyText(inv) {
    var text = plainText(inv);
    function manual() { toast('Copy blocked by the browser. Use Share PDF instead.'); }
    try { navigator.clipboard.writeText(text).then(function () { toast('Copied. Paste it into WhatsApp or email.'); }, manual); }
    catch (e) { manual(); }
  }

  /* ---------- PDF: build a real file, then share it or download it ---------- */
  function pdfFile(inv) {
    var totals = [['Subtotal', FB.money(inv.sub)]];
    if (inv.vat) totals.push(['VAT 15%', FB.money(inv.vat)]);
    var bytes = FBPDF.build({
      title: inv.no, biz: inv.biz || state.settings.biz, no: inv.no, dateText: fmtDate(inv.date), client: inv.client,
      lines: inv.lines.map(function (l) { return l.head ? { head: true, d: l.d } : { d: l.d, sub: l.sub, amt: FB.money(l.amt) }; }),
      totals: totals, grand: ['Total due', FB.money(inv.total)], bank: bankRows(inv), logo: logoForPdf(),
      notes: inv.notes != null ? inv.notes : state.settings.notes
    });
    var name = (inv.no + (inv.client ? ' ' + inv.client : '')).replace(/[^A-Za-z0-9 _-]+/g, '').trim().replace(/\s+/g, '-') || 'invoice';
    return { blob: new Blob([bytes], { type: 'application/pdf' }), name: name + '.pdf' };
  }
  function downloadInvoice(inv) {
    try { var f = pdfFile(inv); downloadBlob(f.name, f.blob); toast('PDF saved: ' + f.name); }
    catch (e) { toast('Could not make the PDF.'); }
  }
  function shareInvoice(inv) {
    var f;
    try { f = pdfFile(inv); } catch (e) { toast('Could not make the PDF.'); return; }
    var file = null;
    try { file = new File([f.blob], f.name, { type: 'application/pdf' }); } catch (e) { /* old browser */ }
    if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
      navigator.share({ files: [file], title: 'Invoice ' + inv.no }).catch(function (err) {
        if (!err || err.name !== 'AbortError') { downloadBlob(f.name, f.blob); toast('Sharing failed, so the PDF was saved to your phone instead.'); }
      });
    } else {
      downloadBlob(f.name, f.blob);
      toast('This browser cannot share files, so the PDF was saved instead.');
    }
  }

  /* ---------- tabs ---------- */
  function showTab(name) {
    ['new', 'history', 'rates'].forEach(function (t) {
      $('v-' + t).hidden = t !== name;
    });
    document.querySelectorAll('.tabs button').forEach(function (b) {
      if (b.dataset.tab === name) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
    if (name === 'history') renderHistory();
    if (name === 'rates') { renderBackupNote(); updateNumberingUI(); }
    window.scrollTo(0, 0);
  }

  /* ---------- new invoice form ---------- */
  function newSession(prevDate) { return { date: prevDate || todayISO(), start: '', end: '', minutes: '', booked: '', price: '' }; }

  function sessHTML(s, si) {
    var adj = String(s.minutes || '') !== '' || String(s.booked || '') !== '' || String(s.price || '') !== '';
    return '<div class="sess" data-s="' + si + '"><div class="sess-top"><b>Session ' + (si + 1) + '</b>' +
      '<button type="button" class="link danger" data-act="rm-session">Remove</button></div>' +
      '<label class="fld"><span>Date</span><input type="date" data-f="date" value="' + esc(s.date) + '"></label>' +
      '<div class="row2"><label class="fld"><span>Start time</span><input type="time" data-f="start" value="' + esc(s.start) + '"></label>' +
      '<label class="fld"><span>End time</span><input type="time" data-f="end" value="' + esc(s.end) + '"></label></div>' +
      '<details class="more"' + (adj ? ' open' : '') + '><summary>Adjust this session</summary>' +
      '<div class="row2"><label class="fld"><span>Minutes used (if no times)</span><input type="number" data-f="minutes" min="0" step="5" inputmode="numeric" value="' + esc(s.minutes) + '"></label>' +
      '<label class="fld"><span>Booked minutes</span><input type="number" data-f="booked" min="0" step="5" inputmode="numeric" placeholder="' + esc(state.settings.sessionMin) + '" value="' + esc(s.booked) + '"></label></div>' +
      '<label class="fld"><span>Session price for this session (R)</span><input type="number" data-f="price" min="0" step="1" inputmode="decimal" placeholder="' + esc(state.settings.sessionPrice) + '" value="' + esc(s.price) + '"></label>' +
      '</details><p class="sess-calc"></p></div>';
  }
  function renderForm() {
    $('projects').innerHTML = form.projects.length ? form.projects.map(function (p, pi) {
      return '<div class="proj" data-p="' + pi + '"><div class="proj-head">' +
        '<input type="text" data-f="name" aria-label="Project name" placeholder="Project name, e.g. Summer EP" autocomplete="off" value="' + esc(p.name) + '">' +
        '<button type="button" class="link danger" data-act="rm-project">Remove</button></div>' +
        p.sessions.map(sessHTML).join('') +
        '<button type="button" class="btn small add-sess" data-act="add-session">Add another session or day</button></div>';
    }).join('') : '<p class="empty-note">No studio sessions yet.</p>';

    $('beats').innerHTML = form.beats.length ? form.beats.map(function (b, bi) {
      return '<div class="beat" data-b="' + bi + '"><label class="fld"><span>Beat name</span><input type="text" data-f="name" autocomplete="off" placeholder="e.g. Midnight Drive" value="' + esc(b.name) + '"></label>' +
        '<div class="row2"><label class="fld"><span>Sale type</span><select data-f="type">' +
        ['lease|Lease', 'exclusive|Exclusive', 'custom|Custom price'].map(function (o) { var p = o.split('|'); return '<option value="' + p[0] + '"' + (b.type === p[0] ? ' selected' : '') + '>' + p[1] + '</option>'; }).join('') +
        '</select></label><label class="fld"><span>Price (R)</span><input type="number" data-f="price" min="0" step="1" inputmode="decimal" value="' + esc(b.price) + '"></label></div>' +
        '<div class="row-end"><button type="button" class="link danger" data-act="rm-beat">Remove beat</button></div></div>';
    }).join('') : '<p class="empty-note">No beats on this invoice.</p>';

    $('extras').innerHTML = form.extras.length ? form.extras.map(function (x, xi) {
      return '<div class="extra" data-x="' + xi + '"><label class="fld"><span>Description</span><input type="text" data-f="desc" autocomplete="off" placeholder="e.g. Mixing and mastering" value="' + esc(x.desc) + '"></label>' +
        '<label class="fld"><span>Amount (R), minus for a discount</span><input type="number" data-f="amt" step="1" inputmode="decimal" value="' + esc(x.amt) + '"></label>' +
        '<div class="row-end"><button type="button" class="link danger" data-act="rm-extra">Remove</button></div></div>';
    }).join('') : '<p class="empty-note">No other charges.</p>';
    renderPreview();
  }

  function onProjectsInput(e) {
    var t = e.target, f = t.dataset.f; if (!f) return;
    var pe = t.closest('.proj'); if (!pe) return;
    var p = form.projects[+pe.dataset.p]; if (!p) return;
    var se = t.closest('.sess');
    if (se) { var s = p.sessions[+se.dataset.s]; if (s) s[f] = t.value; } else p[f] = t.value;
    renderPreview();
  }
  function onProjectsClick(e) {
    var b = e.target.closest('[data-act]'); if (!b) return;
    var pe = b.closest('.proj'), p = pe ? form.projects[+pe.dataset.p] : null;
    if (b.dataset.act === 'rm-project' && p) form.projects.splice(+pe.dataset.p, 1);
    else if (b.dataset.act === 'add-session' && p) p.sessions.push(newSession(p.sessions.length ? p.sessions[p.sessions.length - 1].date : null));
    else if (b.dataset.act === 'rm-session' && p) p.sessions.splice(+b.closest('.sess').dataset.s, 1);
    else return;
    renderForm();
  }
  function onBeatsInput(e) {
    var t = e.target, f = t.dataset.f; if (!f) return;
    var row = t.closest('.beat'), b = row ? form.beats[+row.dataset.b] : null; if (!b) return;
    b[f] = t.value;
    if (f === 'type' && t.value !== 'custom') { // picking a type fills in its price from the Rates tab
      b.price = String(t.value === 'lease' ? state.settings.leasePrice : state.settings.exclusivePrice);
      row.querySelector('[data-f="price"]').value = b.price;
    }
    renderPreview();
  }
  function onExtrasInput(e) {
    var t = e.target, f = t.dataset.f; if (!f) return;
    var row = t.closest('.extra'), x = row ? form.extras[+row.dataset.x] : null; if (!x) return;
    x[f] = t.value; renderPreview();
  }

  function resetForm() {
    form = { projects: [], beats: [], extras: [] };
    $('j-client').value = '';
    $('j-date').value = todayISO(); noTouched = false; $('j-no').value = nextNumber();
    renderForm();
  }
  function fillClients() {
    var seen = {}, html = '';
    state.invoices.slice().reverse().forEach(function (i) {
      if (i.client && !seen[i.client.toLowerCase()]) { seen[i.client.toLowerCase()] = 1; html += '<option value="' + esc(i.client) + '">'; }
    });
    $('clients').innerHTML = html;
  }
  function saveInvoice() {
    var inv = currentInvoice();
    if (!inv.client) { toast('Add the artist or client name first.'); $('j-client').focus(); return null; }
    if (!inv.lines.length) { toast('Add a studio project or a beat first.'); return null; }
    if (state.invoices.some(function (i) { return i.no === inv.no; })) { inv.no = nextNumber(inv.date); }
    inv.id = 'i' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    state.invoices.push(inv);
    bumpCounter(inv.no, inv.date);
    $('r-nextno').value = state.settings.nextNo;
    var ok = save();
    toast(ok ? 'Saved ' + inv.no : 'Saved for now, but this browser is blocking storage.');
    fillClients(); resetForm();
    return inv;
  }

  /* ---------- rates form ---------- */
  /* ---------- company logo: shrunk, flattened onto white and stored as a JPEG ---------- */
  function renderLogoBox() {
    var L = state.settings.logo, box = $('logo-box');
    if (L && L.data) { box.innerHTML = '<img alt="Company logo" src="' + L.data + '">'; $('b-logo-rm').hidden = false; $('b-logo').textContent = 'Change logo'; }
    else { box.textContent = 'No logo'; $('b-logo-rm').hidden = true; $('b-logo').textContent = 'Choose logo'; }
  }
  function processLogo(file) {
    var url = URL.createObjectURL(file), img = new Image();
    img.onload = function () {
      URL.revokeObjectURL(url);
      if (!img.width || !img.height) { toast('That image has no size. Try a PNG or JPG.'); return; }
      var sc = Math.min(1, 480 / img.width, 240 / img.height);
      var w = Math.max(1, Math.round(img.width * sc)), h = Math.max(1, Math.round(img.height * sc));
      var c = document.createElement('canvas'); c.width = w; c.height = h;
      var x = c.getContext('2d'); x.fillStyle = '#ffffff'; x.fillRect(0, 0, w, h); x.drawImage(img, 0, 0, w, h);
      state.settings.logo = { data: c.toDataURL('image/jpeg', 0.9), w: w, h: h };
      var ok = save(); renderLogoBox(); renderPreview();
      toast(ok ? 'Logo saved.' : 'Logo added, but this browser is blocking storage.');
    };
    img.onerror = function () { URL.revokeObjectURL(url); toast('That file could not be read as an image. Try a PNG or JPG.'); };
    img.src = url;
  }
  function logoForPdf() {
    var L = state.settings.logo;
    if (!L || !L.data) return null;
    try {
      var bin = atob(L.data.split(',')[1]), bytes = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return { bytes: bytes, w: L.w, h: L.h };
    } catch (e) { return null; }
  }

  var BANK_FIELDS = { 'b-holder': 'holder', 'b-bank': 'bank', 'b-type': 'type', 'b-acc': 'acc', 'b-branch': 'branch', 'b-other': 'other' };
  var RATE_FIELDS = { 'r-sessmin': 'sessionMin', 'r-sessprice': 'sessionPrice', 'r-otrate': 'otRate', 'r-otstep': 'otStep', 'r-lease': 'leasePrice', 'r-excl': 'exclusivePrice' };
  function fillRates() {
    var s = state.settings;
    $('r-biz').value = s.biz; $('r-notes').value = s.notes; $('r-vat').checked = !!s.vat;
    Object.keys(BANK_FIELDS).forEach(function (id) { $(id).value = s.bank[BANK_FIELDS[id]] || ''; });
    $('b-useref').checked = s.bank.useRef !== false;
    renderLogoBox();
    $('r-prefix').value = s.invPrefix; $('r-nextno').value = s.nextNo; $('r-numbering').value = s.numbering;
    updateNumberingUI();
    Object.keys(RATE_FIELDS).forEach(function (id) { $(id).value = s[RATE_FIELDS[id]]; });
    $('j-biz').value = s.biz;
  }
  function readRates() {
    var s = state.settings;
    s.biz = $('r-biz').value.trim(); s.notes = $('r-notes').value; s.vat = $('r-vat').checked;
    Object.keys(BANK_FIELDS).forEach(function (id) { s.bank[BANK_FIELDS[id]] = $(id).value.trim(); });
    s.bank.useRef = $('b-useref').checked;
    s.invPrefix = $('r-prefix').value.trim();
    s.numbering = $('r-numbering').value;
    var nn = parseInt($('r-nextno').value, 10); if (isFinite(nn) && nn >= 1) s.nextNo = nn;
    Object.keys(RATE_FIELDS).forEach(function (id) {
      var v = parseFloat($(id).value); if (isFinite(v) && v >= 0) s[RATE_FIELDS[id]] = v;
    });
    $('j-biz').value = s.biz;
    save(); refreshNumber(); updateNumberingUI(); renderPreview();
  }
  function readBizFromInvoiceTab() {
    state.settings.biz = $('j-biz').value.trim();
    $('r-biz').value = state.settings.biz;
    save(); renderPreview();
  }

  /* ---------- history ---------- */
  function setupPeriodPickers() {
    var years = {}, nowY = new Date().getFullYear();
    years[nowY] = 1;
    state.invoices.forEach(function (i) { years[(i.date || '').slice(0, 4)] = 1; });
    var ys = Object.keys(years).filter(Boolean).sort().reverse();
    var cur = $('h-year').value || String(nowY);
    $('h-year').innerHTML = ys.map(function (y) { return '<option>' + y + '</option>'; }).join('');
    $('h-year').value = ys.indexOf(cur) > -1 ? cur : String(nowY);
    if (!$('h-month').value) $('h-month').value = todayISO().slice(0, 7);
  }
  function inPeriod(i) {
    var d = i.date || '';
    if (period === 'month') return d.slice(0, 7) === $('h-month').value;
    if (period === 'year') return d.slice(0, 4) === $('h-year').value;
    return true;
  }
  function renderHistory() {
    setupPeriodPickers();
    $('h-month').hidden = period !== 'month';
    $('h-year').hidden = period !== 'year';
    document.querySelectorAll('.seg button').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.period === period)); });

    var list = state.invoices.filter(inPeriod);
    var q = $('h-search').value.trim().toLowerCase();
    var shown = q ? list.filter(function (i) { return (i.client + ' ' + i.task + ' ' + i.no).toLowerCase().indexOf(q) > -1; }) : list;
    shown = shown.slice().sort(function (a, b) { return (b.date + b.no).localeCompare(a.date + a.no); });

    var sm = FB.summarize(list);
    $('sum-total').textContent = FB.money(sm.total);
    $('sum-paid').textContent = FB.money(sm.paid);
    $('sum-out').textContent = FB.money(sm.outstanding);
    $('sum-count').textContent = sm.count;
    $('sum-hours').textContent = sm.count ? FB.dur(sm.minutes) + ' studio time' : '';

    // breakdown for Year (by month) and All time (by year)
    var bc = $('breakdown-card');
    if (period === 'month' || !list.length) { bc.hidden = true; }
    else {
      var buckets = {}, order = [];
      list.forEach(function (i) {
        var k = period === 'year' ? (i.date || '').slice(0, 7) : (i.date || '').slice(0, 4);
        if (!buckets[k]) { buckets[k] = 0; order.push(k); }
        buckets[k] += i.total;
      });
      order.sort();
      var max = Math.max.apply(null, order.map(function (k) { return buckets[k]; })) || 1;
      $('breakdown-title').textContent = period === 'year' ? 'By month' : 'By year';
      $('breakdown').innerHTML = order.map(function (k) {
        var label = period === 'year' ? MONTHS[parseInt(k.slice(5), 10) - 1] : k;
        return '<div class="bd-row"><span>' + label + '</span><span class="bd-bar"><i style="width:' + Math.max(2, buckets[k] / max * 100) + '%"></i></span><span class="bd-amt">' + FB.money(buckets[k]) + '</span></div>';
      }).join('');
      bc.hidden = false;
    }

    // List grouped under a heading for each month, newest first, with that month's count and total.
    var groups = {};
    shown.forEach(function (i) { var k = (i.date || '').slice(0, 7); (groups[k] = groups[k] || []).push(i); });
    var html = '', lastKey = null;
    shown.forEach(function (i) {
      var k = (i.date || '').slice(0, 7);
      if (k !== lastKey) {
        lastKey = k;
        var g = groups[k], tot = 0; g.forEach(function (x) { tot += x.total; });
        var label = /^\d{4}-\d{2}$/.test(k) ? MONTHS_FULL[parseInt(k.slice(5), 10) - 1] + ' ' + k.slice(0, 4) : 'No date';
        html += '<div class="grp"><span>' + esc(label) + '</span><span>' + g.length + (g.length === 1 ? ' invoice' : ' invoices') + ' · ' + FB.money(tot) + '</span></div>';
      }
      html += '<button type="button" class="inv-row" data-id="' + esc(i.id) + '"><div class="r1"><b>' + esc(i.client) + '</b><span class="amt">' + FB.money(i.total) + '</span></div>' +
        '<div class="r2"><span>' + esc(i.no) + ' · ' + esc(fmtDate(i.date)) + ' · ' + esc(i.task || 'Invoice') + '</span><span class="pill ' + (i.paid ? 'paid' : 'unpaid') + '">' + (i.paid ? 'Paid' : 'Unpaid') + '</span></div></button>';
    });
    $('h-list').innerHTML = html;
    $('h-empty').hidden = shown.length > 0;
  }

  function findInv(id) { for (var i = 0; i < state.invoices.length; i++) if (state.invoices[i].id === id) return state.invoices[i]; return null; }

  function openDetail(id) {
    var inv = findInv(id); if (!inv) return;
    openId = id;
    $('d-sheet').innerHTML = sheetHTML(inv);
    $('d-meta').textContent = inv.paid ? 'Marked as paid.' : 'Not yet paid.';
    $('d-paid').textContent = inv.paid ? 'Mark as unpaid' : 'Mark as paid';
    var del = $('d-del'); del.textContent = 'Delete'; del.classList.remove('armed');
    $('detail').hidden = false;
    $('detail').scrollTop = 0;
  }
  function closeDetail() { $('detail').hidden = true; openId = null; renderHistory(); }

  /* ---------- CSV and backup ---------- */
  function csvCell(v) { v = String(v == null ? '' : v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }
  function downloadBlob(name, blob) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a'); a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 30000);
  }
  function download(name, mime, text) { downloadBlob(name, new Blob([text], { type: mime })); }
  function exportCSV() {
    var list = state.invoices.filter(inPeriod).sort(function (a, b) { return a.date.localeCompare(b.date); });
    if (!list.length) { toast('Nothing to export for this period.'); return; }
    var rows = [['Invoice', 'Date', 'Artist or client', 'Details', 'Sessions', 'Studio hours', 'Overtime hours', 'Beats', 'Subtotal', 'VAT', 'Total', 'Paid']];
    list.forEach(function (i) { rows.push([i.no, i.date, i.client, i.task, i.sessions || 0, FB.r2((i.billedMin || 0) / 60), FB.r2((i.overtimeMin || 0) / 60), i.beats || 0, i.sub, i.vat, i.total, i.paid ? 'Yes' : 'No']); });
    download('035-records-' + period + '.csv', 'text/csv', rows.map(function (r) { return r.map(csvCell).join(','); }).join('\n'));
  }
  function backup() {
    state.lastBackup = new Date().toISOString(); save();
    download('035-records-backup-' + todayISO() + '.json', 'application/json', JSON.stringify({ app: 'studiobill', version: 1, settings: state.settings, invoices: state.invoices }, null, 2));
    renderBackupNote(); toast('Backup downloaded.');
  }
  function restore(file) {
    var r = new FileReader();
    r.onload = function () {
      try {
        var d = JSON.parse(r.result);
        if (!d || d.app !== 'studiobill' || !Array.isArray(d.invoices)) throw new Error('bad');
        var have = {}; state.invoices.forEach(function (i) { have[i.id] = 1; });
        var added = 0;
        d.invoices.forEach(function (i) { if (i && i.id && !have[i.id]) { state.invoices.push(i); added++; } });
        if (d.settings) merge({ settings: d.settings });
        save(); fillRates(); fillClients(); renderPreview();
        toast('Restored. ' + added + ' invoice' + (added === 1 ? '' : 's') + ' added.');
      } catch (e) { toast('That file is not a backup from this app.'); }
    };
    r.readAsText(file);
  }
  function renderBackupNote() {
    $('backup-note').textContent = state.lastBackup
      ? 'Last backup: ' + fmtDate(state.lastBackup.slice(0, 10)) + '. ' + state.invoices.length + ' invoices saved.'
      : 'No backup yet. ' + state.invoices.length + ' invoices saved.';
  }

  /* ---------- wire up ---------- */
  function init() {
    // Tab buttons first, so navigation still works even if something later fails.
    document.querySelectorAll('.tabs button').forEach(function (b) {
      b.addEventListener('click', function () {
        try { showTab(b.dataset.tab); } catch (e) { toast('Something went wrong opening that page.'); }
      });
    });
    load();
    fillRates(); fillClients();
    $('j-date').value = todayISO(); $('j-no').value = nextNumber();
    $('h-month').value = todayISO().slice(0, 7);

    $('j-biz').addEventListener('input', readBizFromInvoiceTab);

    ['j-client', 'j-date', 'j-no'].forEach(function (id) {
      $(id).addEventListener('input', renderPreview);
      $(id).addEventListener('change', renderPreview);
    });
    $('j-no').addEventListener('input', function () { noTouched = true; });
    // The invoice date decides which month or year the number belongs to.
    ['input', 'change'].forEach(function (ev) { $('j-date').addEventListener(ev, function () { refreshNumber(); renderPreview(); }); });

    Object.keys(RATE_FIELDS).concat(Object.keys(BANK_FIELDS), ['b-useref', 'r-biz', 'r-notes', 'r-vat', 'r-prefix', 'r-nextno', 'r-numbering']).forEach(function (id) {
      $(id).addEventListener('input', readRates); $(id).addEventListener('change', readRates);
    });

    ['input', 'change'].forEach(function (ev) {
      $('projects').addEventListener(ev, onProjectsInput);
      $('beats').addEventListener(ev, onBeatsInput);
      $('extras').addEventListener(ev, onExtrasInput);
    });
    $('projects').addEventListener('click', onProjectsClick);
    $('beats').addEventListener('click', function (e) {
      var b = e.target.closest('[data-act="rm-beat"]'); if (!b) return;
      form.beats.splice(+b.closest('.beat').dataset.b, 1); renderForm();
    });
    $('extras').addEventListener('click', function (e) {
      var b = e.target.closest('[data-act="rm-extra"]'); if (!b) return;
      form.extras.splice(+b.closest('.extra').dataset.x, 1); renderForm();
    });
    $('b-addproj').addEventListener('click', function () {
      form.projects.push({ name: '', sessions: [newSession(form.projects.length ? form.projects[form.projects.length - 1].sessions.slice(-1)[0].date : null)] });
      renderForm();
    });
    $('b-addbeat').addEventListener('click', function () { form.beats.push({ name: '', type: 'lease', price: String(state.settings.leasePrice) }); renderForm(); });
    $('b-addextra').addEventListener('click', function () { form.extras.push({ desc: '', amt: '' }); renderForm(); });

    $('b-save').addEventListener('click', saveInvoice);
    // Sharing or downloading saves the invoice first, so its number is never used twice.
    $('b-share').addEventListener('click', function () { var i = saveInvoice(); if (i) shareInvoice(i); });
    $('b-pdf').addEventListener('click', function () { var i = saveInvoice(); if (i) downloadInvoice(i); });
    $('b-copy').addEventListener('click', function () { copyText(currentInvoice()); });

    document.querySelectorAll('.seg button').forEach(function (b) { b.addEventListener('click', function () { period = b.dataset.period; renderHistory(); }); });
    ['h-month', 'h-year'].forEach(function (id) { $(id).addEventListener('input', renderHistory); $(id).addEventListener('change', renderHistory); });
    // Search redraws only while typing. A redraw on blur would swallow the first tap on a result.
    $('h-search').addEventListener('input', renderHistory);
    $('h-list').addEventListener('click', function (e) { var b = e.target.closest('.inv-row'); if (b) openDetail(b.dataset.id); });
    $('b-csv').addEventListener('click', exportCSV);

    $('d-close').addEventListener('click', closeDetail);
    $('d-sharepdf').addEventListener('click', function () { var i = findInv(openId); if (i) shareInvoice(i); });
    $('d-dlpdf').addEventListener('click', function () { var i = findInv(openId); if (i) downloadInvoice(i); });
    $('d-copy').addEventListener('click', function () { var i = findInv(openId); if (i) copyText(i); });
    $('d-paid').addEventListener('click', function () {
      var i = findInv(openId); if (!i) return; i.paid = !i.paid; save(); openDetail(openId);
      toast(i.paid ? 'Marked as paid.' : 'Marked as unpaid.');
    });
    $('d-del').addEventListener('click', function () {
      var btn = $('d-del');
      if (!btn.classList.contains('armed')) { btn.classList.add('armed'); btn.textContent = 'Tap again to delete'; setTimeout(function () { btn.classList.remove('armed'); btn.textContent = 'Delete'; }, 3500); return; }
      state.invoices = state.invoices.filter(function (i) { return i.id !== openId; });
      save(); fillClients(); closeDetail(); toast('Invoice deleted.');
    });

    $('b-backup').addEventListener('click', backup);
    $('b-logo').addEventListener('click', function () { $('f-logo').click(); });
    $('f-logo').addEventListener('change', function (e) { if (e.target.files[0]) processLogo(e.target.files[0]); e.target.value = ''; });
    $('b-logo-rm').addEventListener('click', function () { state.settings.logo = null; save(); renderLogoBox(); renderPreview(); toast('Logo removed.'); });
    $('b-restore').addEventListener('click', function () { $('f-restore').click(); });
    $('f-restore').addEventListener('change', function (e) { if (e.target.files[0]) restore(e.target.files[0]); e.target.value = ''; });

    renderForm();

    if ('serviceWorker' in navigator && location.protocol !== 'file:') {
      navigator.serviceWorker.register('sw.js').catch(function () {});
    }
  }
  init();
})();
