using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using PetShopApi.DAL;
using PetShopApi.Models;
using CloudinaryDotNet;
using CloudinaryDotNet.Actions;
using Microsoft.AspNetCore.Http.HttpResults;

[ApiController]
[Route("api/[controller]")]
// El catálogo es público, pero crear/editar/eliminar productos requiere sesión de administrador.
// (Antes [AllowAnonymous] a nivel de clase dejaba estas operaciones abiertas a cualquiera.)
public class ProductosController : ControllerBase
{
    private readonly ProductosDal _productosDAL;
    private readonly IWebHostEnvironment _env;
    private readonly Cloudinary _cloudinary;
    private readonly IConfiguration _configuration;
    private readonly string _cloudName;
    private readonly string _apiKey;
    private readonly string _apiSecret;
    public ProductosController(ProductosDal productosDAL, IWebHostEnvironment env, IConfiguration configuration)
    {
        _productosDAL = productosDAL;
        _env = env;
        _configuration = configuration;
        _cloudName = _configuration["Cloudinary:CLOUD_NAME"] ?? "";
        _apiKey = _configuration["Cloudinary:API_KEY"] ?? "";
        _apiSecret = _configuration["Cloudinary:API_SECRET"] ?? "";

        Account account = new Account(_cloudName, _apiKey, _apiSecret);
        _cloudinary = new Cloudinary(account);
    }
    [HttpGet]
    [AllowAnonymous]
    public IActionResult Get()
    {
        var (salida, productos) = _productosDAL.ObtenerProductos();
        return Ok(new { salida, productos });
    }
    [HttpPut("actualizar/{id}")]
    [TypeFilter(typeof(ValidarSesionAttribute), Arguments = new object[] { "Admin" })]
    public async Task<IActionResult> Actualizar(int id, [FromForm] ProductosMod producto)
    {
        try
        {
            string? errorValidacion = ValidarProducto(producto);
            if (errorValidacion != null) return Ok(new { codigo = 0, mensaje = errorValidacion });

            string urlImagenFinal = producto.UrlImagen ?? string.Empty;

            var archivo = Request.Form.Files.FirstOrDefault();
            if (archivo != null && archivo.Length > 0)
            {
                using var stream = archivo.OpenReadStream();
                var uploadParams = new ImageUploadParams()
                {
                    File = new FileDescription(archivo.FileName, stream),
                    Folder = "productos"
                };

                var uploadResult = await _cloudinary.UploadAsync(uploadParams);
                if (uploadResult.Error != null)
                    return Ok(new { codigo = -1, mensaje = "Error al subir la imagen: " + uploadResult.Error.Message });
                urlImagenFinal = uploadResult.SecureUrl.ToString();
            }
            else
            {
                var respuestaBusqueda = _productosDAL.ObtenerProductoPorId(id);
                urlImagenFinal = respuestaBusqueda.Item2.UrlImagen ?? string.Empty;
            }

            var productoActualizado = new ProductosMod
            {
                Id = id,
                Nombre = producto.Nombre,
                Precio = producto.Precio,
                Descripcion = producto.Descripcion,
                Stock = producto.Stock,
                UrlImagen = urlImagenFinal
            };

            _productosDAL.ActualizarProducto(id, productoActualizado);
            return Ok(new { codigo = 1, mensaje = "Producto actualizado correctamente" });
        }
        catch (Exception ex)
        {
            return Ok(new { codigo = -1, mensaje = "Error: " + ex.Message });
        }
    }
    [HttpPost]
    [TypeFilter(typeof(ValidarSesionAttribute), Arguments = new object[] { "Admin" })]
    public async Task<IActionResult> GuardarProducto([FromForm] ProductosMod producto)
    {
        try
        {
            string? errorValidacion = ValidarProducto(producto);
            if (errorValidacion != null) return Ok(new { codigo = 0, mensaje = errorValidacion });

            var archivo = Request.Form.Files.FirstOrDefault();
            if (archivo == null || archivo.Length == 0)
                return Ok(new { codigo = 0, mensaje = "Se requiere la imagen del producto." });

            using var stream = archivo.OpenReadStream();
            var uploadParams = new ImageUploadParams()
            {
                File = new FileDescription(archivo.FileName, stream),
                Folder = "productos"
            };

            var uploadResult = await _cloudinary.UploadAsync(uploadParams);
            if (uploadResult.Error != null)
                return Ok(new { codigo = -1, mensaje = "Error al subir la imagen: " + uploadResult.Error.Message });

            string urlGuardada = uploadResult.SecureUrl.ToString();

            var productoNuevo = new ProductosMod
            {
                Nombre = producto.Nombre,
                Precio = producto.Precio,
                Descripcion = producto.Descripcion,
                Stock = producto.Stock,
                UrlImagen = urlGuardada
            };

            _productosDAL.GuardarProducto(productoNuevo);

            return Ok(new { codigo = 1, mensaje = "Producto guardado con éxito", url = urlGuardada });
        }
        catch (Exception ex)
        {
            return Ok(new { codigo = -1, mensaje = ex.Message });
        }
    }
    private static string? ValidarProducto(ProductosMod producto)
    {
        if (string.IsNullOrWhiteSpace(producto.Nombre)) return "El nombre del producto es obligatorio.";
        if (producto.Precio <= 0) return "El precio debe ser mayor a 0.";
        if (producto.Stock < 0) return "El stock no puede ser negativo.";
        return null;
    }

    [HttpPost("eliminar")]
    [TypeFilter(typeof(ValidarSesionAttribute), Arguments = new object[] { "Admin" })]
    public async Task<IActionResult> EliminarProducto([FromForm] int id)
    {
        try
        {
            var respuesta = await Task.Run(() => _productosDAL.EliminarProducto(id));
            return Ok(respuesta);
        }
        catch (Exception ex)
        {
            return Ok(new { codigo = -1, mensaje = ex.Message });
        }
    }
}
