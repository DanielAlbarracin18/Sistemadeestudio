/* glosario_pdf.js — Glosario automático (inglés → español) para PDF en inglés.
   Término = palabra, expresión o palabra compuesta · Definición = significado en español.
   Se excluyen sujetos (pronombres) y conectores comunes; verbos y el resto sí entran.
   Diccionario: Wikcionario en español (sección «Inglés»); respaldo: MyMemory (en|es). */
(function () {
  'use strict';
  const MAX_TERMS = 300, MIN_LEN = 3, CONC = 4;
  const W = s => new Set(s.trim().split(/\s+/));

  /* Sujetos y conectores comunes: NO entran al glosario (edítalo a tu gusto) */
  const STOP = W(`i you he she it we they me him her us them my your his its our their mine yours hers ours theirs
    myself yourself himself herself itself ourselves themselves who whom whose what which that this these those there here
    the a an and or but nor so yet for of in on at to from by with without into onto over under about above below between
    among through during before after as than if then because since while although though whereas unless until whether
    either neither both each every all any some no not only also too very just such other another however therefore thus
    hence moreover furthermore meanwhile otherwise instead per via upon within toward towards against off out up down
    again once ever never more most much many few less least own same`);

  const EN = W('the and of to in is that for with as are this was on by be it from or at an which have not but can will');
  const ES = W('el la los las de y que en un una es por con para se del al su como más pero sus');
  const IRREG = { is: 'be', are: 'be', was: 'be', were: 'be', been: 'be', being: 'be', am: 'be', has: 'have', had: 'have', does: 'do', did: 'do', done: 'do', went: 'go', gone: 'go', made: 'make', took: 'take', taken: 'take', got: 'get', gave: 'give', given: 'give', saw: 'see', seen: 'see', knew: 'know', known: 'know', found: 'find', thought: 'think', said: 'say' };
  const FLEX = /^(forma|plural de|tercera persona|primera persona|segunda persona|participio|gerundio|pret[eé]rito|pasado|comparativo|superlativo)\b/i;

  /* Auxiliares: una expresión no empieza ni termina con ellos («owen had», «was going»…) */
  const AUX = W('had has have having was were been being am is are be do does did done would could should will shall can may might must');

  const PART = W('up down out off over away back through along around apart ahead forward aside across in on by');
  const PART_FUERTE = W('in on by over');   // muy comunes: exigen repetirse (≥2) para ser candidatas
  const POS = { sustantivo: 'Sustantivo', verbo: 'Verbo', adjetivo: 'Adjetivo', adverbio: 'Adverbio', locución: 'Locución', interjección: 'Interjección', preposición: 'Preposición', conjunción: 'Conjunción', pronombre: 'Pronombre', artículo: 'Artículo', frase: 'Frase' };
  const posDe = n => POS[n.trim().toLowerCase().split(/\s+/)[0]] || null;
  const tokens = t => t.toLowerCase().match(/[a-z]+(?:['’-][a-z]+)*/g) || [];

  function esIngles(texto) {
    let en = 0, es = 0;
    for (const w of tokens(texto.slice(0, 30000))) { if (EN.has(w)) en++; if (ES.has(w)) es++; }
    return en >= 40 && en >= 2 * es;
  }

  /* Candidatos a forma base (el diccionario confirma cuál existe) */
  function lemas(w) {
    const c = [IRREG[w], w], un = x => x.length >= 3 && c.push(x);
    if (/ies$/.test(w)) un(w.slice(0, -3) + 'y');
    if (/(ing|ed)$/.test(w)) { const s = w.replace(/(ing|ed)$/, ''); if (/(.)\1$/.test(s)) un(s.slice(0, -1)); else { un(s); un(s + 'e'); } }
    if (/(ch|sh|x|z|ss|o)es$/.test(w)) un(w.slice(0, -2));
    if (/s$/.test(w) && !/ss$/.test(w)) un(w.slice(0, -1));
    return [...new Set(c.filter(Boolean))];
  }

  /* Nombres propios: palabras que aparecen con mayúscula inicial en mitad de frase (y casi nunca en minúscula),
     o que empiezan frase ≥3 veces sin aparecer jamás en minúscula. Se excluyen del glosario. */
  function nombresPropios(texto) {
    const capMid = new Map(), capIni = new Map(), low = new Map(), rg = /[A-Za-z]+(?:['’-][A-Za-z]+)*/g;
    const inc = (m, k) => m.set(k, (m.get(k) || 0) + 1);
    let m;
    while ((m = rg.exec(texto))) {
      const w = m[0].replace(/['’]s$/i, ''), k = w.toLowerCase();
      if (/^[A-Z][a-z]/.test(w)) {
        let j = m.index - 1; while (j >= 0 && /\s/.test(texto[j])) j--;
        (j < 0 || /[.!?:“"”(\[]/.test(texto[j]) ? inc.bind(null, capIni) : inc.bind(null, capMid))(k);
      } else if (/^[a-z]/.test(w)) inc(low, k);
    }
    const NP = new Set();
    for (const [k, c] of capMid) if (c >= 3 * (low.get(k) || 0)) NP.add(k);
    for (const [k, c] of capIni) if (c >= 3 && !low.has(k)) NP.add(k);
    return NP;
  }

  /* Palabras sueltas y compuestas (2–3 palabras seguidas, que se repiten) por frecuencia */
  function terminos(texto, existe) {
    const tk = tokens(texto), NP = nombresPropios(texto), uni = new Map(), multi = new Map(), fras = new Map();
    const ok = w => w.length >= MIN_LEN && !STOP.has(w) && !NP.has(w) && !/['’]/.test(w);
    const add = (m, k) => m.set(k, (m.get(k) || 0) + 1);
    for (let i = 0; i < tk.length; i++) {
      if (!ok(tk[i])) continue;
      add(uni, tk[i]);
      if (PART.has(tk[i + 1])) add(fras, tk[i] + ' ' + tk[i + 1]);
      for (let n = 2; n <= 3; n++) { const g = tk.slice(i, i + n); if (g.length === n && g.every(ok) && !AUX.has(g[0]) && !AUX.has(g[n - 1])) add(multi, g.join(' '));  }
    }
    const ord = m => [...m].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    const comp = ord(multi).filter(x => x[1] >= 2 && !(existe && existe([x[0]]))).slice(0, Math.floor(MAX_TERMS / 4)).map(x => ({ t: x[0], multi: true }));
    const sing = ord(uni).filter(x => !(existe && existe(lemas(x[0])))).slice(0, MAX_TERMS - comp.length).map(x => ({ t: x[0], multi: false }));
    const frs = ord(fras).filter(x => x[1] >= (PART_FUERTE.has(x[0].split(' ')[1]) ? 2 : 1) && !(existe && existe([x[0]])))
      .slice(0, 60).map(x => { const [a, b] = x[0].split(' '); return { t: x[0], multi: true, frasal: true, a, b }; });
    return frs.concat(comp, sing);
  }

  /* ── Diccionario inglés→español ── */
  const limpiar = s => {
    const tpl = (_, a) => { const p = a.split('|').filter(x => x && !/=/.test(x)); return /^[a-z]{2,3}$/.test(p[0]) && p[1] ? p[1] : (p[0] || ''); };
    return s.replace(/\{\{[^{}|]+\|([^{}]*)\}\}/g, tpl).replace(/\{\{[^{}|]+\|([^{}]*)\}\}/g, tpl)
      .replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1').replace(/\{\{[^{}]*\}\}/g, '')
      .replace(/'{2,}/g, '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
  };
  async function getJson(u) { const c = new AbortController(), t = setTimeout(() => c.abort(), 9000); try { const r = await fetch(u, { signal: c.signal }); return r.ok ? await r.json() : null; } catch (e) { return null; } finally { clearTimeout(t); } }

  async function wik(w) {
    const j = await getJson('https://es.wiktionary.org/w/api.php?action=parse&format=json&prop=wikitext&redirects=1&origin=*&page=' + encodeURIComponent(w));
    const t = j && j.parse && j.parse.wikitext && j.parse.wikitext['*']; if (!t) return null;
    const m = t.match(/==\s*\{\{lengua\|en\}\}\s*==([\s\S]*?)(?=\n==\s*\{\{lengua\||$)/); if (!m) return null;
    const defs = [], pos = []; let cur = null;
    for (const ln of m[1].split('\n')) {
      if (/^=+/.test(ln)) { const h = ln.match(/^=+\s*\{\{([^|}=]+)/); cur = h ? posDe(h[1]) : null; continue; }
      const d = ln.match(/^;\d+[^:\n]*:\s*(.+)$/);
      if (!d || /\{\{\s*(plural|forma|gerundio|participio|pasado|tercera|comparativo|superlativo|diminutivo)/i.test(d[1])) continue;
      const x = limpiar(d[1]);
      if (x.replace(/[^a-záéíóúñü]/gi, '').length >= 3 && !/=/.test(x)) { defs.push(x); if (cur) pos.push(cur); }
    }
    return defs.length ? { d: defs.slice(0, 3).join('; '), pos: [...new Set(pos.slice(0, 3))] } : null;
  }
  async function mm(w) {
    const j = await getJson('https://api.mymemory.translated.net/get?langpair=en|es&q=' + encodeURIComponent(w));
    const x = j && j.responseData && j.responseData.translatedText;
    return x && !/MYMEMORY|QUERY LENGTH|INVALID/i.test(x) && x.toLowerCase() !== w ? { d: x, pos: [] } : null;
  }

  const CK = 'gpi_cache_v3';
  let cache = {}; try { cache = JSON.parse(localStorage.getItem(CK) || '{}'); } catch (e) {}
  const guardarCache = () => { try { localStorage.setItem(CK, JSON.stringify(cache)); } catch (e) {} };

  async function significado(it) {
    const cands = it.frasal ? lemas(it.a).map(x => x + ' ' + it.b) : it.multi ? [it.t] : lemas(it.t);
    let flex = null;
    for (const c of cands) {
      if (!(c in cache)) cache[c] = await wik(c);
      const d = cache[c];
      if (d && !FLEX.test(d.d)) return { t: c, d: d.d, pos: d.pos };
      if (d && !flex) flex = { t: c, d: d.d, pos: d.pos };
    }
    if (it.frasal) return flex;
    const k = 'mm:' + it.t;
    if (!(k in cache)) cache[k] = await mm(it.t);
    if (cache[k]) return { t: it.t, d: cache[k].d, pos: [] };
    return flex;   // solo había «forma de…»: se deja tal cual
  }

  /* ── Términos que ya existen en los glosarios de esta asignatura (todas sus clases) ── */
  const nk = x => String(x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  function existentes(omitirKey) {
    const set = new Set(), sid = typeof subjectId !== 'undefined' ? subjectId : null;
    if (sid == null) return set;
    const base = `study_${sid}_`, pres = new Set();
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i) || '';
      if (!k.startsWith(base)) continue;
      if (k.endsWith('_glosarios_index')) pres.add(k.slice(0, -'_glosarios_index'.length));
      else if (k.endsWith('_glosario')) pres.add(k.slice(0, -'_glosario'.length));
    }
    const leer = raw => {
      let d; try { d = JSON.parse(raw); } catch (e) { return; }
      const l = Array.isArray(d) ? d : ((d && (d.glosario || d.terminos)) || []);
      if (Array.isArray(l)) l.forEach(t => t && t.termino && set.add(nk(t.termino)));
    };
    for (const pre of pres) {
      let idx = []; try { idx = JSON.parse(localStorage.getItem(`${pre}_glosarios_index`) || '[]'); } catch (e) {}
      if (Array.isArray(idx) && idx.length) idx.forEach(it => { const k = `${pre}_glosario_${it.id}`; if (k !== omitirKey) { const r = localStorage.getItem(k); if (r) leer(r); } });
      else { const r = localStorage.getItem(`${pre}_glosario`); if (r) leer(r); }
    }
    return set;
  }

  /* ── Generación y guardado ── */
  let corriendo = false;
  const est = x => { const e = document.getElementById('pdf-est'); if (e) e.textContent = x; };

  async function generar(v, forzar) {
    if (corriendo) return; corriendo = true;
    try {
      const texto = v.idx.map(p => (p && p.t) || '').join(' ');
      if (!esIngles(texto)) {
        if (!forzar) return;
        if (!confirm('Este PDF no parece estar en inglés. ¿Generar el glosario de todos modos?')) return;
      }
      let previo = null; try { previo = localStorage.getItem(`${KEY_PREFIX}_gpi_${v.url}`); } catch (e) {}
      const ya = existentes(previo ? `${KEY_PREFIX}_glosario_${previo}` : null);
      const existe = l => l.some(x => ya.has(nk(x)));
      const lista = terminos(texto, existe), out = [], vistos = new Set();
      let i = 0, n = 0;
      showToast(ya.size ? `📖 Generando glosario (omitiendo ${ya.size} términos ya existentes en la asignatura)…` : '📖 PDF en inglés: generando glosario…');
      await Promise.all(Array.from({ length: CONC }, async () => {
        while (i < lista.length) {
          const it = lista[i++], r = await significado(it);
          est(`Glosario inglés→español: ${++n}/${lista.length}`);
          if (r && !vistos.has(r.t) && !existe([r.t])) { vistos.add(r.t); out.push({ termino: r.t, definicion: r.d, grupo: it.frasal ? 'Verbo frasal' : r.pos && r.pos.length ? r.pos.join(' / ') : it.multi ? 'Expresión' : 'Palabra' }); }
          if (n % 25 === 0) guardarCache();
        }
      }));
      guardarCache(); est('');
      if (!out.length) { showToast('⚠️ No se pudo obtener definiciones (¿sin conexión?)'); return; }
      out.sort((a, b) => a.termino.localeCompare(b.termino, 'en'));
      const nombre = (document.getElementById('pdf-nom').textContent || 'PDF').replace(/\.pdf$/i, '');
      const idx = loadIndex('glosario'), viejo = previo && idx.find(x => x.id === previo);
      const id = viejo ? previo : Date.now().toString();
      try { localStorage.setItem(`${KEY_PREFIX}_glosario_${id}`, JSON.stringify({ glosario: out })); }
      catch (e) { showToast('❌ No se pudo guardar el glosario (memoria llena)'); return; }
      if (viejo) viejo.name = 'Glosario — ' + nombre; else idx.push({ id, name: 'Glosario — ' + nombre });
      saveIndex('glosario', idx);
      try { localStorage.setItem(`${KEY_PREFIX}_gpi_${v.url}`, id); } catch (e) {}
      renderMultiList('glosario'); syncGlosarioMirror();
      showToast(`✅ Glosario ${viejo ? 'actualizado' : 'creado'}: ${out.length} términos nuevos`);
    } finally { corriendo = false; est(''); }
  }

  /* Al terminar de indexar el PDF (lo llama pvIndexar): una sola vez por PDF */
  window.gpiAlIndexar = function (v) {
    let hecho = null; try { hecho = localStorage.getItem(`${KEY_PREFIX}_gpi_${v.url}`); } catch (e) {}
    if (!hecho) generar(v, false);
    actualizarBoton();
  };

  /* Botón manual en la barra del visor */
  const bar = document.getElementById('pdf-bar'), ref = document.getElementById('pdf-tl');
  if (bar && ref) {
    const b = document.createElement('button');
    b.className = 'pv-btn'; b.id = 'pdf-gpi'; b.textContent = '🇬🇧→🇪🇸';
    b.title = 'Generar glosario inglés→español de este PDF';
    b.onclick = () => { if (typeof PV !== 'undefined' && PV) PV.idxDone ? generar(PV, true) : showToast('⏳ Espera a que termine de leerse el PDF'); };
    bar.insertBefore(b, ref);
  }
  /* ═════════ Seleccionar texto y traducir (solo PDF en inglés) ═════════ */
  const $ = s => document.querySelector(s);
  const esc = x => String(x).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const TRK = 'gpi_trad_modo', memTr = new Map();
  let modoTr = false; try { modoTr = localStorage.getItem(TRK) === '1'; } catch (e) {}
  let sel = null, ultima = null, tkTr = 0, drag = null, evitarClic = false;

  /* ¿El PDF abierto está en inglés? (se cachea en cuanto se sabe) */
  function pdfIngles(v) {
    if (!v) return false;
    if (v.gpiEn !== undefined) return v.gpiEn;
    const r = esIngles(v.idx.map(p => (p && p.t) || '').join(' '));
    if (r || v.idxDone) v.gpiEn = r;
    return r;
  }
  const modoActivo = () => modoTr && !!PV && pdfIngles(PV);

  /* Traducción de texto libre (MyMemory, en trozos de ≤450 caracteres) */
  const dec = s => { const t = document.createElement('textarea'); t.innerHTML = s; return t.value; };
  function trozos(t) {
    const fr = t.match(/[^.!?]+[.!?]*\s*/g) || [t], out = []; let cur = '';
    for (const x of fr) { if (cur && (cur + x).length > 450) { out.push(cur.trim()); cur = x; } else cur += x; }
    if (cur.trim()) out.push(cur.trim());
    return out.flatMap(c => c.length > 450 ? c.match(/[\s\S]{1,450}/g) : [c]);
  }
  async function mmTexto(t) {
    const k = 'tr:' + t.toLowerCase();
    if (memTr.has(k)) return memTr.get(k);
    if (k in cache) return cache[k];
    const partes = await Promise.all(trozos(t).map(async c => {
      const j = await getJson('https://api.mymemory.translated.net/get?langpair=en|es&q=' + encodeURIComponent(c));
      const x = j && j.responseData && j.responseData.translatedText;
      return x && !/MYMEMORY|QUERY LENGTH|INVALID/i.test(x) ? dec(x) : null;
    }));
    const r = partes.every(Boolean) ? partes.join(' ') : null;
    if (r) { if (t.length <= 60) cache[k] = r; else memTr.set(k, r); }
    return r;
  }

  /* Palabras de la página con su posición en el texto y sus cajas (a zoom 1) */
  function palabras(geo) {
    if (geo.gpiW) return geo.gpiW;
    const rg = /\p{L}[\p{L}\p{M}'’-]*\p{L}|\p{L}/gu, L = []; let m;
    while ((m = rg.exec(geo.texto))) {
      const cj = pvCajasTexto(geo, m.index, m.index + m[0].length);
      if (cj.length) L.push({ w: m[0], i0: m.index, i1: m.index + m[0].length, cj });
    }
    return (geo.gpiW = L);
  }
  function palabraBajo(cx, cy) {
    const v = PV, geo = v && v.geoAct; if (!geo || geo.p !== v.pag) return -1;
    const L = palabras(geo), r = $('#pdf-pg').getBoundingClientRect(), z = v.zoom, x = (cx - r.left) / z, y = (cy - r.top) / z;
    let best = -1, bd = 14 / z;   // hasta ~14 px de la palabra: cómodo con el dedo
    L.forEach((p, i) => p.cj.forEach(b => {
      const d = Math.hypot(Math.max(b.x0 - x, 0, x - b.x1), Math.max(b.y0 - y, 0, y - b.y1));
      if (d < bd) { bd = d; best = i; }
    }));
    return best;
  }

  /* Resaltado de la selección */
  const st = document.createElement('style');
  st.textContent = `#pdfv.gpi-nosub .pv-lk,#pdfv.gpi-nosub .pv-mk{display:none!important}
.gpi-sel{position:absolute;background:rgba(250,204,21,.42);border-radius:2px;pointer-events:none;z-index:2;mix-blend-mode:multiply}
#gpi-pop{position:absolute;left:64px;right:64px;max-width:560px;margin:0 auto;bottom:calc(env(safe-area-inset-bottom) + 34px);z-index:7;background:#1a1a2e;color:#fff;border:1px solid rgba(165,180,252,.5);border-radius:12px;padding:10px 12px;box-shadow:0 6px 22px rgba(0,0,0,.5);font-size:.88rem;line-height:1.4;max-height:42vh;overflow:auto}
#pdfv.rp #gpi-pop{right:388px}
#gpi-pop[hidden]{display:none}
#gpi-pop .gpi-hd{display:flex;gap:6px;align-items:flex-start;justify-content:space-between}
#gpi-pop .gpi-hd b{color:#c7d2fe;word-break:break-word}
#gpi-pop .gpi-hd span{display:flex;gap:4px;flex-shrink:0}
#gpi-pop .pv-btn{padding:3px 8px}
#gpi-pop .gpi-tr{font-size:1.02rem;margin:6px 0 2px}
#gpi-pop .gpi-df{color:#cbd5e1;font-size:.82rem;margin-top:4px}
#gpi-pop .gpi-ht{color:#94a3b8;font-size:.72rem;margin-top:6px}`;
  document.head.appendChild(st);
  const pop = document.createElement('div');
  pop.id = 'gpi-pop'; pop.hidden = true;
  pop.innerHTML = `<div class="gpi-hd"><b id="gpi-t"></b><span><button class="pv-btn" id="gpi-oir" title="Escuchar en inglés">🔊</button><button class="pv-btn" id="gpi-cp" title="Copiar original y traducción">📋</button><button class="pv-btn" id="gpi-ad" title="Añadir al glosario de este PDF">➕</button><button class="pv-btn" id="gpi-x" title="Cerrar">✕</button></span></div><div id="gpi-b"></div><div class="gpi-ht" id="gpi-h"></div>`;
  $('#pdfv').appendChild(pop);

  function pintarSel() {
    const pg = $('#pdf-pg'); pg.querySelectorAll('.gpi-sel').forEach(n => n.remove());
    const v = PV; if (!sel || !v || sel.v !== v || v.pag !== sel.p || !v.geoAct || v.geoAct.p !== sel.p) return;
    const geo = v.geoAct, L = palabras(geo), a = L[sel.a], b = L[sel.b], z = v.zoom; if (!a || !b) return;
    pg.insertAdjacentHTML('beforeend', pvCajasTexto(geo, a.i0, b.i1).map(c =>
      `<div class="gpi-sel" style="left:${c.x0 * z}px;top:${c.y0 * z}px;width:${(c.x1 - c.x0) * z}px;height:${(c.y1 - c.y0) * z}px"></div>`).join(''));
  }
  function cerrar() {
    sel = null; ultima = null; tkTr++; pop.hidden = true;
    document.querySelectorAll('.gpi-sel').forEach(n => n.remove());
  }
  /* El visor redibuja la página al cambiar de página o de zoom: repinta o cierra */
  new MutationObserver(() => {
    if (!sel) return;
    if (!PV || PV !== sel.v || PV.pag !== sel.p) { cerrar(); return; }
    if (!$('#pdf-pg').querySelector('.gpi-sel')) pintarSel();
  }).observe($('#pdf-pg'), { childList: true });
  new MutationObserver(() => { if ($('#pdfv').hidden) cerrar(); }).observe($('#pdfv'), { attributes: true, attributeFilter: ['hidden'] });

  function seleccionar(a, b) {
    const v = PV, geo = v.geoAct, L = palabras(geo);
    sel = { v, p: v.pag, a: Math.min(a, b), b: Math.max(a, b) };
    pintarSel();
    mostrar(geo.texto.slice(L[sel.a].i0, L[sel.b].i1).replace(/\s+/g, ' ').trim());
  }

  async function mostrar(texto) {
    const my = ++tkTr, v = PV, n = texto.split(' ').length;
    ultima = null; pop.hidden = false;
    $('#gpi-t').textContent = texto.length > 90 ? texto.slice(0, 87) + '…' : texto;
    $('#gpi-b').innerHTML = '<i>Traduciendo…</i>';
    $('#gpi-h').textContent = n === 1 ? 'Toca otra palabra (o mantén oprimido y desliza) para extender la selección.' : 'Toca otra palabra para empezar una selección nueva.';
    const [tr, r] = await Promise.all([mmTexto(texto), n <= 3 ? significado({ t: texto.toLowerCase(), multi: n > 1 }) : null]);
    if (my !== tkTr || PV !== v) return;
    const difiere = r && r.d && (!tr || nk(r.d) !== nk(tr));
    let h = '';
    if (tr) h += `<div class="gpi-tr">${esc(tr)}</div>`;
    if (difiere) h += `<div class="gpi-df">${r.t !== texto.toLowerCase() ? `<b>${esc(r.t)}</b> · ` : ''}${r.pos && r.pos.length ? `<i>${esc(r.pos.join(' / '))}</i> — ` : ''}${esc(r.d)}</div>`;
    $('#gpi-b').innerHTML = h || '<i>No se pudo traducir (¿sin conexión?)</i>';
    if (tr || r) ultima = { texto, tr, r: difiere ? r : null, n };
  }

  /* Glosario propio del PDF (separado del automático para no bloquearlo) */
  function agregarAlGlosario() {
    const v = PV, u = ultima; if (!v || !u) return showToast('⏳ Espera a que termine la traducción');
    const termino = u.n === 1 && u.r ? u.r.t : u.texto;
    const definicion = u.r ? (u.tr && nk(u.tr) !== nk(u.r.d) ? u.tr + ' — ' + u.r.d : u.r.d) : (u.tr || '');
    if (!definicion) return showToast('⚠️ Sin traducción que guardar');
    const grupo = u.r && u.r.pos && u.r.pos.length ? u.r.pos.join(' / ') : u.n === 1 ? 'Palabra' : u.n <= 3 ? 'Expresión' : 'Frase';
    const lk = `${KEY_PREFIX}_gpm_${v.url}`, idx = loadIndex('glosario');
    let id = null; try { id = localStorage.getItem(lk); } catch (e) {}
    const ent = id && idx.find(x => x.id === id);
    let lista = [];
    if (ent) { try { const d = JSON.parse(localStorage.getItem(`${KEY_PREFIX}_glosario_${id}`) || '{}'); lista = d.glosario || d.terminos || []; } catch (e) {} }
    if (lista.some(t => nk(t.termino) === nk(termino))) return showToast('Ya está en tu glosario de traducciones');
    lista.push({ termino, definicion, grupo });
    lista.sort((a, b) => a.termino.localeCompare(b.termino, 'en'));
    const nombre = (document.getElementById('pdf-nom').textContent || 'PDF').replace(/\.pdf$/i, '');
    const nuevo = !ent; if (nuevo) id = Date.now().toString();
    try { localStorage.setItem(`${KEY_PREFIX}_glosario_${id}`, JSON.stringify({ glosario: lista })); }
    catch (e) { return showToast('❌ No se pudo guardar (memoria llena)'); }
    if (nuevo) { idx.push({ id, name: 'Traducciones — ' + nombre }); saveIndex('glosario', idx); try { localStorage.setItem(lk, id); } catch (e) {} }
    renderMultiList('glosario'); syncGlosarioMirror(); guardarCache();
    showToast(`✅ «${termino}» añadido a «Traducciones — ${nombre}»`);
  }

  $('#gpi-x').onclick = cerrar;
  $('#gpi-ad').onclick = agregarAlGlosario;
  $('#gpi-oir').onclick = () => { if (!sel || !window.speechSynthesis) return; const geo = PV.geoAct, L = palabras(geo), u = new SpeechSynthesisUtterance(geo.texto.slice(L[sel.a].i0, L[sel.b].i1)); u.lang = 'en-US'; speechSynthesis.cancel(); speechSynthesis.speak(u); };
  $('#gpi-cp').onclick = () => { if (!ultima) return; try { navigator.clipboard.writeText(ultima.texto + (ultima.tr ? ' — ' + ultima.tr : '')); showToast('📋 Copiado'); } catch (e) {} };

  /* Tocar: 1.º toque = palabra · 2.º toque en otra palabra = rango · ratón: también arrastrar */
  $('#pdf-area').addEventListener('click', e => {
    if (!modoActivo() || !$('#pdf-pg').contains(e.target) || e.target.closest('button, .pv-mkb, .pvf-chip')) return;
    if (evitarClic) { e.stopPropagation(); e.preventDefault(); return; }
    const i = palabraBajo(e.clientX, e.clientY); if (i < 0) return;
    e.stopPropagation(); e.preventDefault();
    const hay = sel && sel.v === PV && sel.p === PV.pag && !pop.hidden;
    if (hay && sel.a === sel.b) { i === sel.a ? cerrar() : seleccionar(sel.a, i); }
    else seleccionar(i, i);
  }, true);
  $('#pdf-pg').addEventListener('pointerdown', e => {
    if (!modoActivo() || e.pointerType !== 'mouse' || e.button !== 0) return;
    const i = palabraBajo(e.clientX, e.clientY); if (i >= 0) drag = { i, j: i, mov: false };
  });
  $('#pdf-pg').addEventListener('pointermove', e => {
    if (!drag) return; const i = palabraBajo(e.clientX, e.clientY);
    if (i < 0 || i === drag.j) return;
    drag.j = i; drag.mov = true; sel = { v: PV, p: PV.pag, a: Math.min(drag.i, i), b: Math.max(drag.i, i) }; pintarSel();
  });
  document.addEventListener('pointerup', () => {
    if (!drag) return; const d = drag; drag = null;
    if (d.mov) { evitarClic = true; setTimeout(() => { evitarClic = false; }, 80); seleccionar(d.i, d.j); }
  });

  /* Táctil: MANTENER oprimido (~0,35 s) activa la selección y entonces deslizar la amplía;
     deslizar sin mantener es scroll normal (se cancela el temporizador). */
  const HOLD = 350, SLOP = 10;
  let tp = null;
  const finTp = () => { if (tp) clearTimeout(tp.timer); tp = null; };
  const pg0 = $('#pdf-pg');
  pg0.addEventListener('touchstart', e => {
    finTp();
    if (!modoActivo() || e.touches.length !== 1 || e.target.closest('button, .pv-mkb, .pvf-chip')) return;
    const t = e.touches[0], i = palabraBajo(t.clientX, t.clientY); if (i < 0) return;
    tp = { x: t.clientX, y: t.clientY, i, j: i, activo: false };
    tp.timer = setTimeout(() => {
      if (!tp) return; tp.activo = true;
      try { navigator.vibrate && navigator.vibrate(15); } catch (x) {}
      sel = { v: PV, p: PV.pag, a: tp.i, b: tp.i }; pintarSel();
    }, HOLD);
  }, { passive: true });
  pg0.addEventListener('touchmove', e => {
    if (!tp) return; const t = e.touches[0];
    if (!tp.activo) { if (Math.hypot(t.clientX - tp.x, t.clientY - tp.y) > SLOP) finTp(); return; }   // se movió antes de tiempo: es scroll
    if (e.cancelable) e.preventDefault();                                                            // ya hay selección: no desplazar
    const j = palabraBajo(t.clientX, t.clientY);
    if (j >= 0 && j !== tp.j) { tp.j = j; sel = { v: PV, p: PV.pag, a: Math.min(tp.i, j), b: Math.max(tp.i, j) }; pintarSel(); }
  }, { passive: false });
  pg0.addEventListener('touchend', e => {
    if (!tp) return; const d = tp; finTp();
    if (!d.activo) return;                                   // toque normal: lo atiende el «click»
    if (e.cancelable) e.preventDefault();
    evitarClic = true; setTimeout(() => { evitarClic = false; }, 450);
    seleccionar(d.i, d.j);
  });
  pg0.addEventListener('touchcancel', () => { const a = tp && tp.activo; finTp(); if (a) cerrar(); });
  pg0.addEventListener('contextmenu', e => { if (modoActivo()) e.preventDefault(); });

  /* Botón 🖍️: mostrar / ocultar los subrayados (términos del glosario y texto marcado de los marcadores).
     Ocultos, las palabras se comportan como si no estuvieran subrayadas; los cuadritos 🔖 se mantienen. */
  const SUBK = 'gpi_subrayado';
  let subOn = true; try { subOn = localStorage.getItem(SUBK) !== '0'; } catch (e) {}
  const bSub = document.createElement('button');
  bSub.className = 'pv-btn'; bSub.id = 'pdf-gsub'; bSub.textContent = '🖍️';
  function aplicarSub() { $('#pdfv').classList.toggle('gpi-nosub', !subOn); bSub.classList.toggle('pv-on', subOn); bSub.title = subOn ? 'Subrayados visibles: toca para ocultarlos (los cuadritos 🔖 se mantienen)' : 'Subrayados ocultos: toca para mostrarlos'; }
  bSub.onclick = () => { subOn = !subOn; try { subOn ? localStorage.removeItem(SUBK) : localStorage.setItem(SUBK, '0'); } catch (e) {} aplicarSub(); showToast(subOn ? '🖍️ Subrayados visibles' : '🖍️ Subrayados ocultos'); };
  aplicarSub();
  if (bar && ref) bar.insertBefore(bSub, ref);

  /* Botón 🌐 en la barra del visor */
  const bTr = document.createElement('button');
  bTr.className = 'pv-btn'; bTr.id = 'pdf-gtr'; bTr.textContent = '🌐';
  bTr.title = 'Traducir selección (PDF en inglés): toca una palabra; para un fragmento mantén oprimido y desliza (o toca otra palabra)';
  function actualizarBoton() {
    const en = PV ? pdfIngles(PV) : false;
    bTr.classList.toggle('pv-on', modoTr && en);
    bTr.style.opacity = PV && PV.idxDone && !en ? '.45' : '';
  }
  bTr.onclick = () => {
    if (!PV) return;
    if (!pdfIngles(PV)) return showToast(PV.idxDone ? '🌐 Este PDF no parece estar en inglés' : '⏳ Espera a que termine de leerse el PDF');
    modoTr = !modoTr; try { modoTr ? localStorage.setItem(TRK, '1') : localStorage.removeItem(TRK); } catch (e) {}
    if (!modoTr) cerrar();
    actualizarBoton();
    showToast(modoTr ? '🌐 Toca una palabra, o mantén oprimido y desliza para seleccionar un fragmento' : '🌐 Traducción por selección desactivada');
  };
  if (bar && ref) bar.insertBefore(bTr, ref);
  /* ═════════ Zoom del PDF: no solo con botones ni con los dedos ═════════
     · Pellizco con dos dedos (con vista previa en vivo) · Ctrl + rueda / pellizco de touchpad
     · Teclado: + / − / 0 (ajustar ancho) / 1 (100 %), también con Ctrl · Doble toque / doble clic
     · Deslizador con porcentaje en la barra · Los botones − / + ahora también conservan el punto de vista
     Todo hace zoom «hacia el punto» (dedos, cursor o centro de la pantalla) en vez de volver al borde izquierdo. */
  const zc = z => Math.max(PV_ZMIN, Math.min(PV_ZMAX, z));
  let zBusy = false, zSig = null, zT = null;

  async function zoomA(z, fx, fy, cx, cy) {       // z = zoom absoluto; (fx,fy) = punto de la página; (cx,cy) = dónde debe quedar en pantalla
    const v = PV; if (!v) return;
    z = zc(z); zT = z;
    if (zBusy) { zSig = { z, fx, fy, cx, cy }; return; }
    zBusy = true;
    try {
      let p = { z, fx, fy, cx, cy };
      while (p && PV === v) {
        zSig = null;
        if (Math.abs(p.z - v.zoom) > 0.001) { v.zoom = p.z; v.fit = false; await pvMostrar(v.pag, true); if (PV !== v) break; }
        const pg = $('#pdf-pg'), a = $('#pdf-area');
        pg.style.transform = ''; pg.style.transformOrigin = '';       // fin de la vista previa del pellizco
        const r = pg.getBoundingClientRect(); pvNsc = Date.now() + 800;  // evita que la barra se oculte por este desplazamiento
        a.scrollLeft += r.left + p.fx * r.width - p.cx;
        a.scrollTop += r.top + p.fy * r.height - p.cy;
        p = zSig;
      }
    } finally { zBusy = false; zSig = null; zT = null; sincZoom(); }
  }
  function ancla(cx, cy) {
    const a = $('#pdf-area').getBoundingClientRect(), r = $('#pdf-pg').getBoundingClientRect();
    if (cx == null) { cx = a.left + a.width / 2; cy = a.top + a.height / 2; }
    return { fx: Math.max(0, Math.min(1, (cx - r.left) / Math.max(1, r.width))), fy: Math.max(0, Math.min(1, (cy - r.top) / Math.max(1, r.height))), cx, cy };
  }
  const zoomRel = (f, cx, cy) => { if (!PV) return; const k = ancla(cx, cy); zoomA((zBusy && zT ? zT : PV.zoom) * f, k.fx, k.fy, k.cx, k.cy); };
  const zoomAbs = z => { if (!PV) return; const k = ancla(); zoomA(z, k.fx, k.fy, k.cx, k.cy); };

  /* Barra: deslizador + porcentaje */
  const zst = document.createElement('style');
  zst.textContent = `#pdf-gzw{display:inline-flex;align-items:center;gap:4px}#pdf-gz{width:92px;accent-color:#a5b4fc;vertical-align:middle}#gpi-zl{font-size:.78rem;min-width:3.2em;text-align:center;cursor:pointer}`;
  document.head.appendChild(zst);
  const zw = document.createElement('span'); zw.id = 'pdf-gzw';
  zw.innerHTML = `<input type="range" id="pdf-gz" min="${Math.round(PV_ZMIN * 100)}" max="${Math.round(PV_ZMAX * 100)}" step="5" value="100" aria-label="Zoom" title="Zoom"><span id="gpi-zl" title="Toca para volver a 100 %">100%</span>`;
  const fitB = $('#pdf-fit'); if (fitB) fitB.after(zw); else if (bar && ref) bar.insertBefore(zw, ref);
  const sl = $('#pdf-gz'), lb = $('#gpi-zl');
  function sincZoom() { if (!PV) return; const z = Math.round(PV.zoom * 100); lb.textContent = z + '%'; if (document.activeElement !== sl) sl.value = z; }
  sl.addEventListener('input', () => zoomAbs(sl.value / 100));
  sl.addEventListener('change', () => sl.blur());
  lb.onclick = () => zoomAbs(1);
  $('#pdf-zm').onclick = () => zoomRel(1 / 1.2);
  $('#pdf-zp').onclick = () => zoomRel(1.2);
  new MutationObserver(sincZoom).observe($('#pdf-pg'), { childList: true });

  /* Ctrl + rueda (y pellizco de touchpad): hacia el cursor */
  $('#pdfv').addEventListener('wheel', e => {
    if (!PV || !(e.ctrlKey || e.metaKey) || !$('#pdf-area').contains(e.target)) return;
    e.preventDefault(); e.stopPropagation();
    zoomRel(Math.exp(-e.deltaY * (Math.abs(e.deltaY) > 50 ? 0.0015 : 0.01)), e.clientX, e.clientY);
  }, { capture: true, passive: false });

  /* Teclado */
  document.addEventListener('keydown', e => {
    if (!PV || $('#pdfv').hidden || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.altKey) return;
    const k = e.key;
    if (k === '+' || k === '=') zoomRel(1.2);
    else if (k === '-' || k === '_') zoomRel(1 / 1.2);
    else if (k === '0') pvAjustarAncho();
    else if (k === '1') zoomAbs(1);
    else return;
    e.preventDefault();   // también bloquea el zoom del navegador con Ctrl + / Ctrl −
  });

  /* Pellizco con dos dedos: vista previa en vivo (transform) y re-dibujado al soltar */
  const ar = $('#pdf-area'); let pin = null, huboPin = false;
  ar.addEventListener('touchstart', e => {
    if (e.touches.length !== 2 || !PV || zBusy) return;
    const [a, b] = e.touches, cx = (a.clientX + b.clientX) / 2, cy = (a.clientY + b.clientY) / 2, k = ancla(cx, cy), pg = $('#pdf-pg');
    pin = { d0: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) || 1, z0: PV.zoom, fx: k.fx, fy: k.fy, cx0: cx, cy0: cy, cx, cy, f: 1 };
    huboPin = true; pg.style.transformOrigin = `${k.fx * 100}% ${k.fy * 100}%`;
  }, { passive: true });
  ar.addEventListener('touchmove', e => {
    if (!pin || e.touches.length < 2) return;
    if (e.cancelable) e.preventDefault();
    const [a, b] = e.touches, d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
    pin.cx = (a.clientX + b.clientX) / 2; pin.cy = (a.clientY + b.clientY) / 2;
    pin.f = Math.max(PV_ZMIN / pin.z0, Math.min(PV_ZMAX / pin.z0, d / pin.d0));
    $('#pdf-pg').style.transform = `translate(${pin.cx - pin.cx0}px,${pin.cy - pin.cy0}px) scale(${pin.f})`;
    lb.textContent = Math.round(pin.z0 * pin.f * 100) + '%';
  }, { passive: false });
  const finPin = e => { if (pin && e.touches.length < 2) { const p = pin; pin = null; zoomA(p.z0 * p.f, p.fx, p.fy, p.cx, p.cy); } };
  ar.addEventListener('touchend', finPin); ar.addEventListener('touchcancel', finPin);
  ['gesturestart', 'gesturechange', 'gestureend'].forEach(n => document.addEventListener(n, e => { if (PV && !$('#pdfv').hidden) e.preventDefault(); }));  // Safari iOS

  /* Doble toque / doble clic: acerca hacia ese punto; si ya está acercado, vuelve a «ajustar ancho».
     No se activa mientras estén en uso los modos que usan toques (🌐, 📖, 🔖＋). */
  const dobleOK = () => !!PV && !modoActivo() && !(window.CB && CB.activo()) && !PV.marcando && !$('#pdf-dic').classList.contains('pv-on');
  const dobleZoom = (cx, cy) => { if (PV.fit) zoomRel(2.2, cx, cy); else pvAjustarAncho(); };
  const sinDoble = t => t.closest('button, .pv-mkb, .pvf-chip, .pv-lk, input');
  let ini = null, ult = { t: 0, x: 0, y: 0 }, tDbl = 0;
  ar.addEventListener('touchstart', e => { ini = e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now() } : null; }, { passive: true });
  ar.addEventListener('touchend', e => {
    const hp = huboPin; if (!e.touches.length) huboPin = false;
    if (hp || e.touches.length || e.changedTouches.length !== 1 || !ini || sinDoble(e.target) || !dobleOK()) return;
    const t = e.changedTouches[0], now = Date.now();
    if (Math.hypot(t.clientX - ini.x, t.clientY - ini.y) > 10 || now - ini.t > 300) { ult.t = 0; return; }   // fue scroll o pulsación larga
    if (now - ult.t < 320 && Math.hypot(t.clientX - ult.x, t.clientY - ult.y) < 30) { ult.t = 0; tDbl = now; dobleZoom(t.clientX, t.clientY); }
    else ult = { t: now, x: t.clientX, y: t.clientY };
  });
  ar.addEventListener('dblclick', e => {
    if (Date.now() - tDbl < 700 || !$('#pdf-pg').contains(e.target) || sinDoble(e.target) || !dobleOK()) return;
    dobleZoom(e.clientX, e.clientY);
  });

  /* ═════════ Flechas de página en las esquinas inferiores (◀ anterior · ▶ siguiente) ═════════ */
  const fst = document.createElement('style');
  fst.textContent = `.gpi-fl{position:absolute;bottom:calc(env(safe-area-inset-bottom,0px) + 36px);z-index:6;width:46px;height:46px;border-radius:50%;border:1px solid rgba(255,255,255,.35);background:rgba(26,26,46,.82);color:#fff;font-size:1.25rem;line-height:1;cursor:pointer;box-shadow:0 2px 10px rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;touch-action:manipulation;-webkit-tap-highlight-color:transparent;padding:0}
.gpi-fl:hover{background:rgba(79,70,229,.9)}.gpi-fl:active{transform:scale(.94)}.gpi-fl:disabled{opacity:.3;cursor:default}
#gpi-pv{left:calc(env(safe-area-inset-left,0px) + 10px)}#gpi-nx{right:calc(env(safe-area-inset-right,0px) + 10px)}
#pdfv.rp #gpi-nx{right:392px}`;
  document.head.appendChild(fst);
  const fPv = document.createElement('button'), fNx = document.createElement('button');
  fPv.id = 'gpi-pv'; fNx.id = 'gpi-nx'; fPv.className = fNx.className = 'gpi-fl';
  fPv.textContent = '◀'; fNx.textContent = '▶';
  fPv.title = 'Página anterior'; fNx.title = 'Página siguiente';
  fPv.setAttribute('aria-label', 'Página anterior'); fNx.setAttribute('aria-label', 'Página siguiente');
  fPv.onclick = () => { if (PV) pvIrPagina(PV.pag - 1); };
  fNx.onclick = () => { if (PV) pvIrPagina(PV.pag + 1); };
  $('#pdfv').append(fPv, fNx);
  function sincFlechas() { if (!PV) return; fPv.disabled = PV.pag <= 0; fNx.disabled = PV.pag >= PV.doc.numPages - 1; }
  new MutationObserver(sincFlechas).observe($('#pdf-pg'), { childList: true });
  sincFlechas();

  window.GPI = { esIngles, lemas, terminos, nombresPropios, nk, wik };
})();