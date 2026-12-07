window.onload = function () {
    // Nombre, correo, foto (la de la cuenta o la de Google) y acceso admin.
    pintarUsuarioEnNavbar();
};

async function cargarProductos() {
    try {
        const response = await fetch(`${CONFIG.API_BASE_URL}/Productos`);
        const data = await response.json();

        const contenedor = document.getElementById('contenedor-productos');
        contenedor.innerHTML = "";

        data.productos.forEach(prod => {
            const card = document.createElement('div');
            card.className = 'col-md-4 mb-4';

            card.innerHTML = `
                <div class="card p-3 border-2 border-dark shadow-sm">
                    <img src="${prod.urlImagen}" class="card-img-top" alt="${prod.nombre}">
                    <div class="card-body">
                        <h5>${prod.nombre}</h5>
                        <p class="small text-muted">${prod.descripcion}</p>
                        <p class="fw-bold">$${prod.precio.toLocaleString()}</p>
                        <button class="btn btn-dark w-100" onclick="agregarAlCarrito(${prod.id}, this)">
                            <i class="fas fa-shopping-cart me-1"></i> Añadir
                        </button>
                    </div>
                </div>
            `;
            contenedor.appendChild(card);
        });
    } catch (error) {
        EnviarMensaje(-1,"Error al cargar productos: " + error);
    }
}

document.addEventListener('DOMContentLoaded', cargarProductos);
