namespace PetShopApi.Models
{
    public class WhatsappSettings
    {
        public string? InstanceId { get; set; }
        public string? Token { get; set; }
        public string? BaseUrl { get; set; }
        public string PhoneNumberId { get; set; } = string.Empty;
        public string AccessToken { get; set; } = string.Empty;
        public string ApiVersion { get; set; } = "v21.0";
        public string PlantillaOtp { get; set; } = "codigo_verificacion";
        public string IdiomaPlantilla { get; set; } = "es_CL";
        public string CodigoPais { get; set; } = "56";

        // --- Verificación iniciada por el cliente (webhook) ---

        /// <summary>Número de WhatsApp de la tienda en formato internacional sin '+' (ej. 56948088508). Se usa en el enlace wa.me.</summary>
        public string NumeroWhatsapp { get; set; } = string.Empty;

        /// <summary>Texto libre que se escribe también en Meta al registrar el webhook (hub.verify_token). Configurar en Render.</summary>
        public string WebhookVerifyToken { get; set; } = string.Empty;

        /// <summary>"Clave secreta de la app" de Meta: valida la firma X-Hub-Signature-256 de cada aviso. Configurar en Render.</summary>
        public string AppSecret { get; set; } = string.Empty;

        /// <summary>
        /// Opcional: URL a la que se reenvía cada aviso recibido (por ejemplo, el webhook del CRM
        /// que usa el mismo número). Se reenvía el cuerpo original con su firma.
        /// </summary>
        public string ReenviarWebhookA { get; set; } = string.Empty;
    }
}
