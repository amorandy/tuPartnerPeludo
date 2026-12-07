using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Options;
using PetShopApi.DAL;
using PetShopApi.Models;
using PetShopApi.Services;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace PetShopApi.Controllers
{
    /// <summary>
    /// Webhook de WhatsApp Cloud API (Meta). URL a registrar en Meta:
    ///   https://tupartnerpeludo.onrender.com/api/whatsapp/webhook
    /// - GET: verificación inicial (hub.verify_token / hub.challenge).
    /// - POST: avisos de mensajes. Se valida la firma X-Hub-Signature-256 con el
    ///   App Secret; los mensajes con un código "TPP-######" verifican el teléfono
    ///   del remitente. Opcionalmente reenvía todo a otro webhook (ej. el CRM).
    /// </summary>
    [ApiController]
    [AllowAnonymous] // lo llama Meta, no un usuario con sesión; la seguridad es la firma
    [Route("api/whatsapp/webhook")]
    public class WhatsappWebhookController : ControllerBase
    {
        private readonly WhatsappSettings _settings;
        private readonly ILogger<WhatsappWebhookController> _logger;

        public WhatsappWebhookController(IOptions<WhatsappSettings> settings, ILogger<WhatsappWebhookController> logger)
        {
            _settings = settings.Value;
            _logger = logger;
        }

        [HttpGet]
        public IActionResult Verificar(
            [FromQuery(Name = "hub.mode")] string? modo,
            [FromQuery(Name = "hub.verify_token")] string? token,
            [FromQuery(Name = "hub.challenge")] string? desafio)
        {
            bool tokenValido = !string.IsNullOrEmpty(_settings.WebhookVerifyToken)
                && token != null
                && CryptographicOperations.FixedTimeEquals(Encoding.UTF8.GetBytes(token), Encoding.UTF8.GetBytes(_settings.WebhookVerifyToken));

            if (modo == "subscribe" && tokenValido && !string.IsNullOrEmpty(desafio))
                return Content(desafio, "text/plain");

            _logger.LogWarning("Verificación de webhook rechazada (modo={Modo}, token configurado={Conf}).",
                modo, !string.IsNullOrEmpty(_settings.WebhookVerifyToken));
            return StatusCode(StatusCodes.Status403Forbidden);
        }

        [HttpPost]
        public async Task<IActionResult> Recibir(
            [FromServices] VerificacionWhatsappEntranteService verificacion,
            [FromServices] UsuarioDAL usuarioDAL,
            [FromServices] IWhatsappService whatsapp,
            [FromServices] IHttpClientFactory httpClientFactory)
        {
            string cuerpo;
            using (var lector = new StreamReader(Request.Body, Encoding.UTF8))
                cuerpo = await lector.ReadToEndAsync();

            string firma = Request.Headers["X-Hub-Signature-256"].ToString();
            if (!FirmaValida(cuerpo, firma))
            {
                _logger.LogWarning("Webhook de WhatsApp con firma inválida o AppSecret sin configurar.");
                return Unauthorized();
            }

            if (!string.IsNullOrWhiteSpace(_settings.ReenviarWebhookA))
                _ = ReenviarAsync(httpClientFactory, cuerpo, firma);

            try
            {
                foreach (var (remitente, texto) in ExtraerMensajesDeTexto(cuerpo))
                    await ProcesarMensajeAsync(remitente, texto, verificacion, usuarioDAL, whatsapp);
            }
            catch (Exception ex)
            {
                // Siempre 200: si no, Meta reintenta el mismo aviso durante horas.
                _logger.LogError(ex, "Error procesando webhook de WhatsApp");
            }
            return Ok();
        }

        private bool FirmaValida(string cuerpo, string firmaHeader)
        {
            if (string.IsNullOrEmpty(_settings.AppSecret) || !firmaHeader.StartsWith("sha256=")) return false;
            byte[] esperada;
            using (var hmac = new HMACSHA256(Encoding.UTF8.GetBytes(_settings.AppSecret)))
                esperada = hmac.ComputeHash(Encoding.UTF8.GetBytes(cuerpo));
            byte[] recibida;
            try { recibida = Convert.FromHexString(firmaHeader["sha256=".Length..]); }
            catch (FormatException) { return false; }
            return CryptographicOperations.FixedTimeEquals(esperada, recibida);
        }

        /// <summary>Mensajes de texto dirigidos a NUESTRO número (ignora estados, otros números, etc.).</summary>
        private IEnumerable<(string remitente, string texto)> ExtraerMensajesDeTexto(string cuerpo)
        {
            var resultado = new List<(string, string)>();
            using var doc = JsonDocument.Parse(cuerpo);
            if (!doc.RootElement.TryGetProperty("entry", out var entradas)) return resultado;

            foreach (var entrada in entradas.EnumerateArray())
            {
                if (!entrada.TryGetProperty("changes", out var cambios)) continue;
                foreach (var cambio in cambios.EnumerateArray())
                {
                    if (!cambio.TryGetProperty("value", out var valor)) continue;
                    string? numeroDestino = valor.TryGetProperty("metadata", out var meta)
                        && meta.TryGetProperty("phone_number_id", out var pid) ? pid.GetString() : null;
                    if (!string.IsNullOrEmpty(_settings.PhoneNumberId) && numeroDestino != _settings.PhoneNumberId) continue;
                    if (!valor.TryGetProperty("messages", out var mensajes)) continue;

                    foreach (var m in mensajes.EnumerateArray())
                    {
                        if (m.TryGetProperty("type", out var tipo) && tipo.GetString() == "text"
                            && m.TryGetProperty("from", out var de)
                            && m.TryGetProperty("text", out var t) && t.TryGetProperty("body", out var body))
                        {
                            resultado.Add((de.GetString() ?? string.Empty, body.GetString() ?? string.Empty));
                        }
                    }
                }
            }
            return resultado;
        }

        private async Task ProcesarMensajeAsync(string remitente, string texto,
            VerificacionWhatsappEntranteService verificacion, UsuarioDAL usuarioDAL, IWhatsappService whatsapp)
        {
            string? codigo = VerificacionWhatsappEntranteService.ExtraerCodigo(texto);
            if (codigo == null) return; // no es para nosotros (puede ser una conversación del CRM)

            int? usuarioId = verificacion.Consumir(codigo);
            if (usuarioId == null)
            {
                await whatsapp.ResponderAsync(remitente,
                    "🐾 Tu Partner Peludo\nEse código no es válido o ya expiró. Genera uno nuevo desde *Mi Perfil* → *Verificar teléfono*.");
                return;
            }

            string telefono = VerificacionWhatsappEntranteService.TelefonoParaGuardar(remitente);
            if (usuarioDAL.TelefonoEnOtraCuenta(telefono, usuarioId.Value))
            {
                verificacion.MarcarError(usuarioId.Value, "Este número de WhatsApp ya está asociado a otra cuenta.");
                await whatsapp.ResponderAsync(remitente,
                    "🐾 Tu Partner Peludo\nEste número ya está asociado a otra cuenta, por eso no pudimos verificarlo. Si crees que es un error, contáctanos.");
                return;
            }

            var salida = usuarioDAL.ActualizarTelefonoVerificado(usuarioId.Value, telefono);
            if (salida.Codigo == 1)
            {
                verificacion.MarcarVerificado(usuarioId.Value, telefono);
                _logger.LogInformation("Teléfono verificado por WhatsApp para el usuario {UsuarioId}.", usuarioId);
                await whatsapp.ResponderAsync(remitente,
                    "🐾 Tu Partner Peludo\n✅ ¡Listo! Tu número quedó verificado. Ya puedes volver a la página.");
            }
            else
            {
                verificacion.MarcarError(usuarioId.Value, "No pudimos guardar tu teléfono. Intenta nuevamente.");
                _logger.LogError("No se pudo guardar el teléfono verificado del usuario {UsuarioId}: {Mensaje}", usuarioId, salida.Mensaje);
                await whatsapp.ResponderAsync(remitente,
                    "🐾 Tu Partner Peludo\nTuvimos un problema al guardar tu número. Intenta nuevamente desde tu perfil.");
            }
        }

        private async Task ReenviarAsync(IHttpClientFactory fabrica, string cuerpo, string firma)
        {
            try
            {
                var cliente = fabrica.CreateClient("reenvio-webhook");
                using var req = new HttpRequestMessage(HttpMethod.Post, _settings.ReenviarWebhookA)
                {
                    Content = new StringContent(cuerpo, Encoding.UTF8, "application/json")
                };
                req.Headers.TryAddWithoutValidation("X-Hub-Signature-256", firma);
                using var resp = await cliente.SendAsync(req);
                if (!resp.IsSuccessStatusCode)
                    _logger.LogWarning("El reenvío del webhook respondió {Estado}.", (int)resp.StatusCode);
            }
            catch (Exception ex)
            {
                _logger.LogWarning(ex, "No se pudo reenviar el webhook de WhatsApp.");
            }
        }
    }
}
