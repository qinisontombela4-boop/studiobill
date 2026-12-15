/* 035 Records billing: pricing and summary logic. No DOM access, so it can be tested on its own. */
(function (root) {
  var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var BEAT_TYPES = { lease: 'Lease licence', exclusive: 'Exclusive rights', custom: '' };

  function r2(n) { return Math.round((n + Number.EPSILON) * 100) / 100; }

  function money(n) {
    var neg = n < 0;
    var parts = Math.abs(r2(n)).toFixed(2).split('.');
    parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
    return (neg ? '-' : '') + 'R ' + parts[0] + '.' + parts[1];
  }

  function dur(m) {
    m = Math.round(m);
    var h = Math.floor(m / 60), r = m % 60;
    if (!h) return r + ' min';
    return h + ' h' + (r ? ' ' + r + ' min' : '');
  }

  function mins(m) { return Math.round(m) + ' min'; }

  function fmtD(iso) {
    var p = String(iso || '').split('-');
    if (p.length !== 3) return '';
    return parseInt(p[2], 10) + ' ' + MON[parseInt(p[1], 10) - 1] + ' ' + p[0];
  }

  function parseT(t) {
    var m = /^(\d{1,2}):(\d{2})/.exec(t || '');
    return m ? parseInt(m[1], 10) * 60 + parseInt(m[2], 10) : null;
  }

  /* Minutes the artist used: start and end times (past midnight is fine), else the minutes typed in. */
  function sessionMinutes(se) {
    var a = parseT(se.start), b = parseT(se.end);
    if (a != null && b != null) {
      var d = (b - a + 1440) % 1440;
      if (d > 0) return d;
    }
    var m = parseFloat(se.minutes);
    return m > 0 ? Math.round(m) : 0;
  }

  /* form: {projects:[{name, sessions:[{date,start,end,minutes,booked,price}]}], beats:[{name,type,price}], extras:[{desc,amt}]}
     s:    {sessionMin, sessionPrice, otRate, otStep, vat}   (session length and overtime step are in minutes) */
  function compute(form, s) {
    var lines = [], sessionInfo = [];
    var sub = 0, studioMin = 0, otMin = 0, nSess = 0, nBeats = 0, nExtras = 0;
    var otRate = +s.otRate || 0, step = Math.max(1, +s.otStep || 15);

    (form.projects || []).forEach(function (p, pi) {
      var sessions = p.sessions || [];
      if (!sessions.length) return;
      lines.push({ head: true, d: String(p.name || '').trim() || 'Project ' + (pi + 1) });
      sessions.forEach(function (se, si) {
        nSess++;
        var used = sessionMinutes(se);
        var booked = Math.round(parseFloat(se.booked)); if (!(booked > 0)) booked = Math.round(+s.sessionMin || 0);
        var po = String(se.price == null ? '' : se.price).trim();
        var price = r2(po !== '' && isFinite(+po) ? Math.max(0, +po) : (+s.sessionPrice || 0));
        studioMin += used || booked; // no time entered counts as the booked session

        var when = fmtD(se.date);
        var times = se.start && se.end ? se.start + '-' + se.end : '';
        var detail = used ? mins(used) + ' used, ' + mins(booked) + ' booked' : mins(booked) + ' booked session';
        lines.push({ d: 'Session ' + (si + 1), sub: [[when, times].filter(Boolean).join(', '), detail].filter(Boolean).join('. '), amt: price });
        sub = r2(sub + price);

        var over = used > booked ? used - booked : 0, billedOver = 0, otAmt = 0;
        if (over > 0) {
          billedOver = Math.ceil(over / step) * step;
          otAmt = r2(billedOver / 60 * otRate);
          otMin += billedOver;
          lines.push({ d: 'Overtime', sub: mins(billedOver) + ' billed (' + mins(over) + ' over the session) at ' + money(otRate) + '/hour', amt: otAmt });
          sub = r2(sub + otAmt);
        }
        sessionInfo.push({
          pi: pi, si: si, used: used, booked: booked, over: over, billedOver: billedOver, price: price, otAmt: otAmt,
          text: (used ? mins(used) + ' used' : 'No time entered') + ' · ' + mins(booked) + ' booked' +
                (billedOver ? ' · ' + mins(billedOver) + ' overtime' : '') + ' = ' + money(r2(price + otAmt))
        });
      });
    });

    var beats = (form.beats || []).filter(function (b) { return String(b.name || '').trim() || (+b.price > 0); });
    if (beats.length) {
      lines.push({ head: true, d: 'Beats' });
      beats.forEach(function (b) {
        var price = r2(Math.max(0, +b.price || 0));
        lines.push({ d: String(b.name || '').trim() || 'Beat', sub: BEAT_TYPES[b.type] || '', amt: price });
        sub = r2(sub + price); nBeats++;
      });
    }

    var extras = (form.extras || []).filter(function (x) { return String(x.desc || '').trim() || (+x.amt || 0) !== 0; });
    if (extras.length) {
      lines.push({ head: true, d: 'Other charges' });
      extras.forEach(function (x) {
        var amt = r2(+x.amt || 0);
        lines.push({ d: String(x.desc || '').trim() || 'Charge', sub: '', amt: amt });
        sub = r2(sub + amt); nExtras++;
      });
    }

    var vat = s.vat ? r2(sub * 0.15) : 0;
    return { lines: lines, sessionInfo: sessionInfo, sub: sub, vat: vat, total: r2(sub + vat),
             studioMin: studioMin, overtimeMin: otMin, sessions: nSess, beats: nBeats, extras: nExtras };
  }

  function summarize(list) {
    var o = { count: list.length, total: 0, paid: 0, outstanding: 0, minutes: 0 };
    list.forEach(function (i) {
      o.total += i.total;
      if (i.paid) o.paid += i.total; else o.outstanding += i.total;
      o.minutes += i.billedMin || 0;
    });
    o.total = r2(o.total); o.paid = r2(o.paid); o.outstanding = r2(o.outstanding);
    return o;
  }

  var api = { mins: mins, compute: compute, summarize: summarize, money: money, dur: dur, r2: r2, fmtD: fmtD, sessionMinutes: sessionMinutes, BEAT_TYPES: BEAT_TYPES };
  root.FB = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
