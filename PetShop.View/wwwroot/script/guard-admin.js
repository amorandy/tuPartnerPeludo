/*
 * Guardia de las páginas de administración.
 * Se carga en el <head> (sin defer) para que la página NO se pinte hasta saber
 * que el usuario es administrador:
 *   1. Comprobación inmediata con la sesión guardada: sin sesión -> login,
 *      cliente -> tienda. No se llega a ver el formulario.
 *   2. Confirmación con la API (/usuarios/verificar-admin): la sesión local se
 *      puede editar a mano, así que la decisión final es del servidor.
 * La API protege igualmente cada endpoint; esto solo evita mostrar la pantalla.
 */
(function () {
    var html = document.documentElement;
    var sesion = null;
    try { sesion = JSON.parse(localStorage.getItem('user_session') || 'null'); } catch (e) { sesion = null; }
    var token = localStorage.getItem('token');

    if (!sesion || !token) {
        window.location.replace('index.html');
        return;
    }
    if (String(sesion.rol || '').toLowerCase() !== 'admin') {
        window.location.replace('main.html');
        return;
    }

    // Oculta la página mientras responde la API (en Render puede tardar si estaba dormida).
    var estilo = document.createElement('style');
    estilo.textContent =
        'html.verificando-admin body{visibility:hidden}' +
        'html.verificando-admin::after{content:"Verificando acceso\\2026";position:fixed;inset:0;' +
        'display:flex;align-items:center;justify-content:center;font:500 1rem system-ui,sans-serif;' +
        'color:#6c757d;background:#f8f9fa}';
    document.head.appendChild(estilo);
    html.classList.add('verificando-admin');

    function mostrarPagina() { html.classList.remove('verificando-admin'); }

    function verificarConServidor() {
        if (typeof CONFIG === 'undefined') { mostrarPagina(); return; }
        fetch(CONFIG.API_BASE_URL + '/usuarios/verificar-admin', {
            headers: { 'Authorization': 'Bearer ' + token }
        }).then(function (respuesta) {
            if (respuesta.status === 401) {
                localStorage.clear();
                window.location.replace('index.html');
            } else if (respuesta.status === 403) {
                window.location.replace('main.html');
            } else {
                mostrarPagina();
            }
        }).catch(function () {
            // Sin conexión: se muestra la página; los datos no cargarán y la
            // propia página informará el error de conexión.
            mostrarPagina();
        });
    }

    // CONFIG (config.js) se carga al final del <body>.
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', verificarConServidor);
    } else {
        verificarConServidor();
    }
})();
