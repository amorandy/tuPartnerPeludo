using Microsoft.Extensions.Caching.Memory;
using System.Security.Cryptography;
using System.Text.RegularExpressions;

namespace PetShopApi.Services
{
    /// <summary>
    /// Verificación de teléfono "iniciada por el cliente" (gratuita):
    ///   1. La API genera un código (TPP-123456) para el usuario.
    ///   2. El cliente lo envía por WhatsApp al número de la tienda (enlace wa.me).
    ///   3. El webhook de Meta trae el número REAL del remitente; si el código
    ///      coincide, ese número queda verificado en la cuenta.
    /// No requiere plantillas ni método de pago: los mensajes entrantes son gratis
    /// y la respuesta se envía dentro de la ventana de atención de 24 h.
    /// Los códigos viven en memoria (15 min): si la API se reinicia, se pide otro.
    /// </summary>
    public class VerificacionWhatsappEntranteService
    {
        public static readonly TimeSpan Vigencia = TimeSpan.FromMinutes(15);
        private static readonly TimeSpan MinimoRestanteParaReusar = TimeSpan.FromMinutes(3);
        private static readonly Regex PatronCodigo = new(@"\bTPP[\s\-_]?(\d{6})\b", RegexOptions.IgnoreCase | RegexOptions.Compiled);

        private readonly IMemoryCache _cache;
        private readonly object _bloqueo = new();

        public VerificacionWhatsappEntranteService(IMemoryCache cache) => _cache = cache;

        public sealed class EstadoVerificacion
        {
            public required string Codigo { get; init; }
            public DateTime ExpiraUtc { get; init; }
            public bool Verificado { get; set; }
            public string? Telefono { get; set; }
            public string? Error { get; set; }
        }

        private static string ClaveUsuario(int usuarioId) => $"wsp-entrante:usuario:{usuarioId}";
        private static string ClaveCodigo(string codigo) => $"wsp-entrante:codigo:{codigo}";

        /// <summary>Código vigente del usuario (o uno nuevo). Formato "TPP-123456".</summary>
        public EstadoVerificacion Iniciar(int usuarioId)
        {
            lock (_bloqueo)
            {
                if (_cache.TryGetValue(ClaveUsuario(usuarioId), out EstadoVerificacion? actual) && actual != null
                    && !actual.Verificado && actual.Error == null
                    && actual.ExpiraUtc - DateTime.UtcNow > MinimoRestanteParaReusar)
                {
                    return actual; // reabrir la ventana no invalida el mensaje que ya está escribiendo
                }

                if (actual != null) _cache.Remove(ClaveCodigo(actual.Codigo));

                string codigo;
                do
                {
                    codigo = "TPP-" + RandomNumberGenerator.GetInt32(0, 1_000_000).ToString("D6");
                } while (_cache.TryGetValue(ClaveCodigo(codigo), out _));

                var estado = new EstadoVerificacion { Codigo = codigo, ExpiraUtc = DateTime.UtcNow + Vigencia };
                _cache.Set(ClaveUsuario(usuarioId), estado, Vigencia + TimeSpan.FromMinutes(5));
                _cache.Set(ClaveCodigo(codigo), usuarioId, Vigencia);
                return estado;
            }
        }

        public EstadoVerificacion? ObtenerEstado(int usuarioId) =>
            _cache.TryGetValue(ClaveUsuario(usuarioId), out EstadoVerificacion? e) ? e : null;

        /// <summary>Busca un código TPP-###### dentro del texto recibido.</summary>
        public static string? ExtraerCodigo(string? texto)
        {
            var m = PatronCodigo.Match(texto ?? string.Empty);
            return m.Success ? "TPP-" + m.Groups[1].Value : null;
        }

        /// <summary>Usa el código (un solo uso). Devuelve el usuario dueño o null si no existe/expiró.</summary>
        public int? Consumir(string codigo)
        {
            lock (_bloqueo)
            {
                if (!_cache.TryGetValue(ClaveCodigo(codigo), out int usuarioId)) return null;
                _cache.Remove(ClaveCodigo(codigo));
                var estado = ObtenerEstado(usuarioId);
                if (estado == null || estado.Codigo != codigo || DateTime.UtcNow > estado.ExpiraUtc) return null;
                return usuarioId;
            }
        }

        public void MarcarVerificado(int usuarioId, string telefono)
        {
            var e = ObtenerEstado(usuarioId);
            if (e != null) { e.Verificado = true; e.Telefono = telefono; e.Error = null; }
        }

        public void MarcarError(int usuarioId, string mensaje)
        {
            var e = ObtenerEstado(usuarioId);
            if (e != null) e.Error = mensaje;
        }

        /// <summary>
        /// Teléfono tal como se guarda en Usuarios: celulares chilenos con 9 dígitos
        /// (igual que el registro); otros países con su código internacional.
        /// </summary>
        public static string TelefonoParaGuardar(string waId)
        {
            string d = new string((waId ?? string.Empty).Where(char.IsDigit).ToArray());
            return d.StartsWith("56") && d.Length == 11 ? d[2..] : d;
        }
    }
}
