function mostrarRecuperar() {
    document.getElementById('login-section').classList.add('d-none');
    document.getElementById('register-section').classList.add('d-none');
    document.getElementById('recuperar-section').classList.remove('d-none');
}

function mostrarRegistro() {
    document.getElementById('login-section').classList.add('d-none');
    document.getElementById('recuperar-section').classList.add('d-none');
    document.getElementById('register-section').classList.remove('d-none');
    document.getElementById('seccion-verificacion').style.display = 'none';
}

function mostrarLogin() {
    document.getElementById('register-section').classList.add('d-none');
    document.getElementById('recuperar-section').classList.add('d-none');
    document.getElementById('user-profile').classList.add('d-none');
    document.getElementById('login-section').classList.remove('d-none');
    document.getElementById('seccion-verificacion').style.display = 'none';
}

function mostrarVerificacion() {
    document.getElementById('register-section').classList.add('d-none');
    document.getElementById('seccion-verificacion').style.display = 'block';
    document.getElementById('recuperar-section').classList.remove('d-none');
}

document.addEventListener("DOMContentLoaded", function () {
    const formLogin = document.getElementById("formLogin");
    if (formLogin) {
        formLogin.addEventListener("submit", function (event) {
            event.preventDefault();
            const email = document.getElementById('loginEmail').value;
            const password = document.getElementById('loginPass').value;
            realizarLogin(email, password);
        });
    }
});

document.addEventListener("DOMContentLoaded", function () {
    const togglePassword = document.getElementById("togglePassword");
    const passwordInput = document.getElementById("loginPass");
    const iconEye = document.getElementById("iconEye");

    if (togglePassword) {
        togglePassword.addEventListener("click", function () {
            const type = passwordInput.getAttribute("type") === "password" ? "text" : "password";
            passwordInput.setAttribute("type", type);
            iconEye.classList.toggle("fa-eye");
            iconEye.classList.toggle("fa-eye-slash");
        });
    }
});
// --- FUNCIÓN AGREGADA/CORREGIDA PARA EL LOGIN NORMAL ---
//async function realizarLogin(email, password) {
//    const btnLogin = document.querySelector("#formLogin button[type='submit']");
//    btnLogin.disabled = true;
//    btnLogin.innerText = "Iniciando...";

//    try {
//        const response = await fetch(`${CONFIG.API_BASE_URL}/usuarios/login`, {
//            method: 'POST',
//            headers: { 'Content-Type': 'application/json' },
//            body: JSON.stringify({ Email: email, Password: password })
//        });

//        const data = await response.json();

//        if (response.ok && data.codigo === 1) {
//            // Guardamos la estructura correcta con ID y Email
//            const sessionData = {
//                id: data.id,             // Fundamental para el carrito
//                email: data.email,       // Fundamental para visualización
//                nombre: data.user,
//                rol: data.rol
//            };

//            localStorage.setItem('user_session', JSON.stringify(sessionData));
//            localStorage.setItem('token', data.token);

//            console.info(data.mensaje);
//            EnviarMensaje(data.codigo, data.mensaje);

//            // Redirigir según el rol
//            setTimeout(() => {
//                window.location.replace(data.rol === 'admin' ? "admin-productos.html" : "main.html");
//            }, 1000);

//        } else {
//            EnviarMensaje(0, data.mensaje || "Credenciales incorrectas.");
//        }
//    } catch (error) {
//        console.error("Error al hacer login:", error);
//        EnviarMensaje(-1, "Error al conectar con el servidor.");
//    } finally {
//        btnLogin.disabled = false;
//        btnLogin.innerText = "INGRESAR";
//    }
//}
// --------------------------------------------------------

async function realizarLogin(email, password) {
    const btnIniciar = document.querySelector("#formLogin button[type='submit']");
    btnIniciar.disabled = true;
    btnIniciar.innerText = "Iniciando Sesion...";
    try {
        const response = await fetch(`${CONFIG.API_BASE_URL}/usuarios/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email: email, password: password })
        });

        const data = await response.json();

        if (data.codigo === 1) {
            localStorage.setItem('token', data.token);
            const userSession = {
                id: data.id,
                email: data.email,
                nombre: data.user,
                rol: data.rol
            };
            localStorage.setItem('user_session', JSON.stringify(userSession));
            if (data.rol === 'admin') {
                window.location.href = "admin-productos.html";
                btnIniciar.innerText = "ACCESO ADMINISTRADOR";
            } else {
                window.location.href = "main.html";
            }
        } else {
            ProcesarRespuesta(data);
        }
    } catch (error) {
        EnviarMensaje(-1, "Error de conexión con el servidor" + error);
    }
    finally {
        btnIniciar.disabled = false;
        btnIniciar.innerText = "ENTRAR";
    }
}

async function registrarUsuario(datosUsuario) {
    const btnRegistrar = document.querySelector("#formRegistro button[type='submit']");
    btnRegistrar.disabled = true;
    btnRegistrar.innerText = "Procesando...";

    try {
        const response = await fetch(`${CONFIG.API_BASE_URL}/usuarios/registrar`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(datosUsuario)
        });
        const data = await response.json();
        const codigo = data.codigo;
        const mensaje = data.mensaje;

        if (codigo === 1) {
            EnviarMensaje(codigo, mensaje);
            mostrarLogin();
        } else {
            EnviarMensaje(codigo || 0, mensaje || "Error al registrar.");
        }
    } catch (error) {
        //console.error("Error completo:", error);
        EnviarMensaje(-1, "Error: Error al Procesar el registro");
    } finally {
        btnRegistrar.disabled = false;
        btnRegistrar.innerText = "REGISTRARME";
    }
}

async function cargarMetodosRecuperacion() {
    try {
        const res = await fetch(`${CONFIG.API_BASE_URL}/usuarios/metodos-recuperacion`);
        const json = await res.json();
        const metodos = json.salida.metodos;
        const select = document.getElementById('metodo-recuperacion');

        select.innerHTML = "";

        metodos.forEach(metodo => {
            const option = document.createElement('option');
            option.value = metodo.metodo;
            option.textContent = metodo.etiqueta;
            option.dataset.placeholder = metodo.placeholder;
            select.appendChild(option);
        });

        alternarCamposRecuperacion();
    } catch (e) {
        EnviarMensaje(-1, "Error al cargar métodos: " + e);
        //console.error("Error al cargar métodos:", e);
    }
}

function alternarCamposRecuperacion() {
    const select = document.getElementById("metodo-recuperacion");
    const metodo = select.value;

    const todosLosCampos = document.querySelectorAll(".campo-recuperacion");

    todosLosCampos.forEach(c => c.classList.add("d-none"));
    if (!select || select.selectedIndex === -1) {
        return;
    }
    const campoSeleccionado = document.getElementById("campo-" + metodo.toLowerCase());
    if (campoSeleccionado) {
        campoSeleccionado.classList.remove("d-none");
    }

    const placeholder = select.options[select.selectedIndex].dataset.placeholder;
    const inputActivo = campoSeleccionado.querySelector("input");
    if (inputActivo) inputActivo.placeholder = placeholder;
}

async function solicitarRecuperacionAdaptada() {
    const metodo = document.getElementById("metodo-recuperacion").value;
    const btn = document.getElementById("btnEnviarRecuperar");
    const campoTelefono = document.getElementById('rec-telefono');
    const campoEmail = document.getElementById('rec-email');

    let esValido = false;
    let valorAEnviar = "";
    if (metodo === "WHATSAPP") {
        const telefonoRegex = /^\d{8,12}$/;
        esValido = telefonoRegex.test(campoTelefono.value);
        valorAEnviar = campoTelefono.value;
        if (!esValido) EnviarMensaje(-1, "Por favor, ingresa un número de teléfono válido.");
    } else {
        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        esValido = emailRegex.test(campoEmail.value);
        valorAEnviar = campoEmail.value;
        if (!esValido) EnviarMensaje(-1, "Por favor, ingresa un correo electrónico válido.");
    }
    const payload = {
        Metodo: metodo,
        Telefono: metodo === "WHATSAPP" ? document.getElementById("rec-telefono").value.replace(/\D/g, "") : null,
        Email: metodo === "EMAIL" ? document.getElementById("rec-email").value : null
    };

    btn.disabled = true;
    btn.innerText = "Enviando...";

    try {
        const response = await fetch(`${CONFIG.API_BASE_URL}/usuarios/solicitar-recuperacion`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });

        const data = await response.json();
        EnviarMensaje(data.codigo, data.mensaje);

        if (data.codigo === 1) {
            setTimeout(() => mostrarLogin(), 3000);
        }
        else {
            EnviarMensaje(0, data.mensaje);
        }
    } catch (error) {
        EnviarMensaje(-1, "Error al conectar con el servidor.");
    } finally {
        btn.disabled = false;
        btn.innerText = "ENVIAR ENLACE";
    }
}

async function solicitarRecuperacion() {
    const telefonoInput = document.getElementById("recuperar-telefono");
    if (!telefonoInput) return;

    const telefonoLimpio = telefonoInput.value.replace(/\D/g, "");

    try {
        const response = await fetch(`${CONFIG.API_BASE_URL}/usuarios/solicitar-recuperacion`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ Telefono: telefonoLimpio })
        });

        const data = await response.json();
        EnviarMensaje(data.codigo, data.mensaje);
        if (data.codigo === 1) setTimeout(() => mostrarLogin(), 3000);
    } catch (error) {
        //console.error("Error Recuperación:", error);
        EnviarMensaje(-1, "Error de conexión: " + error);
    }
}

function procesarRegistro(event) {
    event.preventDefault();

    const datos = {
        Nombre: document.getElementById('reg-nombre').value,
        Apellido: document.getElementById('reg-apellido').value || "Sin apellido",
        Email: document.getElementById('reg-email').value,
        Telefono: document.getElementById('reg-telefono').value,
        Password: document.getElementById('reg-password').value
    };

    registrarUsuario(datos);
}

function irAlMain() {
    window.location.href = "main.html";
}

function cerrarSesion() {
    localStorage.clear();
    window.location.href = "index.html";
}

// --- FUNCIÓN CORREGIDA PARA GOOGLE SIGN-IN ---
window.handleCredentialResponse = async function (response) {
    const userData = decodeJwtResponse(response.credential);
    
    try {
        // Enviar los datos de Google a nuestra API C#
        const res = await fetch(`${CONFIG.API_BASE_URL}/Usuarios/google-login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            // Se envía el token firmado por Google: la API lo verifica y obtiene de él
            // el correo real (antes solo se enviaba el correo y cualquiera podía suplantarlo).
            body: JSON.stringify({
                credential: response.credential,
                email: userData.email,
                nombre: userData.name,
                foto: userData.picture
            })
        });

        const data = await res.json();

        if (data.codigo === 1) {
            // Guardar la sesión REAL que nos devuelve la base de datos
            const sesionGoogle = {
                id: data.id,           // ¡Aquí ya vendrá el 116!
                email: data.email,
                nombre: data.user,     // Nombre desde la BD
                foto: userData.picture,
                tipo: "google",
                rol: data.rol
            };

            localStorage.setItem('user_session', JSON.stringify(sesionGoogle));
            localStorage.setItem('token', data.token); // El token de seguridad de tu API

            mostrarSeccionPerfil();
            setTimeout(() => { window.location.href = "main.html"; }, 1500);
        } else {
            EnviarMensaje(-1, data.mensaje);
            //console.error("Error del servidor:", data.mensaje);
        }
    } catch (error) {
        EnviarMensaje(-1, error);
        //console.error("Error en la conexión con la API:", error);
    }
}
function mostrarSeccionPerfil() {
    const user = JSON.parse(localStorage.getItem('user_session'));
    if (user) {
        // Ocultar sección de login y mostrar perfil
        const loginSection = document.getElementById('login-section');
        const userProfile = document.getElementById('user-profile');

        if (loginSection) loginSection.classList.add('d-none');
        if (userProfile) userProfile.classList.remove('d-none');

        // Llenar los datos del usuario basándonos en los IDs de tu HTML
        const userName = document.getElementById('user-name');
        const userImg = document.getElementById('user-img');

        if (userName) userName.textContent = user.nombre;
        //if (userImg && user.foto) userImg.src = user.foto;
        const imgPerfil = document.getElementById('icono-usuario'); // Usa el ID exacto de tu HTML

        if (imgPerfil) {
            if (user.foto) {
                // Si el usuario tiene foto (Google), úsala directamente
                imgPerfil.src = user.foto;
                // Opcional: ajustar estilos para que se vea redonda y encaje bien
                imgPerfil.style.objectFit = "cover";
                imgPerfil.style.borderRadius = "50%";
            } else {
                // Si es un usuario normal sin foto, asigna un avatar por defecto
                imgPerfil.src = "images/default-avatar.png";
            }
        }
    }
}

async function confirmarCodigo() {
    const codigo = document.getElementById('codigo-verificacion').value;
    const email = document.getElementById('reg-email').value;
    const btnConfirmar = document.getElementById("btn-verificar");

    if (!codigo) {
        EnviarMensaje(-1, "Por favor, ingresa el código de 6 dígitos.");
        return;
    }

    btnConfirmar.disabled = true;
    btnConfirmar.innerText = "Verificando Codigo Whatsapp...";

    try {
        const response = await fetch(`${CONFIG.API_BASE_URL}/Usuarios/verificar-codigo`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email: email, codigo: codigo })
        });

        const data = await response.json();

        EnviarMensaje(data.codigo, data.mensaje);

        if (data.codigo === 1) {
            mostrarLogin();
        }
    } catch (error) {
        //console.error("Error al verificar:", error);
        EnviarMensaje(-1, "Error al conectar con el servidor.");
    }
    finally {
        btnConfirmar.disabled = false;
        btnConfirmar.innerText = "Verificar Cuenta";
    }
}

window.onload = function () {
    const sessionData = localStorage.getItem('user_session');

    if (sessionData && window.location.pathname.includes("index.html")) {
        const session = JSON.parse(sessionData);
        window.location.replace(session.rol === 'admin' ? "admin-productos.html" : "main.html");
        return;
    }
};

function decodeJwtResponse(token) {
    let base64Url = token.split('.')[1];
    let base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
    let jsonPayload = decodeURIComponent(atob(base64).split('').map(function (c) {
        return '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2);
    }).join(''));
    return JSON.parse(jsonPayload);
}

document.addEventListener('DOMContentLoaded', () => {
    if (document.getElementById('metodo-recuperacion')) {
        cargarMetodosRecuperacion();
    }
});
