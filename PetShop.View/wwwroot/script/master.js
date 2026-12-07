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