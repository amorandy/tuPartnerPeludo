-- =====================================================================
-- 00 - VERIFICACIONES PREVIAS (solo lectura, no modifica nada)
--
-- Ejecutar en CADA ambiente (local y producción) ANTES de los scripts 01/02.
-- Cada consulta debería devolver 0 filas. Si alguna devuelve filas, esos
-- datos impedirían crear las claves foráneas / restricciones: corrígelos
-- primero (al final hay sugerencias de limpieza, comentadas).
-- =====================================================================

-- 1) [SOLO LOCAL] Productos con Id repetido (local no tiene PRIMARY KEY en Productos)
SELECT Id, COUNT(*) AS Repeticiones
FROM Productos
GROUP BY Id
HAVING COUNT(*) > 1;

-- 2) Filas del carrito sin usuario/producto o que apuntan a registros inexistentes
SELECT c.*
FROM Carrito c
LEFT JOIN Usuarios u  ON u.UsuarioID = c.UsuarioId
LEFT JOIN Productos p ON p.Id = c.ProductoId
WHERE c.UsuarioId IS NULL OR c.ProductoId IS NULL
   OR u.UsuarioID IS NULL OR p.Id IS NULL;

-- 3) Mismo producto repetido en el carrito de un usuario
SELECT UsuarioId, ProductoId, COUNT(*) AS Filas
FROM Carrito
GROUP BY UsuarioId, ProductoId
HAVING COUNT(*) > 1;

-- 4) Detalles de pedido que apuntan a productos o pedidos inexistentes
SELECT d.*
FROM Detalle_Pedidos d
LEFT JOIN Productos p ON p.Id = d.ProductoID
LEFT JOIN Pedidos pe  ON pe.PedidoID = d.PedidoID
WHERE p.Id IS NULL OR pe.PedidoID IS NULL;

-- 5) Valores que violarían las nuevas restricciones CHECK
SELECT 'Carrito.Cantidad <= 0' AS Problema, COUNT(*) AS Filas FROM Carrito WHERE Cantidad <= 0
UNION ALL
SELECT 'Detalle_Pedidos.Cantidad <= 0', COUNT(*) FROM Detalle_Pedidos WHERE Cantidad <= 0
UNION ALL
SELECT 'Detalle_Pedidos.PrecioUnitario < 0', COUNT(*) FROM Detalle_Pedidos WHERE PrecioUnitario < 0
UNION ALL
SELECT 'Productos.Precio < 0', COUNT(*) FROM Productos WHERE Precio < 0
UNION ALL
SELECT 'Productos.Stock < 0', COUNT(*) FROM Productos WHERE Stock < 0
UNION ALL
SELECT 'Pedidos.Total < 0', COUNT(*) FROM Pedidos WHERE Total < 0
UNION ALL
SELECT 'Pedidos.Estado no válido', COUNT(*) FROM Pedidos
 WHERE Estado IS NULL OR Estado NOT IN ('Pendiente', 'Procesando', 'Enviado', 'Entregado', 'Cancelado');
-- (en esta consulta todas las filas deben tener Filas = 0)

-- 6) Tokens de sesión más largos de 255 caracteres (Token pasa de TEXT a VARCHAR(255))
SELECT COUNT(*) AS TokensLargos FROM SesionesActivas WHERE LENGTH(Token) > 255;

-- 7) Teléfonos vacíos ('' pasará a NULL; hoy el índice único solo admite uno vacío)
SELECT COUNT(*) AS TelefonosVacios FROM Usuarios WHERE Telefono = '';

-- 8) INFORMATIVO (no bloquea el script): productos activos SIN stock.
--    Tras la migración NO se podrán agregar al carrito ni comprar.
--    Si se venden "por pedido", asígnales stock antes de aplicar el script 02.
SELECT Id, Nombre, Stock
FROM Productos
WHERE IFNULL(Activo, 1) = 1 AND IFNULL(Stock, 0) <= 0;


-- =====================================================================
-- LIMPIEZA SUGERIDA (comentada). Revisa los resultados antes de ejecutar.
-- =====================================================================
-- Carrito huérfano (datos temporales, se pueden borrar sin riesgo):
-- DELETE c FROM Carrito c
--   LEFT JOIN Usuarios u  ON u.UsuarioID = c.UsuarioId
--   LEFT JOIN Productos p ON p.Id = c.ProductoId
--  WHERE c.UsuarioId IS NULL OR c.ProductoId IS NULL OR u.UsuarioID IS NULL OR p.Id IS NULL;
--
-- Carrito con cantidades inválidas:
-- DELETE FROM Carrito WHERE Cantidad <= 0;
--
-- Productos duplicados en el carrito (deja una fila sumando cantidades):
-- CREATE TEMPORARY TABLE tmp_carrito AS
--   SELECT MIN(Id) AS Id, UsuarioId, ProductoId, SUM(Cantidad) AS Cantidad
--   FROM Carrito GROUP BY UsuarioId, ProductoId;
-- DELETE FROM Carrito WHERE Id NOT IN (SELECT Id FROM tmp_carrito);
-- UPDATE Carrito c JOIN tmp_carrito t ON t.Id = c.Id SET c.Cantidad = t.Cantidad;
-- DROP TEMPORARY TABLE tmp_carrito;
--
-- Sesiones vencidas (se regeneran al iniciar sesión):
-- DELETE FROM SesionesActivas WHERE FechaExpiracion < NOW();
