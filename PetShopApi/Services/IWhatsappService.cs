using Microsoft.Extensions.Options;
using PetShopApi.Models;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;

namespace PetShopApi.Services
{
    public record CodigoValidacionResult(int Codigo, string Mensaje);

    public interface IWhatsappService
    {
        /// <summary>
        /// Envía un código de verificación. Usa la plantilla OTP aprobada en Meta
        /// (obligatoria para iniciar conversaciones) y, si falla, intenta un mensaje de texto.
        /// </summary>
        Task<CodigoValidacionResult> EnviarCodigoValidacion(string telefono, string codigo);
        Task<WhatsappResponse> EnviarMensajeAsync(string telefono, string mensaje);
        Task<bool> EnviarCodigoOtpAsync(string telefonoDestino, string codigo);
        /// <summary>
        /// Responde a quien acaba de escribir (wa_id tal cual lo entrega el webhook, sin normalizar).
        /// Es texto libre: válido y gratuito dentro de las 24 h desde su mensaje.
        /// </summary>
        Task<bool> ResponderAsync(string waId, string mensaje);
    }

    public class WhatsappService : IWhatsappService
    {
        private readonly WhatsappSettings _settings;
        private readonly HttpClient _httpClient;
        private readonly ILogger<WhatsappService> _logger;

        public WhatsappService(IOptions<WhatsappSettings> settings, HttpClient httpClient, ILogger<WhatsappService> logger)
        {
            _settings = settings.Value;
            _httpClient = httpClient;
            _logger = logger;
        }

        private bool EstaConfigurado =>
            !string.IsNullOrWhiteSpace(_settings.PhoneNumberId) && !string.IsNullOrWhiteSpace(_settings.AccessToken);

        private string UrlMensajes =>
            $"https://graph.facebook.com/{_settings.ApiVersion}/{_settings.PhoneNumberId}/messages";

        /// <summary>
        /// Normaliza el número a formato internacional sin '+' (ej: 56912345678).
        /// </summary>
        public static string NormalizarTelefono(string telefono, string codigoPais = "56")
        {
            string digitos = new string((telefono ?? string.Empty).Where(char.IsDigit).ToArray());
            if (string.IsNullOrEmpty(digitos)) return string.Empty;
            return digitos.StartsWith(codigoPais) && digitos.Length > 9 ? digitos : codigoPais + digitos;
        }

        public async Task<CodigoValidacionResult> EnviarCodigoValidacion(string telefono, string codigo)
        {
            if (!EstaConfigurado)
            {
                _logger.LogWarning("WhatsApp no está configurado (WhatsappSettings:PhoneNumberId / AccessToken).");
                return new CodigoValidacionResult(-1, "El servicio de WhatsApp no está disponible en este momento.");
            }

            if (await EnviarCodigoOtpAsync(telefono, codigo))
                return new CodigoValidacionResult(1, "Código enviado a tu WhatsApp correctamente.");

            // Respaldo: mensaje de texto libre (solo funciona si hay una conversación abierta en las últimas 24 h).
            string texto = $"🐾 *Tu Partner Peludo*\nTu código de verificación es: *{codigo}*\n\nNo compartas este código con nadie.";
            var resultado = await EnviarMensajeAsync(telefono, texto);

            return resultado.Sent == true
                ? new CodigoValidacionResult(1, "Código enviado a tu WhatsApp correctamente.")
                : new CodigoValidacionResult(0, "No pudimos enviar el código por WhatsApp. Verifica el número e intenta nuevamente.");
        }

        public async Task<WhatsappResponse> EnviarMensajeAsync(string telefono, string mensaje)
        {
            if (!EstaConfigurado)
                return new WhatsappResponse { Sent = false, Message = "WhatsApp no configurado." };

            var payload = new
            {
                messaging_product = "whatsapp",
                to = NormalizarTelefono(telefono, _settings.CodigoPais),
                type = "text",
                text = new { body = mensaje }
            };

            try
            {
                var (ok, body) = await EnviarAMetaAsync(payload);
                return new WhatsappResponse { Sent = ok, Message = ok ? "Enviado" : body };
            }
            catch (Exception ex)
            {
                _logger.LogError(ex, "Error enviando mensaje de WhatsApp");
                return new WhatsappResponse { Sent = false, Message = ex.Message };
            }
        }

        public async Task<bool> EnviarCodigoOtpAsync(string telefonoDestino, string codigo)
        {
            if (!EstaConfigurado) return false;

            var payload = new
            {
                messaging_product = "whatsapp",
                recipient_type = "individual",
                to = NormalizarTelefono(telefonoDestino, _settings.CodigoPais),
                type = "template",
                template = new
                {
                    name = _settings.PlantillaOtp,
                    // Debe coincidir exactamente con el idioma de la plantilla aprobada en Meta
                    language = new { code = _settings.IdiomaPlantilla },
                    components = new object[]
                    {
                        new
                        {
                            type = "body",
                            parameters = new object[] { new { type = "text", text = codigo } }
                        },
                        new
                        {
                            type = "button",
                            sub_type = "url", // Meta exige "url" incluso para el botón "Copiar código"
                            index = "0",
                            parameters = new object[] { new { type = "text", text = codigo } }
                        }
                    }
                }
            };

            try
            {
                var (ok, body) = await EnviarAMetaAsync(payload);
                if (!ok) _logger.LogWarning("Meta rechazó el envío de la plantilla OTP: {Respuesta}", body);
                return ok;
            }
            catch (Exception ex)
            {
                _logger.LogError(ex, "Error enviando plantilla OTP de WhatsApp");
                return false;
            }
        }

        public async Task<bool> ResponderAsync(string waId, string mensaje)
        {
            if (!EstaConfigurado || string.IsNullOrWhiteSpace(waId)) return false;
            var payload = new
            {
                messaging_product = "whatsapp",
                recipient_type = "individual",
                to = new string(waId.Where(char.IsDigit).ToArray()),
                type = "text",
                text = new { body = mensaje }
            };
            try
            {
                var (ok, body) = await EnviarAMetaAsync(payload);
                if (!ok) _logger.LogWarning("Meta rechazó la respuesta de WhatsApp: {Respuesta}", body);
                return ok;
            }
            catch (Exception ex)
            {
                _logger.LogError(ex, "Error respondiendo por WhatsApp");
                return false;
            }
        }

        private async Task<(bool ok, string body)> EnviarAMetaAsync(object payload)
        {
            using var request = new HttpRequestMessage(HttpMethod.Post, UrlMensajes);
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", _settings.AccessToken);
            request.Content = new StringContent(JsonSerializer.Serialize(payload), Encoding.UTF8, "application/json");

            using var response = await _httpClient.SendAsync(request);
            string body = await response.Content.ReadAsStringAsync();
            return (response.IsSuccessStatusCode, body);
        }
    }
}
