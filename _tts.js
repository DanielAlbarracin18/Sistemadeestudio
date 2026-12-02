/*
  🔈 Motor de voz compartido de la app.
  ---------------------------------------------------------------------------
  Usa el complemento nativo de Android (cordova-plugin-tts) como motor
  principal y la síntesis de voz del navegador (Web Speech) como respaldo.

  Por qué existe este archivo:
   - En Android el WebView no siempre ofrece speechSynthesis, así que si el
     motor nativo falla la lectura se quedaba muda sin ningún aviso.
   - El motor nativo puede tardar en arrancar o quedarse sin datos de idioma.
     Aquí se espera a que esté listo, se reintenta y, si aun así no empieza a
     sonar, se cambia de motor y se informa con un mensaje claro.
  ---------------------------------------------------------------------------
*/
(function (window, document) {
  'use strict';

  var LOG = [];
  var tokenSeq = 0;
  var currentToken = null;
  var mode = 'idle';           // 'idle' | 'native' | 'web'
  var nativeStarted = false;
  var nativeSilent = false;
  var watchdogTimer = null;
  var NATIVE_START_TIMEOUT = 8000;

  function noop() {}

  function stamp() {
    try { return new Date().toISOString().slice(11, 19); } catch (e) { return ''; }
  }

  function pushLog(message) {
    try {
      LOG.push(stamp() + ' ' + message);
      if (LOG.length > 40) LOG.shift();
      if (window.console && window.console.log) window.console.log('[TTS] ' + message);
    } catch (e) { /* nada */ }
  }

  function describe(error) {
    if (error === null || error === undefined) return 'sin detalles';
    if (typeof error === 'string') return error;
    if (error.message) return String(error.message);
    if (error.code) return String(error.code);
    try { return JSON.stringify(error); } catch (e) { return String(error); }
  }

  function merge(base, extra) {
    var out = {}, key;
    for (key in base) if (Object.prototype.hasOwnProperty.call(base, key)) out[key] = base[key];
    for (key in extra) if (Object.prototype.hasOwnProperty.call(extra, key)) out[key] = extra[key];
    return out;
  }

  function bridge() {
    // Cordova may expose the namespace before the native bridge is ready.
    // Prefer an object that actually has exec, including the legacy alias.
    if (window.cordova && typeof window.cordova.exec === 'function') return window.cordova;
    if (window.Cordova && typeof window.Cordova.exec === 'function') return window.Cordova;
    if (typeof cordova !== 'undefined' && cordova && typeof cordova.exec === 'function') return cordova;
    return null;
  }

  // Instala los métodos que falten en window.TTS. El módulo JS del complemento
  // puede no haberse "clobberizado" (por ejemplo si cordova.js cargó tarde o
  // el plugin no registró el módulo): en ese caso el servicio nativo sigue
  // existiendo y se puede invocar directamente con el puente.
  function ensureNativeObject() {
    var b = bridge();
    if (!b || typeof b.exec !== 'function') return false;
    var T = window.TTS || (window.TTS = {});
    if (typeof T.speakQueue !== 'function') {
      T.speakQueue = function (options, ok, ko) { b.exec(ok || noop, ko || noop, 'TTS', 'speakQueue', [options || {}]); };
    }
    if (typeof T.speak !== 'function') {
      T.speak = function (options, ok, ko) {
        b.exec(ok || noop, ko || noop, 'TTS', 'speak', [typeof options === 'string' ? { text: options } : (options || {})]);
      };
    }
    if (typeof T.stop !== 'function') {
      T.stop = function (ok, ko) { b.exec(ok || noop, ko || noop, 'TTS', 'stop', []); };
    }
    if (typeof T.status !== 'function') {
      T.status = function (ok, ko) { b.exec(ok || noop, ko || noop, 'TTS', 'status', []); };
    }
    if (typeof T.takeVolumeBookmarks !== 'function') {
      T.takeVolumeBookmarks = function (ok, ko) { b.exec(ok || noop, ko || noop, 'TTS', 'takeVolumeBookmarks', []); };
    }
    if (typeof T.openTtsSettings !== 'function') {
      T.openTtsSettings = function (ok, ko) { b.exec(ok || noop, ko || noop, 'TTS', 'openTtsSettings', []); };
    }
    return true;
  }

  function nativeReady() {
    if (!ensureNativeObject()) return false;
    return !!window.TTS && typeof window.TTS.speakQueue === 'function';
  }

  function webReady() {
    try {
      return typeof window.speechSynthesis !== 'undefined'
        && window.speechSynthesis !== null
        && typeof window.SpeechSynthesisUtterance === 'function';
    } catch (e) { return false; }
  }

  function waitForNative(maxMs) {
    maxMs = maxMs || 8000;
    return new Promise(function (resolve) {
      var started = Date.now(), settled = false;
      function settle(value) {
        if (settled) return;
        settled = true;
        resolve(value);
      }
      function check() {
        if (nativeReady()) return settle(true);
        if (Date.now() - started >= maxMs) return settle(nativeReady());
        window.setTimeout(check, 150);
      }
      document.addEventListener('deviceready', function () { ensureNativeObject(); }, false);
      check();
    });
  }

  function normalizeTexts(list) {
    var out = [];
    if (!list) return out;
    if (typeof list === 'string') list = [list];
    for (var i = 0; i < list.length; i++) {
      var value = list[i];
      if (value === null || value === undefined) continue;
      var text = String(value).replace(/\s+/g, ' ').trim();
      if (text) out.push(text);
    }
    return out;
  }

  function clampRate(rate) {
    var value = Number(rate);
    if (!isFinite(value) || value <= 0) return 1;
    if (value < 0.5) return 0.5;
    if (value > 2) return 2;
    return value;
  }

  function pickVoice(preferredName) {
    var voices = [];
    try { voices = window.speechSynthesis.getVoices() || []; } catch (e) { voices = []; }
    var i;
    if (preferredName) {
      for (i = 0; i < voices.length; i++) {
        if (voices[i].name === preferredName) return voices[i];
      }
    }
    for (i = 0; i < voices.length; i++) {
      if (/^es-(MX|419|CO|US|ES)/i.test(voices[i].lang)) return voices[i];
    }
    for (i = 0; i < voices.length; i++) {
      if (/^es/i.test(voices[i].lang)) return voices[i];
    }
    return null;
  }

  // Fragmentos cortos: algunos motores de voz se atascan con textos largos.
  function splitForSpeech(text, maxLen) {
    maxLen = maxLen || 180;
    text = String(text === null || text === undefined ? '' : text).replace(/\s+/g, ' ').trim();
    if (!text) return [];
    var sentences = text.match(/[^.!?]+[.!?]+["'”’»)\]]*(\s+|$)/g) || [text];
    var pieces = [], current = '';
    for (var i = 0; i < sentences.length; i++) {
      if ((current + sentences[i]).length > maxLen && current) {
        pieces.push(current.trim());
        current = '';
      }
      current += sentences[i];
    }
    if (current.trim()) pieces.push(current.trim());

    var out = [];
    for (var p = 0; p < pieces.length; p++) {
      var piece = pieces[p];
      while (piece.length > maxLen) {
        var cut = piece.lastIndexOf(' ', maxLen);
        if (cut < 40) cut = maxLen;
        out.push(piece.slice(0, cut).trim());
        piece = piece.slice(cut).trim();
      }
      if (piece) out.push(piece);
    }
    return out;
  }

  function speakWeb(texts, rate, preferredVoice, onDone, onError) {
    if (!webReady()) return false;
    var synth = window.speechSynthesis;
    try { synth.cancel(); } catch (e) { /* nada */ }

    var queue = [];
    for (var t = 0; t < texts.length; t++) {
      var pieces = splitForSpeech(texts[t]);
      for (var i = 0; i < pieces.length; i++) queue.push(pieces[i]);
    }
    if (!queue.length) {
      onDone({ engine: 'web', empty: true });
      return true;
    }

    var voice = pickVoice(preferredVoice);
    var index = 0;

    function step() {
      if (index >= queue.length) { onDone({ engine: 'web' }); return; }
      var utterance = new window.SpeechSynthesisUtterance(queue[index]);
      utterance.lang = voice ? voice.lang : 'es-ES';
      if (voice) utterance.voice = voice;
      utterance.rate = rate;
      utterance.pitch = 1;
      utterance.onend = function () { index++; step(); };
      utterance.onerror = function (event) {
        var name = event && event.error;
        if (name === 'interrupted' || name === 'canceled') return;   // stop() intencional
        index++;
        if (index >= queue.length) {
          onError({ engine: 'web', code: 'WEB_ERROR', message: 'La voz del sistema se detuvo (' + (name || 'error') + ').' });
        } else {
          step();
        }
      };
      try {
        synth.speak(utterance);
      } catch (e) {
        onError({ engine: 'web', code: 'WEB_ERROR', message: String(e) });
      }
    }

    step();
    return true;
  }

  function clearWatchdog() {
    if (watchdogTimer) {
      window.clearTimeout(watchdogTimer);
      watchdogTimer = null;
    }
  }

  function speakQueue(options, handlers) {
    handlers = handlers || {};
    var texts = normalizeTexts(options && options.texts);
    var rate = clampRate(options && options.rate);
    var locale = (options && options.locale) || 'es-ES';
    var preferredVoice = (options && options.voice) || '';

    if (!texts.length) {
      if (handlers.onDone) handlers.onDone({ engine: 'none', empty: true });
      return;
    }

    var token = { id: ++tokenSeq };
    currentToken = token;
    mode = 'idle';
    nativeStarted = false;
    nativeSilent = false;
    clearWatchdog();

    function alive() { return currentToken === token; }

    function finish(payload) {
      if (!alive()) return;
      clearWatchdog();
      currentToken = null;
      mode = 'idle';
      if (handlers.onDone) handlers.onDone(payload || {});
    }

    function fail(payload) {
      if (!alive()) return;
      clearWatchdog();
      currentToken = null;
      mode = 'idle';
      pushLog('sin motor de voz: ' + describe(payload));
      if (handlers.onError) handlers.onError(payload || {});
    }

    function fallbackToWeb(reason) {
      if (!alive()) return true;
      if (mode === 'web') return true;
      if (!webReady()) {
        fail({
          code: 'NO_ENGINE',
          engine: 'none',
          message: 'El dispositivo no tiene ninguna voz disponible (' + reason + '). '
            + 'Abre Ajustes → Idiomas → Salida de texto a voz e instala una voz en español.'
        });
        return false;
      }
      mode = 'web';
      pushLog('respaldo con la voz del navegador: ' + reason);
      var started = speakWeb(texts, rate, preferredVoice, function (payload) {
        finish(payload);
      }, function (error) {
        fail(merge({ reason: reason }, error || {}));
      });
      if (!started) {
        fail({ code: 'NO_ENGINE', engine: 'none', message: 'No se pudo iniciar la voz del dispositivo (' + reason + ').' });
        return false;
      }
      return true;
    }

    function startWatchdog() {
      clearWatchdog();
      watchdogTimer = window.setTimeout(function () {
        if (!alive() || mode !== 'native' || nativeStarted) return;
        nativeSilent = true;
        pushLog('el motor nativo no confirmó el inicio de la lectura');
        // Sin otra voz disponible no se interrumpe el motor nativo: podría
        // estar leyendo igual (algunos motores no avisan del inicio).
        if (!webReady()) return;
        // Silencia el motor nativo para que no se solape con el respaldo.
        try { if (window.TTS && typeof window.TTS.stop === 'function') window.TTS.stop(noop, noop); } catch (e) { /* nada */ }
        fallbackToWeb('el motor de voz no respondió');
      }, NATIVE_START_TIMEOUT);
    }

    function startNative() {
      if (!nativeReady()) return false;
      mode = 'native';
      pushLog('lectura nativa: ' + texts.length + ' fragmento(s) en ' + locale);
      try {
        window.TTS.speakQueue({ texts: texts, locale: locale, rate: rate }, function (payload) {
          if (!alive() || mode === 'web') return;
          finish(merge({ engine: 'native' }, payload || {}));
        }, function (error) {
          if (!alive() || mode === 'web') return;
          pushLog('error del motor nativo: ' + describe(error));
          fallbackToWeb('motor nativo: ' + describe(error));
        });
        startWatchdog();
        return true;
      } catch (e) {
        pushLog('excepción al invocar el motor nativo: ' + e);
        mode = 'idle';
        return false;
      }
    }

    if (startNative()) return;
    if (webReady()) { fallbackToWeb('sin complemento nativo'); return; }

    // Aún no hay puente Cordova (la página acaba de cargar): espera un poco y
    // reintenta antes de rendirse.
    pushLog('esperando a que Cordova esté listo…');
    waitForNative(9000).then(function (ready) {
      if (!alive()) return;
      if (ready && startNative()) return;
      fallbackToWeb('sin complemento nativo');
    });
  }

  function stop() {
    currentToken = null;
    mode = 'idle';
    clearWatchdog();
    try { if (nativeReady()) window.TTS.stop(noop, noop); } catch (e) { /* nada */ }
    try { if (webReady()) window.speechSynthesis.cancel(); } catch (e) { /* nada */ }
  }

  function diagnostics() {
    return {
      native: nativeReady(),
      web: webReady(),
      cordova: !!bridge(),
      deviceready: !!window.__ttsDeviceReady,
      mode: mode,
      log: LOG.slice(-8)
    };
  }

  function summary() {
    var info = diagnostics();
    var parts = [];
    parts.push('puente: ' + (info.cordova ? 'listo' : 'no disponible'));
    parts.push('deviceready: ' + (info.deviceready ? 'sí' : 'no'));
    parts.push('plugin TTS: ' + (info.native ? 'listo' : 'no detectado'));
    parts.push('voz del navegador: ' + (info.web ? 'disponible' : 'no disponible'));
    if (nativeSilent && !nativeStarted) parts.push('el motor nativo no confirmó el inicio');
    if (info.log && info.log.length) parts.push(info.log[info.log.length - 1]);
    return parts.join(' · ');
  }

  // El plugin nativo avisa en cuanto empieza a hablar de verdad.
  window.__ttsEngineStarted = function () {
    nativeStarted = true;
    pushLog('el motor nativo empezó a hablar');
  };

  window.addEventListener('tts-native-started', function () { nativeStarted = true; }, false);

  document.addEventListener('deviceready', function () {
    window.__ttsDeviceReady = true;
    ensureNativeObject();
    try {
      if (window.TTS && typeof window.TTS.status === 'function') {
        window.TTS.status(function (status) {
          if (!status) return;
          pushLog('motor listo=' + status.ready + ' idioma=' + (status.resolvedLanguage || '?')
            + ' voces=' + (status.voices ? status.voices.length : 0));
          if (status.error) pushLog('aviso del motor: ' + status.error);
        }, noop);
      }
    } catch (e) { /* nada */ }
  }, false);

  window.TTSBox = {
    speak: speakQueue,
    speakQueue: speakQueue,
    stop: stop,
    nativeReady: nativeReady,
    webReady: webReady,
    ensureNative: function () { ensureNativeObject(); return waitForNative(1500); },
    waitForNative: waitForNative,
    diagnostics: diagnostics,
    summary: summary,
    log: function () { return LOG.slice(); },
    openSettings: function () {
      try {
        if (window.TTS && typeof window.TTS.openTtsSettings === 'function') {
          window.TTS.openTtsSettings(noop, noop);
          return true;
        }
      } catch (e) { /* nada */ }
      return false;
    }
  };
})(window, document);
