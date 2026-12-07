// ==========================================
// ADMINISTRACIÓN DE PRODUCTOS
// ==========================================
// Productos cargados en la tabla, indexados por id (evita pasar textos por
// atributos onclick, que se rompían con comillas y permitían inyección HTML).
const productosPorId = new Map();

function verificarAdmin() {
    const session = JSON.parse(localStorage.getItem('user_session') || 'null');
    if (!session || session.rol !== 'admin') {
        EnviarMensaje(-1, "Acceso denegado: Área exclusiva para administradores");
        window.location.href = "main.html";
    }
}

verificarAdmin();

async function leerRespuesta(response) {
    if (response.status === 401 || response.status === 403) {
        return { codigo: -1, mensaje: "Tu sesión expiró o no tienes permisos de administrador." };
    }
    try {
        return await response.json();
    } catch {
        return { codigo: -1, mensaje: `Respuesta inválida del servidor (HTTP ${response.status}).` };
    }
}

// Alta de producto (único handler del formulario: antes había tres registrados
// y dos de ellos llamaban a rutas inexistentes, mostrando errores falsos).
document.getElementById('form-producto').addEventListener('submit', async (e) => {
    e.preventDefault();

    const nombre = document.getElementById('nombre').value.trim();
    const precio = document.getElementById('precio').value;
    const stock = document.getElementById('stock').value;
    const descripcion = document.getElementById('descripcion').value.trim();
    const fileInput = document.getElementById('imagenProducto');

    if (!fileInput.files[0]) {
        EnviarMensaje(0, "Debes seleccionar una imagen");
        return;
    }

    const datosParaConfirmar = new Map();
    datosParaConfirmar.set("Nombre", nombre || "No especificado");
    datosParaConfirmar.set("Descripción", descripcion || "No especificada");
    datosParaConfirmar.set("Precio", precio || "No especificado");
    datosParaConfirmar.set("Stock", stock || "No especificado");

    const aceptado = await ConfirmarTabla("¿Confirmas que deseas guardar este producto?", datosParaConfirmar);
    if (!aceptado) return;

    const btnSubmit = e.target.querySelector('button[type="submit"]');
    btnSubmit.disabled = true;

    const formData = new FormData();
    formData.append("Nombre", nombre);
    formData.append("Precio", precio);
    formData.append("Stock", stock);
    formData.append("Descripcion", descripcion);
    formData.append("file", fileInput.files[0]);

    try {
        const response = await fetch(`${CONFIG.API_BASE_URL}/Productos`, {
            method: 'POST',
            headers: headersAuth(),
            body: formData
        });
        const data = await leerRespuesta(response);

        if (data.codigo === 1) {
            e.target.reset();
            renderizarTablaProductos();
        }
        ProcesarRespuesta(data);
    } catch (error) {
        EnviarMensaje(-1, "Error de conexión con el servidor");
    } finally {
        btnSubmit.disabled = false;
    }
});

window.onload = function () {
    initAuth((data) => {
        const nombre = data.nombre || data.name || '';
        const foto = data.fotoURL || data.foto || data.picture;

        const nombreElement = document.getElementById('user-name');
        if (nombreElement) {
            nombreElement.innerText = nombre.toUpperCase();
        }
        const imgElement = document.getElementById('user-img');
        if (imgElement) {
            imgElement.src = foto || "images/default-user.png";
        }
    });
};

async function renderizarTablaProductos() {
    const contenedor = document.getElementById('lista-productos');
    try {
        const response = await fetch(`${CONFIG.API_BASE_URL}/Productos`);
        const data = await response.json();
        if (data.productos && Array.isArray(data.productos)) {
            productosPorId.clear();
            contenedor.innerHTML = data.productos.map(p => {
                productosPorId.set(Number(p.id), p);
                return `
                    <tr data-id="${Number(p.id)}">
                        <td><img src="${escaparHtml(p.urlImagen)}" class="img-tabla-producto" alt="${escaparHtml(p.nombre)}"></td>
                        <td>${escaparHtml(p.nombre)}</td>
                        <td>${escaparHtml(p.descripcion)}</td>
                        <td>${escaparHtml(p.precio)}</td>
                        <td>${escaparHtml(p.stock)}</td>
                        <td>
                            <button class="btn btn-sm btn-outline-primary" onclick="activarEdicionInline(${Number(p.id)})">
                                Editar
                            </button>
                            <button class="btn btn-sm btn-outline-danger" onclick="eliminarProducto(${Number(p.id)})">Eliminar</button>
                        </td>
                    </tr>`;
            }).join('');

            if (data.salida && data.salida.codigo != 1) {
                ProcesarRespuesta(data.salida);
            }
        }
    } catch (error) {
        EnviarMensaje(-1, "Error al cargar la tabla de productos.");
    }
}

async function eliminarProducto(id) {
    const producto = productosPorId.get(Number(id));
    if (!producto) return;

    const datosParaConfirmar = new Map();
    datosParaConfirmar.set("Nombre", producto.nombre || "N/A");
    datosParaConfirmar.set("Descripción", producto.descripcion || "N/A");
    datosParaConfirmar.set("Precio", producto.precio ?? "N/A");
    datosParaConfirmar.set("Stock", producto.stock ?? "N/A");

    const aceptado = await ConfirmarTabla("¿Estás seguro de eliminar este producto?", datosParaConfirmar);
    if (!aceptado) return;

    const formData = new FormData();
    formData.append("id", id);
    try {
        const response = await fetch(`${CONFIG.API_BASE_URL}/Productos/eliminar`, {
            method: 'POST',
            headers: headersAuth(),
            body: formData
        });
        const data = await leerRespuesta(response);
        if (data.codigo === 1) {
            renderizarTablaProductos();
        }
        ProcesarRespuesta(data);
    } catch (error) {
        EnviarMensaje(-1, "Error de conexión");
    }
}

let formularioAbierto = null;
function activarEdicionInline(id) {
    const producto = productosPorId.get(Number(id));
    if (!producto) return;
    if (formularioAbierto) formularioAbierto.remove();

    const filaProducto = document.querySelector(`tr[data-id="${Number(id)}"]`);
    const filaFormulario = document.createElement('tr');
    filaFormulario.innerHTML = `
        <td colspan="6" class="p-3 bg-light">
            <div class="card card-body shadow-sm">
                <h5>Editando: ${escaparHtml(producto.nombre)}</h5>
                <form id="form-edit-inline" class="row g-3">
                    <input type="hidden" value="${Number(id)}" id="edit-id">
                    <div class="col-md-3"><input type="text" id="edit-nombre" class="form-control" value="${escaparHtml(producto.nombre)}" required></div>
                    <div class="col-md-2"><input type="text" id="edit-descripcion" class="form-control" value="${escaparHtml(producto.descripcion)}"></div>
                    <div class="col-md-2"><input type="number" id="edit-precio" class="form-control" min="1" value="${escaparHtml(producto.precio)}"></div>
                    <div class="col-md-2"><input type="number" id="edit-stock" class="form-control" min="0" value="${escaparHtml(producto.stock)}"></div>
                    <div class="col-md-3"><input type="file" id="edit-imagenProducto" class="form-control" accept="image/*"></div>
                    <div class="col-md-5">
                        <button type="button" class="btn btn-success" id="btn-guardar-inline" onclick="guardarEdicion()">
                            <span class="spinner-border spinner-border-sm d-none" id="spinner-guardar" role="status" aria-hidden="true"></span>
                            Guardar
                        </button>
                        <button type="button" class="btn btn-secondary" onclick="cancelarEdicion()">Cancelar</button>
                    </div>
                </form>
            </div>
        </td>
    `;
    filaProducto.after(filaFormulario);
    formularioAbierto = filaFormulario;
}

function cancelarEdicion() {
    if (formularioAbierto) formularioAbierto.remove();
    formularioAbierto = null;
}

async function guardarEdicion() {
    const id = document.getElementById('edit-id').value;
    const nombre = document.getElementById('edit-nombre').value.trim();
    const descripcion = document.getElementById('edit-descripcion').value.trim();
    const precio = document.getElementById('edit-precio').value;
    const stock = document.getElementById('edit-stock').value;
    const fileInput = document.getElementById('edit-imagenProducto');

    const dataParaConfirmar = new Map();
    dataParaConfirmar.set("Nombre", nombre);
    dataParaConfirmar.set("Precio", precio);
    dataParaConfirmar.set("Stock", stock);
    dataParaConfirmar.set("Descripción", descripcion);

    const aceptado = await ConfirmarTabla("¿Confirmas que deseas aplicar estos cambios?", dataParaConfirmar);
    if (!aceptado) return;

    const btn = document.getElementById('btn-guardar-inline');
    const spinner = document.getElementById('spinner-guardar');
    btn.disabled = true;
    spinner.classList.remove('d-none');

    const formData = new FormData();
    formData.append("Nombre", nombre);
    formData.append("Precio", precio);
    formData.append("Stock", stock);
    formData.append("Descripcion", descripcion);
    const imagen = fileInput.files[0];
    if (imagen) {
        formData.append("Imagen", imagen);
    }

    try {
        const response = await fetch(`${CONFIG.API_BASE_URL}/Productos/actualizar/${encodeURIComponent(id)}`, {
            method: 'PUT',
            headers: headersAuth(),
            body: formData
        });
        const data = await leerRespuesta(response);
        if (data.codigo === 1) {
            cancelarEdicion();
            renderizarTablaProductos();
        }
        ProcesarRespuesta(data);
    } catch (error) {
        EnviarMensaje(-1, "Error de conexión al servidor");
    } finally {
        btn.disabled = false;
        spinner.classList.add('d-none');
    }
}

function toggleFormulario() {
    const contenedor = document.getElementById('contenedor-formulario');
    bootstrap.Collapse.getOrCreateInstance(contenedor).toggle();
}

async function protegerRutaAdminServidor() {
    const token = localStorage.getItem('token');

    if (!token) {
        window.location.href = 'index.html';
        return;
    }

    try {
        const response = await fetch(`${CONFIG.API_BASE_URL}/usuarios/verificar-admin`, {
            method: 'GET',
            headers: headersAuth({ 'Content-Type': 'application/json' })
        });

        if (response.status === 401 || response.status === 403) {
            toastr.warning("Acceso restringido. No tienes permisos de administrador.");
            setTimeout(() => {
                window.location.href = 'main.html';
            }, 1500);
        }
    } catch (error) {
        console.error("Error de conexión con el servidor:", error);
    }
}

protegerRutaAdminServidor();
