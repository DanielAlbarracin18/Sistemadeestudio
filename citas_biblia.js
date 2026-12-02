/* citas_biblia.js — Citas bíblicas en el visor de PDF (tematizacion.html) y en el contenido de clase (Contenido.html).
   Detecta citas como «Éxo. 4:10-16», «1 Crón. 29:29», «Mat. 28:18, NTV» (y también en inglés: «John 3:16»),
   las subraya y, al tocarlas, trae el texto desde la API de Bolls (https://bolls.life, gratuita y sin clave)
   y lo muestra en el mismo cuadro que usa el traductor (#gpi-pop).
   En el visor de PDF se carga DESPUÉS de glosario_pdf.js. En Contenido.html basta con incluir este archivo. */

/* ───────── Parte pura (sin DOM): detección de citas ───────── */
const CB_ES = ['Génesis', 'Éxodo', 'Levítico', 'Números', 'Deuteronomio', 'Josué', 'Jueces', 'Rut', '1 Samuel', '2 Samuel', '1 Reyes', '2 Reyes', '1 Crónicas', '2 Crónicas', 'Esdras', 'Nehemías', 'Ester', 'Job', 'Salmos', 'Proverbios', 'Eclesiastés', 'Cantares', 'Isaías', 'Jeremías', 'Lamentaciones', 'Ezequiel', 'Daniel', 'Oseas', 'Joel', 'Amós', 'Abdías', 'Jonás', 'Miqueas', 'Nahúm', 'Habacuc', 'Sofonías', 'Hageo', 'Zacarías', 'Malaquías', 'Mateo', 'Marcos', 'Lucas', 'Juan', 'Hechos', 'Romanos', '1 Corintios', '2 Corintios', 'Gálatas', 'Efesios', 'Filipenses', 'Colosenses', '1 Tesalonicenses', '2 Tesalonicenses', '1 Timoteo', '2 Timoteo', 'Tito', 'Filemón', 'Hebreos', 'Santiago', '1 Pedro', '2 Pedro', '1 Juan', '2 Juan', '3 Juan', 'Judas', 'Apocalipsis'];
const CB_EN = ['Genesis', 'Exodus', 'Leviticus', 'Numbers', 'Deuteronomy', 'Joshua', 'Judges', 'Ruth', '1 Samuel', '2 Samuel', '1 Kings', '2 Kings', '1 Chronicles', '2 Chronicles', 'Ezra', 'Nehemiah', 'Esther', 'Job', 'Psalms', 'Proverbs', 'Ecclesiastes', 'Song of Solomon', 'Isaiah', 'Jeremiah', 'Lamentations', 'Ezekiel', 'Daniel', 'Hosea', 'Joel', 'Amos', 'Obadiah', 'Jonah', 'Micah', 'Nahum', 'Habakkuk', 'Zephaniah', 'Haggai', 'Zechariah', 'Malachi', 'Matthew', 'Mark', 'Luke', 'John', 'Acts', 'Romans', '1 Corinthians', '2 Corinthians', 'Galatians', 'Ephesians', 'Philippians', 'Colossians', '1 Thessalonians', '2 Thessalonians', '1 Timothy', '2 Timothy', 'Titus', 'Philemon', 'Hebrews', 'James', '1 Peter', '2 Peter', '1 John', '2 John', '3 John', 'Jude', 'Revelation'];
/* Abreviaturas (sin tildes, sin puntos ni espacios). Se omiten las demasiado ambiguas («is», «am», «os»…). */
const CB_AB = { 1: 'gen gn', 2: 'exo exod', 3: 'lev', 4: 'num nm', 5: 'deut', 6: 'jos josh', 7: 'juec jue judg', 8: 'rut', 9: '1sam', 10: '2sam', 11: '1rey 1kgs 1ki', 12: '2rey 2kgs 2ki', 13: '1cron 1chr', 14: '2cron 2chr', 15: 'esd ezr', 16: 'neh', 17: 'est esth', 18: 'job', 19: 'sal ps psa psalm salmo', 20: 'prov', 21: 'ecl eccl eccles', 22: 'cant cantares song', 23: 'isa', 24: 'jer', 25: 'lam', 26: 'eze ezeq ezek', 27: 'dan', 28: 'ose hos', 29: 'joel', 30: 'amos', 31: 'abd obad', 32: 'jon', 33: 'miq mic', 34: 'nah', 35: 'hab', 36: 'sof zeph', 37: 'hag', 38: 'zac zech', 39: 'mal', 40: 'mat matt', 41: 'mar mrc mark mk', 42: 'luc luk lk', 43: 'juan john jn', 44: 'hech acts', 45: 'rom', 46: '1cor', 47: '2cor', 48: 'gal', 49: 'efe eph', 50: 'fil phil', 51: 'col', 52: '1tes 1thess 1th', 53: '2tes 2thess 2th', 54: '1tim', 55: '2tim', 56: 'tito tit', 57: 'filem phm', 58: 'heb', 59: 'sant jas', 60: '1ped 1pet', 61: '2ped 2pet', 62: '1juan 1jn 1john', 63: '2juan 2jn 2john', 64: '3juan 3jn 3john', 65: 'jud', 66: 'apoc rev' };
const cbNk = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
const CB_LIBRO = (() => {
  const m = new Map();
  for (let i = 0; i < 66; i++) { m.set(cbNk(CB_ES[i]), i + 1); m.set(cbNk(CB_EN[i]), i + 1); (CB_AB[i + 1] || '').split(' ').filter(Boolean).forEach(a => m.set(a, i + 1)); }
  return m;
})();

/* Versiones que pueden venir escritas tras la cita: «Mat. 28:18, NTV» → clave de Bolls (o null si no está disponible) */
const CB_VERS = { ntv: 'NTV', nvi: 'NVI', rvr60: 'RV1960', rvr1960: 'RV1960', rv1960: 'RV1960', rvr: 'RV1960', pdt: 'PDT', kjv: 'KJV', nkjv: 'NKJV', web: 'WEB' };
const CB_TAG = /^\s*[,(]\s*(NBLA|LBLA|NTV|NVI|RVR\s?(?:19)?60|RV\s?1960|RVR|PDT|DHH|TLA|BTX\d?|RVA(?:-2015)?|KJV|NKJV|ESV|NIV|WEB)\b/i;

/* Devuelve [{ i0, i1, book, ch, v1, v2, tag, tagNombre }] con las posiciones dentro del texto */
function cbParse(texto) {
  const rg = /((?:[1-3]\s?)?[A-ZÁÉÍÓÚÑ][A-Za-zÁÉÍÓÚÑáéíóúñ]{1,13}\.?)\s*(\d{1,3})(?:(?::\s*|\.(?=\d))(\d{1,3})(?:\s*[-–—]\s*(\d{1,3}))?)?/g;
  const out = []; let m;
  while ((m = rg.exec(texto))) {
    const key = cbNk(m[1]), book = CB_LIBRO.get(key), ch = +m[2], v1 = m[3] ? +m[3] : 0;
    const previo = m.index > 0 ? texto[m.index - 1] : ' ';
    const ok = book && ch >= 1 && ch <= 150 && !/[\p{L}\d]/u.test(previo) && (v1 > 0 || key.length >= 5);   // solo capítulo: únicamente con nombre completo («Éxodo 3»)
    if (!ok) { rg.lastIndex = m.index + 1; continue; }                                                    // p. ej. «Ver 2 Rey. 22:10» → reintenta desde «2 Rey.»
    let v2 = m[4] ? +m[4] : v1; if (v2 < v1) v2 = v1;
    const tg = CB_TAG.exec(texto.slice(rg.lastIndex, rg.lastIndex + 30));
    const tagNombre = tg ? tg[1].toUpperCase().replace(/\s+/g, '') : null;
    const tag = tagNombre ? (CB_VERS[tagNombre.toLowerCase()] || null) : null;
    out.push({ i0: m.index, i1: rg.lastIndex, book, ch, v1, v2, tag, tagNombre });
    /* Continuaciones que heredan el libro: «; 3:1-3» (otro capítulo) y «, 10-13» (más versículos del mismo capítulo) */
    if (v1 > 0) {
      let c = ch, ult = v2, k;
      for (;;) {
        const rest = texto.slice(rg.lastIndex, rg.lastIndex + 24);
        if ((k = /^(\s*;\s*)(\d{1,3}):\s*(\d{1,3})(?:\s*[-–—]\s*(\d{1,3}))?(?![\d\p{L}])/u.exec(rest))) { c = +k[2]; const a = +k[3]; let b = k[4] ? +k[4] : a; if (b < a) b = a; ult = b; out.push({ i0: rg.lastIndex + k[1].length, i1: rg.lastIndex + k[0].length, book, ch: c, v1: a, v2: b, tag, tagNombre }); rg.lastIndex += k[0].length; }
        else if ((k = /^(\s*,\s*)(\d{1,3})(?:\s*[-–—]\s*(\d{1,3}))?(?![\d:\p{L}])/u.exec(rest)) && +k[2] > ult) { const a = +k[2]; let b = k[3] ? +k[3] : a; if (b < a) b = a; ult = b; out.push({ i0: rg.lastIndex + k[1].length, i1: rg.lastIndex + k[0].length, book, ch: c, v1: a, v2: b, tag, tagNombre }); rg.lastIndex += k[0].length; }
        else break;
      }
    }
  }
  return out;
}
if (typeof module !== 'undefined' && module.exports) module.exports = { cbParse };

/* ───────── Núcleo compartido: versiones, API de Biblia (Bolls) y caché ───────── */
const CB_TRADS = {
  es: [['RV1960', 'Reina-Valera 1960'], ['RV2004', 'Reina-Valera Gómez 2004'], ['NVI', 'Nueva Versión Internacional'], ['NTV', 'Nueva Traducción Viviente'], ['PDT', 'Palabra de Dios para Todos']],
  en: [['KJV', 'King James Version'], ['NKJV', 'New King James Version'], ['WEB', 'World English Bible']]
};
const CB_NOMBRE = {}; CB_TRADS.es.concat(CB_TRADS.en).forEach(([k, n]) => { CB_NOMBRE[k] = n; });
const cbEsEn = tr => CB_TRADS.en.some(x => x[0] === tr);
const cbEsc = x => String(x).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const cbOpciones = () => ['es', 'en'].map(g => `<optgroup label="${g === 'es' ? 'Español' : 'English'}">${CB_TRADS[g].map(([k, n]) => `<option value="${k}" title="${cbEsc(n)}">${k}</option>`).join('')}</optgroup>`).join('');
const CB_TRK = 'cb_tr', CB_MODOK = 'cb_modo', CB_CK = 'cb_cache_v1', CB_MAX_CACHE = 40, CB_MAX_VERSOS = 60;
const cbPref = () => { try { return localStorage.getItem(CB_TRK) || null; } catch (e) { return null; } };
const cbGuardarPref = tr => { try { localStorage.setItem(CB_TRK, tr); } catch (e) {} };

const cbMem = new Map(); try { Object.entries(JSON.parse(localStorage.getItem(CB_CK) || '{}')).forEach(([k, v]) => cbMem.set(k, v)); } catch (e) {}
function cbGuardar(k, v) {
  cbMem.delete(k); cbMem.set(k, v); while (cbMem.size > CB_MAX_CACHE) cbMem.delete(cbMem.keys().next().value);
  try { localStorage.setItem(CB_CK, JSON.stringify(Object.fromEntries(cbMem))); } catch (e) {}
}
function cbLimpiar(s) {
  const t = document.createElement('textarea'); t.innerHTML = String(s).replace(/<S>[^<]*<\/S>/gi, '').replace(/<[^>]+>/g, ' ');
  return t.value.replace(/\s+/g, ' ').trim();
}
async function cbCapitulo(tr, libro, cap) {
  const k = `${tr}/${libro}/${cap}`; if (cbMem.has(k)) return cbMem.get(k);
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 10000);
  try {
    const r = await fetch(`https://bolls.life/get-text/${tr}/${libro}/${cap}/`, { signal: ctl.signal });
    if (!r.ok) return null;
    const j = await r.json(); if (!Array.isArray(j) || !j.length) return null;
    const l = j.map(x => [+x.verse, cbLimpiar(x.text)]); cbGuardar(k, l); return l;
  } catch (e) { return null; } finally { clearTimeout(t); }
}
const cbTitulo = (r, tr) => {
  const nom = (cbEsTrEn(tr) ? CB_EN : CB_ES)[r.book - 1];
  return `${nom} ${r.ch}` + (r.v1 ? `:${r.v1}` + (r.v2 > r.v1 ? `–${r.v2}` : '') : '');
};
function cbEsTrEn(tr) { return cbEsEn(tr); }
/* Consulta una cita: { error } o { titulo, html, hint, copia } */
async function cbConsultar(r, tr) {
  const l = await cbCapitulo(tr, r.book, r.ch), titulo = cbTitulo(r, tr);
  if (!l) return { titulo, error: 'No se pudo obtener la cita (¿sin conexión?)' };
  const a = r.v1 || 1, b = r.v1 ? r.v2 : Infinity;
  let vs = l.filter(([n]) => n >= a && n <= b), cortado = false;
  if (vs.length > CB_MAX_VERSOS) { vs = vs.slice(0, CB_MAX_VERSOS); cortado = true; }
  if (!vs.length) return { titulo, error: 'Esa cita no existe en esta versión (la numeración puede variar).' };
  let hint = `${CB_NOMBRE[tr] || tr} (${tr}) · bolls.life`;
  if (r.tagNombre && !r.tag) hint += ` · «${r.tagNombre}» no está disponible en la API; se muestra ${tr}`;
  if (cortado) hint += ` · se muestran los primeros ${CB_MAX_VERSOS} versículos`;
  return { titulo, hint, html: vs.map(([n, t]) => `<span class="cb-v">${n}</span>${cbEsc(t)}`).join(' '), copia: `${titulo} (${tr})\n` + vs.map(([n, t]) => `${n} ${t}`).join(' ') };
}
/* Versión a usar: la escrita junto a la cita, si no la elegida por la persona, si no la de por defecto */
const cbTrPara = (r, enIngles) => r.tag || cbPref() || (enIngles ? 'KJV' : 'RV1960');

/* ───────── Visor de PDF (tematizacion.html) ───────── */
(function () {
  'use strict';
  if (typeof document === 'undefined') return;
  const $ = s => document.querySelector(s);
  const pdfv = $('#pdfv'), pg = $('#pdf-pg'), area = $('#pdf-area'), bar = $('#pdf-bar'), pop = $('#gpi-pop');
  if (!pdfv || !pg || !area || !pop || typeof pvCajasTexto !== 'function') return;   // no es el visor, o falta glosario_pdf.js

  let modo = true; try { modo = localStorage.getItem(CB_MODOK) !== '0'; } catch (e) {}
  let act = null, cur = null, tk = 0, ultimo = '';

  const st = document.createElement('style');
  st.textContent = `.cb-ref{position:absolute;box-sizing:border-box;border-bottom:2px dotted #0d9488;background:rgba(13,148,136,.08);border-radius:2px 2px 0 0;pointer-events:none;z-index:1}
.cb-ref.on{background:rgba(250,204,21,.42);mix-blend-mode:multiply}
#pdfv.gpi-nosub .cb-ref{display:none!important}
#pdf-pg.cb-modo{cursor:pointer}
#gpi-pop:not(.cb-on) .cb-only{display:none}
#gpi-pop.cb-on #gpi-oir,#gpi-pop.cb-on #gpi-ad,#gpi-pop.cb-on #gpi-cp{display:none}
#gpi-pop .cb-v{font-size:.7em;color:#a5b4fc;margin-right:2px;vertical-align:super}
#gpi-pop select.pv-btn{max-width:118px;font-size:.74rem}
#pdf-gcb.pv-on{background:#0d9488;border-color:#0d9488;color:#fff}`;
  document.head.appendChild(st);

  const hd = pop.querySelector('.gpi-hd span');
  if (hd) hd.insertAdjacentHTML('afterbegin', `<select class="pv-btn cb-only" id="cb-tr" title="Versión de la Biblia">${cbOpciones()}</select><button class="pv-btn cb-only" id="cb-cp" title="Copiar cita y texto">📋</button>`);
  const selTr = $('#cb-tr');

  const bCb = document.createElement('button');
  bCb.className = 'pv-btn'; bCb.id = 'pdf-gcb'; bCb.textContent = '📜';
  const ref = $('#pdf-tl'), bTr = $('#pdf-gtr');
  if (bar) bar.insertBefore(bCb, ref || null);

  function refs(geo) {
    if (geo.cbR) return geo.cbR;
    return (geo.cbR = cbParse(geo.texto).map(r => ({ ...r, cj: pvCajasTexto(geo, r.i0, r.i1) })).filter(r => r.cj.length));
  }
  function refBajo(cx, cy) {
    const v = PV, geo = v && v.geoAct; if (!geo || geo.p !== v.pag) return -1;
    const L = refs(geo), r = pg.getBoundingClientRect(), z = v.zoom, x = (cx - r.left) / z, y = (cy - r.top) / z, tol = 8 / z;
    let best = -1, bd = Infinity;
    L.forEach((c, i) => c.cj.forEach(b => {
      const d = Math.hypot(Math.max(b.x0 - x, 0, x - b.x1), Math.max(b.y0 - y, 0, y - b.y1));
      if (d <= tol && d < bd) { bd = d; best = i; }
    }));
    return best;
  }
  function pintar() {
    pg.querySelectorAll('.cb-ref').forEach(n => n.remove());
    const v = PV; if (!modo || !v) return;
    const geo = v.geoAct; if (!geo || geo.p !== v.pag) return;
    const z = v.zoom;
    pg.insertAdjacentHTML('beforeend', refs(geo).map((r, i) => {
      const on = act && act.v === v && act.p === v.pag && act.i === i;
      return r.cj.map(b => `<div class="cb-ref${on ? ' on' : ''}" style="left:${b.x0 * z}px;top:${b.y0 * z}px;width:${(b.x1 - b.x0) * z}px;height:${(b.y1 - b.y0) * z}px"></div>`).join('');
    }).join(''));
  }
  new MutationObserver(() => {
    if (act && (!PV || PV !== act.v || PV.pag !== act.p)) cerrar();
    if (modo && PV && !pg.querySelector('.cb-ref')) pintar();
  }).observe(pg, { childList: true });
  new MutationObserver(() => { if (pdfv.hidden) cerrar(); }).observe(pdfv, { attributes: true, attributeFilter: ['hidden'] });

  async function mostrar(r, usarPref) {
    const my = ++tk, v = PV;
    const tr = usarPref && cbPref() ? cbPref() : cbTrPara(r, !!(PV && PV.gpiEn));
    cur = { r, tr };
    pop.classList.add('cb-on'); pop.hidden = false;
    if (selTr) selTr.value = tr;
    $('#gpi-t').textContent = cbTitulo(r, tr);
    $('#gpi-b').innerHTML = '<i>Buscando el texto…</i>';
    $('#gpi-h').textContent = '';
    const q = await cbConsultar(r, tr);
    if (my !== tk || PV !== v) return;
    if (q.error) { $('#gpi-b').innerHTML = `<i>${cbEsc(q.error)}</i>`; ultimo = ''; return; }
    $('#gpi-b').innerHTML = `<div class="gpi-tr">${q.html}</div>`;
    $('#gpi-h').textContent = q.hint; ultimo = q.copia;
  }
  function abrir(i) { const v = PV, r = refs(v.geoAct)[i]; act = { v, p: v.pag, i }; pintar(); mostrar(r, false); }
  function cerrar() {
    const hubo = !!act; act = null; cur = null; tk++;
    if (hubo) { pop.hidden = true; pop.classList.remove('cb-on'); }
    pintar();
  }

  if (selTr) selTr.addEventListener('change', () => { cbGuardarPref(selTr.value); if (cur) mostrar(cur.r, true); });
  const cp = $('#cb-cp');
  if (cp) cp.onclick = () => { if (!ultimo) return; try { navigator.clipboard.writeText(ultimo); showToast('📋 Copiado'); } catch (e) {} };
  const x = $('#gpi-x'); if (x) x.addEventListener('click', () => { if (act) { act = null; cur = null; tk++; pop.classList.remove('cb-on'); pintar(); } });

  area.addEventListener('click', e => {
    if (!modo || !PV || PV.marcando || (bTr && bTr.classList.contains('pv-on'))) return;   // si el modo traducir está activo, tiene prioridad
    if (!pg.contains(e.target) || e.target.closest('button, .pv-mkb, .pvf-chip, .pv-lk')) return;
    const i = refBajo(e.clientX, e.clientY); if (i < 0) return;
    e.stopPropagation(); e.preventDefault();
    if (act && act.i === i && act.p === PV.pag && !pop.hidden) cerrar(); else abrir(i);
  }, true);

  function aplicar() {
    bCb.classList.toggle('pv-on', modo); pg.classList.toggle('cb-modo', modo);
    bCb.title = modo ? 'Citas bíblicas activadas: toca una cita subrayada para ver el texto (toca para desactivar)' : 'Citas bíblicas desactivadas (toca para activarlas)';
    if (!modo) cerrar(); else pintar();
  }
  bCb.onclick = () => {
    modo = !modo; try { modo ? localStorage.removeItem(CB_MODOK) : localStorage.setItem(CB_MODOK, '0'); } catch (e) {}
    if (modo && bTr && bTr.classList.contains('pv-on')) bTr.click();   // apaga el modo traducir
    aplicar();
    showToast(modo ? '📜 Toca una cita bíblica subrayada (ej.: Éxo. 4:10-16) para ver su texto' : '📜 Citas bíblicas desactivadas');
  };
  if (bTr) bTr.addEventListener('click', () => { if (modo && bTr.classList.contains('pv-on')) { modo = false; try { localStorage.setItem(CB_MODOK, '0'); } catch (e) {} aplicar(); } });
  aplicar();

  window.CB = { activo: () => modo, parse: cbParse };
})();

/* ───────── Contenido de clase (Contenido.html): texto normal del DOM, sin PDF ───────── */
(function () {
  'use strict';
  if (typeof document === 'undefined') return;
  const root = document.getElementById('root');
  if (!root || document.getElementById('pdfv')) return;
  const $ = s => document.querySelector(s);

  let modo = true; try { modo = localStorage.getItem(CB_MODOK) !== '0'; } catch (e) {}
  const BLOQUES = 'p, li, td, th, h1, h2, h3, h4, h5, h6, blockquote, dd, dt, div, figcaption, summary';
  const NO = 'script, style, textarea, input, select, button, #cbPanel';
  const EXCL = 'button, a, input, textarea, select, label, .sec-head, .seq-head, .chev, .pw-menu, .gen-pre, .img-fig, #cbPanel';
  const hayHL = typeof CSS !== 'undefined' && CSS.highlights && typeof Highlight !== 'undefined';

  /* ── Estilos y panel ── */
  const st = document.createElement('style');
  st.textContent = `::highlight(cb-ref){text-decoration:underline dotted #0d9488;text-decoration-thickness:2px;background-color:rgba(13,148,136,.08)}
::highlight(cb-act){background-color:rgba(250,204,21,.45)}
body.cb-on #root{cursor:auto}
#cbBtn.cb-on{background:#0d9488;color:#fff}
#cbPanel{position:fixed;left:0;right:0;bottom:0;max-height:46vh;z-index:610;display:flex;flex-direction:column;background:var(--white,#fff);color:var(--ink,#0f0f1a);border-top:2px solid #0d9488;box-shadow:0 -6px 20px rgba(0,0,0,.22)}
#cbPanel[hidden]{display:none}
#cbPanel .cb-cab{display:flex;align-items:center;gap:.5rem;padding:.5rem .75rem;border-bottom:1px solid var(--rule,#e5e3dc)}
#cbPanel .cb-cab strong{flex:1;min-width:0;font-family:'Lora',Georgia,serif;font-size:1.05rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#cbPanel .cb-cab button,#cbPanel .cb-cab select{background:var(--white,#fff);border:1px solid var(--rule,#e5e3dc);border-radius:7px;padding:.35rem .6rem;font:inherit;font-size:.8rem;cursor:pointer;color:var(--ink,#0f0f1a)}
#cbPanel .cb-cuerpo{flex:1;overflow:auto;padding:.8rem 1rem .4rem;max-width:760px;width:100%;margin:0 auto;font-family:'Lora',Georgia,serif;font-size:1.02rem;line-height:1.6}
#cbPanel .cb-v{font-size:.7em;color:#4f46e5;margin-right:2px;vertical-align:super;font-family:inherit}
#cbPanel .cb-pie{padding:.2rem 1rem .7rem;max-width:760px;width:100%;margin:0 auto;font-size:.75rem;color:var(--ink-soft,#4b5563)}`;
  document.head.appendChild(st);

  const panel = document.createElement('div');
  panel.id = 'cbPanel'; panel.hidden = true;
  panel.innerHTML = `<div class="cb-cab"><strong id="cbTit"></strong><select id="cbTr" title="Versión de la Biblia">${cbOpciones()}</select><button id="cbCp" title="Copiar cita y texto">📋</button><button id="cbX" aria-label="Cerrar">✕</button></div><div class="cb-cuerpo" id="cbCuerpo"></div><div class="cb-pie" id="cbPie"></div>`;
  document.body.appendChild(panel);

  const dic = $('#dicBtn'), btn = document.createElement('button');
  btn.className = dic ? dic.className : 'header-back'; btn.id = 'cbBtn'; btn.textContent = '📜';
  if (dic && dic.parentNode) dic.parentNode.insertBefore(btn, dic.nextSibling); else document.body.appendChild(btn);

  /* ── Texto de un bloque ↔ nodos de texto ── */
  const bloqueDe = n => { const e = n.nodeType === 3 ? n.parentElement : n; return e && e.closest(BLOQUES); };
  function infoBloque(b) {
    const nodos = [], w = document.createTreeWalker(b, NodeFilter.SHOW_TEXT, {
      acceptNode(n) { const p = n.parentElement; return (n.nodeValue && p && !p.closest(NO) && bloqueDe(n) === b) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT; }
    });
    let txt = '';
    while (w.nextNode()) { nodos.push({ n: w.currentNode, ini: txt.length }); txt += w.currentNode.nodeValue; }
    return { nodos, txt, refs: /\d/.test(txt) ? cbParse(txt) : [] };
  }
  function rango(info, i0, i1) {
    const pos = (i, fin) => {
      for (const { n, ini } of info.nodos) {
        const len = n.nodeValue.length;
        if (fin ? (i > ini && i <= ini + len) : (i >= ini && i < ini + len)) return [n, i - ini];
      }
      return null;
    };
    const a = pos(i0, false), b = pos(i1, true); if (!a || !b) return null;
    const r = document.createRange(); try { r.setStart(a[0], a[1]); r.setEnd(b[0], b[1]); } catch (e) { return null; }
    return r;
  }

  /* ── Subrayado con la API «CSS Custom Highlight» (no toca el HTML: no estorba a 🔤 ni al glosario) ── */
  let act = null, cur = null, tk = 0, ultimo = '', pend = 0;
  function subrayar() {
    pend = 0; if (!hayHL) return;
    CSS.highlights.delete('cb-ref'); CSS.highlights.delete('cb-act');
    if (!modo) return;
    const todos = [];
    root.querySelectorAll(BLOQUES).forEach(b => {
      if (!/\d/.test(b.textContent)) return;
      const info = infoBloque(b); info.refs.forEach(r => { const rg = rango(info, r.i0, r.i1); if (rg) todos.push(rg); });
    });
    if (todos.length) CSS.highlights.set('cb-ref', new Highlight(...todos));
    if (act && act.rg && document.contains(act.rg.startContainer)) CSS.highlights.set('cb-act', new Highlight(act.rg));
  }
  const programar = () => { if (!pend) pend = setTimeout(subrayar, 250); };
  new MutationObserver(programar).observe(root, { childList: true, subtree: true, characterData: true });

  /* ── Tocar una cita ── */
  function citaEn(x, y) {
    let c = null;
    if (document.caretRangeFromPoint) c = document.caretRangeFromPoint(x, y);
    else if (document.caretPositionFromPoint) { const p = document.caretPositionFromPoint(x, y); if (p) { c = document.createRange(); c.setStart(p.offsetNode, p.offset); } }
    if (!c || c.startContainer.nodeType !== 3 || !root.contains(c.startContainer)) return null;
    const b = bloqueDe(c.startContainer); if (!b) return null;
    const info = infoBloque(b), nd = info.nodos.find(o => o.n === c.startContainer); if (!nd) return null;
    const p = nd.ini + c.startOffset, tol = 6;
    for (const r of info.refs) {
      if (p < r.i0 - 1 || p > r.i1 + 1) continue;
      const rg = rango(info, r.i0, r.i1); if (!rg) continue;
      for (const q of rg.getClientRects()) if (x >= q.left - tol && x <= q.right + tol && y >= q.top - tol && y <= q.bottom + tol) return { r, rg };
    }
    return null;
  }
  window.addEventListener('click', ev => {   // en window: se ejecuta antes que la lógica del glosario y de las secciones
    if (!modo || !root.contains(ev.target) || ev.target.closest(EXCL)) return;
    const s = window.getSelection(); if (s && !s.isCollapsed && /\S\s\S/.test(s.toString())) return;
    const h = citaEn(ev.clientX, ev.clientY); if (!h) return;
    ev.preventDefault(); ev.stopPropagation();
    if (act && !panel.hidden && act.r.i0 === h.r.i0 && act.rg.startContainer === h.rg.startContainer) cerrar(); else abrir(h);
  }, true);

  /* ── Panel ── */
  const selTr = $('#cbTr');
  async function mostrar(r, usarPref) {
    const my = ++tk, tr = usarPref && cbPref() ? cbPref() : cbTrPara(r, false);
    cur = { r, tr }; panel.hidden = false; selTr.value = tr;
    $('#cbTit').textContent = cbTitulo(r, tr); $('#cbCuerpo').innerHTML = '<i>Buscando el texto…</i>'; $('#cbPie').textContent = '';
    const q = await cbConsultar(r, tr);
    if (my !== tk) return;
    if (q.error) { $('#cbCuerpo').innerHTML = `<i>${cbEsc(q.error)}</i>`; ultimo = ''; return; }
    $('#cbCuerpo').innerHTML = q.html; $('#cbPie').textContent = q.hint; ultimo = q.copia;
  }
  function abrir(h) { act = h; subrayar(); mostrar(h.r, false); }
  function cerrar() { act = null; cur = null; tk++; panel.hidden = true; subrayar(); }
  selTr.addEventListener('change', () => { cbGuardarPref(selTr.value); if (cur) mostrar(cur.r, true); });
  $('#cbX').onclick = cerrar;
  $('#cbCp').onclick = () => { if (!ultimo) return; try { navigator.clipboard.writeText(ultimo); } catch (e) {} };

  function aplicar() {
    btn.classList.toggle('cb-on', modo);
    btn.title = modo ? 'Citas bíblicas activadas: toca una cita subrayada (ej.: Éxo. 4:10-16) para ver el texto (toca para desactivar)' : 'Citas bíblicas desactivadas (toca para activarlas)';
    if (!modo) cerrar(); else subrayar();
  }
  btn.onclick = ev => {
    ev.stopPropagation(); modo = !modo;
    try { modo ? localStorage.removeItem(CB_MODOK) : localStorage.setItem(CB_MODOK, '0'); } catch (e) {}
    aplicar();
  };
  aplicar();
  window.CB = { activo: () => modo, parse: cbParse, _t: { infoBloque, rango } };
})();
