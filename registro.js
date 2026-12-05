// ============================================================
// registro.js — Registro de usuarios/participantes (modal)
// Se puede incluir en cualquier página (index.html, usuarios.html…).
// Expone: window.openRegistro()
// - Universidad -> Carrera -> Semestre en cascada (API /api/query)
// - Iglesia local opcional, acudiente si es menor de 18
// - "Continuar con Google": la cuenta se crea con nombre y correo de la cuenta
//   Google (verificada en el Worker: POST /google/verificar). Después el usuario
//   elige (opcional) universidad/carrera/semestre e iglesia local.
//   Requiere window.APP_CONFIG.GOOGLE_CLIENT_ID; si falta, queda solo el registro manual.
// - Al registrar, el participante también se agrega a la lista local
//   de Usuarios (localStorage "app_usuarios") para ver/descargar su QR.
// Requiere config.local.js (window.APP_CONFIG.API_KEY) cargado antes.
// ============================================================
(function () {
  "use strict";

  const API_BASE = "https://api-worker.daniel-albarracin300.workers.dev";
  const apiKey = () => (window.APP_CONFIG && window.APP_CONFIG.API_KEY) || "";

  // ---------- Espejo en IndexedDB (iPhone/Safari puede borrar localStorage) ----------
  // Si localStorage se vacía, se restauran la lista de Usuarios y los contadores del código (evita códigos repetidos).
  const ESPEJO_KEYS = ["app_usuarios", "estacionNum_v1", "contadorCodigos_v1"];
  function espejoDb() {
    return new Promise((res, rej) => {
      if (!window.indexedDB) return rej(new Error("sin IndexedDB"));
      const r = indexedDB.open("registro_espejo", 1);
      r.onupgradeneeded = () => r.result.createObjectStore("kv");
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    });
  }
  async function espejoGuardar() {
    try {
      const o = {};
      ESPEJO_KEYS.forEach((k) => { const v = localStorage.getItem(k); if (v !== null) o[k] = v; });
      const db = await espejoDb();
      db.transaction("kv", "readwrite").objectStore("kv").put(o, "datos");
    } catch (e) { /* no crítico */ }
  }
  async function espejoRestaurar() {
    try {
      const db = await espejoDb();
      const o = await new Promise((res) => {
        const q = db.transaction("kv").objectStore("kv").get("datos");
        q.onsuccess = () => res(q.result || null); q.onerror = () => res(null);
      });
      if (o) ESPEJO_KEYS.forEach((k) => { if (o[k] != null && localStorage.getItem(k) === null) localStorage.setItem(k, o[k]); });
    } catch (e) { /* no crítico */ }
  }
  espejoRestaurar();

  let ultimoCodigo = "";
  let googleInfo = null;   // { email, nombre, foto } ya verificado por el Worker
  let gsiInicializado = false;
  let denominacionValida = false;
  let denTimer;

  // ---------- Helpers ----------
  async function apiQuery(sql, params = []) {
    const k = apiKey();
    if (!k || k === "PEGA_AQUI_TU_CLAVE") {
      throw new Error("Falta la clave de la API. Revisa config.local.js");
    }
    let res;
    try {
      res = await fetch(`${API_BASE}/api/query`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-API-Key": k },
        body: JSON.stringify({ sql, params }),
      });
    } catch {
      throw new Error("No se pudo conectar con el servidor.");
    }
    let data;
    try { data = await res.json(); } catch { throw new Error("Respuesta inválida de la API"); }
    if (!res.ok) throw new Error(data.error || "Error en la consulta");
    return data;
  }

  // Pide al Worker que envíe el correo de bienvenida (solo se manda el código;
  // el Worker lee nombre, usuario y correo de la base de datos).
  async function enviarBienvenida(codigo) {
    let res;
    try {
      res = await fetch(`${API_BASE}/api/enviar-bienvenida`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ codigo }),
      });
    } catch {
      throw new Error("No se pudo conectar con el servidor.");
    }
    let data = {};
    try { data = await res.json(); } catch { /* sin cuerpo JSON */ }
    if (!res.ok) throw new Error(data.error || "Error al enviar el correo");
    return data;
  }

  function estadoCorreo(texto, ok) {
    const e = $("rgCorreoEstado");
    if (!e) return;
    e.textContent = texto;
    e.style.color = ok ? "#047857" : "#b45309";
    e.style.display = texto ? "block" : "none";
  }

  const $ = (id) => document.getElementById(id);
  const esc = (s) => s == null ? "" : String(s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

  function msg(text) {
    const b = $("rgMsg");
    b.textContent = text;
    b.style.display = text ? "block" : "none";
  }

  function fill(id, items, placeholder, label) {
    $(id).innerHTML = `<option value="">${esc(placeholder)}</option>` +
      items.map((it) => `<option value="${it.id}">${esc(label(it))}</option>`).join("");
  }

  // ---------- Google (Google Identity Services) ----------
  const googleClientId = () => (window.APP_CONFIG && window.APP_CONFIG.GOOGLE_CLIENT_ID) || "";

  function estadoGoogle(texto, ok) {
    const e = $("rgGEstado");
    e.textContent = texto;
    e.style.color = ok ? "#047857" : "#b45309";
    e.style.display = texto ? "block" : "none";
  }

  function cargarGsi() {
    return new Promise((res, rej) => {
      if (window.google && google.accounts && google.accounts.id) return res();
      let s = $("gsiScript");
      if (!s) {
        s = document.createElement("script");
        s.id = "gsiScript"; s.src = "https://accounts.google.com/gsi/client"; s.async = true; s.defer = true;
        document.head.appendChild(s);
      }
      s.addEventListener("load", () => res());
      s.addEventListener("error", () => { s.remove(); rej(new Error("No se pudo cargar Google")); });
    });
  }

  function esAppCordova() {
    return !!(window.cordova && window.cordova.platformId === "android");
  }

  function iniciarGoogleNativo() {
    const boton = $("rgGoogleBtn");
    boton.innerHTML = '<button type="button" class="rg-google-native">Continuar con Google</button>';
    boton.querySelector("button").addEventListener("click", () => {
      const plugin = window.plugins && window.plugins.googleplus;
      if (!plugin || typeof plugin.login !== "function") {
        return estadoGoogle("El acceso nativo de Google no está disponible. Cierra y vuelve a abrir la app.", false);
      }
      estadoGoogle("Abriendo Google…", true);
      const lanzarLogin = () => plugin.login({ webClientId: googleClientId(), offline: false }, (user) => {
        if (!user || !user.idToken) {
          return estadoGoogle("Google no devolvió un token de acceso. Revisa la configuración del cliente OAuth.", false);
        }
        onGoogle({ credential: user.idToken });
      }, (error) => {
        estadoGoogle("No se pudo iniciar sesión con Google" + (error ? ` (${error})` : "."), false);
      });
      // El plugin recuerda la última cuenta y, si ya hubo un login antes, la reutiliza sin
      // mostrar el selector. Se revoca la cuenta recordada (disconnect) y se cierra sesión (logout)
      // antes de entrar, para que Google liste siempre todas las cuentas.
      // Solo afecta la sesión de Google en la app; no borra ningún dato de registro.
      let seguido = false;
      const seguir = () => { if (!seguido) { seguido = true; lanzarLogin(); } };
      const paso = (nombre, siguiente) => {
        if (typeof plugin[nombre] !== "function") return siguiente();
        let hecho = false;
        const fin = () => { if (!hecho) { hecho = true; siguiente(); } };
        try { plugin[nombre](fin, fin); } catch { fin(); }
        setTimeout(fin, 1500); // por si el plugin nunca responde
      };
      paso("disconnect", () => paso("logout", seguir));
    });
  }

  async function iniciarGoogle() {
    const cid = googleClientId();
    $("rgGoogle").style.display = cid ? "block" : "none";
    if (!cid) return;
    if (esAppCordova()) {
      iniciarGoogleNativo();
      return;
    }
    try {
      await cargarGsi();
      if (!gsiInicializado) {
        google.accounts.id.initialize({ client_id: cid, callback: onGoogle, auto_select: false });
        google.accounts.id.disableAutoSelect(); // evita que Google reutilice la última cuenta en silencio
        gsiInicializado = true;
      }
      google.accounts.id.renderButton($("rgGoogleBtn"), {
        type: "standard", theme: "outline", size: "large", shape: "pill", text: "continue_with", locale: "es", width: 280,
      });
    } catch (e) {
      estadoGoogle("No se pudo cargar Google. Puedes registrarte manualmente.", false);
    }
  }

  // Muestra/oculta la tarjeta de la cuenta Google y bloquea el correo (ya verificado)
  function modoGoogle(on) {
    $("rgGCard").style.display = on ? "flex" : "none";
    $("rgGoogleBtn").style.display = on ? "none" : "flex";
    $("rgGO").style.display = on ? "none" : "flex";
    $("rgCorreoWrap").style.display = on ? "none" : "block";
    if (!on) { googleInfo = null; $("rgCorreo").value = ""; }
  }

  function sugerirUsuario(email) {
    return String(email || "").split("@")[0].toLowerCase().replace(/[^a-z0-9_.-]/g, "_").slice(0, 30);
  }

  async function onGoogle(resp) {
    msg("");
    estadoGoogle("Verificando con Google…", true);
    let data;
    try {
      let res;
      try {
        res = await fetch(`${API_BASE}/google/verificar`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ credential: resp.credential }),
        });
      } catch { throw new Error("No se pudo conectar con el servidor."); }
      data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Google no validó la cuenta");
    } catch (e) { return estadoGoogle("⚠️ " + e.message, false); }

    // Ya existe una cuenta con ese correo: se entra con ella en vez de duplicarla
    if (data.existente_codigo) {
      agregarALocal(data.existente_nombre || data.nombre || data.email, data.existente_codigo);
      recordarSesion(data.existente_codigo);
      estadoGoogle("", true);
      return mostrarResultado(data.existente_codigo, true);
    }

    googleInfo = { email: data.email, nombre: data.nombre || "", foto: data.foto || "" };
    $("rgNombre").value = googleInfo.nombre;
    $("rgCorreo").value = googleInfo.email;
    if (!$("rgUsuario").value.trim()) $("rgUsuario").value = sugerirUsuario(googleInfo.email);
    $("rgGNombre").textContent = googleInfo.nombre || googleInfo.email;
    $("rgGCorreo").textContent = googleInfo.email;
    const img = $("rgGFoto");
    if (googleInfo.foto) { img.src = googleInfo.foto; img.style.display = "block"; } else { img.removeAttribute("src"); img.style.display = "none"; }
    estadoGoogle("", true);
    modoGoogle(true);
  }

  // ---------- Código de participante (misma lógica de app.js) ----------
  function estacionNum() {
    let v = localStorage.getItem("estacionNum_v1");
    if (v === null) {
      v = Math.floor(Math.random() * 1296);
      localStorage.setItem("estacionNum_v1", String(v));
    }
    return Number(v);
  }
  const EPOCA_BASE = new Date(2025, 0, 1).getTime();

  function generarCodigo() {
    const f = new Date();
    const clave = `${f.getFullYear()}${String(f.getMonth() + 1).padStart(2, "0")}${String(f.getDate()).padStart(2, "0")}`;
    let cont;
    try { cont = JSON.parse(localStorage.getItem("contadorCodigos_v1") || "{}"); } catch { cont = {}; }
    cont[clave] = (cont[clave] || 0) + 1;
    localStorage.setItem("contadorCodigos_v1", JSON.stringify(cont));
    espejoGuardar();
    const dias = Math.floor((f.setHours(0, 0, 0, 0) - EPOCA_BASE) / 86400000);
    const valor = dias * 1296 * 10000 + estacionNum() * 10000 + cont[clave];
    return "P" + valor.toString(36).toUpperCase();
  }

  // ---------- Cascada ----------
  function resetSemestre() {
    $("rgSemestre").innerHTML = `<option value="">-- Primero selecciona la carrera --</option>`;
    $("rgSemestre").disabled = true;
  }
  function resetCarrera() {
    $("rgCarrera").innerHTML = `<option value="">-- Primero selecciona la universidad --</option>`;
    $("rgCarrera").disabled = true;
    resetSemestre();
  }
  function resetIglesia() {
    denominacionValida = false;
    $("rgIglesia").innerHTML = `<option value=""></option>`;
    $("rgIglesia").disabled = true;
    $("rgDen").classList.remove("rg-invalido");
  }

  async function cargarUniversidades() {
    $("rgUni").innerHTML = `<option value="">Cargando universidades...</option>`;
    try {
      const { results } = await apiQuery("SELECT id, nombre FROM universidades ORDER BY nombre");
      if (!results.length) {
        $("rgUni").innerHTML = `<option value="">No hay universidades disponibles</option>`;
        return;
      }
      fill("rgUni", results, "-- Sin seleccionar --", (u) => u.nombre);
    } catch (e) {
      $("rgUni").innerHTML = `<option value="">No se pudieron cargar las universidades</option>`;
      msg(e.message);
    }
  }

  async function onUni() {
    resetCarrera();
    const id = $("rgUni").value;
    if (!id) return;
    try {
      const { results } = await apiQuery(
        "SELECT id, nombre FROM carreras WHERE universidad_id = ? ORDER BY nombre", [id]);
      if (!results.length) {
        $("rgCarrera").innerHTML = `<option value="">Esta universidad no tiene carreras</option>`;
        return;
      }
      fill("rgCarrera", results, "-- Selecciona tu carrera --", (c) => c.nombre);
      $("rgCarrera").disabled = false;
    } catch (e) { msg(e.message); }
  }

  async function onCarrera() {
    resetSemestre();
    const id = $("rgCarrera").value;
    if (!id) return;
    try {
      const { results } = await apiQuery(
        "SELECT id, numero FROM semestres WHERE carrera_id = ? ORDER BY numero", [id]);
      if (!results.length) {
        $("rgSemestre").innerHTML = `<option value="">Esta carrera no tiene semestres</option>`;
        return;
      }
      fill("rgSemestre", results, "-- Selecciona tu semestre --", (s) => `${s.numero}° semestre`);
      $("rgSemestre").disabled = false;
    } catch (e) { msg(e.message); }
  }

  async function onDen() {
    const num = $("rgDen").value.trim();
    resetIglesia();
    if (!num) return;
    try {
      const ig = await apiQuery(
        "SELECT id, nombre FROM iglesias WHERE denominacion_id = ? ORDER BY nombre", [Number(num)]);
      if (!ig.results.length) { $("rgDen").classList.add("rg-invalido"); return; }
      fill("rgIglesia", ig.results, "-- Selecciona --", (i) => i.nombre);
      $("rgIglesia").disabled = false;
      denominacionValida = true;
    } catch (e) { msg(e.message); }
  }

  // ---------- Fecha de nacimiento -> edad ----------
  // Devuelve la fecha como {y,m,d} si "AAAA-MM-DD" es una fecha real; si no, null.
  function parseFecha(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || "");
    if (!m) return null;
    const y = +m[1], mo = +m[2], d = +m[3];
    const f = new Date(y, mo - 1, d);
    if (f.getFullYear() !== y || f.getMonth() !== mo - 1 || f.getDate() !== d) return null;
    return { y, m: mo, d, date: f };
  }
  // Edad en años cumplidos a hoy (null si la fecha no es válida).
  function calcularEdad(iso) {
    const f = parseFecha(iso);
    if (!f) return null;
    const h = new Date();
    let edad = h.getFullYear() - f.y;
    if (h.getMonth() + 1 < f.m || (h.getMonth() + 1 === f.m && h.getDate() < f.d)) edad--;
    return edad;
  }
  function hoyISO() {
    const h = new Date();
    return `${h.getFullYear()}-${String(h.getMonth() + 1).padStart(2, "0")}-${String(h.getDate()).padStart(2, "0")}`;
  }
  // Muestra la edad deducida y el bloque de acudiente si es menor de 18
  function onFechaNac() {
    const edad = calcularEdad($("rgFechaNac").value);
    const t = $("rgEdadTxt");
    if (edad === null || edad < 0) { t.textContent = ""; $("rgAcudiente").style.display = "none"; return; }
    t.textContent = `Edad: ${edad} año${edad !== 1 ? "s" : ""}`;
    $("rgAcudiente").style.display = edad < 18 ? "block" : "none";
  }

  // ---------- Validación y registro ----------
  function validar() {
    const fnac = $("rgFechaNac").value, tel = $("rgTel").value.trim(), correo = $("rgCorreo").value.trim();
    // Estudios opcionales: se puede dejar todo vacío; si eligió universidad, debe completar la cascada
    if ($("rgUni").value) {
      if (!$("rgCarrera").value) return "Selecciona tu carrera (o deja la universidad sin seleccionar)";
      if (!$("rgSemestre").value) return "Selecciona tu semestre (o deja la universidad sin seleccionar)";
    }
    if ($("rgDen").value.trim()) {
      if (!denominacionValida) return "Revisa el número de iglesia local";
      if (!$("rgIglesia").value) return "Selecciona tu iglesia local";
    }
    if (!$("rgNombre").value.trim()) return "El nombre es obligatorio";
    if (!$("rgUsuario").value.trim()) return "El nombre de usuario es obligatorio";
    if (fnac) {
      if (!parseFecha(fnac)) return "La fecha de nacimiento no es válida";
      if (fnac > hoyISO()) return "La fecha de nacimiento no puede ser futura";
      if (calcularEdad(fnac) > 120) return "La fecha de nacimiento no es válida";
    }
    if (tel && !/^[0-9+\-\s()]{7,20}$/.test(tel)) return "El número de teléfono no es válido";
    if (correo && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo)) return "El correo no es válido";
    if (!$("rgTerm").checked) return "Debes aceptar los términos y condiciones";
    return null;
  }

  // Agrega al listado local de Usuarios (el que muestra usuarios.html con su QR)
  function agregarALocal(nombre, codigo) {
    try {
      const lista = JSON.parse(localStorage.getItem("app_usuarios") || "[]");
      if (lista.some((u) => String(u.codigo).toLowerCase() === codigo.toLowerCase())) return;
      lista.push({ id: Date.now().toString() + Math.random().toString(36).slice(2, 6), nombre, codigo });
      localStorage.setItem("app_usuarios", JSON.stringify(lista));
      espejoGuardar();
      // Si estamos en usuarios.html, refrescar la lista en pantalla
      if (typeof users !== "undefined" && typeof render === "function") { users = lista; render(); }
    } catch (e) { /* no crítico */ }
  }

  // Deja al participante recién registrado como la sesión del dispositivo (solo si aún no hay una sesión activa,
  // para no pisar a quien registra a otras personas). Se guarda el código de inmediato y luego se intenta el login.
  function recordarSesion(codigo) {
    try {
      if (typeof gHaySesion !== "function" || gHaySesion()) return;
      G_COD = codigo; G_TOKEN = ""; G_USER = null;
      gGuardar();
      if (typeof pintarParticipante === "function") pintarParticipante();
      if (typeof gLoginPost === "function") {
        gLoginPost(codigo)
          .then(() => { if (typeof pintarParticipante === "function") pintarParticipante(); })
          .catch(() => { /* queda el código guardado; el token se obtiene en la próxima consulta */ });
      }
    } catch (e) { /* no crítico */ }
  }

  function mostrarResultado(codigo, existente) {
    ultimoCodigo = codigo;
    $("rgResTitulo").textContent = existente ? "👋 ¡Ya tenías una cuenta!" : "✅ ¡Registro exitoso!";
    $("rgResTexto").textContent = existente
      ? "Entraste con tu cuenta de Google. Este es tu código de participante."
      : "Este es el código del participante. Guárdalo: también quedó en la lista de Usuarios con su QR.";
    $("rgCodigo").textContent = codigo;
    estadoCorreo("", true);
    $("rgForm").style.display = "none";
    $("rgResultado").style.display = "block";
    $("rgBox").scrollTop = 0;
  }

  async function registrar() {
    msg("");
    const error = validar();
    if (error) return msg(error);

    const btn = $("rgBtn");
    btn.disabled = true;
    btn.textContent = "Registrando...";

    const codigo = generarCodigo();
    const nombre = $("rgNombre").value.trim();
    const nul = (id) => $(id).value.trim() || null;
    const correo = googleInfo ? googleInfo.email : nul("rgCorreo");
    try {
      await apiQuery(
        `INSERT INTO participantes
          (codigo, nombre, nombre_usuario, fecha_nacimiento, edad, telefono, correo, semestre_id,
           acudiente_nombre, acudiente_telefono, acudiente_correo, iglesia_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          codigo, nombre, $("rgUsuario").value.trim(),
          nul("rgFechaNac"),
          // La edad ya no se declara: se deduce de la fecha de nacimiento (se guarda por compatibilidad)
          $("rgFechaNac").value ? calcularEdad($("rgFechaNac").value) : null,
          nul("rgTel"), correo, $("rgSemestre").value || null,
          nul("rgAcNombre"), nul("rgAcTel"), nul("rgAcCorreo"),
          $("rgIglesia").value || null,
        ]
      );
      await apiQuery("INSERT INTO cuentas (participante_codigo) VALUES (?)", [codigo]);

      agregarALocal(nombre, codigo);
      recordarSesion(codigo);
      mostrarResultado(codigo, false);

      // Correo de bienvenida: si falla, el registro ya quedó guardado igualmente.
      if (correo || nul("rgAcCorreo")) {
        estadoCorreo("✉️ Enviando correo de bienvenida…", true);
        enviarBienvenida(codigo)
          .then((r) => estadoCorreo(
            r.ya_enviado ? "✉️ El correo de bienvenida ya se había enviado."
                         : "✉️ Correo de bienvenida enviado a " + (r.enviado_a || "el correo registrado") + ".", true))
          .catch((err) => {
            console.error("Correo de bienvenida:", err);
            estadoCorreo("⚠️ No se pudo enviar el correo de bienvenida (" + err.message + ").", false);
          });
      } else {
        estadoCorreo("Sin correo registrado: no se envió correo de bienvenida.", false);
      }
    } catch (e) {
      msg(e.message);
    } finally {
      btn.disabled = false;
      btn.textContent = "✓ Registrar";
    }
  }

  function limpiar() {
    ["rgNombre", "rgUsuario", "rgFechaNac", "rgTel", "rgCorreo", "rgAcNombre", "rgAcTel", "rgAcCorreo", "rgDen"]
      .forEach((id) => ($(id).value = ""));
    $("rgTerm").checked = false;
    $("rgUni").value = "";
    resetCarrera();
    resetIglesia();
    $("rgAcudiente").style.display = "none";
    $("rgEdadTxt").textContent = "";
    modoGoogle(false);
    estadoGoogle("", true);
    msg("");
    estadoCorreo("", true);
    $("rgResultado").style.display = "none";
    $("rgForm").style.display = "block";
  }

  // ---------- UI ----------
  const CSS = `
  #modalRegistro{display:none;position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:100;align-items:center;justify-content:center;padding:1rem}
  #modalRegistro.open{display:flex}
  #rgBox{background:#fff;border-radius:14px;padding:1.5rem;width:100%;max-width:520px;max-height:92vh;overflow:auto;box-shadow:0 8px 32px rgba(0,0,0,.15);color:#1a1a2e;font-family:'Segoe UI',system-ui,sans-serif}
  #rgBox h3{font-size:1.05rem;font-weight:600;margin-bottom:.5rem}
  #rgBox h4{font-size:.8rem;color:#6b7280;text-transform:uppercase;letter-spacing:.04em;margin:1rem 0 .2rem}
  #rgBox label{display:block;font-size:.85rem;color:#374151;margin:.65rem 0 .3rem;font-weight:500}
  #rgBox input[type=text],#rgBox input[type=number],#rgBox input[type=date],#rgBox input[type=email],#rgBox input[type=tel],#rgBox select{width:100%;padding:.55rem .75rem;border:1.5px solid #d1d5db;border-radius:8px;font-size:.9rem;outline:none;background:#fff;font-family:inherit}
  #rgBox input:focus,#rgBox select:focus{border-color:#4f46e5}
  #rgBox select:disabled{background:#f3f4f6;color:#9ca3af}
  #rgBox .rg-row{display:flex;gap:.6rem;flex-wrap:wrap}
  #rgBox .rg-row>div{flex:1;min-width:140px}
  #rgBox .rg-den{display:flex;align-items:center;gap:.7rem;margin-top:.75rem}
  #rgBox .rg-den label{margin:0}
  #rgBox .rg-den input{width:72px;text-align:center;padding:.4rem}
  #rgBox input.rg-invalido{border-color:#b91c1c}
  #rgBox .rg-term{display:flex;align-items:flex-start;gap:.5rem;margin-top:1rem;font-size:.85rem}
  #rgBox .rg-term input{margin-top:3px;width:17px;height:17px;flex:none}
  #rgBox .rg-term label{margin:0;font-weight:400}
  #rgBox .rg-term a{color:#4f46e5;text-decoration:underline;cursor:pointer}
  #rgMsg{display:none;margin-top:.8rem;padding:.6rem .75rem;border-radius:8px;font-size:.82rem;background:#fee2e2;color:#b91c1c}
  #rgBox .rg-actions{display:flex;justify-content:flex-end;gap:.6rem;margin-top:1.1rem;flex-wrap:wrap}
  #rgGoogle{display:none;margin:.2rem 0 .4rem}
  #rgGoogleBtn{display:flex;justify-content:center;min-height:44px}
  .rg-google-native{min-height:44px;width:280px;border:1px solid #dadce0;border-radius:999px;background:#fff;color:#3c4043;font-size:14px;font-weight:600;cursor:pointer}
  #rgGO{display:flex;align-items:center;gap:.6rem;color:#9ca3af;font-size:.78rem;margin:.7rem 0 .1rem}
  #rgGO:before,#rgGO:after{content:"";flex:1;height:1px;background:#e5e7eb}
  #rgGEstado{display:none;font-size:.82rem;text-align:center;margin-top:.4rem}
  #rgGCard{display:none;align-items:center;gap:.7rem;padding:.6rem .75rem;border:1.5px solid #c7d2fe;background:#eef2ff;border-radius:10px;margin:.3rem 0}
  #rgGCard img{width:38px;height:38px;border-radius:50%;flex:none}
  #rgGCard .rg-gtxt{flex:1;min-width:0;font-size:.85rem;line-height:1.25}
  #rgGCard .rg-gtxt strong{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  #rgGCard .rg-gtxt span{display:block;color:#6b7280;font-size:.78rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  #rgResultado{display:none;text-align:center}
  #rgCodigo{font-size:1.7rem;font-weight:800;letter-spacing:2px;color:#4338ca;background:#eef2ff;border-radius:10px;padding:.9rem;margin:.9rem 0;word-break:break-all}
  #modalRegTerminos{display:none;position:fixed;inset:0;background:rgba(0,0,0,.5);z-index:120;align-items:center;justify-content:center;padding:1rem}
  #modalRegTerminos.open{display:flex}
  #modalRegTerminos .rg-tbox{background:#fff;border-radius:12px;padding:1.25rem;max-width:520px;width:100%;max-height:80vh;overflow:auto;font-size:.88rem;line-height:1.45;color:#1a1a2e}
  #modalRegTerminos p{margin:.6rem 0}
  `;

  const HTML = `
  <div id="rgBox">
    <div id="rgForm">
      <h3>📝 Registrar participante</h3>

      <div id="rgGoogle">
        <div id="rgGoogleBtn"></div>
        <div id="rgGEstado"></div>
        <div id="rgGO">o llena los datos manualmente</div>
        <div id="rgGCard">
          <img id="rgGFoto" alt="" referrerpolicy="no-referrer">
          <div class="rg-gtxt"><strong id="rgGNombre"></strong><span id="rgGCorreo"></span><span style="color:#047857">✓ Cuenta de Google verificada</span></div>
          <button type="button" class="btn btn-ghost btn-sm" id="rgGCambiar">Cambiar</button>
        </div>
      </div>

      <h4>Estudios</h4>
      <label for="rgUni">Universidad</label>
      <select id="rgUni"></select>
      <label for="rgCarrera">Carrera</label>
      <select id="rgCarrera" disabled></select>
      <label for="rgSemestre">Semestre</label>
      <select id="rgSemestre" disabled></select>

      <div class="rg-den">
        <label for="rgDen">Iglesia local</label>
        <input type="number" id="rgDen" placeholder="#" min="1" inputmode="numeric" autocomplete="off">
      </div>
      <select id="rgIglesia" disabled aria-label="Iglesia local" style="margin-top:.5rem"><option value=""></option></select>

      <h4>Datos</h4>
      <label for="rgNombre">Nombre completo *</label>
      <input type="text" id="rgNombre" placeholder="Nombre y apellido" autocomplete="off">
      <label for="rgUsuario">Nombre de usuario *</label>
      <input type="text" id="rgUsuario" placeholder="Ej: juan_perez" autocomplete="off">
      <div class="rg-row">
        <div><label for="rgFechaNac">Fecha de nacimiento</label><input type="date" id="rgFechaNac" min="1900-01-01"><div id="rgEdadTxt" style="font-size:.78rem;color:#4338ca;margin-top:.25rem;min-height:1em"></div></div>
        <div><label for="rgTel">Teléfono</label><input type="tel" id="rgTel" placeholder="3001234567"></div>
      </div>
      <div id="rgCorreoWrap">
        <label for="rgCorreo">Correo electrónico</label>
        <input type="email" id="rgCorreo" placeholder="usuario@email.com" autocomplete="off">
      </div>

      <div id="rgAcudiente" style="display:none">
        <h4>Datos del acudiente</h4>
        <label for="rgAcNombre">Nombre del acudiente</label>
        <input type="text" id="rgAcNombre" placeholder="Padre, madre o tutor">
        <div class="rg-row">
          <div><label for="rgAcTel">Teléfono</label><input type="tel" id="rgAcTel"></div>
          <div><label for="rgAcCorreo">Correo</label><input type="email" id="rgAcCorreo"></div>
        </div>
      </div>

      <div class="rg-term">
        <input type="checkbox" id="rgTerm">
        <label for="rgTerm">Acepto los <a id="rgVerTerm">términos y condiciones</a> *</label>
      </div>

      <div id="rgMsg"></div>
      <div class="rg-actions">
        <button type="button" class="btn btn-ghost" id="rgCerrar">Cancelar</button>
        <button type="button" class="btn btn-primary" id="rgBtn">✓ Registrar</button>
      </div>
    </div>

    <div id="rgResultado">
      <h3 id="rgResTitulo">✅ ¡Registro exitoso!</h3>
      <p id="rgResTexto" style="font-size:.88rem;color:#4b5563">Este es el código del participante. Guárdalo: también quedó en la lista de Usuarios con su QR.</p>
      <div id="rgCodigo"></div>
      <div id="rgCorreoEstado" style="display:none;font-size:.82rem;margin:-.4rem 0 .8rem"></div>
      <div class="rg-actions" style="justify-content:center">
        <button type="button" class="btn btn-ghost" id="rgCopiar">📋 Copiar código</button>
        <button type="button" class="btn btn-ghost" id="rgOtro">+ Registrar otro</button>
        <button type="button" class="btn btn-primary" id="rgListo">Listo</button>
      </div>
    </div>
  </div>`;

  const TERMINOS = `
    <div class="rg-tbox">
      <h3 style="margin-bottom:.4rem">Términos y condiciones</h3>
      <p><strong>Finalidad.</strong> Este registro hace parte de un proceso de educación y aprendizaje. La información que ingreses se usará exclusivamente para este propósito y no se utilizará para ningún otro fin.</p>
      <p><strong>Datos.</strong> Se guardan los datos que escribes en el formulario (nombre, usuario, fecha de nacimiento, contacto, datos de estudio y, si aplica, los de tu acudiente). Su entrega es voluntaria.</p>
      <p><strong>Seguridad.</strong> No se compartirá tu información con terceros. Si se detecta una vulnerabilidad o falla de seguridad, se borrará toda la información asociada a este registro.</p>
      <p><strong>Aceptación.</strong> Al marcar la casilla confirmas que has leído estos términos y que aceptas que tus datos se usen únicamente para este proceso de aprendizaje. Si eres menor de edad, declaras contar con la autorización de tu acudiente.</p>
      <div style="text-align:right"><button type="button" class="btn btn-ghost" id="rgTermCerrar">Cerrar</button></div>
    </div>`;

  function montar() {
    if ($("modalRegistro")) return;
    const style = document.createElement("style");
    style.textContent = CSS;
    document.head.appendChild(style);

    const modal = document.createElement("div");
    modal.id = "modalRegistro";
    modal.innerHTML = HTML;
    document.body.appendChild(modal);

    const term = document.createElement("div");
    term.id = "modalRegTerminos";
    term.innerHTML = TERMINOS;
    document.body.appendChild(term);

    modal.addEventListener("click", (e) => { if (e.target === modal) cerrar(); });
    term.addEventListener("click", (e) => { if (e.target === term) term.classList.remove("open"); });

    $("rgUni").addEventListener("change", onUni);
    $("rgCarrera").addEventListener("change", onCarrera);
    $("rgDen").addEventListener("input", () => { clearTimeout(denTimer); denTimer = setTimeout(onDen, 400); });
    $("rgFechaNac").max = hoyISO();
    $("rgFechaNac").addEventListener("input", onFechaNac);
    $("rgFechaNac").addEventListener("change", onFechaNac);
    $("rgVerTerm").addEventListener("click", (e) => { e.preventDefault(); term.classList.add("open"); });
    $("rgTermCerrar").addEventListener("click", () => term.classList.remove("open"));
    $("rgGCambiar").addEventListener("click", () => { modoGoogle(false); $("rgNombre").value = ""; estadoGoogle("", true); });
    $("rgBtn").addEventListener("click", registrar);
    $("rgCerrar").addEventListener("click", cerrar);
    $("rgListo").addEventListener("click", cerrar);
    $("rgOtro").addEventListener("click", limpiar);
    $("rgCopiar").addEventListener("click", () => {
      if (navigator.clipboard) navigator.clipboard.writeText(ultimoCodigo).catch(() => {});
      const b = $("rgCopiar"); b.textContent = "✓ Copiado";
      setTimeout(() => (b.textContent = "📋 Copiar código"), 1500);
    });
    resetCarrera();
    resetIglesia();
  }

  function cerrar() { $("modalRegistro").classList.remove("open"); }

  window.openRegistro = function () {
    montar();
    limpiar();
    $("modalRegistro").classList.add("open");
    cargarUniversidades();
    iniciarGoogle();
  };
})();