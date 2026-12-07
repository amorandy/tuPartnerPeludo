using Microsoft.AspNetCore.Mvc;
using PetShopApi.DAL;
using PetShopApi.Mmodels;
using PetShopApi.Models;
using PetShopApi.Services;
using Microsoft.AspNetCore.Authorization;

[ApiController]
[Route("api/[controller]")]
public class UsuariosController : ControllerBase
{
    private readonly UsuarioDAL _usuarioDAL;
    private readonly MetodosRecuperacionDal _metodosRecuperacionDal;
    private readonly EmailService _emailService;
    private readonly IWhatsappService _whatsappService;
    private readonly IConfiguration _configuration;

    public UsuariosController(UsuarioDAL usuarioDAL, MetodosRecuperacionDal metodosRecuperacionDal, EmailService emailService, IWhatsappService whatsappService, IConfiguration configuration)
    {
        _usuarioDAL = usuarioDAL;
        _metodosRecuperacionDal = metodosRecuperacionDal;
        _emailService = emailService;
        _whatsappService = whatsappService;
        _configuration = configuration;
    }
    public class SolicitudCodigoRequest
    {
        public int UsuarioID { get; set; }
        public string Telefono { get; set; } = string.Empty;
    }

    public class VerificarCodigoRequest
    {
        public int UsuarioID { get; set; }
        public string Telefono { get; set; } = string.Empty;
        public string Codigo { get; set; } = string.Empty;
    }

    [HttpPost("registrar")]
    public async Task<IActionResult> Registrar([FromBody] Usuario user)
    {
        Console.WriteLine("Datos recibidos: " + user.ToString());
        try
        {
            if (user == null) return BadRequest(new { codigo = 0, mensaje = "Datos inválidos" });
            if (string.IsNullOrWhiteSpace(user.Email)) return BadRequest(new { codigo = 0, mensaje = "Email obligatorio" });
            if (string.IsNullOrWhiteSpace(user.Telefono)) return BadRequest(new { codigo = 0, mensaje = "Teléfono obligatorio" });

            string codigoWS = new Random().Next(100000, 999999).ToString();
            string tokenEmail = Guid.NewGuid().ToString();
            SalidaMod salida = new SalidaMod();

            (salida) = await _usuarioDAL.RegistrarUsuario(user, tokenEmail, codigoWS);
            Console.WriteLine("Mensaje de RegistrarUsuario: " + salida.Mensaje);

            if (salida.Codigo != 1)
            {
                await _usuarioDAL.EliminaRegistroUsuario(user);
                return BadRequest(salida);
            }
            if (salida.Codigo == 1)
            {
                //return Ok(new { regCodigo, regMensaje });
                salida = await _emailService.EnviarCorreoValidacion(user.Email, user.Nombre ?? "Usuario", tokenEmail);
                if (salida.Codigo == 1)
                {
                    Console.WriteLine("Envio Correo: " + salida.Mensaje);
                    return Ok(salida);
                }
                //var (wsCodigo, wsMensaje) = await _whatsappService.EnviarCodigoValidacion(user.Telefono, codigoWS);
                //if (emailCodigo == 1 && wsCodigo == 1)
                //{
                //    return Ok(new { regCodigo, regMensaje });
                //}
                //else if (wsCodigo != 1)
                //{
                //    return Ok(new { wsCodigo, wsMensaje });
                //}
                else
                {
                    Console.WriteLine("Elimino registro: " + salida.Mensaje);
                    await _usuarioDAL.EliminaRegistroUsuario(user);
                    return StatusCode(500, salida);
                }
            }
            else
            {
                Console.WriteLine("Elimino registro: " + salida.Mensaje);
                await _usuarioDAL.EliminaRegistroUsuario(user);
                return BadRequest(salida);
            }
        }
        catch (Exception ex)
        {
            return StatusCode(500, new SalidaMod { Codigo = -1, Mensaje = "Error: " + ex.Message });
        }
    }
    [AllowAnonymous]
    [HttpGet("/api/Usuarios/confirmar")]
    public async Task<IActionResult> Confirmar([FromQuery] string token)
    {
        string? paginaIndex = _configuration["ConnectionStrings:PaginaIndex"];
        if (string.IsNullOrEmpty(token)) return BadRequest("Token no proporcionado.");
        if (string.IsNullOrEmpty(paginaIndex)) return StatusCode(500, "La URL de la página de inicio no está configurada.");
        try
        {
            bool confirmado = await _usuarioDAL.ConfirmarEmail(token);
            if (confirmado)
            {
                string htmlResponse = $@"
                <html>
                    <head>
                        <meta charset='UTF-8'> 
                        <style>
                            body {{ font-family: 'Segoe UI', sans-serif; display: flex; justify-content: center; align-items: center; height: 100vh; background-color: #f4f7f6; }}
                            .card {{ background: white; padding: 2rem; border-radius: 10px; box-shadow: 0 4px 6px rgba(0,0,0,0.1); text-align: center; }}
                            .btn {{ background-color: #28a745; color: white; padding: 10px 20px; text-decoration: none; border-radius: 5px; font-weight: bold; display: inline-block; margin-top: 20px; }}
                            h1 {{ color: #333; }}
                        </style>
                    </head>
                    <body>
                        <div class='card'>
                            <h1>¡Cuenta activada con éxito!</h1>
                            <p>Tu correo ha sido verificado. Ya eres parte de la comunidad de <b>PetShop</b>.</p>
                            <a href='{paginaIndex}' class='btn'>Iniciar Sesión</a>
                        </div>
                    </body>
                </html>";
                return Content(htmlResponse, "text/html");
            }
            else
            {
                return BadRequest("El enlace es inválido o ya ha expirado.");
            }
        }
        catch (Exception ex)
        {
            return StatusCode(500, $"Error al confirmar: {ex.Message}");
        }
    }
    [HttpPost("login")]
    public async Task<IActionResult> Login([FromBody] LoginRequest request)
    {
        try
        {
            string token = Guid.NewGuid().ToString();
            var (usuario, salida, tokenn) = await _usuarioDAL.Login(request.Email ?? "", request.Password ?? "", token);
            if (salida.Codigo == -1)
            {
                return StatusCode(500, salida);
            }

            return Ok(new
            {
                codigo = salida.Codigo,
                mensaje = salida.Mensaje,
                user = usuario?.Nombre,
                email = usuario?.Email,         // <-- Agregado para el frontend
                id = usuario?.UsuarioID,        // <-- Agregado (Asegúrate de que la propiedad se llame así en tu modelo Usuario)
                rol = usuario?.Rol,
                fotoURL = salida.Codigo == 1 && usuario != null
                    ? _usuarioDAL.ObtenerFotoUsuario(Convert.ToInt32(usuario.UsuarioID))
                    : null,
                token = tokenn
            });
        }
        catch (Exception ex)
        {
            return StatusCode(500, new { codigo = -1, mensaje = "Error crítico: " + ex.Message });
        }
    }
    [HttpPost("verificar-codigo")]
    public async Task<IActionResult> VerificarCodigo([FromBody] dynamic data)
    {
        string email = data.GetProperty("email").GetString();
        string codigo = data.GetProperty("codigo").GetString();

        var esValido = await _usuarioDAL.ValidarCodigoWhatsApp(email, codigo);

        if (esValido)
        {
            return Ok(new { codigo = 1, mensaje = "Validado" });
        }

        return BadRequest(new { codigo = 0, mensaje = "Código inválido" });
    }
    [HttpPost("solicitar-recuperacion")]
    [AllowAnonymous]
    public async Task<IActionResult> SolicitarRecuperacion([FromBody] RecuperarRequest request)
    {
        if (string.IsNullOrWhiteSpace(request.Metodo))
            return BadRequest(new { mensaje = "El método de recuperación es requerido." });

        string? paginaIndex = _configuration["ConnectionStrings:PaginaIndex"];
        if (string.IsNullOrEmpty(paginaIndex)) return StatusCode(500, "La URL de la página de inicio no está configurada.");
        Usuario? usuario = null;
        SalidaMod salida = new SalidaMod();

        if (request.Metodo == "WHATSAPP")
        {
            (usuario, salida) = await _usuarioDAL.ObtenerPorTelefono(request.Telefono ?? "", salida);
            if (usuario == null)
            {
                return Ok(new { salida });
            }
        }

        if (request.Metodo == "EMAIL")
        {
            (usuario, salida) = await _usuarioDAL.ObtenerPorEmail(request.Email ?? "", salida);
            if (usuario == null)
            {
                return Ok(new { salida });
            }
        }

        string token = Guid.NewGuid().ToString();
        if (usuario == null)
        {
            return Ok(new { salida });
        }
        salida = await _usuarioDAL.ActualizarTokenRecuperacion(usuario.UsuarioID ?? 0, token);

        if (salida.Codigo == 1)
        {
            if (request.Metodo == "WHATSAPP")
            {
                if (!string.IsNullOrWhiteSpace(usuario.Telefono))
                {
                    if (string.IsNullOrEmpty(paginaIndex)) return StatusCode(500, "La URL de la página de inicio no está configurada.");
                    string enlace = $"{paginaIndex}reset-password.html?token={token}";
                    await _whatsappService.EnviarMensajeAsync(usuario.Telefono, $"Hola {usuario.Nombre}, tu enlace: {enlace}");
                }
                else
                {
                    return Ok(new { codigo = 1, mensaje = "Si los datos existen, recibirás el enlace." });
                }
            }
            else
            {
                if (!string.IsNullOrWhiteSpace(usuario.Email))
                {
                    if (string.IsNullOrEmpty(paginaIndex)) return StatusCode(500, "La URL de la página de inicio no está configurada.");
                    string enlace = $"{paginaIndex}reset-password.html?token={token}";
                    string cuerpo = $"<h1>Recuperación de contraseña</h1><p>Hola {usuario.Nombre}, haz clic aquí: <a href='{enlace}'>Restablecer</a></p>";
                    salida = await _emailService.EnviarEmailAsync(usuario.Email, "Recupera tu contraseña", cuerpo);
                }
                else
                {
                    return Ok(salida);
                }
            }

            return Ok(new { codigo = 1, mensaje = "Enlace enviado con éxito." });
        }

        return Ok(salida);
    }
    [HttpPost("restablecer-final")]
    [AllowAnonymous]
    public async Task<IActionResult> RestablecerFinal([FromBody] RestablecerRequest request)
    {
        if (string.IsNullOrEmpty(request.Token) || string.IsNullOrEmpty(request.NuevaPassword))
        {
            return Ok(new { codigo = 0, mensaje = "Por favor, completa todos los campos." });
        }

        string passHash = BCrypt.Net.BCrypt.HashPassword(request.NuevaPassword);

        (SalidaMod salida, Usuario usuario) = _usuarioDAL.RestablecerPasswordFinal(request.Token, passHash);

        if (salida.Codigo == 1)
        {
            if (!string.IsNullOrEmpty(usuario.Email) && !string.IsNullOrEmpty(usuario.Nombre) && !string.IsNullOrEmpty(usuario.Apellido))
                await _emailService.EnviarCorreoPasswordActualizada(usuario.Email, usuario.Nombre, usuario.Apellido, request.Token);
            return Ok(new { salida });
        }
        else
        {
            return Ok(new { salida });
        }
    }
    [HttpGet("validar-token")]
    [AllowAnonymous]
    public IActionResult ValidarToken()
    {
        var tokenHeader = HttpContext.Request.Headers["Authorization"].FirstOrDefault();

        if (string.IsNullOrEmpty(tokenHeader) || !tokenHeader.StartsWith("Bearer "))
        {
            return Unauthorized(new { codigo = 0, mensaje = "Token no proporcionado" });
        }

        var token = tokenHeader.Substring("Bearer ".Length).Trim();

        return Ok(new { salida = _usuarioDAL.ValidarToken(token) });
    }
    [HttpGet("validar-token-recuperacion")]
    [AllowAnonymous]
    public IActionResult ValidaTokenRecuperacion(string token)
    {
        return Ok(new { salida = _usuarioDAL.ValidaTokenRecuperacion(token) });
    }
    [HttpGet("metodos-recuperacion")]
    [AllowAnonymous]
    public async Task<IActionResult> ObtenerMetodos()
    {
        try
        {
            List<MetodosRecuperacionMod> metodos = await Task.Run(() => _metodosRecuperacionDal.MetodosRecuperacion());
            var respuesta = new
            {
                salida = new
                {
                    codigo = 1,
                    metodos = metodos
                }
            };
            return Ok(respuesta);
        }
        catch (Exception ex)
        {
            return StatusCode(500, new { codigo = -1, mensaje = "Error al obtener métodos de recuperación: " + ex.Message });
        }
    }
    [HttpGet]
    [TypeFilter(typeof(ValidarSesionAttribute), Arguments = new object[] { "Admin" })]
    public IActionResult ObtenerUsuarios()
    {
        var (salida, usuarios) = _usuarioDAL.ObtenerUsuarios();
        return Ok(new { salida, usuarios });
    }
    [HttpPost("bloquear-usuario/{id}")]
    [TypeFilter(typeof(ValidarSesionAttribute), Arguments = new object[] { "Admin" })]
    public async Task<IActionResult> BloquearUsuario(int id)
    {
        var (salida, usuario) = await Task.Run(() => _usuarioDAL.ObtenerUsuarioPorId(id));
        if (usuario.UsuarioID == null)
        {
            return BadRequest(new { mensaje = "UsuarioID es requerido." });
        }
        bool estaBloqueado = usuario.FechaBloqueo != null;
        DateTime? nuevaFecha = estaBloqueado ? null : DateTime.Now;
        usuario.FechaBloqueo = nuevaFecha;
        var (salidaBloqueo, exito) = await Task.Run(() => _usuarioDAL.ActualizarFechaBloqueo(usuario));
        if (exito)
        {
            return Ok(new
            {
                mensaje = salidaBloqueo,
                isBloqueado = usuario.FechaBloqueo.HasValue
            });
        }
        else
        {
            return BadRequest(new { codigo = 0, mensaje = "No se pudo bloquear al usuario." });
        }
    }
    [HttpPost("cambiar-rol/{id}")]
    [TypeFilter(typeof(ValidarSesionAttribute), Arguments = new object[] { "Admin" })]
    public async Task<IActionResult> CambiarRol(int id, [FromBody] string nuevoRol)
    {
        var (salidaUsuario, usuario) = await Task.Run(() => _usuarioDAL.ObtenerUsuarioPorId(id));
        if (usuario == null) return NotFound(new { mensaje = "Usuario no encontrado" });

        usuario.Rol = nuevoRol;

        var (salida, exito) = await Task.Run(() => _usuarioDAL.ActualizarRol(usuario));

        if (exito)
        {
            return Ok(new { salida });
        }
        else
        {
            return BadRequest(new { salida });
        }
    }
    [HttpGet("verificar-admin")]
    [TypeFilter(typeof(ValidarSesionAttribute), Arguments = new object[] { "Admin" })]
    public IActionResult VerificarAdmin()
    {
        return Ok(); 
    }

    [HttpPost("google-login")]
    [AllowAnonymous]
    public async Task<IActionResult> GoogleLogin(
        [FromBody] GoogleLoginRequest request,
        [FromServices] GoogleTokenValidator googleValidator)
    {
        try
        {
            // Nunca se confía en el email enviado por el navegador: se toma del token
            // firmado por Google, verificado contra nuestro Client ID.
            var google = await googleValidator.ValidarAsync(request?.Credential);
            if (google == null)
            {
                return Unauthorized(new { codigo = 0, mensaje = "No se pudo verificar tu cuenta de Google. Intenta nuevamente." });
            }
            var (salida, usuario) = await _usuarioDAL.LoginConGoogle(google.Email, google.Nombre);

            if (salida.Codigo == 1 && usuario != null)
            {
                var token = Guid.NewGuid().ToString();

                int usuarioId = Convert.ToInt32(usuario.UsuarioID);
                await _usuarioDAL.GuardarSesion(usuarioId, token);

                // Si la cuenta no tiene foto propia, se guarda la de Google.
                string? foto = _usuarioDAL.ObtenerFotoUsuario(usuarioId, google.Foto);

                return Ok(new
                {
                    codigo = 1,
                    mensaje = "¡Bienvenido con Google!",
                    user = usuario.Nombre,
                    email = usuario.Email,
                    id = usuario.UsuarioID,
                    rol = usuario.Rol,
                    fotoURL = foto,
                    token = token
                });
            }

            return BadRequest(new { codigo = 0, mensaje = salida.Mensaje });
        }
        catch (Exception ex)
        {
            return StatusCode(500, new { codigo = -1, mensaje = ex.Message });
        }
    }
    [HttpGet("direcciones/{usuarioId}")]
    public IActionResult ObtenerDirecciones(int usuarioId)
    {
        if (!this.PuedeAccederA(usuarioId)) return this.AccesoDenegado();
        try
        {
            var (salida, direcciones) = _usuarioDAL.ObtenerDireccionesPorUsuario(usuarioId);

            if (salida.Codigo == 1)
            {
                return Ok(new { codigo = 1, direcciones = direcciones });
            }

            return BadRequest(new { codigo = salida.Codigo, mensaje = salida.Mensaje });
        }
        catch (Exception ex)
        {
            return StatusCode(500, new { codigo = -1, mensaje = ex.Message });
        }
    }
    [HttpPost("direcciones")]
    public IActionResult CrearDireccion([FromBody] DireccionMod request)
    {
        if (!this.PuedeAccederA(request.UsuarioID)) return this.AccesoDenegado();
        if (string.IsNullOrWhiteSpace(request.DireccionCompleta))
            return BadRequest(new { codigo = 0, mensaje = "La dirección es obligatoria." });
        try
        {
            request.DireccionID = 0;
            var salida = _usuarioDAL.GuardarDireccion(request);

            if (salida.Codigo == 1) return Ok(salida);
            return BadRequest(salida);
        }
        catch (Exception ex)
        {
            return StatusCode(500, new { codigo = -1, mensaje = ex.Message });
        }
    }

    [HttpPut("direcciones/{id}")]
    public IActionResult ActualizarDireccion(int id, [FromBody] DireccionMod request)
    {
        if (!this.PuedeAccederA(request.UsuarioID) || !_usuarioDAL.DireccionPerteneceAUsuario(id, request.UsuarioID))
            return this.AccesoDenegado();
        if (string.IsNullOrWhiteSpace(request.DireccionCompleta))
            return BadRequest(new { codigo = 0, mensaje = "La dirección es obligatoria." });
        try
        {
            request.DireccionID = id;
            var salida = _usuarioDAL.GuardarDireccion(request);

            if (salida.Codigo == 1) return Ok(salida);
            return BadRequest(salida);
        }
        catch (Exception ex)
        {
            return StatusCode(500, new { codigo = -1, mensaje = ex.Message });
        }
    }

    [HttpDelete("direcciones/{id}")]
    public IActionResult EliminarDireccion(int id)
    {
        var usuarioActual = this.UsuarioActual();
        if (usuarioActual?.UsuarioID == null) return Unauthorized();
        if (!this.EsAdmin() && !_usuarioDAL.DireccionPerteneceAUsuario(id, usuarioActual.UsuarioID.Value))
            return this.AccesoDenegado();
        try
        {
            var salida = _usuarioDAL.EliminarDireccion(id);

            if (salida.Codigo == 1) return Ok(salida);
            return BadRequest(salida);
        }
        catch (Exception ex)
        {
            return StatusCode(500, new { codigo = -1, mensaje = ex.Message });
        }
    }
    [HttpGet("{usuarioId:int}")]
    public IActionResult ObtenerPerfil(int usuarioId)
    {
        if (!this.PuedeAccederA(usuarioId)) return this.AccesoDenegado();

        var (salida, usuario) = _usuarioDAL.ObtenerUsuarioPorId(usuarioId);
        if (salida.Codigo == 1)
        {
            // Solo se exponen los campos que necesita la vista de perfil.
            var data = new
            {
                usuario.UsuarioID,
                usuario.Nombre,
                usuario.Apellido,
                usuario.Email,
                usuario.Telefono,
                usuario.FotoURL,
                usuario.ProveedorLogin,
                usuario.EstaValidado
            };
            return Ok(new { salida, data });
        }

        return salida.Codigo == 0 ? NotFound(new { salida }) : StatusCode(500, new { salida });
    }

    [HttpPut("actualizar-perfil")]
    public IActionResult ActualizarPerfil([FromBody] ActualizarPerfilRequest request)
    {
        int usuarioId = request.Id ?? request.UsuarioID ?? 0;
        if (!this.PuedeAccederA(usuarioId)) return this.AccesoDenegado();

        string nombre = (request.Nombre ?? string.Empty).Trim();
        string apellido = (request.Apellido ?? string.Empty).Trim();

        if (nombre.Length < 2 || nombre.Length > 50)
            return BadRequest(new { codigo = 0, mensaje = "El nombre debe tener entre 2 y 50 caracteres." });
        if (apellido.Length > 50)
            return BadRequest(new { codigo = 0, mensaje = "El apellido no puede superar los 50 caracteres." });

        var salida = _usuarioDAL.ActualizarPerfil(usuarioId, nombre, apellido);
        if (salida.Codigo == 1) return Ok(new { salida });
        return salida.Codigo == 0 ? NotFound(new { salida }) : StatusCode(500, new { salida });
    }

    private static readonly HashSet<string> TiposImagenPermitidos = new(StringComparer.OrdinalIgnoreCase)
    {
        "image/jpeg", "image/png", "image/webp"
    };
    private const long TamanoMaximoFoto = 2 * 1024 * 1024; // 2 MB

    [HttpPost("subir-foto/{usuarioId}")]
    [RequestSizeLimit(TamanoMaximoFoto + 64 * 1024)]
    public async Task<IActionResult> SubirFotoPerfil(int usuarioId, IFormFile archivo, [FromServices] IConfiguration config)
    {
        if (!this.PuedeAccederA(usuarioId)) return this.AccesoDenegado();

        if (archivo == null || archivo.Length == 0)
            return BadRequest(new { codigo = 0, mensaje = "No se recibió ninguna imagen." });
        if (archivo.Length > TamanoMaximoFoto)
            return BadRequest(new { codigo = 0, mensaje = "La imagen supera el máximo permitido de 2MB." });
        if (!TiposImagenPermitidos.Contains(archivo.ContentType))
            return BadRequest(new { codigo = 0, mensaje = "Formato no permitido. Usa JPG, PNG o WEBP." });

        try
        {
            var account = new CloudinaryDotNet.Account(
                config["Cloudinary:CLOUD_NAME"],
                config["Cloudinary:API_KEY"],
                config["Cloudinary:API_SECRET"]
            );
            var cloudinary = new CloudinaryDotNet.Cloudinary(account);

            using var stream = archivo.OpenReadStream();
            var uploadParams = new CloudinaryDotNet.Actions.ImageUploadParams
            {
                File = new CloudinaryDotNet.FileDescription(archivo.FileName, stream),
                Folder = "perfiles",
                Transformation = new CloudinaryDotNet.Transformation().Width(400).Height(400).Crop("fill").Gravity("face")
            };

            var uploadResult = await cloudinary.UploadAsync(uploadParams);
            if (uploadResult.Error != null)
                return StatusCode(500, new { codigo = -1, mensaje = uploadResult.Error.Message });

            string urlFoto = uploadResult.SecureUrl.ToString();
            var salida = _usuarioDAL.ActualizarFotoPerfil(usuarioId, urlFoto);
            if (salida.Codigo != 1)
                return StatusCode(500, new { salida, codigo = salida.Codigo, mensaje = salida.Mensaje });

            return Ok(new { salida, fotoUrl = urlFoto });
        }
        catch (Exception ex)
        {
            return StatusCode(500, new { codigo = -1, mensaje = ex.Message });
        }
    }

    [HttpDelete("foto/{usuarioId:int}")]
    public IActionResult EliminarFotoPerfil(int usuarioId)
    {
        if (!this.PuedeAccederA(usuarioId)) return this.AccesoDenegado();

        // Se guarda "" (no NULL) para que el login con Google no vuelva a ponerla.
        var salida = _usuarioDAL.ActualizarFotoPerfil(usuarioId, string.Empty);
        if (salida.Codigo == 1)
            return Ok(new { codigo = 1, mensaje = "Foto de perfil eliminada." });
        return salida.Codigo == 0
            ? NotFound(new { codigo = 0, mensaje = salida.Mensaje })
            : StatusCode(500, new { codigo = -1, mensaje = salida.Mensaje });
    }

    // ---------------------------------------------------------------------
    // Verificación iniciada por el cliente (gratuita): el usuario envía el
    // código por WhatsApp y el webhook (WhatsappWebhookController) lo valida.
    // ---------------------------------------------------------------------

    [HttpPost("verificacion-whatsapp/iniciar/{usuarioId:int}")]
    public IActionResult IniciarVerificacionWhatsapp(
        int usuarioId,
        [FromServices] VerificacionWhatsappEntranteService verificacion,
        [FromServices] Microsoft.Extensions.Options.IOptions<WhatsappSettings> opciones)
    {
        if (!this.PuedeAccederA(usuarioId)) return this.AccesoDenegado();

        string numero = new string((opciones.Value.NumeroWhatsapp ?? string.Empty).Where(char.IsDigit).ToArray());
        if (string.IsNullOrEmpty(numero))
            return StatusCode(StatusCodes.Status503ServiceUnavailable,
                new { codigo = 0, mensaje = "La verificación por WhatsApp no está disponible en este momento." });

        var estado = verificacion.Iniciar(usuarioId);
        string texto = $"Hola Tu Partner Peludo 🐾 Mi código de verificación es {estado.Codigo}";
        return Ok(new
        {
            codigo = 1,
            codigoVerificacion = estado.Codigo,
            numeroWhatsapp = numero,
            enlace = $"https://wa.me/{numero}?text={Uri.EscapeDataString(texto)}",
            expiraEnSegundos = (int)Math.Max(0, (estado.ExpiraUtc - DateTime.UtcNow).TotalSeconds)
        });
    }

    [HttpGet("verificacion-whatsapp/estado/{usuarioId:int}")]
    public IActionResult EstadoVerificacionWhatsapp(int usuarioId, [FromServices] VerificacionWhatsappEntranteService verificacion)
    {
        if (!this.PuedeAccederA(usuarioId)) return this.AccesoDenegado();

        var estado = verificacion.ObtenerEstado(usuarioId);
        if (estado == null)
            return Ok(new { codigo = 0, estado = "sin-solicitud", mensaje = "El código expiró. Genera uno nuevo." });
        if (estado.Verificado)
            return Ok(new { codigo = 1, estado = "verificado", telefono = estado.Telefono, mensaje = "Teléfono verificado." });
        if (estado.Error != null)
            return Ok(new { codigo = 0, estado = "error", mensaje = estado.Error });
        if (DateTime.UtcNow > estado.ExpiraUtc)
            return Ok(new { codigo = 0, estado = "expirado", mensaje = "El código expiró. Genera uno nuevo." });
        return Ok(new { codigo = 0, estado = "pendiente", mensaje = "Esperando tu mensaje de WhatsApp..." });
    }

    [HttpPost("enviar-codigo-whatsapp")]
    public async Task<IActionResult> EnviarCodigoWhatsApp(
        [FromBody] SolicitudCodigoRequest req,
        [FromServices] VerificacionTelefonoService verificacion)
    {
        if (!this.PuedeAccederA(req.UsuarioID)) return this.AccesoDenegado();

        string telefono = new string((req.Telefono ?? string.Empty).Where(char.IsDigit).ToArray());
        if (telefono.StartsWith("56") && telefono.Length == 11) telefono = telefono[2..];
        if (telefono.Length != 9 || !telefono.StartsWith("9"))
            return BadRequest(new { codigo = 0, mensaje = "Ingresa un celular chileno válido de 9 dígitos (ej: 9 1234 5678)." });

        int espera = verificacion.SegundosParaReenviar(req.UsuarioID);
        if (espera > 0)
            return StatusCode(StatusCodes.Status429TooManyRequests,
                new { codigo = 0, mensaje = $"Espera {espera} segundos antes de solicitar un nuevo código." });

        string codigo = verificacion.GenerarCodigo(req.UsuarioID, telefono);

        var resultadoWsp = await _whatsappService.EnviarCodigoValidacion(telefono, codigo);
        if (resultadoWsp.Codigo != 1)
        {
            verificacion.Descartar(req.UsuarioID);
            return StatusCode(StatusCodes.Status502BadGateway, new { codigo = 0, mensaje = resultadoWsp.Mensaje });
        }

        return Ok(new { codigo = 1, mensaje = "Código enviado por WhatsApp." });
    }

    [HttpPost("verificar-codigo-whatsapp")]
    public IActionResult VerificarCodigoWhatsApp(
        [FromBody] VerificarCodigoRequest req,
        [FromServices] VerificacionTelefonoService verificacion)
    {
        if (!this.PuedeAccederA(req.UsuarioID)) return this.AccesoDenegado();

        var (resultado, telefono) = verificacion.Validar(req.UsuarioID, req.Codigo);
        switch (resultado)
        {
            case ResultadoVerificacion.Valido:
                var salida = _usuarioDAL.ActualizarTelefonoVerificado(req.UsuarioID, telefono!);
                if (salida.Codigo == 1) return Ok(new { codigo = 1, mensaje = salida.Mensaje, telefono });
                return StatusCode(500, salida);
            case ResultadoVerificacion.Expirado:
                return BadRequest(new { codigo = 0, mensaje = "El código expiró. Solicita uno nuevo." });
            case ResultadoVerificacion.DemasiadosIntentos:
                return BadRequest(new { codigo = 0, mensaje = "Demasiados intentos fallidos. Solicita un nuevo código." });
            default:
                return BadRequest(new { codigo = 0, mensaje = "El código ingresado es incorrecto." });
        }
    }
}

public class ActualizarPerfilRequest
{
    public int? Id { get; set; }
    public int? UsuarioID { get; set; }
    public string? Nombre { get; set; }
    public string? Apellido { get; set; }
}
