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
// Lista con "Hacer principal", "Editar" y "Eliminar"; formulario con buscador
// de direcciones y mapa (script/direccion-mapa.js, OpenStreetMap).
let direccionesUsuario = [];
let selectorDireccion = null;

document.addEventListener('DOMContentLoaded', () => {
    const modalEl = document.getElementById('modalDirecciones');
    if (!modalEl) return;

    if (window.SelectorDireccion) {
        selectorDireccion = SelectorDireccion.crear({
            input: document.getElementById('dir-completa'),
            contenedorMapa: document.getElementById('mapa-direccion'),
            botonUbicacion: document.getElementById('btn-mi-ubicacion')
        });
    }
    modalEl.addEventListener('show.bs.modal', () => {
        cancelarEdicionDireccion();
        cargarDirecciones();
    });
    // El mapa necesita medir su contenedor ya visible.
    modalEl.addEventListener('shown.bs.modal', () => selectorDireccion && selectorDireccion.refrescarMapa());
});

function abrirModalDirecciones() {
    const modalEl = document.getElementById('modalDirecciones');
    if (modalEl) bootstrap.Modal.getOrCreateInstance(modalEl).show();
}

// Normaliza los nombres de propiedades (la API puede devolver camelCase o PascalCase).
function normalizarDireccion(d) {
    return {
        id: Number(d.direccionID ?? d.DireccionID ?? 0),
        alias: d.alias ?? d.Alias ?? '',
        completa: d.direccionCompleta ?? d.DireccionCompleta ?? '',
        referencias: d.referencias ?? d.Referencias ?? '',
        esPrincipal: !!(d.esPrincipal ?? d.EsPrincipal)
    };
}

async function cargarDirecciones() {
    const { usuarioId, token } = obtenerDatosSesion();
    if (usuarioId === 0 || !token) return;

    try {
        const response = await fetch(`${CONFIG.API_BASE_URL}/Usuarios/direcciones/${usuarioId}`, {
            headers: headersAuth({ 'Content-Type': 'application/json' })
        });
        if (!response.ok) return;

        const data = await response.json();
        const lista = data.data || data.direcciones || (Array.isArray(data) ? data : []);
        direccionesUsuario = lista.map(normalizarDireccion)
            // La principal primero.
            .sort((a, b) => Number(b.esPrincipal) - Number(a.esPrincipal));

        renderizarDireccionPrincipal(direccionesUsuario);
        renderizarListaDireccionesModal(direccionesUsuario);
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

    const principal = direcciones.find(d => d.esPrincipal) || direcciones[0];
    calleEl.innerText = `${principal.alias || 'Dirección'}: ${principal.completa}`;
    comunaEl.innerText = principal.referencias ? `Ref: ${principal.referencias}` : '';
}

function renderizarListaDireccionesModal(direcciones) {
    const contenedor = document.getElementById('lista-direcciones');
    if (!contenedor) return;

    if (!direcciones || direcciones.length === 0) {
        contenedor.innerHTML = '<p class="text-muted small text-center py-3 mb-0">No tienes direcciones guardadas aún. Agrega la primera abajo.</p>';
        return;
    }

    contenedor.innerHTML = direcciones.map(dir => `
        <div class="d-flex justify-content-between align-items-center gap-3 p-3 mb-2 rounded-3 border ${dir.esPrincipal ? 'border-dark bg-light' : 'bg-white'}">
            <div class="d-flex align-items-start gap-3 flex-grow-1" style="min-width:0">
                <i class="fas ${dir.esPrincipal ? 'fa-home text-dark' : 'fa-map-marker-alt text-muted'} mt-1"></i>
                <div style="min-width:0">
                    <div class="mb-1">
                        <span class="fw-bold small">${escaparHtml(dir.alias || 'Sin alias')}</span>
                        ${dir.esPrincipal ? '<span class="badge bg-dark ms-2">Principal</span>' : ''}
                    </div>
                    <div class="small text-break">${escaparHtml(dir.completa)}</div>
                    ${dir.referencias ? `<div class="text-muted small text-break">Ref: ${escaparHtml(dir.referencias)}</div>` : ''}
                </div>
            </div>
            <div class="d-flex align-items-center gap-2 flex-shrink-0">
                ${dir.esPrincipal ? '' : `
                <button type="button" class="btn btn-outline-dark btn-sm rounded-pill text-nowrap" onclick="marcarDireccionPrincipal(${dir.id}, this)">
                    <i class="fas fa-star me-1"></i><span class="d-none d-sm-inline">Hacer principal</span>
                </button>`}
                <button type="button" class="btn btn-outline-secondary btn-sm rounded-circle" title="Editar" aria-label="Editar dirección" onclick="editarDireccion(${dir.id})">
                    <i class="fas fa-pen"></i>
                </button>
                <button type="button" class="btn btn-outline-danger btn-sm rounded-circle" title="Eliminar" aria-label="Eliminar dirección" onclick="eliminarDireccion(${dir.id}, this)">
                    <i class="fas fa-trash-alt"></i>
                </button>
            </div>
        </div>
    `).join('');
}

/** Envía la dirección a la API: POST si es nueva, PUT si existe. */
async function enviarDireccion(dir) {
    const { usuarioId } = obtenerDatosSesion();
    const esNueva = !dir.id;
    const response = await fetch(`${CONFIG.API_BASE_URL}/Usuarios/direcciones${esNueva ? '' : '/' + dir.id}`, {
        method: esNueva ? 'POST' : 'PUT',
        headers: headersAuth({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
            DireccionID: dir.id || 0,
            UsuarioID: usuarioId,
            Alias: dir.alias,
            DireccionCompleta: dir.completa,
            Referencias: dir.referencias,
            EsPrincipal: dir.esPrincipal
        })
    });
    const data = await response.json().catch(() => ({}));
    const codigo = data.codigo ?? data.Codigo ?? data.salida?.codigo;
    const mensaje = data.mensaje ?? data.Mensaje ?? data.salida?.mensaje;
    return { ok: response.ok && codigo === 1, mensaje };
}

async function marcarDireccionPrincipal(direccionId, boton) {
    const dir = direccionesUsuario.find(d => d.id === direccionId);
    if (!dir) return;

    const original = boton.innerHTML;
    boton.disabled = true;
    boton.innerHTML = '<span class="spinner-border spinner-border-sm"></span>';
    try {
        const { ok, mensaje } = await enviarDireccion({ ...dir, esPrincipal: true });
        if (ok) {
            EnviarMensaje(1, `"${dir.alias || 'Dirección'}" es ahora tu dirección principal.`);
            await cargarDirecciones();
            return;
        }
        EnviarMensaje(0, mensaje || "No se pudo cambiar la dirección principal.");
    } catch (error) {
        EnviarMensaje(-1, "Error al cambiar la dirección principal: " + error);
    }
    boton.disabled = false;
    boton.innerHTML = original;
}

function editarDireccion(direccionId) {
    const dir = direccionesUsuario.find(d => d.id === direccionId);
    if (!dir) return;

    document.getElementById('dir-id').value = dir.id;
    document.getElementById('dir-alias').value = dir.alias;
    document.getElementById('dir-referencias').value = dir.referencias;
    document.getElementById('dir-es-principal').checked = dir.esPrincipal;
    document.getElementById('titulo-form-direccion').innerText = `Editar "${dir.alias || 'dirección'}"`;
    document.getElementById('btn-cancelar-edicion').classList.remove('d-none');
    document.getElementById('btn-guardar-direccion').innerHTML = '<i class="fas fa-save me-1"></i> Guardar Cambios';

    if (selectorDireccion) selectorDireccion.establecerTexto(dir.completa);
    else document.getElementById('dir-completa').value = dir.completa;

    document.getElementById('form-nueva-direccion').scrollIntoView({ behavior: 'smooth', block: 'start' });
    document.getElementById('dir-alias').focus({ preventScroll: true });
}

function cancelarEdicionDireccion() {
    const form = document.getElementById('form-nueva-direccion');
    if (!form) return;
    form.reset();
    form.classList.remove('was-validated');
    document.getElementById('dir-id').value = '0';
    // La primera dirección siempre queda como principal.
    document.getElementById('dir-es-principal').checked = direccionesUsuario.length === 0;
    document.getElementById('titulo-form-direccion').innerText = 'Agregar Nueva Dirección';
    document.getElementById('btn-cancelar-edicion').classList.add('d-none');
    document.getElementById('btn-guardar-direccion').innerHTML = '<i class="fas fa-plus me-1"></i> Guardar Dirección';
    if (selectorDireccion) selectorDireccion.limpiar();
}

async function guardarNuevaDireccion(e) {
    e.preventDefault();
    const form = e.target;
    const { usuarioId, token } = obtenerDatosSesion();
    if (usuarioId === 0 || !token) return;

    const dir = {
        id: Number(document.getElementById('dir-id').value) || 0,
        alias: document.getElementById('dir-alias').value.trim(),
        completa: document.getElementById('dir-completa').value.trim(),
        referencias: document.getElementById('dir-referencias').value.trim(),
        esPrincipal: document.getElementById('dir-es-principal').checked || direccionesUsuario.length === 0
    };

    if (!dir.alias || !dir.completa) {
        form.classList.add('was-validated');
        EnviarMensaje(0, "Completa el alias y la dirección.");
        return;
    }
    if (!/\d/.test(dir.completa.split(',')[0]) && !/s\/n|sin n[uú]mero/i.test(dir.completa)) {
        EnviarMensaje(0, 'Falta el número de la calle (ej. "Agustinas 1022"). Si no tiene, escribe "S/N".');
        document.getElementById('dir-completa').focus();
        return;
    }

    const btnSubmit = document.getElementById('btn-guardar-direccion');
    const textoOriginal = btnSubmit.innerHTML;
    btnSubmit.disabled = true;
    btnSubmit.innerHTML = '<i class="fas fa-spinner fa-spin me-1"></i> Guardando...';

    try {
        const { ok, mensaje } = await enviarDireccion(dir);
        if (ok) {
            EnviarMensaje(1, mensaje || (dir.id ? "Dirección actualizada." : "Dirección guardada."));
            await cargarDirecciones();
            cancelarEdicionDireccion();
            return;
        }
        EnviarMensaje(0, mensaje || "No se pudo guardar la dirección.");
    } catch (error) {
        EnviarMensaje(-1, "Error al guardar dirección: " + error);
    } finally {
        btnSubmit.disabled = false;
        if (btnSubmit.innerHTML.includes('fa-spinner')) btnSubmit.innerHTML = textoOriginal;
    }
}

async function eliminarDireccion(direccionId, boton) {
    const dir = direccionesUsuario.find(d => d.id === direccionId);
    if (!confirm(`¿Eliminar la dirección "${dir?.alias || dir?.completa || ''}"?`)) return;

    const textoOriginal = boton.innerHTML;
    boton.disabled = true;
    boton.innerHTML = '<i class="fas fa-spinner fa-spin"></i>';

    try {
        const response = await fetch(`${CONFIG.API_BASE_URL}/Usuarios/direcciones/${direccionId}`, {
            method: 'DELETE',
            headers: headersAuth()
        });

        if (response.ok) {
            EnviarMensaje(1, "Dirección eliminada.");
            if (Number(document.getElementById('dir-id').value) === direccionId) cancelarEdicionDireccion();
            await cargarDirecciones();
            return;
        }
        // El servidor explica el motivo (p. ej. dirección usada en pedidos).
        const data = await response.json().catch(() => ({}));
        EnviarMensaje(0, data.mensaje || data.Mensaje || "No se pudo eliminar la dirección.");
    } catch (error) {
        EnviarMensaje(-1, "Error al eliminar dirección: " + error);
    }
    boton.disabled = false;
    boton.innerHTML = textoOriginal;
}

// ==========================================
// 3. FOTO DE PERFIL (ventana "Cambiar foto", script/recorte-foto.js)
// ==========================================
// Muestra la foto actual; el usuario elige otra, la encuadra (zoom / rotar) y
// solo al pulsar "Guardar" se sube el recorte (JPEG 512x512). Por eso el archivo
// original puede pesar más de 2 MB. También permite eliminar la foto.
function abrirEditorFoto() {
    const { session } = obtenerDatosSesion();
    const foto = fotoDeSesion(session);
    abrirCambioFoto({
        fotoActual: foto,
        puedeEliminar: foto !== FOTO_USUARIO_POR_DEFECTO,
        onGuardar: subirFotoPerfil,
        onEliminar: eliminarFotoPerfil
    });
}

/** Sube la foto recortada. Devuelve true si se guardó (cierra la ventana). */
async function subirFotoPerfil(blob) {
    const { usuarioId, token } = obtenerDatosSesion();
    if (usuarioId === 0 || !token || !blob) return false;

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
            return true;
        }
        EnviarMensaje(0, data.salida?.mensaje || data.mensaje || "No se pudo subir la imagen.");
    } catch (error) {
        EnviarMensaje(-1, "Error al subir la foto: " + error);
    }
    return false;
}

/** Quita la foto de la cuenta (vuelve la imagen genérica). */
async function eliminarFotoPerfil() {
    const { usuarioId, token } = obtenerDatosSesion();
    if (usuarioId === 0 || !token) return false;

    try {
        const response = await fetch(`${CONFIG.API_BASE_URL}/Usuarios/foto/${usuarioId}`, {
            method: 'DELETE',
            headers: { 'Authorization': `Bearer ${token}` }
        });
        const data = await response.json().catch(() => ({}));
        if (response.ok) {
            aplicarFotoPerfil('');
            actualizarFotoEnSesion('');
            EnviarMensaje(1, data.mensaje || "Foto de perfil eliminada.");
            return true;
        }
        EnviarMensaje(0, data.mensaje || "No se pudo eliminar la foto.");
    } catch (error) {
        EnviarMensaje(-1, "Error al eliminar la foto: " + error);
    }
    return false;
}
