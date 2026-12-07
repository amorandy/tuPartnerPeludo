using PetShopApi.DAL;
using PetShopApi.Models;
using PetShopApi.Services;

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddCors(options =>
{
    options.AddPolicy("PublicPolicy", policy =>
    {
        policy.AllowAnyOrigin()
              .AllowAnyHeader()
              .AllowAnyMethod();
    });
});

builder.Services.AddControllers(options =>
{
    options.Filters.Add<ValidarSesionAttribute>();
});
builder.Services.AddEndpointsApiExplorer();
builder.Services.AddSwaggerGen(c =>
{
    c.ResolveConflictingActions(apiDescriptions => apiDescriptions.First());
});

builder.Services.AddScoped<ConexionFll>();
builder.Services.AddScoped<UsuarioDAL>();
builder.Services.AddScoped<EmailService>();
builder.Services.AddScoped<MetodosRecuperacionDal>();
builder.Services.AddScoped<ProductosDal>();
builder.Services.AddScoped<PedidosDAL>();
builder.Services.AddScoped<ValidarSesionAttribute>();

builder.Services.Configure<WhatsappSettings>(builder.Configuration.GetSection("WhatsappSettings"));
builder.Services.AddHttpClient<IWhatsappService, WhatsappService>(client =>
{
    client.Timeout = TimeSpan.FromSeconds(15);
});
builder.Services.AddHttpClient<GoogleTokenValidator>(client =>
{
    client.Timeout = TimeSpan.FromSeconds(10);
});
builder.Services.AddMemoryCache();
builder.Services.AddSingleton<VerificacionTelefonoService>();
builder.Services.AddSingleton<VerificacionWhatsappEntranteService>();
builder.Services.AddHttpClient("reenvio-webhook", client => client.Timeout = TimeSpan.FromSeconds(10));

var app = builder.Build();

app.UseRouting();             
app.UseCors("PublicPolicy");  

app.UseSwagger();
app.UseSwaggerUI(c =>
{
    c.SwaggerEndpoint("/swagger/v1/swagger.json", "PetShop API V1");
    c.RoutePrefix = string.Empty;
});

app.UseAuthentication();
app.UseAuthorization();
app.MapControllers();

app.Run();
