using System.Text.Json;
using System.Text.Json.Serialization;

namespace PetShopApi.Services
{
    public record GoogleUsuarioVerificado(string Email, string Nombre, string? Foto);

    /// <summary>
    /// Verifica con Google el ID token recibido del botón "Iniciar sesión con Google".
    /// Comprueba firma/expiración (lo hace el endpoint tokeninfo de Google), que el token
    /// fue emitido para NUESTRO Client ID y que el correo está verificado.
    /// </summary>
    public class GoogleTokenValidator
    {
        private readonly HttpClient _httpClient;
        private readonly string _clientId;
        private readonly ILogger<GoogleTokenValidator> _logger;

        public GoogleTokenValidator(HttpClient httpClient, IConfiguration configuration, ILogger<GoogleTokenValidator> logger)
        {
            _httpClient = httpClient;
            _clientId = configuration["GoogleAuth:ClientId"] ?? string.Empty;
            _logger = logger;
        }

        private sealed class TokenInfo
        {
            [JsonPropertyName("aud")] public string? Aud { get; set; }
            [JsonPropertyName("iss")] public string? Iss { get; set; }
            [JsonPropertyName("email")] public string? Email { get; set; }
            [JsonPropertyName("email_verified")] public string? EmailVerified { get; set; }
            [JsonPropertyName("name")] public string? Name { get; set; }
            [JsonPropertyName("picture")] public string? Picture { get; set; }
        }

        public async Task<GoogleUsuarioVerificado?> ValidarAsync(string? idToken)
        {
            if (string.IsNullOrWhiteSpace(idToken) || string.IsNullOrWhiteSpace(_clientId))
            {
                if (string.IsNullOrWhiteSpace(_clientId))
                    _logger.LogError("GoogleAuth:ClientId no está configurado.");
                return null;
            }

            try
            {
                using var response = await _httpClient.GetAsync(
                    "https://oauth2.googleapis.com/tokeninfo?id_token=" + Uri.EscapeDataString(idToken));
                if (!response.IsSuccessStatusCode) return null;

                var info = JsonSerializer.Deserialize<TokenInfo>(await response.Content.ReadAsStringAsync());
                if (info == null) return null;

                bool emisorValido = info.Iss == "accounts.google.com" || info.Iss == "https://accounts.google.com";
                bool audienciaValida = string.Equals(info.Aud, _clientId, StringComparison.Ordinal);
                bool correoVerificado = string.Equals(info.EmailVerified, "true", StringComparison.OrdinalIgnoreCase);

                if (!emisorValido || !audienciaValida || !correoVerificado || string.IsNullOrWhiteSpace(info.Email))
                {
                    _logger.LogWarning("Token de Google rechazado (iss={Iss}, aud válido={Aud}, verificado={Ver}).",
                        info.Iss, audienciaValida, correoVerificado);
                    return null;
                }

                string nombre = string.IsNullOrWhiteSpace(info.Name) ? info.Email.Split('@')[0] : info.Name;
                return new GoogleUsuarioVerificado(info.Email.Trim().ToLowerInvariant(), nombre.Trim(), info.Picture);
            }
            catch (Exception ex)
            {
                _logger.LogError(ex, "Error verificando el token de Google.");
                return null;
            }
        }
    }
}
