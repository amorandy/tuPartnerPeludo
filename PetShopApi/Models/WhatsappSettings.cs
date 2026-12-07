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
    }
}
