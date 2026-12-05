/* _hoy.js — Icono 🗂️ con notificación de «clases de hoy» + ventana emergente (PARA HOY / PLAZO).
 *
 * Uso: en cualquier página, <script src="_hoy.js"></script> y un botón con  class="hoy-btn"  y  onclick="HoyClases.abrir()".
 *   · Para hoy: clases cuya fecha es HOY (ni ayer ni mañana). El número rojo del icono = cuántas son.
 *   · Plazo:    clases CON contenido (contenido, cuestionario, PDF o video) que son en menos de 8 días (1 a 7). No genera notificación.
 *   · Tocar una fila lleva directo a la clase (tematizacion.html?s=…&c=…).
 * Lee solo localStorage (study_subjects, study_ambitos y los índices de cada clase). No modifica nada.
 */
(function () {
  'use strict';
  var DIAS_PLAZO = 8;           // «faltan menos de 8 días»
  var tab = 'hoy';              // pestaña activa del popup
  var ultimoDia = '';

  function leer(k, def) { try { var v = JSON.parse(localStorage.getItem(k)); return v == null ? def : v; } catch (e) { return def; } }
  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function hoyStr() { var d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function aUTC(f) { var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(f || ''); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) : null; }
  function diasHasta(f) { var a = aUTC(f), b = aUTC(hoyStr()); return a === null ? null : Math.round((a - b) / 86400000); }
  function fmtFecha(f) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(f || ''); if (!m) return f || '';
    var meses = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
    return parseInt(m[3], 10) + ' ' + meses[parseInt(m[2], 10) - 1];
  }

  // ¿Qué contenido tiene la clase? (contenido · cuestionario · PDF/video = «recursos»)
  function contenidoDe(sid, cid) {
    var p = 'study_' + sid + '_' + cid, r = [];
    var n = function (k) { var a = leer(p + '_' + k + 's_index', []); return Array.isArray(a) ? a.length : 0; };
    if (n('contenido')) r.push('📄');
    if (n('cuestionario') || localStorage.getItem(p + '_cuestionario')) r.push('✏️');
    if (n('recurso')) r.push('🎬');
    return r;
  }

  function calcular() {
    var subjects = leer('study_subjects', []), ambitos = leer('study_ambitos', []);
    var hoy = [], plazo = [];
    subjects.forEach(function (s) {
      var amb = ambitos.filter(function (a) { return a.id === s.ambitoId; })[0];
      (s.classes || []).forEach(function (c) {
        var d = diasHasta(c.fecha); if (d === null) return;
        var item = { s: s, c: c, amb: amb, dias: d, cont: contenidoDe(s.id, c.id) };
        if (d === 0) hoy.push(item);
        else if (d > 0 && d < DIAS_PLAZO && item.cont.length) plazo.push(item);
      });
    });
    plazo.sort(function (a, b) { return a.dias - b.dias || String(a.c.name).localeCompare(String(b.c.name)); });
    hoy.sort(function (a, b) { return String(a.c.name).localeCompare(String(b.c.name)); });
    return { hoy: hoy, plazo: plazo };
  }

  // ── Estilos (una sola vez) ──
  function css() {
    if (document.getElementById('hoyCss')) return;
    var st = document.createElement('style'); st.id = 'hoyCss';
    st.textContent =
      '.hoy-btn{position:relative;overflow:visible}' +
      '.hoy-badge{position:absolute;top:-5px;right:-5px;min-width:15px;height:15px;padding:0 3px;border-radius:99px;background:#dc2626;color:#fff;font-size:.6rem;font-weight:700;display:inline-flex;align-items:center;justify-content:center;border:2px solid #1a1a2e;box-sizing:border-box;line-height:1;pointer-events:none}' +
      '.hoy-ov{display:none;position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:300;align-items:center;justify-content:center;padding:1rem}' +
      '.hoy-ov.open{display:flex}' +
      '.hoy-win{width:100%;max-width:400px;font-family:inherit}' +
      '.hoy-tabs{display:flex;align-items:flex-end;gap:.35rem;padding-left:.9rem}' +
      '.hoy-tab{border:2px solid transparent;border-bottom:none;background:transparent;color:#fff;font-size:.82rem;font-weight:600;padding:.35rem .75rem;border-radius:6px 6px 0 0;cursor:pointer;font-family:inherit;margin-bottom:-2px;position:relative;z-index:1}' +
      '.hoy-tab.on{background:#ffe600;color:#111;border-color:#111}' +
      '.hoy-x{margin-left:auto;margin-right:.3rem;border:none;background:transparent;color:#fff;font-size:1.1rem;cursor:pointer;padding:.2rem .4rem;border-radius:6px}' +
      '.hoy-panel{background:#ffe600;border:2px solid #111;border-radius:6px;padding:.75rem;max-height:62vh;overflow-y:auto;display:flex;flex-direction:column;gap:.6rem;color:#111}' +
      '.hoy-row{background:#fff;border:2px solid #111;border-radius:4px;padding:.55rem .7rem;display:flex;align-items:center;gap:.6rem;cursor:pointer;text-align:left;width:100%;font-family:inherit}' +
      '.hoy-row:active{background:#fffbd1}' +
      '.hoy-main{flex:1;min-width:0}' +
      '.hoy-name{font-size:.92rem;font-weight:700;color:#111;word-break:break-word}' +
      '.hoy-sub{font-size:.72rem;color:#4b5563;margin-top:2px;word-break:break-word}' +
      '.hoy-side{flex-shrink:0;text-align:right;font-size:.72rem;font-weight:700;color:#111}' +
      '.hoy-side small{display:block;font-weight:500;color:#4b5563;font-size:.68rem}' +
      '.hoy-empty{background:#fff;border:2px dashed #111;border-radius:4px;padding:1rem;text-align:center;font-size:.85rem;color:#374151}';
    document.head.appendChild(st);
  }

  function modal() {
    var m = document.getElementById('hoyOv');
    if (m) return m;
    m = document.createElement('div'); m.id = 'hoyOv'; m.className = 'hoy-ov';
    m.innerHTML = '<div class="hoy-win" role="dialog" aria-modal="true" aria-label="Clases de hoy y plazo">' +
      '<div class="hoy-tabs">' +
      '<button class="hoy-tab on" id="hoyTabHoy" type="button">PARA HOY</button>' +
      '<button class="hoy-tab" id="hoyTabPlazo" type="button">PLAZO</button>' +
      '<button class="hoy-x" type="button" aria-label="Cerrar" id="hoyX">✕</button></div>' +
      '<div class="hoy-panel" id="hoyPanel"></div></div>';
    document.body.appendChild(m);
    m.addEventListener('click', function (e) { if (e.target === m) cerrar(); });
    document.getElementById('hoyX').onclick = cerrar;
    document.getElementById('hoyTabHoy').onclick = function () { tab = 'hoy'; pintar(); };
    document.getElementById('hoyTabPlazo').onclick = function () { tab = 'plazo'; pintar(); };
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') cerrar(); });
    m.addEventListener('click', function (e) {
      var r = e.target.closest('.hoy-row'); if (!r) return;
      ir(r.getAttribute('data-s'), r.getAttribute('data-c'));
    });
    return m;
  }

  function ir(s, c) {
    var url = 'tematizacion.html?s=' + encodeURIComponent(s) + '&c=' + encodeURIComponent(c) + '&from=hoy';
    cerrar();
    if (typeof window.navTo === 'function') window.navTo(url); else location.href = url;
  }

  function pintar() {
    var d = calcular(), lista = tab === 'hoy' ? d.hoy : d.plazo;
    document.getElementById('hoyTabHoy').classList.toggle('on', tab === 'hoy');
    document.getElementById('hoyTabPlazo').classList.toggle('on', tab === 'plazo');
    var panel = document.getElementById('hoyPanel');
    if (!lista.length) {
      panel.innerHTML = '<div class="hoy-empty">' + (tab === 'hoy'
        ? 'No tienes clases para hoy.'
        : 'No hay clases con contenido en los próximos ' + (DIAS_PLAZO - 1) + ' días.') + '</div>';
      return;
    }
    panel.innerHTML = lista.map(function (t) {
      var ruta = [t.amb ? (t.amb.icon || '🗂️') + ' ' + t.amb.name : '', (t.s.icon || '🎓') + ' ' + t.s.name].filter(Boolean).map(esc).join(' › ');
      var side;
      if (tab === 'hoy') side = t.cont.length ? t.cont.join(' ') : '<small>sin contenido</small>';
      else side = (t.dias === 1 ? 'Mañana' : 'En ' + t.dias + ' días') + '<small>' + esc(fmtFecha(t.c.fecha)) + ' · ' + t.cont.join(' ') + '</small>';
      return '<button type="button" class="hoy-row" data-s="' + esc(t.s.id) + '" data-c="' + esc(t.c.id) + '">' +
        '<div class="hoy-main"><div class="hoy-name">' + esc(t.c.name) + '</div><div class="hoy-sub">' + ruta + '</div></div>' +
        '<div class="hoy-side">' + side + '</div></button>';
    }).join('');
  }

  function abrir() { css(); var m = modal(); tab = 'hoy'; pintar(); m.classList.add('open'); }
  function cerrar() { var m = document.getElementById('hoyOv'); if (m) m.classList.remove('open'); }

  // Número rojo del icono = clases de HOY (el plazo no notifica)
  function actualizar() {
    css();
    ultimoDia = hoyStr();
    var n = calcular().hoy.length;
    Array.prototype.forEach.call(document.querySelectorAll('.hoy-btn'), function (b) {
      var bd = b.querySelector('.hoy-badge');
      if (!n) { if (bd) bd.remove(); b.setAttribute('aria-label', 'Clases de hoy: ninguna'); return; }
      if (!bd) { bd = document.createElement('span'); bd.className = 'hoy-badge'; b.appendChild(bd); }
      bd.textContent = n > 99 ? '99+' : n;
      b.setAttribute('aria-label', 'Clases de hoy: ' + n);
    });
    var m = document.getElementById('hoyOv');
    if (m && m.classList.contains('open')) pintar();
  }


  // ── Atajo «📚 Asignaturas»: solo si llegaste a la clase desde la ventana de HOY (?from=hoy) ──
  // Lleva a la lista de asignaturas del ámbito de esa clase (index.html reabre el último ámbito).
  function atajoAsignaturas() {
    var q = new URLSearchParams(location.search);
    if (q.get('from') !== 'hoy' || document.getElementById('btnAtajoAsig')) return;
    var cont = document.querySelector('.header-actions') || document.querySelector('header');
    if (!cont) return;
    var ref = document.getElementById('btnHoy');
    var b = document.createElement('button');
    b.id = 'btnAtajoAsig'; b.type = 'button';
    b.className = (ref && ref.className.replace('hoy-btn', '').trim()) || 'header-btn';
    b.title = 'Ir a la lista de asignaturas'; b.setAttribute('aria-label', 'Ir a la lista de asignaturas');
    b.innerHTML = /header-btn/.test(b.className) ? '<span class="ico">📚</span>' : '📚';
    b.onclick = function () {
      var sid = q.get('s'), s = leer('study_subjects', []).filter(function (x) { return x.id === sid; })[0];
      try { if (s && s.ambitoId) localStorage.setItem('study_current_ambito', s.ambitoId); } catch (e) {}
      if (typeof window.navTo === 'function') window.navTo('index.html'); else location.href = 'index.html';
    };
    cont.insertBefore(b, ref || cont.firstChild);
  }
  document.addEventListener('DOMContentLoaded', atajoAsignaturas);
  if (document.readyState !== 'loading') atajoAsignaturas();

  window.HoyClases = { abrir: abrir, cerrar: cerrar, actualizar: actualizar, calcular: calcular };
  document.addEventListener('DOMContentLoaded', actualizar);
  if (document.readyState !== 'loading') actualizar();
  window.addEventListener('pageshow', actualizar);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) actualizar(); });
  window.addEventListener('storage', actualizar);
  setInterval(function () { if (hoyStr() !== ultimoDia) actualizar(); }, 60000); // cambia el día → se renueva solo
})();
