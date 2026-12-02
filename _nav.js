// Cordova/Browser navigation helper — jerarquía fija por página
// Jerarquía: index.html → clases.html → tematizacion.html → contenido/glosario/etc
(function(){
  // Mapa de "desde qué página vengo" según la página actual
  // Todas las claves en minúscula: la comparación se hace sin distinguir mayúsculas/minúsculas
  // para que no importe cómo esté escrito el nombre real del archivo (Contenido.html, etc).
  var PARENT_MAP = {
    'clases.html':             'index.html',
    'usuarios.html':           'index.html',
    'tematizacion.html':       'clases.html',
    // páginas de materiales de una clase → SIEMPRE vuelven a tematizacion.html (materiales de esa clase)
    'contenido.html':          'tematizacion.html',
    'glosario.html':           'tematizacion.html',
    'cuestionario.html':       'tematizacion.html',
    'estudio.html':            'tematizacion.html',
    'tematizacion_vista.html': 'tematizacion.html',
    'dominio.html':            'tematizacion.html',
    'practica.html':           'clases.html',
    'pruebamix.html':          'tematizacion.html',
  };

  window.navBack = function() {
    var cur = window.location.pathname.split('/').pop().split('?')[0];
    var parent = PARENT_MAP[cur.toLowerCase()];

    if (parent) {
      // Reconstruir la URL del padre con los parámetros relevantes
      var params = new URLSearchParams(window.location.search);
      var sId = params.get('s');
      var cId = params.get('c');

      var dest = parent;
      if (parent === 'clases.html' && sId)       dest = 'clases.html?s=' + sId;
      if (parent === 'tematizacion.html' && sId && cId) dest = 'tematizacion.html?s=' + sId + '&c=' + cId;
      if (parent === 'index.html')                dest = 'index.html';

      // Páginas de materiales SIN clase (p. ej. estudio del glosario cruzado: estudio.html?s=…&cross=…)
      // → no hay tematizacion de la que colgar: vuelven a la pantalla de la asignatura.
      if (parent === 'tematizacion.html' && sId && !cId) dest = 'clases.html?s=' + sId;

      window.location.replace(dest);
    } else {
      // Raíz — limpiar y volver al inicio
      sessionStorage.removeItem('__navStack');
      window.location.replace('index.html');
    }
  };

  // navTo sigue funcionando para ir hacia adelante
  window.navTo = function(url) {
    window.location.href = url;
  };

  // ── Enlaces de conjunto (…?conjunto=CJ-XXXXXXXX) en CUALQUIER página ──
  // Llegan por UniversalLinks (https), por el esquema estudio:// o por openwith. Se guarda el código como pendiente,
  // se olvida el último ámbito abierto y se procesa en index.html (en la vista de ámbitos).
  var __cjUlt = { cod: '', t: 0 };
  window.recibirEnlaceConjunto = function (url) {
    var m = /CJ-[A-Z0-9]{4,}/i.exec(String(url || ''));
    if (!m) return false;
    var cod = m[0].toUpperCase(), ahora = Date.now();
    if (__cjUlt.cod === cod && ahora - __cjUlt.t < 4000) return true;   // el mismo enlace puede llegar por 2 plugins a la vez
    __cjUlt = { cod: cod, t: ahora };
    try { localStorage.setItem('conjunto_pendiente', cod); localStorage.removeItem('study_current_ambito'); } catch (e) {}
    var cur = window.location.pathname.split('/').pop().split('?')[0].toLowerCase();
    if (cur === '' || cur === 'index.html') {
      if (typeof window.procesarEnlaceConjunto === 'function') window.procesarEnlaceConjunto(cod);
    } else {
      window.location.replace('index.html');
    }
    return true;
  };
  window.handleOpenURL = function (url) { setTimeout(function () { window.recibirEnlaceConjunto(url); }, 0); };
  document.addEventListener('deviceready', function () {
    try {
      if (window.universalLinks && universalLinks.subscribe) {
        universalLinks.subscribe(null, function (ev) { window.recibirEnlaceConjunto((ev && ev.url) || ''); });
      }
    } catch (e) {}
  }, false);

  // Limpiar stack legacy (ya no lo usamos)
  window.__navStack = [];
  sessionStorage.removeItem('__navStack');
})();