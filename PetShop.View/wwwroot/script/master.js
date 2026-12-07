function ProcesarRespuesta(data) {
    if (data.salidas && Array.isArray(data.salidas) && data.salidas.length > 0) {
        data.salidas.forEach(item => EnviarMensaje(item.codigo, item.mensaje));
    } 
    else if (data.mensaje) {
        EnviarMensaje(data.codigo || 0, data.mensaje);
    }
    else {
        EnviarMensaje(-1,"La respuesta no contiene mensajes:");
    }
}
function EnviarMensaje(codigo, mensaje) {
    toastr.options = { "closeButton": true, "progressBar": true, "positionClass": 'toast-bottom-right' };
    if (codigo <= -1) toastr.error(mensaje);
    else if (codigo === 0) toastr.info(mensaje);
    else toastr.success(mensaje);
}
function Confirmar(mensaje, target = 'body') {
    return Swal.fire({
        icon: 'question',
        title: 'Pregunta',
        text: mensaje,
        showConfirmButton: true,
        confirmButtonText: 'Si, Estoy Seguro',
        showDenyButton: true,
        denyButtonText: 'No, Ya me Arrepentí',
        allowOutsideClick: false,
        target: "#" + target,
    }).then(response => {
        return response.value;
    });
}
/**
 * Escapa texto antes de insertarlo con innerHTML (evita XSS con datos que
 * vienen de la base de datos o del usuario: nombres, direcciones, etc.).
 */
function escaparHtml(valor) {
    return String(valor ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

/** Cabecera Authorization con el token de la sesión actual. */
function headersAuth(extra = {}) {
    const token = localStorage.getItem('token');
    return token ? { 'Authorization': `Bearer ${token}`, ...extra } : { ...extra };
}

const FOTO_USUARIO_POR_DEFECTO = 'images/default-user.png';

/** Sesión guardada al iniciar sesión (o null). */
function obtenerSesionUsuario() {
    try { return JSON.parse(localStorage.getItem('user_session') || 'null'); }
    catch (e) { return null; }
}

/** Foto del usuario: la guardada en la cuenta, la de Google o la genérica. */
function fotoDeSesion(sesion) {
    const s = sesion || {};
    const foto = s.fotoURL || s.fotoUrl || s.foto || s.picture || '';
    return String(foto).trim() !== '' ? foto : FOTO_USUARIO_POR_DEFECTO;
}

/** Pone una foto en un <img>, con la genérica si la URL falla. */
function asignarFotoUsuario(img, url) {
    if (!img) return;
    // Las fotos de Google (googleusercontent) pueden fallar si se envía el Referer.
    img.referrerPolicy = 'no-referrer';
    img.onerror = () => { img.onerror = null; img.src = FOTO_USUARIO_POR_DEFECTO; };
    img.src = url || FOTO_USUARIO_POR_DEFECTO;
}

/**
 * Completa la cabecera con los datos de la sesión: nombre, correo, foto
 * (#user-img en el panel admin, #icono-usuario en la tienda) y muestra el
 * acceso al Panel Admin si corresponde.
 */
function pintarUsuarioEnNavbar() {
    const sesion = obtenerSesionUsuario();
    if (!sesion) return;

    const nombre = sesion.nombre || sesion.user || sesion.name || 'Usuario';
    const nombreEl = document.getElementById('user-name');
    if (nombreEl) nombreEl.innerText = String(nombre).toUpperCase();

    const emailEl = document.getElementById('user-email');
    if (emailEl) emailEl.innerText = sesion.email || '';

    const foto = fotoDeSesion(sesion);
    asignarFotoUsuario(document.getElementById('user-img'), foto);
    asignarFotoUsuario(document.getElementById('icono-usuario'), foto);

    const btnAdmin = document.getElementById('btn-admin-dropdown');
    if (btnAdmin) btnAdmin.classList.toggle('d-none', sesion.rol !== 'admin');

    // Marca en la barra lateral del panel la página actual.
    const pagina = window.location.pathname.split('/').pop();
    document.querySelectorAll('.sidebar-admin .nav-link').forEach(a => {
        const activo = a.getAttribute('href') === pagina;
        a.classList.toggle('fw-bold', activo);
        a.classList.toggle('bg-light', activo);
        a.classList.toggle('rounded', activo);
    });
}

/** Guarda en la sesión una foto nueva y refresca la cabecera. */
function actualizarFotoEnSesion(url) {
    const sesion = obtenerSesionUsuario();
    if (!sesion) return;
    sesion.fotoURL = url;
    delete sesion.foto;
    localStorage.setItem('user_session', JSON.stringify(sesion));
    pintarUsuarioEnNavbar();
}

function selectorSwal(target) {
    return target === 'body' ? 'body' : '#' + target;
}

function ConfirmarTabla(mensaje, datos, target = 'body') {
    var html = '<div><table class="table text-start"> <tbody>';
    datos.forEach((value, key) => {
        html += '<tr> <th scope="row" class="text-nowrap">' + escaparHtml(key) + '</th> <td>' + escaparHtml(value) + '</td> </tr>';
    });
    html += '</tbody> </table></div>'
    return Swal.fire({
        icon: 'question',
        title: mensaje,
        html: html,
        showConfirmButton: true,
        confirmButtonText: 'Si, Estoy Seguro',
        showDenyButton: true,
        denyButtonText: 'No, Ya me Arrepentí',
        allowOutsideClick: false,
        target: "#" + target,
    }).then(response => {
        return response.value;
    });
}

async function validarSesionActivaGlobal() {
    if (window.location.pathname.includes("index.html") || window.location.pathname === "/") {
        return;
    }

    const token = localStorage.getItem('token');

    if (!token) {
        ejecutarLogoutGlobal();
        return;
    }

    try {
        const response = await fetch(`${CONFIG.API_BASE_URL}/usuarios/validar-token`, {
            method: 'GET',
            headers: {
                'Authorization': `Bearer ${token}`,
                'Content-Type': 'application/json'
            }
        });

        if (response.status === 401) {
            ejecutarLogoutGlobal();
            return;
        }

        if (response.ok) {
            const data = await response.json();
            if (data.codigo === 0 || (data.salida && data.salida.codigo === 0)) {
                ejecutarLogoutGlobal();
            }
        }
    } catch (error) {
        EnviarMensaje(-1,"Error validando sesión:", error);
    }
}

function ejecutarLogoutGlobal() {
    EnviarMensaje(0,"Sesión inválida o expirada. Redirigiendo al login...");
    localStorage.clear();
    window.location.replace("index.html");
}

document.addEventListener('DOMContentLoaded', validarSesionActivaGlobal);