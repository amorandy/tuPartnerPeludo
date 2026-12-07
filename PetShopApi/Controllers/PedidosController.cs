using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using PetShopApi.DAL;
using PetShopApi.Models;
using PetShopApi.Services;

namespace PetShopApi.Controllers
{
    [ApiController]
    [Route("api/[controller]")]
    // Todas las operaciones de carrito/pedidos requieren sesión (ValidarSesionAttribute global).
    // Antes [AllowAnonymous] permitía ver carritos/pedidos ajenos y cambiar estados sin login.
    public class PedidosController : ControllerBase
    {
        private readonly PedidosDAL _pedidoDAL;
        private readonly EmailService _emailService;

        public PedidosController(PedidosDAL pedidoDAL, EmailService emailService)
        {
            _pedidoDAL = pedidoDAL;
            _emailService = emailService;
        }

        // Deben coincidir con la validación de sp_ActualizarEstadoPedido.
        private static readonly string[] EstadosPermitidos = { "Pendiente", "Procesando", "Enviado", "Entregado", "Cancelado" };

        private bool PuedeModificarItemCarrito(int carritoId)
        {
            var usuario = this.UsuarioActual();
            if (usuario?.UsuarioID == null) return false;
            return this.EsAdmin() || _pedidoDAL.ItemCarritoPerteneceAUsuario(carritoId, usuario.UsuarioID.Value);
        }

        [HttpGet("carrito/{usuarioId}")]
        public IActionResult ObtenerCarrito(int usuarioId)
        {
            if (!this.PuedeAccederA(usuarioId)) return this.AccesoDenegado();
            try
            {
                const decimal IMPUESTO_TASA = 0.19m;

                var (salida, listaCarrito) = _pedidoDAL.ObtenerCarritoPorUsuario(usuarioId);

                if (salida.Codigo == -1) return StatusCode(500, salida);

                if (listaCarrito == null || listaCarrito.Count == 0)
                {
                    return Ok(new { Items = new List<object>(), Subtotal = 0, Impuesto = 0, Total = 0, salida });
                }

                decimal totalFinal = listaCarrito.Sum(d => d.Cantidad * d.PrecioUnitario);

                decimal subtotalNeto = Math.Round(totalFinal / (1 + IMPUESTO_TASA), 0);

                decimal montoImpuesto = totalFinal - subtotalNeto;

                return Ok(new
                {
                    salida,
                    subtotal = subtotalNeto,
                    impuesto = montoImpuesto,
                    total = totalFinal,
                    Items = listaCarrito
                });
            }
            catch (Exception ex)
            {
                return StatusCode(500, new { codigo = -1, mensaje = ex.Message });
            }
        }

        [HttpPost("agregar")]
        public IActionResult AgregarAlCarrito([FromBody] AgregarCarritoRequest request)
        {
            if (!this.PuedeAccederA(request.UsuarioID)) return this.AccesoDenegado();
            if (request.Cantidad < 1)
                return BadRequest(new { codigo = 0, mensaje = "La cantidad debe ser mayor a 0." });
            try
            {
                var salida = _pedidoDAL.AgregarAlCarrito(request);

                if (salida.Codigo == 1)
                    return Ok(salida);
                else
                    return BadRequest(salida);
            }
            catch (Exception ex)
            {
                return StatusCode(500, new { codigo = -1, mensaje = ex.Message });
            }
        }
        [HttpDelete("eliminar/{detalleId}")]
        public IActionResult EliminarDelCarrito(int detalleId)
        {
            if (!PuedeModificarItemCarrito(detalleId)) return this.AccesoDenegado();
            try
            {
                var salida = _pedidoDAL.EliminarDelCarrito(detalleId);

                if (salida.Codigo == 1)
                    return Ok(salida);
                else
                    return BadRequest(salida);
            }
            catch (Exception ex)
            {
                return StatusCode(500, new { codigo = -1, mensaje = ex.Message });
            }
        }
        [HttpGet("detalle/{pedidoId}")]
        public IActionResult ObtenerDetalle(int pedidoId)
        {
            try
            {
                var (salida, pedido) = _pedidoDAL.ObtenerDetallePedidoAdmin(pedidoId);

                if (salida.Codigo == 1 && pedido != null)
                {
                    // Solo el dueño o un admin pueden ver el detalle (requiere la migración del SP;
                    // sin ella UsuarioID llega en 0 y se mantiene el comportamiento anterior).
                    if (pedido.UsuarioID > 0 && !this.PuedeAccederA(pedido.UsuarioID))
                        return this.AccesoDenegado();
                    return Ok(new { salida, pedido });
                }

                return BadRequest(salida);
            }
            catch (Exception ex)
            {
                return StatusCode(500, new SalidaMod { Codigo = -1, Mensaje = ex.Message });
            }
        }
        [HttpGet("todos")]
        [TypeFilter(typeof(ValidarSesionAttribute), Arguments = new object[] { "Admin" })]
        public IActionResult ObtenerTodos()
        {
            try
            {
                var (salida, pedidos) = _pedidoDAL.ObtenerTodosLosPedidos();

                if (salida.Codigo == 1)
                {
                    return Ok(new { codigo = 1, pedidos = pedidos });
                }
                else
                {
                    return BadRequest(new { codigo = salida.Codigo, mensaje = salida.Mensaje });
                }
            }
            catch (Exception ex)
            {
                return StatusCode(500, new { codigo = -1, mensaje = ex.Message });
            }
        }
        [HttpGet("usuario/{usuarioId}")]
        public IActionResult ObtenerPorUsuario(int usuarioId)
        {
            if (!this.PuedeAccederA(usuarioId)) return this.AccesoDenegado();
            try
            {
                var (salida, pedidos) = _pedidoDAL.ObtenerPedidosPorUsuario(usuarioId);

                if (salida.Codigo == 1)
                {
                    return Ok(pedidos);
                }
                else
                {
                    return BadRequest(new { codigo = salida.Codigo, mensaje = salida.Mensaje });
                }
            }
            catch (Exception ex)
            {
                return StatusCode(500, new { codigo = -1, mensaje = ex.Message });
            }
        }
        [HttpPut("actualizar-estado")]
        [TypeFilter(typeof(ValidarSesionAttribute), Arguments = new object[] { "Admin" })]
        public IActionResult ActualizarEstado([FromBody] ActualizarEstadoRequest request)
        {
            if (!EstadosPermitidos.Contains(request.Estado ?? string.Empty))
                return BadRequest(new { codigo = 0, mensaje = "Estado no válido. Usa: " + string.Join(", ", EstadosPermitidos) + "." });
            try
            {
                var salida = _pedidoDAL.ActualizarEstadoPedido(request.PedidoID, request.Estado!);

                if (salida.Codigo == 1)
                {
                    return Ok(salida);
                }
                else
                {
                    return BadRequest(salida);
                }
            }
            catch (Exception ex)
            {
                return StatusCode(500, new { codigo = -1, mensaje = ex.Message });
            }
        }
        [HttpPut("actualizar-cantidad")]
        public IActionResult ActualizarCantidad([FromBody] ActualizarCantidadRequest request)
        {
            try
            {
                if (request.Cantidad < 1)
                {
                    return BadRequest(new { codigo = 0, mensaje = "La cantidad debe ser mayor a 0." });
                }
                if (!PuedeModificarItemCarrito(request.DetalleID)) return this.AccesoDenegado();

                var salida = _pedidoDAL.ActualizarCantidad(request.DetalleID, request.Cantidad);

                if (salida.Codigo == 1)
                    return Ok(salida);
                else
                    return BadRequest(salida);
            }
            catch (Exception ex)
            {
                return StatusCode(500, new { codigo = -1, mensaje = ex.Message });
            }
        }
        [HttpPost("procesar-checkout")]
        public async Task<IActionResult> ProcesarCheckout([FromBody] CheckoutRequest request)
        {
            if (!this.PuedeAccederA(request.UsuarioID)) return this.AccesoDenegado();
            if (string.IsNullOrWhiteSpace(request.MetodoPago))
            {
                return BadRequest(new SalidaMod { Codigo = 0, Mensaje = "El método de pago es obligatorio." });
            }

            var salida = _pedidoDAL.ProcesarCheckout(request.UsuarioID, request.DireccionID, request.MetodoPago);

            if (salida.Codigo == 1 && salida.Id.HasValue)
            {
                int nuevoPedidoId = salida.Id.Value;

                var (salidaDetalle, pedidoCompleto) = _pedidoDAL.ObtenerDetallePedidoAdmin(nuevoPedidoId);

                if (salidaDetalle.Codigo == 1 && pedidoCompleto != null)
                {
                    try
                    {
                        await _emailService.EnviarReciboCompra(pedidoCompleto.ClienteEmail, pedidoCompleto);
                    }
                    catch (Exception)
                    {
                        // Silenciamos el error del correo para no detener la compra
                    }

                    // Devolvemos el modelo estándar SalidaMod
                    salida.Data = pedidoCompleto;
                    salida.Mensaje = "Pedido generado con éxito";
                    return Ok(salida);
                }
            }

            return BadRequest(salida);
        }
    }
}
