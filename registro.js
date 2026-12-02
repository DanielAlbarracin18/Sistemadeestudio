// ============================================================
// registro.js — Registro de usuarios/participantes (modal)
// Se puede incluir en cualquier página (index.html, usuarios.html…).
// Expone: window.openRegistro()
// - Universidad -> Carrera -> Semestre en cascada (API /api/query)
// - Iglesia local opcional, acudiente si es menor de 18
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

  // ---------- Validación y registro ----------
  function validar() {
    const edad = $("rgEdad").value, tel = $("rgTel").value.trim(), correo = $("rgCorreo").value.trim();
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
    if (edad && (Number(edad) < 1 || Number(edad) > 120)) return "La edad no es válida";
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
    try {
      await apiQuery(
        `INSERT INTO participantes
          (codigo, nombre, nombre_usuario, edad, telefono, correo, semestre_id,
           acudiente_nombre, acudiente_telefono, acudiente_correo, iglesia_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          codigo, nombre, $("rgUsuario").value.trim(),
          $("rgEdad").value ? Number($("rgEdad").value) : null,
          nul("rgTel"), nul("rgCorreo"), $("rgSemestre").value || null,
          nul("rgAcNombre"), nul("rgAcTel"), nul("rgAcCorreo"),
          $("rgIglesia").value || null,
        ]
      );
      await apiQuery("INSERT INTO cuentas (participante_codigo) VALUES (?)", [codigo]);

      agregarALocal(nombre, codigo);
      recordarSesion(codigo);
      ultimoCodigo = codigo;
      $("rgCodigo").textContent = codigo;
      $("rgForm").style.display = "none";
      $("rgResultado").style.display = "block";
      $("rgBox").scrollTop = 0;

      // Correo de bienvenida: si falla, el registro ya quedó guardado igualmente.
      if (nul("rgCorreo") || nul("rgAcCorreo")) {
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
    ["rgNombre", "rgUsuario", "rgEdad", "rgTel", "rgCorreo", "rgAcNombre", "rgAcTel", "rgAcCorreo", "rgDen"]
      .forEach((id) => ($(id).value = ""));
    $("rgTerm").checked = false;
    $("rgUni").value = "";
    resetCarrera();
    resetIglesia();
    $("rgAcudiente").style.display = "none";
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
  #rgBox input[type=text],#rgBox input[type=number],#rgBox input[type=email],#rgBox input[type=tel],#rgBox select{width:100%;padding:.55rem .75rem;border:1.5px solid #d1d5db;border-radius:8px;font-size:.9rem;outline:none;background:#fff;font-family:inherit}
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
        <div><label for="rgEdad">Edad</label><input type="number" id="rgEdad" placeholder="18" min="1" max="120" inputmode="numeric"></div>
        <div><label for="rgTel">Teléfono</label><input type="tel" id="rgTel" placeholder="3001234567"></div>
      </div>
      <label for="rgCorreo">Correo electrónico</label>
      <input type="email" id="rgCorreo" placeholder="usuario@email.com" autocomplete="off">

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
      <h3>✅ ¡Registro exitoso!</h3>
      <p style="font-size:.88rem;color:#4b5563">Este es el código del participante. Guárdalo: también quedó en la lista de Usuarios con su QR.</p>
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
      <p><strong>Datos.</strong> Se guardan los datos que escribes en el formulario (nombre, usuario, edad, contacto, datos de estudio y, si aplica, los de tu acudiente). Su entrega es voluntaria.</p>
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
    $("rgEdad").addEventListener("input", (e) => {
      const n = Number(e.target.value);
      $("rgAcudiente").style.display = n > 0 && n < 18 ? "block" : "none";
    });
    $("rgVerTerm").addEventListener("click", (e) => { e.preventDefault(); term.classList.add("open"); });
    $("rgTermCerrar").addEventListener("click", () => term.classList.remove("open"));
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
  };
})();