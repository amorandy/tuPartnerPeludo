using Microsoft.Extensions.Caching.Memory;
using System.Security.Cryptography;

namespace PetShopApi.Services
{
    public enum ResultadoVerificacion
    {
        Valido,
        Incorrecto,
        Expirado,
        DemasiadosIntentos
    }

    /// <summary>
    /// Gestiona los códigos OTP para verificar teléfonos por WhatsApp:
    /// - el código queda asociado al número al que se envió (no se puede usar para otro número),
    /// - expira a los 10 minutos,
    /// - admite un máximo de 5 intentos fallidos,
    /// - limita los reenvíos a uno cada 60 segundos.
    /// </summary>
    public class VerificacionTelefonoService
    {
        private static readonly TimeSpan Vigencia = TimeSpan.FromMinutes(10);
        private static readonly TimeSpan EsperaReenvio = TimeSpan.FromSeconds(60);
        private const int MaxIntentos = 5;

        private readonly IMemoryCache _cache;

        public VerificacionTelefonoService(IMemoryCache cache)
        {
            _cache = cache;
        }

        private sealed class CodigoPendiente
        {
            public required string Codigo { get; init; }
            public required string Telefono { get; init; }
            public DateTime ExpiraUtc { get; init; }
            public DateTime GeneradoUtc { get; init; }
            public int Intentos { get; set; }
        }

        private static string Clave(int usuarioId) => $"otp-telefono:{usuarioId}";

        /// <summary>Segundos que faltan para poder pedir otro código (0 si ya se puede).</summary>
        public int SegundosParaReenviar(int usuarioId)
        {
            if (_cache.TryGetValue(Clave(usuarioId), out CodigoPendiente? pendiente) && pendiente != null)
            {
                var restante = pendiente.GeneradoUtc + EsperaReenvio - DateTime.UtcNow;
                return restante > TimeSpan.Zero ? (int)Math.Ceiling(restante.TotalSeconds) : 0;
            }
            return 0;
        }

        public string GenerarCodigo(int usuarioId, string telefono)
        {
            string codigo = RandomNumberGenerator.GetInt32(0, 1_000_000).ToString("D6");
            var ahora = DateTime.UtcNow;
            _cache.Set(Clave(usuarioId), new CodigoPendiente
            {
                Codigo = codigo,
                Telefono = telefono,
                GeneradoUtc = ahora,
                ExpiraUtc = ahora + Vigencia
            }, Vigencia);
            return codigo;
        }

        public void Descartar(int usuarioId) => _cache.Remove(Clave(usuarioId));

        public (ResultadoVerificacion resultado, string? telefono) Validar(int usuarioId, string codigo)
        {
            if (!_cache.TryGetValue(Clave(usuarioId), out CodigoPendiente? pendiente) || pendiente == null)
                return (ResultadoVerificacion.Expirado, null);

            if (DateTime.UtcNow > pendiente.ExpiraUtc)
            {
                Descartar(usuarioId);
                return (ResultadoVerificacion.Expirado, null);
            }

            if (pendiente.Intentos >= MaxIntentos)
            {
                Descartar(usuarioId);
                return (ResultadoVerificacion.DemasiadosIntentos, null);
            }

            bool coincide = CryptographicOperations.FixedTimeEquals(
                System.Text.Encoding.UTF8.GetBytes(pendiente.Codigo),
                System.Text.Encoding.UTF8.GetBytes((codigo ?? string.Empty).Trim()));

            if (!coincide)
            {
                pendiente.Intentos++;
                return (ResultadoVerificacion.Incorrecto, null);
            }

            Descartar(usuarioId);
            return (ResultadoVerificacion.Valido, pendiente.Telefono);
        }
    }
}
