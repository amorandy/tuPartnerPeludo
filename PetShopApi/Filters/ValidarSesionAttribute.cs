using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Filters;
using PetShopApi.DAL;

public class ValidarSesionAttribute : ActionFilterAttribute
{
    public string? RolRequerido { get; set; } = null;

    private static readonly HashSet<string> RutasPublicas = new(StringComparer.OrdinalIgnoreCase)
    {
        "/api/usuarios/login",
        "/api/usuarios/registrar",
        "/api/usuarios/verificar-codigo",
        "/api/usuarios/confirmar"
    };

    private readonly UsuarioDAL _usuarioDAL;

    public ValidarSesionAttribute(UsuarioDAL usuarioDAL, string? rolRequerido = null)
    {
        _usuarioDAL = usuarioDAL;
        RolRequerido = rolRequerido;
    }
    public override async Task OnActionExecutionAsync(ActionExecutingContext context, ActionExecutionDelegate next)
    {
        if (context.HttpContext.Request.Method == "OPTIONS")
        {
            await next();
            return;
        }

        var path = (context.HttpContext.Request.Path.Value ?? string.Empty).TrimEnd('/');

        // Comparación exacta: con Contains() rutas como "/verificar-codigo-whatsapp"
        // quedaban públicas por accidente.
        bool esRutaPublica = RutasPublicas.Contains(path);

        bool tieneAllowAnonymous = context.ActionDescriptor.EndpointMetadata.Any(m => m is AllowAnonymousAttribute);

        if (esRutaPublica || tieneAllowAnonymous)
        {
            await next();
            return;
        }

        var authHeader = context.HttpContext.Request.Headers["Authorization"].ToString();

        if (string.IsNullOrEmpty(authHeader) || !authHeader.StartsWith("Bearer "))
        {
            context.Result = new UnauthorizedResult();
            return;
        }

        string token = authHeader.Substring(7);

        var usuario = await _usuarioDAL.ObtenerUsuarioPorToken(token);

        if (usuario == null)
        {
            context.Result = new UnauthorizedResult();
            return;
        }

        if (!string.IsNullOrEmpty(RolRequerido))
        {
            if (usuario.Rol == null || !usuario.Rol.Trim().Equals(RolRequerido.Trim(), StringComparison.OrdinalIgnoreCase))
            {
                // ForbidResult requiere un esquema de autenticación registrado (no lo hay) y
                // terminaba en error 500; se responde 403 directamente.
                context.Result = new ObjectResult(new { codigo = 0, mensaje = "No tienes permisos para esta acción." })
                {
                    StatusCode = StatusCodes.Status403Forbidden
                };
                return;
            }
        }

        context.HttpContext.Items["Usuario"] = usuario;

        await next();
    }
}