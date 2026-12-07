using Microsoft.AspNetCore.Mvc;
using PetShopApi.Mmodels;

/// <summary>
/// Utilidades para leer el usuario autenticado que deja <see cref="ValidarSesionAttribute"/>
/// en HttpContext.Items y comprobar que solo accede a sus propios datos.
/// </summary>
public static class SesionExtensions
{
    public static Usuario? UsuarioActual(this ControllerBase controller) =>
        controller.HttpContext.Items["Usuario"] as Usuario;

    public static bool EsAdmin(this ControllerBase controller) =>
        string.Equals(controller.UsuarioActual()?.Rol?.Trim(), "admin", StringComparison.OrdinalIgnoreCase);

    /// <summary>
    /// True si el usuario autenticado es el dueño del recurso o es administrador.
    /// </summary>
    public static bool PuedeAccederA(this ControllerBase controller, int usuarioId)
    {
        var usuario = controller.UsuarioActual();
        if (usuario?.UsuarioID == null) return false;
        return usuario.UsuarioID == usuarioId || controller.EsAdmin();
    }

    public static ObjectResult AccesoDenegado(this ControllerBase controller) =>
        controller.StatusCode(StatusCodes.Status403Forbidden,
            new { codigo = 0, mensaje = "No tienes permiso para acceder a este recurso." });
}
