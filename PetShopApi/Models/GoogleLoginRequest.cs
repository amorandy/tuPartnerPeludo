namespace PetShopApi.Models
{
    public class GoogleLoginRequest
    {
        /// <summary>ID token (JWT) entregado por Google Identity Services. Es lo único confiable.</summary>
        public string? Credential { get; set; }
        // Email/Nombre/Foto se mantienen por compatibilidad, pero la API usa los datos del token verificado.
        public string? Email { get; set; }
        public string? Nombre { get; set; }
        public string? Foto { get; set; }
    }
}
