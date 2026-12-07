const FOTO_POR_DEFECTO = 'images/default-user.png';

document.addEventListener('DOMContentLoaded', () => {
    pintarUsuarioEnNavbar();
    cargarDatosPerfil();
    cargarDirecciones();

    const formPerfil = document.getElementById('form-perfil');
    if (formPerfil) {
        formPerfil.addEventListener('submit', guardarCambiosPerfil);
    }

    const formDireccion = document.getElementById('form-nueva-direccion');
    if (formDireccion) {
        formDireccion.addEventListener('submit', guardarNuevaDireccion);
    }

    const formVerificarWsp = document.getElementById('form-verificar-whatsapp');
    if (formVerificarWsp) {
        formVerificarWsp.addEventListener('submit', confirmarCodigoWhatsApp);
    }

    // Antes el input de foto no tenía ningún listener y la foto nunca se subía.
    const inputFoto = document.getElementById('input-foto-perfil');
    if (inputFoto) {
        inputFoto.addEventListener('change', previsualizarFoto);
    }

    const inputTelefono = document.getElementById('perfil-telefono');
    if (inputTelefono) {
        inputTelefono.addEventListener('input', () => {
            const actual = inputTelefono.value.replace(/\D/g, '');
            actualizarEstadoTelefono(actual === telefonoGuardado && telefonoVerificado);
        });
    }
});

// Estado del teléfono guardado en la cuenta (para saber si el usuario lo cambió).
let telefonoGuardado = '';
let telefonoVerificado = false;

function actualizarEstadoTelefono(verificado) {
    const btn = document.getElementById('btn-verificar-telefono');
    const estado = document.getElementById('estado-telefono');
    if (btn) {
        btn.classList.toggle('btn-outline-success', verificado);
        btn.classList.toggle('btn-outline-dark', !verificado);
        btn.innerHTML = verificado
            ? '<i class="fas fa-check-circle me-1"></i> Teléfono Verificado'
            : '<i class="fas fa-mobile-alt me-1"></i> Verificar / Cambiar Teléfono';
    }
    if (estado) {
        estado.innerText = verificado
            ? 'Tu teléfono está verificado.'
            : 'Para cambiar tu teléfono debes verificarlo por WhatsApp.';
        estado.classList.toggle('text-success', verificado);
    }
}

function obtenerDatosSesion() {
    const sessionStr = localStorage.getItem('user_session') || '{}';
    const session = JSON.parse(sessionStr);
    const usuarioId = Number(session.id || session.UsuarioId || session.UsuarioID || session.usuarioId || 0);
    const token = localStorage.getItem('token');
    return { session, usuarioId, token };
}

// ==========================================
// 1. INFORMACIONES GENERALES
// ==========================================
async function cargarDatosPerfil() {
    const { session, usuarioId, token } = obtenerDatosSesion();
    if (usuarioId === 0 || !token) return;

    const navName = document.getElementById('user-name');
    const navEmail = document.getElementById('user-email');
    if (navName && session.nombre) navName.innerText = session.nombre;
    if (navEmail && session.email) navEmail.innerText = session.email;
    aplicarFotoPerfil(fotoDeSesion(session));

    try {
        const response = await fetch(`${CONFIG.API_BASE_URL}/Usuarios/${usuarioId}`, {
            method: 'GET',
            headers: {
                'Authorization': `Bearer ${token}`,
                'Content-Type': 'application/json'
            }
        });

        if (!response.ok) return;

        const res = await response.json();
        const usuario = res.data || res.salida?.data || res;

        if (usuario) {
            const nombre = usuario.nombre || usuario.Nombre || '';
            const apellido = usuario.apellido || usuario.Apellido || '';
            const email = usuario.email || usuario.Email || session.email || '';
            const telefono = usuario.telefono || usuario.Telefono || '';
            const fotoUrl = usuario.fotoURL || usuario.FotoURL || '';

            document.getElementById('perfil-nombre').value = nombre;
            document.getElementById('perfil-apellido').value = apellido;
            document.getElementById('perfil-email').value = email;
            document.getElementById('perfil-telefono').value = telefono;

            telefonoGuardado = String(telefono).replace(/\D/g, '');
            telefonoVerificado = (usuario.estaValidado ?? usuario.EstaValidado) === true && telefonoGuardado !== '';
            actualizarEstadoTelefono(telefonoVerificado);

            if (navName) navName.innerText = nombre || 'USUARIO';
            if (navEmail) navEmail.innerText = email;

            if (fotoUrl && fotoUrl !== session.fotoURL) actualizarFotoEnSesion(fotoUrl);
            aplicarFotoPerfil(fotoUrl || fotoDeSesion(session));
        }
    } catch (error) {
        EnviarMensaje(-1, "Error al cargar los datos del perfil: " + error);
    }
}

function aplicarFotoPerfil(url) {
    const srcFinal = url && url.trim() !== '' ? url : FOTO_POR_DEFECTO;

    const preview = document.getElementById('preview-foto-perfil');
    const iconoNav = document.getElementById('icono-usuario');

    asignarFotoUsuario(preview, srcFinal);
    asignarFotoUsuario(iconoNav, srcFinal);
}

async function guardarCambiosPerfil(e) {
    e.preventDefault();
    const { session, usuarioId, token } = obtenerDatosSesion();
    if (usuarioId === 0 || !token) return;

    const btnGuardar = document.getElementById('btn-guardar-perfil');
    const textoOriginal = btnGuardar.innerHTML;
    btnGuardar.disabled = true;
    btnGuardar.innerHTML = '<i class="fas fa-spinner fa-spin me-1"></i> Guardando...';

    // El teléfono no se envía aquí: solo se actualiza tras verificarlo por WhatsApp.
    const payload = {
        Id: usuarioId,
        Nombre: document.getElementById('perfil-nombre').value.trim(),
        Apellido: document.getElementById('perfil-apellido').value.trim()
    };

    if (payload.Nombre.length < 2) {
        EnviarMensaje(0, "El nombre debe tener al menos 2 caracteres.");
        btnGuardar.disabled = false;
        btnGuardar.innerHTML = textoOriginal;
        return;
    }

    try {
        const response = await fetch(`${CONFIG.API_BASE_URL}/Usuarios/actualizar-perfil`, {
            method: 'PUT',
            headers: {
                'Authorization': `Bearer ${token}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(payload)
        });

        const data = await response.json();
        const salida = data.salida || data;

        if (response.ok && (salida.codigo === 1 || data.codigo === 1)) {
            EnviarMensaje(1, salida.mensaje || "Perfil actualizado correctamente.");

            session.nombre = payload.Nombre;
            localStorage.setItem('user_session', JSON.stringify(session));
            const navName = document.getElementById('user-name');
            if (navName) navName.innerText = payload.Nombre;
        } else {
            EnviarMensaje(0, salida.mensaje || "No se pudo actualizar el perfil.");
        }
    } catch (error) {
        EnviarMensaje(-1, "Error al guardar el perfil: " + error);
    } finally {
        btnGuardar.disabled = false;
        btnGuardar.innerHTML = textoOriginal;
    }
}
function abrirModalVerificarTelefono() {
    iniciarVerificacionTelefono(false);
}

// ==========================================
// 4. VERIFICACIÓN DE TELÉFONO POR WHATSAPP
// ==========================================
async function iniciarVerificacionTelefono(esReenvio = false) {
    const { usuarioId, token } = obtenerDatosSesion();
    if (usuarioId === 0 || !token) return;

    const telefonoInput = document.getElementById('perfil-telefono').value.trim();
    let soloDigitos = telefonoInput.replace(/\D/g, '');
    if (soloDigitos.length === 11 && soloDigitos.startsWith('56')) soloDigitos = soloDigitos.slice(2);

    if (soloDigitos.length !== 9 || !soloDigitos.startsWith('9')) {
        EnviarMensaje(0, "Ingresa un celular válido de 9 dígitos (ej: 9 1234 5678).");
        return;
    }

    if (!esReenvio && soloDigitos === telefonoGuardado && telefonoVerificado) {
        EnviarMensaje(1, "Este teléfono ya está verificado. Escribe un número nuevo si deseas cambiarlo.");
        return;
    }

    const btn = esReenvio
        ? document.getElementById('btn-reenviar-codigo')
        : document.getElementById('btn-verificar-telefono');

    const textoOriginal = btn ? btn.innerHTML : '';
    if (btn) {
        btn.disabled = true;
        btn.innerHTML = '<i class="fas fa-spinner fa-spin me-1"></i> Enviando...';
    }

    try {
        const response = await fetch(`${CONFIG.API_BASE_URL}/Usuarios/enviar-codigo-whatsapp`, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${token}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                UsuarioID: usuarioId,
                Telefono: soloDigitos
            })
        });

        const data = await response.json().catch(() => ({}));
        const codigo = data.codigo ?? data.Codigo;
        const mensaje = data.mensaje ?? data.Mensaje;

        if (response.ok && codigo === 1) {
            EnviarMensaje(1, mensaje || "Código enviado a tu WhatsApp.");
            document.getElementById('lbl-telefono-verificacion').innerText = `+56 ${soloDigitos}`;
            setTimeout(() => document.getElementById('input-codigo-whatsapp')?.focus(), 400);
            document.getElementById('input-codigo-whatsapp').value = '';

            if (!esReenvio) {
                const modalEl = document.getElementById('modalVerificarTelefono');
                bootstrap.Modal.getOrCreateInstance(modalEl).show();
            }
        } else {
            EnviarMensaje(0, mensaje || "No se pudo enviar el código por WhatsApp.");
        }
    } catch (error) {
        EnviarMensaje(-1, "Error al solicitar código: " + error);
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.innerHTML = textoOriginal;
        }
    }
}

async function confirmarCodigoWhatsApp(e) {
    e.preventDefault();
    const { usuarioId, token } = obtenerDatosSesion();
    if (usuarioId === 0 || !token) return;

    const telefono = document.getElementById('perfil-telefono').value.replace(/\D/g, '');
    const codigoIngresado = document.getElementById('input-codigo-whatsapp').value.trim();

    if (!/^\d{6}$/.test(codigoIngresado)) {
        EnviarMensaje(0, "El código debe tener 6 dígitos.");
        return;
    }

    const btnConfirmar = document.getElementById('btn-confirmar-codigo');
    const textoOriginal = btnConfirmar.innerHTML;
    btnConfirmar.disabled = true;
    btnConfirmar.innerHTML = '<i class="fas fa-spinner fa-spin me-1"></i> Validando...';

    try {
        const response = await fetch(`${CONFIG.API_BASE_URL}/Usuarios/verificar-codigo-whatsapp`, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${token}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                UsuarioID: usuarioId,
                Telefono: telefono,
                Codigo: codigoIngresado
            })
        });

        const data = await response.json().catch(() => ({}));
        const codigo = data.codigo ?? data.Codigo;
        const mensaje = data.mensaje ?? data.Mensaje;

        if (response.ok && codigo === 1) {
            EnviarMensaje(1, mensaje || "¡Teléfono verificado correctamente!");

            const modalEl = document.getElementById('modalVerificarTelefono');
            const modalInstance = bootstrap.Modal.getInstance(modalEl);
            if (modalInstance) modalInstance.hide();

            // El servidor devuelve el número que realmente quedó verificado.
            const telefonoFinal = String(data.telefono || telefono).replace(/\D/g, '');
            document.getElementById('perfil-telefono').value = telefonoFinal;
            telefonoGuardado = telefonoFinal;
            telefonoVerificado = true;
            actualizarEstadoTelefono(true);
        } else {
            EnviarMensaje(0, mensaje || "Código incorrecto. Intenta nuevamente.");
        }
    } catch (error) {
        EnviarMensaje(-1, "Error al verificar el código: " + error);
    } finally {
        btnConfirmar.disabled = false;
        btnConfirmar.innerHTML = textoOriginal;
    }
}

// ==========================================
// 2. GESTIÓN DE DIRECCIONES
// ==========================================
function abrirModalDirecciones() {
    const modalEl = document.getElementById('modalDirecciones');
    if (modalEl) {
        const modal = bootstrap.Modal.getOrCreateInstance(modalEl);
        modal.show();
        cargarDirecciones();
    }
}

async function cargarDirecciones() {
    const { usuarioId, token } = obtenerDatosSesion();
    if (usuarioId === 0 || !token) return;

    try {
        const response = await fetch(`${CONFIG.API_BASE_URL}/Usuarios/direcciones/${usuarioId}`, {
            method: 'GET',
            headers: {
                'Authorization': `Bearer ${token}`,
                'Content-Type': 'application/json'
            }
        });

        if (!response.ok) return;

        const data = await response.json();
        const direcciones = data.data || data.direcciones || (Array.isArray(data) ? data : []);

        renderizarDireccionPrincipal(direcciones);
        renderizarListaDireccionesModal(direcciones);
    } catch (error) {
        console.error("Error cargando direcciones:", error);
    }
}

function renderizarDireccionPrincipal(direcciones) {
    const calleEl = document.getElementById('dir-principal-calle');
    const comunaEl = document.getElementById('dir-principal-comuna');
    if (!calleEl || !comunaEl) return;
    if (!direcciones || direcciones.length === 0) {
        calleEl.innerText = "Aún no tienes una dirección registrada.";
        comunaEl.innerText = "Haz clic en Gestionar Direcciones para agregar una.";
        return;
    }

    const principal = direcciones.find(d => d.esPrincipal || d.EsPrincipal) || direcciones[0];
    const alias = principal.alias || principal.Alias || 'Dirección';
    const completa = principal.direccionCompleta || principal.DireccionCompleta || '';
    const ref = principal.referencias || principal.Referencias || '';

    calleEl.innerText = `${alias}: ${completa}`;
    comunaEl.innerText = ref ? `Ref: ${ref}` : '';
}

function renderizarListaDireccionesModal(direcciones) {
    const contenedor = document.getElementById('lista-direcciones');
    if (!contenedor) return;

    if (!direcciones || direcciones.length === 0) {
        contenedor.innerHTML = '<p class="text-muted small text-center py-3">No tienes direcciones guardadas aún.</p>';
        return;
    }

    contenedor.innerHTML = direcciones.map(dir => {
        const id = Number(dir.direccionID || dir.DireccionID);
        const alias = escaparHtml(dir.alias || dir.Alias || 'Sin alias');
        const completa = escaparHtml(dir.direccionCompleta || dir.DireccionCompleta || '');
        const ref = escaparHtml(dir.referencias || dir.Referencias || '');
        const esPrincipal = dir.esPrincipal || dir.EsPrincipal;

        return `
            <div class="d-flex justify-content-between align-items-center p-3 mb-2 bg-light rounded-3 border">
                <div>
                    ${esPrincipal ? '<span class="badge bg-dark me-2">Principal</span>' : ''}
                    <span class="fw-bold small">${alias}</span>
                    <div class="small">${completa}</div>
                    ${ref ? `<div class="text-muted small">Ref: ${ref}</div>` : ''}
                </div>
                <button type="button" class="btn btn-outline-danger btn-sm rounded-pill" onclick="eliminarDireccion(${id}, this)">
                    <i class="fas fa-trash-alt"></i>
                </button>
            </div>
        `;
    }).join('');
}

async function guardarNuevaDireccion(e) {
    e.preventDefault();
    const { usuarioId, token } = obtenerDatosSesion();
    if (usuarioId === 0 || !token) return;

    const btnSubmit = e.target.querySelector('button[type="submit"]');
    const textoOriginal = btnSubmit.innerHTML;
    btnSubmit.disabled = true;
    btnSubmit.innerHTML = '<i class="fas fa-spinner fa-spin me-1"></i> Guardando...';

    const payload = {
        DireccionID: 0,
        UsuarioID: usuarioId,
        Alias: document.getElementById('dir-alias').value.trim(),
        DireccionCompleta: document.getElementById('dir-completa').value.trim(),
        Referencias: document.getElementById('dir-referencias').value.trim(),
        EsPrincipal: document.getElementById('dir-es-principal').checked
    };

    try {
        const response = await fetch(`${CONFIG.API_BASE_URL}/Usuarios/direcciones`, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${token}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(payload)
        });

        const data = await response.json();
        const codigo = data.codigo ?? data.Codigo;
        const mensaje = data.mensaje ?? data.Mensaje;

        if (response.ok && codigo === 1) {
            EnviarMensaje(1, mensaje || "Dirección guardada.");
            e.target.reset();
            await cargarDirecciones();
        } else {
            EnviarMensaje(0, mensaje || "No se pudo guardar la dirección.");
        }
    } catch (error) {
        EnviarMensaje(-1, "Error al guardar dirección: " + error);
    } finally {
        btnSubmit.disabled = false;
        btnSubmit.innerHTML = textoOriginal;
    }
}

async function eliminarDireccion(direccionId, boton) {
    const { token } = obtenerDatosSesion();
    if (!token) return;

    const textoOriginal = boton.innerHTML;
    boton.disabled = true;
    boton.innerHTML = '<i class="fas fa-spinner fa-spin"></i>';

    try {
        const response = await fetch(`${CONFIG.API_BASE_URL}/Usuarios/direcciones/${direccionId}`, {
            method: 'DELETE',
            headers: {
                'Authorization': `Bearer ${token}`
            }
        });

        if (response.ok) {
            EnviarMensaje(1, "Dirección eliminada.");
            await cargarDirecciones();
        } else {
            // El servidor explica el motivo (p. ej. dirección usada en pedidos).
            const data = await response.json().catch(() => ({}));
            EnviarMensaje(0, data.mensaje || data.Mensaje || "No se pudo eliminar la dirección.");
            boton.disabled = false;
            boton.innerHTML = textoOriginal;
        }
    } catch (error) {
        EnviarMensaje(-1, "Error al eliminar dirección: " + error);
        boton.disabled = false;
        boton.innerHTML = textoOriginal;
    }
}

// ==========================================
// 3. FOTO DE PERFIL (RECORTE + SUBIDA)
// ==========================================
// Al elegir una imagen se abre el editor (script/recorte-foto.js): el usuario
// la encuadra, ve la vista previa y recién al pulsar "Guardar foto" se sube.
// Se sube el recorte (JPEG 512x512), por eso el original puede pesar más de 2 MB.
async function previsualizarFoto(event) {
    const input = event.target;
    const archivo = input.files[0];
    input.value = ''; // permite volver a elegir el mismo archivo
    if (!archivo) return;

    let recorte;
    try {
        recorte = await abrirRecorteFoto(archivo);
    } catch (error) {
        EnviarMensaje(0, error.message);
        return;
    }
    if (!recorte) return; // canceló

    await subirFotoPerfil(recorte);
}

async function subirFotoPerfil(blob) {
    const { session, usuarioId, token } = obtenerDatosSesion();
    if (usuarioId === 0 || !token) return;

    // Foto previa, para restaurarla si la subida falla.
    const fotoAnterior = fotoDeSesion(session);
    const urlLocal = URL.createObjectURL(blob);
    aplicarFotoPerfil(urlLocal);

    const preview = document.getElementById('preview-foto-perfil');
    if (preview) preview.style.opacity = '0.6';

    const formData = new FormData();
    formData.append('archivo', new File([blob], 'perfil.jpg', { type: 'image/jpeg' }));

    try {
        const response = await fetch(`${CONFIG.API_BASE_URL}/Usuarios/subir-foto/${usuarioId}`, {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${token}` },
            body: formData
        });

        const data = await response.json().catch(() => ({}));
        if (response.ok && data.fotoUrl) {
            aplicarFotoPerfil(data.fotoUrl);
            actualizarFotoEnSesion(data.fotoUrl);
            EnviarMensaje(1, "Foto de perfil actualizada.");
        } else {
            aplicarFotoPerfil(fotoAnterior);
            EnviarMensaje(0, data.salida?.mensaje || data.mensaje || "No se pudo subir la imagen.");
        }
    } catch (error) {
        aplicarFotoPerfil(fotoAnterior);
        EnviarMensaje(-1, "Error al subir la foto: " + error);
    } finally {
        if (preview) preview.style.opacity = '';
        URL.revokeObjectURL(urlLocal);
    }
}
