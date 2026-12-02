// _share.js — Exportar/Importar nativo (Android/Cordova)
// - Exporta compartiendo el JSON por el "share sheet" del sistema (WhatsApp, Drive, etc.)
// - Recibe JSON abiertos/compartidos desde otras apps (ej. WhatsApp) vía cordova-plugin-openwith
//
// Requiere (solo en build Android real, en navegador funciona igual que antes vía descarga/archivo):
//   cordova plugin add cordova-plugin-file
//   cordova plugin add cordova-plugin-x-socialsharing
//   cordova plugin add cc.fovea.cordova.openwith \
//     --variable ANDROID_MIME_TYPE="application/json" \
//     --variable ANDROID_EXTRA_ACTIONS='<action android:name="android.intent.action.VIEW" />'
//
// Todo aquí es "best effort": si un plugin no está instalado o no estamos en Cordova,
// se cae automáticamente al comportamiento anterior (descarga de archivo / selector manual).

(function () {
  var STUDY = window.STUDY || {};
  var PENDING_KEY = 'study_pending_import';

  STUDY.isCordova = function () {
    return !!window.cordova;
  };

  // ── Descarga clásica (navegador / fallback) ───────────────────────
  STUDY.downloadFallback = function (data, filename) {
    try {
      var blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = filename;
      a.click();
      URL.revokeObjectURL(a.href);
    } catch (e) {
      console.warn('downloadFallback error', e);
    }
  };

  // ── Escribir un archivo temporal en caché (requiere cordova-plugin-file) ──
  function writeCacheFile(filename, text, onOk, onErr) {
    if (!(window.resolveLocalFileSystemURL && window.cordova && cordova.file)) {
      return onErr && onErr('cordova-plugin-file no disponible');
    }
    window.resolveLocalFileSystemURL(cordova.file.cacheDirectory, function (dir) {
      dir.getFile(filename, { create: true, exclusive: false }, function (fileEntry) {
        fileEntry.createWriter(function (writer) {
          writer.onwriteend = function () { onOk(fileEntry); };
          writer.onerror = onErr;
          var blob = new Blob([text], { type: 'application/json' });
          writer.write(blob);
        }, onErr);
      }, onErr);
    }, onErr);
  }

  // ── Exportar compartiendo por el share sheet nativo (incluye WhatsApp) ──
  // payload: objeto a exportar. filename: nombre sugerido del archivo .json
  STUDY.shareFile = function (payload, filename, opts) {
    opts = opts || {};
    var text = JSON.stringify(payload, null, 2);

    var canNativeShare = STUDY.isCordova() && window.plugins && window.plugins.socialsharing;
    if (!canNativeShare) {
      STUDY.downloadFallback(payload, filename);
      if (opts.onFallback) opts.onFallback();
      return;
    }

    writeCacheFile(filename, text, function (fileEntry) {
      var uri = fileEntry.nativeURL || fileEntry.toURL();
      var onOk = function () { if (opts.onSuccess) opts.onSuccess(); };
      var onErr = function (err) {
        console.warn('share error, usando descarga', err);
        STUDY.downloadFallback(payload, filename);
        if (opts.onFallback) opts.onFallback();
      };
      if (typeof window.plugins.socialsharing.shareWithOptions === 'function') {
        window.plugins.socialsharing.shareWithOptions({
          subject: opts.subject || filename,
          files: [uri],
          chooserTitle: opts.chooserTitle || 'Compartir JSON'
        }, onOk, onErr);
      } else {
        window.plugins.socialsharing.share(null, opts.subject || filename, uri, null, onOk, onErr);
      }
    }, function (err) {
      console.warn('No se pudo escribir el archivo temporal, usando descarga', err);
      STUDY.downloadFallback(payload, filename);
      if (opts.onFallback) opts.onFallback();
    });
  };

  // ── Escribir un Blob binario (PDF) en caché (requiere cordova-plugin-file) ──
  function writeCacheBlob(filename, blob, onOk, onErr) {
    if (!(window.resolveLocalFileSystemURL && window.cordova && cordova.file)) {
      return onErr && onErr('cordova-plugin-file no disponible');
    }
    window.resolveLocalFileSystemURL(cordova.file.cacheDirectory, function (dir) {
      dir.getFile(filename, { create: true, exclusive: false }, function (fileEntry) {
        fileEntry.createWriter(function (writer) {
          writer.onwriteend = function () { onOk(fileEntry); };
          writer.onerror = onErr;
          writer.write(blob);
        }, onErr);
      }, onErr);
    }, onErr);
  }

  // ── Compartir un PDF (Blob) por el share sheet nativo (WhatsApp, Drive, etc.) ──
  // blob: Blob del PDF. filename: nombre del archivo (.pdf).
  // opts: { subject, message, chooserTitle, onSuccess, onFallback }
  STUDY.sharePdf = function (blob, filename, opts) {
    opts = opts || {};
    filename = (filename || 'documento.pdf').replace(/[\\/:*?"<>|]+/g, ' ').trim();
    if (!/\.pdf$/i.test(filename)) filename += '.pdf';
    var pdfBlob = (blob && blob.type === 'application/pdf') ? blob : new Blob([blob], { type: 'application/pdf' });

    function viaWebShare() {
      try {
        var f = new File([pdfBlob], filename, { type: 'application/pdf' });
        if (navigator.canShare && navigator.canShare({ files: [f] }) && navigator.share) {
          navigator.share({ files: [f], title: opts.subject || filename, text: opts.message || '' })
            .then(function () { if (opts.onSuccess) opts.onSuccess(); })
            .catch(function (e) { if (e && e.name === 'AbortError') return; viaDownload(); });
          return true;
        }
      } catch (e) { /* cae a descarga */ }
      return false;
    }
    function viaDownload() {
      try {
        var a = document.createElement('a');
        a.href = URL.createObjectURL(pdfBlob);
        a.download = filename;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(function () { URL.revokeObjectURL(a.href); }, 10000);
      } catch (e) { console.warn('sharePdf descarga', e); }
      if (opts.onFallback) opts.onFallback();
    }

    var canNative = STUDY.isCordova() && window.plugins && window.plugins.socialsharing;
    if (!canNative) { if (!viaWebShare()) viaDownload(); return; }

    writeCacheBlob(filename, pdfBlob, function (fileEntry) {
      var uri = fileEntry.nativeURL || fileEntry.toURL();
      var onOk = function () { if (opts.onSuccess) opts.onSuccess(); };
      var onErr = function (err) {
        console.warn('share PDF error', err);
        if (!viaWebShare()) viaDownload();
      };
      if (typeof window.plugins.socialsharing.shareWithOptions === 'function') {
        window.plugins.socialsharing.shareWithOptions({
          message: opts.message || '',
          subject: opts.subject || filename,
          files: [uri],
          chooserTitle: opts.chooserTitle || 'Compartir PDF'
        }, onOk, onErr);
      } else {
        window.plugins.socialsharing.share(opts.message || null, opts.subject || filename, uri, null, onOk, onErr);
      }
    }, function (err) {
      console.warn('No se pudo escribir el PDF temporal', err);
      if (!viaWebShare()) viaDownload();
    });
  };

  // ── Recepción: helper base64 → texto UTF-8 (soporta tildes/ñ) ─────
  function base64ToUtf8(b64) {
    var binary = atob(b64);
    var bytes = new Uint8Array(binary.length);
    for (var i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    if (window.TextDecoder) return new TextDecoder('utf-8').decode(bytes);
    var escaped = '';
    for (var j = 0; j < binary.length; j++) {
      escaped += '%' + ('00' + binary.charCodeAt(j).toString(16)).slice(-2);
    }
    return decodeURIComponent(escaped);
  }

  function looksLikeJsonItem(item) {
    if (!item) return false;
    var type = (item.type || '').toLowerCase();
    var uri = (item.uri || '').toLowerCase();
    var name = (item.name || '').toLowerCase();
    var path = (item.path || '').toLowerCase();
    return type.indexOf('json') !== -1 ||
      /\.json($|[?#])/.test(uri) ||
      /\.json($|[?#])/.test(name) ||
      /\.json($|[?#])/.test(path);
  }

  // Deja el payload listo para que index.html lo procese (mismo origen,
  // funciona sin importar en qué pantalla estaba abierta la app).
  function deliverIncomingPayload(obj) {
    try { sessionStorage.setItem(PENDING_KEY, JSON.stringify(obj)); } catch (e) { /* noop */ }
    var onIndex = /(^|\/)index\.html(\?|#|$)/.test(location.pathname) || location.pathname === '/' || location.pathname === '';
    if (onIndex) {
      window.dispatchEvent(new CustomEvent('study:incoming-import'));
    } else if (typeof window.navTo === 'function') {
      window.navTo('index.html');
    } else {
      location.href = 'index.html';
    }
  }

  STUDY.consumePendingImport = function () {
    var raw = null;
    try { raw = sessionStorage.getItem(PENDING_KEY); } catch (e) { /* noop */ }
    if (!raw) return null;
    try { sessionStorage.removeItem(PENDING_KEY); } catch (e) { /* noop */ }
    try { return JSON.parse(raw); } catch (e) { return { type: 'invalid_json' }; }
  };

  // ── Receptor "Open With" (abrir/compartir un .json desde WhatsApp) ──
  function setupOpenWithReceiver() {
    if (!(window.cordova && cordova.openwith)) return;
    cordova.openwith.init(function () {}, function (err) {
      console.warn('openwith init error', err);
    });
    cordova.openwith.addHandler(function (intent) {
      var items = intent.items || [];
      // Respaldo: si el enlace de un conjunto llega por openwith (VIEW https), también se procesa
      try {
        var mcj = /CJ-[A-Z0-9]{4,}/i.exec(JSON.stringify(intent) || '');
        if (mcj && typeof window.recibirEnlaceConjunto === 'function') window.recibirEnlaceConjunto(mcj[0]);
      } catch (e) { /* noop */ }
      var handledOne = false;
      items.forEach(function (item) {
        if (handledOne || !looksLikeJsonItem(item)) return;
        handledOne = true;
        loadIncomingItem(item);
      });
      // OpenWith también recibe los enlaces HTTPS que abren la app. Solo
      // consumir y cerrar la actividad cuando el intent contiene un JSON;
      // los enlaces de conjuntos los procesa UniversalLinks en index.html.
      if (handledOne && intent.exit) { try { cordova.openwith.exit(); } catch (e) { /* noop */ } }
    });
  }

  function loadIncomingItem(item) {
    cordova.openwith.load(item, function (base64) {
      var obj;
      try {
        obj = JSON.parse(base64ToUtf8(base64));
      } catch (e) {
        obj = { type: 'invalid_json' };
      }
      deliverIncomingPayload(obj);
    }, function (err) {
      console.warn('openwith load error', err);
      deliverIncomingPayload({ type: 'invalid_json' });
    });
  }

  // ════════════════════════════════════════════════════════════════
  // EXPORTAR / RESTAURAR UNA CLASE COMPLETA (sin omitir nada)
  // Incluye: contenido, glosario, cuestionario, tematización, otros recursos
  // (índices + ítems + espejos legados), TODA otra clave de localStorage que
  // empiece con el prefijo de la clase (sesiones de estudio, posición en PDF,
  // progreso de dominio, etc.) y los PDF guardados en IndexedDB.
  // ════════════════════════════════════════════════════════════════
  var TYPES  = ['contenido', 'glosario', 'cuestionario', 'tematizacion', 'recurso'];
  var LEGACY = ['glosario', 'cuestionario', 'tematizacion'];
  var PDF_DB = 'study_recursos_pdf', PDF_STORE = 'pdfs';

  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }

  function openPdfDb() {
    return new Promise(function (res, rej) {
      if (!window.indexedDB) return rej(new Error('sin IndexedDB'));
      var r = indexedDB.open(PDF_DB, 1);
      r.onupgradeneeded = function () { r.result.createObjectStore(PDF_STORE); };
      r.onsuccess = function () { res(r.result); };
      r.onerror = function () { rej(r.error); };
    });
  }

  function blobToDataUrl(blob) {
    return new Promise(function (res, rej) {
      var fr = new FileReader();
      fr.onload = function () { res(fr.result); };
      fr.onerror = function () { rej(fr.error); };
      fr.readAsDataURL(blob);
    });
  }

  function dataUrlToBlob(u) {
    var i = u.indexOf(','), mime = (u.slice(5, i).split(';')[0]) || 'application/pdf';
    var bin = atob(u.slice(i + 1)), bytes = new Uint8Array(bin.length);
    for (var n = 0; n < bin.length; n++) bytes[n] = bin.charCodeAt(n);
    return new Blob([bytes], { type: mime });
  }

  // PDF de la clase guardados en IndexedDB → { "<url|local:id>": {name,url,title,savedAt,mime,data} }
  function readClassPdfs(prefix) {
    return openPdfDb().then(function (db) {
      return new Promise(function (res, rej) {
        var out = [], p = prefix + '|';
        var tx = db.transaction(PDF_STORE, 'readonly');
        var rq = tx.objectStore(PDF_STORE).openCursor(IDBKeyRange.bound(p, p + '\uffff'));
        rq.onsuccess = function () {
          var c = rq.result;
          if (c) { out.push({ k: String(c.key).slice(p.length), v: c.value }); c.continue(); }
        };
        tx.oncomplete = function () { db.close(); res(out); };
        tx.onerror = tx.onabort = function () { db.close(); rej(tx.error); };
      });
    }).then(function (rows) {
      var result = {};
      return rows.reduce(function (chain, row) {
        return chain.then(function () {
          if (!row.v || !row.v.blob) return;
          return blobToDataUrl(row.v.blob).then(function (data) {
            result[row.k] = { name: row.v.name || '', url: row.v.url || row.k, title: row.v.title || '',
                              savedAt: row.v.savedAt || 0, mime: row.v.blob.type || 'application/pdf', data: data };
          });
        });
      }, Promise.resolve()).then(function () { return result; });
    }).catch(function (e) { console.warn('readClassPdfs', e); return {}; });
  }

  function writeClassPdfs(prefix, pdfs) {
    var keys = Object.keys(pdfs || {});
    if (!keys.length) return Promise.resolve(0);
    return openPdfDb().then(function (db) {
      return new Promise(function (res, rej) {
        var n = 0, tx = db.transaction(PDF_STORE, 'readwrite'), st = tx.objectStore(PDF_STORE);
        keys.forEach(function (k) {
          var p = pdfs[k];
          if (!p || !p.data) return;
          st.put({ blob: dataUrlToBlob(p.data), name: p.name, url: p.url || k, title: p.title || '', savedAt: p.savedAt || Date.now() }, prefix + '|' + k);
          n++;
        });
        tx.oncomplete = function () { db.close(); res(n); };
        tx.onerror = tx.onabort = function () { db.close(); rej(tx.error); };
      });
    }).catch(function (e) { console.warn('writeClassPdfs', e); return 0; });
  }

  // Devuelve el objeto "data" de una clase con TODO lo que tiene guardado.
  STUDY.collectClassData = function (subjectId, classId) {
    var prefix = 'study_' + subjectId + '_' + classId, pl = prefix + '_';
    var d = {}, known = {}, extra = {};

    LEGACY.forEach(function (t) {
      var k = pl + t, raw = lsGet(k);
      if (raw === null) return;
      known[k] = 1;
      try { d[t] = JSON.parse(raw); } catch (e) { extra[t] = raw; }
    });

    TYPES.forEach(function (type) {
      var ik = pl + type + 's_index', iraw = lsGet(ik);
      if (iraw === null) return;
      var idx; try { idx = JSON.parse(iraw); } catch (e) { return; }
      if (!Array.isArray(idx)) return;
      known[ik] = 1;
      d[type + 's_index'] = idx;
      d[type + '_items'] = {};
      idx.forEach(function (item) {
        var k = pl + type + '_' + item.id, raw = lsGet(k);
        if (raw === null) return;
        known[k] = 1;
        try { d[type + '_items'][item.id] = JSON.parse(raw); } catch (e) { extra[type + '_' + item.id] = raw; }
      });
    });

    // Cualquier otra clave de la clase (sesiones de estudio, pdfpos, progreso, ítems huérfanos…)
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (k && k.indexOf(pl) === 0 && !known[k]) extra[k.slice(pl.length)] = localStorage.getItem(k);
      }
    } catch (e) { /* noop */ }
    if (Object.keys(extra).length) d.extra = extra;

    return readClassPdfs(prefix).then(function (pdfs) {
      if (Object.keys(pdfs).length) d.pdfs = pdfs;
      return d;
    });
  };

  // Arma el payload de exportación. onlyClassId → solo esa clase (scope 'class'); si no, toda la asignatura.
  STUDY.buildExport = function (subject, scope, onlyClassId) {
    var classes = (subject.classes || []).filter(function (c) { return !onlyClassId || c.id === onlyClassId; });
    var sExp = { id: subject.id, name: subject.name, icon: subject.icon, color: subject.color,
                 contexto: subject.contexto || '', cohortes: subject.cohortes || [], classes: [] };
    return classes.reduce(function (chain, cls) {
      return chain.then(function () {
        return STUDY.collectClassData(subject.id, cls.id).then(function (data) {
          sExp.classes.push({ id: cls.id, name: cls.name, origen: cls.origen || '', fecha: cls.fecha || '', cohorteId: cls.cohorteId || '', data: data });
        });
      });
    }, Promise.resolve()).then(function () {
      return { version: 2, type: 'study_export', scope: scope || 'subject', exportedAt: new Date().toISOString(), subjects: [sExp] };
    });
  };

  // Restaura una clase exportada bajo (subjectId, classId). classId puede ser nuevo.
  // Devuelve { failed: <claves que no cupieron>, pdfs: <PDF restaurados> }
  STUDY.restoreClassData = function (subjectId, classId, cls) {
    var prefix = 'study_' + subjectId + '_' + classId, pl = prefix + '_', d = (cls && cls.data) || {}, failed = 0;
    function set(k, v) {
      try { localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v)); } catch (e) { failed++; }
    }
    LEGACY.forEach(function (t) { if (d[t] !== undefined) set(pl + t, d[t]); });
    TYPES.forEach(function (type) {
      if (!d[type + 's_index']) return;
      set(pl + type + 's_index', d[type + 's_index']);
      var items = d[type + '_items'] || {};
      Object.keys(items).forEach(function (id) { set(pl + type + '_' + id, items[id]); });
    });
    var extra = d.extra || {};
    Object.keys(extra).forEach(function (suf) { set(pl + suf, extra[suf]); });
    return writeClassPdfs(prefix, d.pdfs).then(function (n) { return { failed: failed, pdfs: n }; });
  };

  document.addEventListener('deviceready', setupOpenWithReceiver, false);

  window.STUDY = STUDY;
})();
