-- =====================================================================
-- 02 - AMBOS AMBIENTES (local y producción)
--
-- Orden recomendado:
--   1. Desplegar la API nueva (merge del PR). El código nuevo funciona con
--      los SP antiguos y con los nuevos.
--   2. Ejecutar 00_verificaciones_previas.sql y corregir lo que aparezca.
--   3. (solo local) 01_solo_local_igualar_a_produccion.sql
--   4. Este script.
--
-- Haz un respaldo antes (dbForge: Database > Backup).
-- Compatible con MySQL 8.4 (producción) y MariaDB 10.4 (local).
-- Los nombres de tabla van con mayúscula inicial porque así se llaman en
-- producción, donde MySQL (Linux) distingue mayúsculas.
-- =====================================================================


-- =====================================================================
-- PARTE A - TABLAS (normalización, integridad e índices)
-- =====================================================================

-- A.1 Usuarios ---------------------------------------------------------
-- Índice duplicado: Email ya tiene un índice UNIQUE ("Email").
ALTER TABLE Usuarios DROP INDEX IX_Usuarios_Email;

-- Telefono era NOT NULL DEFAULT '' con índice UNIQUE: solo UN usuario podía
-- quedar sin teléfono (el segundo usuario de Google fallaba al registrarse).
-- Con NULL, el índice único admite varios usuarios sin teléfono.
ALTER TABLE Usuarios MODIFY Telefono VARCHAR(50) NULL DEFAULT NULL;
UPDATE Usuarios SET Telefono = NULL WHERE Telefono = '';

-- A.2 SesionesActivas --------------------------------------------------
-- Cada petición autenticada busca por Token; al ser TEXT no tenía índice
-- y se recorría toda la tabla. Los tokens son GUID (36 caracteres).
DELETE FROM SesionesActivas WHERE FechaExpiracion < NOW();
ALTER TABLE SesionesActivas MODIFY Token VARCHAR(255) NOT NULL;
ALTER TABLE SesionesActivas ADD INDEX IX_SesionesActivas_Token (Token);
ALTER TABLE SesionesActivas ADD INDEX IX_SesionesActivas_Expiracion (FechaExpiracion);

-- A.3 Carrito ----------------------------------------------------------
-- Faltaba la FK hacia Usuarios, las columnas aceptaban NULL y nada impedía
-- repetir el mismo producto en el carrito de un usuario.
SET FOREIGN_KEY_CHECKS = 0;
ALTER TABLE Carrito
  MODIFY UsuarioId INT NOT NULL,
  MODIFY ProductoId INT NOT NULL;
SET FOREIGN_KEY_CHECKS = 1;

ALTER TABLE Carrito
  ADD CONSTRAINT FK_Carrito_Usuarios FOREIGN KEY (UsuarioId)
    REFERENCES Usuarios (UsuarioID) ON DELETE CASCADE;
ALTER TABLE Carrito ADD UNIQUE INDEX UQ_Carrito_Usuario_Producto (UsuarioId, ProductoId);
ALTER TABLE Carrito ADD CONSTRAINT CHK_Carrito_Cantidad CHECK (Cantidad > 0);

-- A.4 Detalle_Pedidos / Productos / Pedidos: reglas de dominio ----------
ALTER TABLE Detalle_Pedidos ADD CONSTRAINT CHK_Detalle_Cantidad CHECK (Cantidad > 0);
ALTER TABLE Detalle_Pedidos ADD CONSTRAINT CHK_Detalle_Precio CHECK (PrecioUnitario >= 0);

ALTER TABLE Productos ADD CONSTRAINT CHK_Productos_Precio CHECK (Precio >= 0);
ALTER TABLE Productos ADD CONSTRAINT CHK_Productos_Stock CHECK (Stock >= 0);

ALTER TABLE Pedidos ADD CONSTRAINT CHK_Pedidos_Total CHECK (Total >= 0);
ALTER TABLE Pedidos ADD CONSTRAINT CHK_Pedidos_Estado
  CHECK (Estado IN ('Pendiente', 'Procesando', 'Enviado', 'Entregado', 'Cancelado'));

-- Marca si el pedido descontó stock al crearse (los pedidos anteriores a esta
-- migración no lo hicieron, y cancelarlos NO debe devolver stock).
ALTER TABLE Pedidos ADD COLUMN StockDescontado TINYINT(1) NOT NULL DEFAULT 0;


-- =====================================================================
-- PARTE B - PROCEDIMIENTOS ALMACENADOS
-- Mismos nombres y parámetros que los actuales (compatibles con la API).
-- =====================================================================

DELIMITER $$

-- B.1 sp_ObtenerUsuarioPorId -------------------------------------------
-- Producción no devolvía FotoURL ni ProveedorLogin (local sí): la página
-- "Mi Perfil" no mostraba la foto. Se agrega también EstaValidado.
DROP PROCEDURE IF EXISTS sp_ObtenerUsuarioPorId$$
CREATE PROCEDURE sp_ObtenerUsuarioPorId(IN p_UsuarioID INT)
BEGIN
    SELECT UsuarioID, Nombre, Apellido, Email, Telefono, FechaBloqueo,
           FotoURL, ProveedorLogin, EstaValidado
    FROM Usuarios
    WHERE UsuarioID = p_UsuarioID;
END$$

-- B.2 sp_LoginConGoogle -------------------------------------------------
-- El INSERT usaba la columna "Verificado", que NO existe (crear un usuario
-- nuevo con Google fallaba). Además no daba Apellido (NOT NULL) ni marcaba
-- el correo como validado, y no guardaba el proveedor.
DROP PROCEDURE IF EXISTS sp_LoginConGoogle$$
CREATE PROCEDURE sp_LoginConGoogle(IN p_Email VARCHAR(100), IN p_Nombre VARCHAR(100))
BEGIN
    DECLARE v_UsuarioID INT DEFAULT NULL;

    SELECT UsuarioID INTO v_UsuarioID
    FROM Usuarios
    WHERE Email = p_Email
    LIMIT 1;

    IF v_UsuarioID IS NULL THEN
        INSERT INTO Usuarios (Nombre, Apellido, Email, PasswordHash, Telefono, Rol,
                              IntentosFallidos, EmailValidado, ProveedorLogin)
        VALUES (LEFT(TRIM(p_Nombre), 50), '', LEFT(TRIM(p_Email), 100), NULL, NULL, 'cliente',
                0, 1, 'Google');
        SET v_UsuarioID = LAST_INSERT_ID();
    END IF;

    SELECT UsuarioID, Nombre, Email, Rol, FotoURL
    FROM Usuarios
    WHERE UsuarioID = v_UsuarioID;
END$$

-- B.3 sp_ValidarSoloToken -----------------------------------------------
-- El INNER JOIN con SesionesActivas + OR mezclaba tokens de recuperación de
-- contraseña con tokens de sesión. Este SP solo valida sesiones (la
-- recuperación usa sp_ValidaTokenRecuperacion).
DROP PROCEDURE IF EXISTS sp_ValidarSoloToken$$
CREATE PROCEDURE sp_ValidarSoloToken(IN p_Token VARCHAR(255))
BEGIN
    SELECT u.UsuarioID, u.Nombre, u.Email
    FROM SesionesActivas s
    INNER JOIN Usuarios u ON u.UsuarioID = s.UsuarioID
    WHERE s.Token = p_Token
      AND s.FechaExpiracion >= NOW()
    LIMIT 1;
END$$

-- B.4 sp_GuardarDireccion -----------------------------------------------
-- Igual que producción (local usaba nombres en minúscula). Se validan datos.
DROP PROCEDURE IF EXISTS sp_GuardarDireccion$$
CREATE PROCEDURE sp_GuardarDireccion(
    IN p_DireccionID INT, IN p_UsuarioID INT, IN p_Alias VARCHAR(50),
    IN p_DireccionCompleta VARCHAR(255), IN p_Referencias VARCHAR(255), IN p_EsPrincipal TINYINT(1))
BEGIN
    IF p_DireccionCompleta IS NULL OR TRIM(p_DireccionCompleta) = '' THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'La dirección es obligatoria.';
    END IF;

    IF p_EsPrincipal = 1 THEN
        UPDATE Direcciones SET EsPrincipal = 0 WHERE UsuarioID = p_UsuarioID;
    END IF;

    IF IFNULL(p_DireccionID, 0) = 0 THEN
        INSERT INTO Direcciones (UsuarioID, Alias, DireccionCompleta, Referencias, EsPrincipal)
        VALUES (p_UsuarioID, NULLIF(TRIM(p_Alias), ''), TRIM(p_DireccionCompleta),
                NULLIF(TRIM(p_Referencias), ''), IFNULL(p_EsPrincipal, 0));
    ELSE
        UPDATE Direcciones
           SET Alias = NULLIF(TRIM(p_Alias), ''),
               DireccionCompleta = TRIM(p_DireccionCompleta),
               Referencias = NULLIF(TRIM(p_Referencias), ''),
               EsPrincipal = IFNULL(p_EsPrincipal, 0)
         WHERE DireccionID = p_DireccionID AND UsuarioID = p_UsuarioID;
    END IF;
END$$

-- B.5 sp_EliminarDireccion ----------------------------------------------
-- En producción usaba "direcciones" en minúscula: en MySQL/Linux esa tabla
-- no existe y eliminar direcciones fallaba siempre. Además, si la dirección
-- estaba en un pedido, la FK devolvía un error técnico. Ahora da un mensaje
-- claro y, si se elimina la principal, otra pasa a ser principal.
DROP PROCEDURE IF EXISTS sp_EliminarDireccion$$
CREATE PROCEDURE sp_EliminarDireccion(IN p_DireccionID INT)
proc: BEGIN
    DECLARE v_UsuarioID INT DEFAULT NULL;
    DECLARE v_EsPrincipal TINYINT DEFAULT 0;
    DECLARE v_EnPedidos INT DEFAULT 0;

    SELECT UsuarioID, IFNULL(EsPrincipal, 0) INTO v_UsuarioID, v_EsPrincipal
    FROM Direcciones
    WHERE DireccionID = p_DireccionID;

    IF v_UsuarioID IS NULL THEN
        LEAVE proc; -- no existe: la API informa "no se encontró"
    END IF;

    SELECT COUNT(*) INTO v_EnPedidos FROM Pedidos WHERE DireccionID = p_DireccionID;
    IF v_EnPedidos > 0 THEN
        SIGNAL SQLSTATE '45000'
            SET MESSAGE_TEXT = 'Esta dirección está asociada a pedidos anteriores y no se puede eliminar.';
    END IF;

    IF v_EsPrincipal = 1 THEN
        UPDATE Direcciones SET EsPrincipal = 1
         WHERE UsuarioID = v_UsuarioID AND DireccionID <> p_DireccionID
         ORDER BY DireccionID
         LIMIT 1;
    END IF;

    DELETE FROM Direcciones WHERE DireccionID = p_DireccionID;
END$$

-- B.6 sp_AgregarAlCarrito -----------------------------------------------
-- No validaba cantidad, producto activo ni stock disponible.
DROP PROCEDURE IF EXISTS sp_AgregarAlCarrito$$
CREATE PROCEDURE sp_AgregarAlCarrito(
    IN p_UsuarioID INT, IN p_ProductoID INT, IN p_Cantidad INT, IN p_PrecioUnitario DECIMAL(10,2))
BEGIN
    DECLARE v_Existe INT DEFAULT 0;
    DECLARE v_Stock INT DEFAULT 0;
    DECLARE v_Activo INT DEFAULT 1;
    DECLARE v_EnCarrito INT DEFAULT 0;
    DECLARE v_Mensaje VARCHAR(255);

    IF p_Cantidad IS NULL OR p_Cantidad <= 0 THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'La cantidad debe ser mayor a 0.';
    END IF;

    SELECT COUNT(*), IFNULL(MAX(Stock), 0), IFNULL(MAX(Activo), 1)
      INTO v_Existe, v_Stock, v_Activo
    FROM Productos
    WHERE Id = p_ProductoID;

    IF v_Existe = 0 OR v_Activo = 0 THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'El producto no está disponible.';
    END IF;

    SELECT IFNULL(SUM(Cantidad), 0) INTO v_EnCarrito
    FROM Carrito
    WHERE UsuarioId = p_UsuarioID AND ProductoId = p_ProductoID;

    IF v_EnCarrito + p_Cantidad > v_Stock THEN
        SET v_Mensaje = CONCAT('Stock insuficiente. Puedes agregar hasta ',
                               GREATEST(v_Stock - v_EnCarrito, 0), ' unidad(es) más.');
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = v_Mensaje;
    END IF;

    IF v_EnCarrito > 0 THEN
        UPDATE Carrito SET Cantidad = Cantidad + p_Cantidad
         WHERE UsuarioId = p_UsuarioID AND ProductoId = p_ProductoID;
    ELSE
        INSERT INTO Carrito (UsuarioId, ProductoId, Cantidad)
        VALUES (p_UsuarioID, p_ProductoID, p_Cantidad);
    END IF;
END$$

-- B.7 sp_ActualizarCantidadCarrito --------------------------------------
-- (p_ProductoID es en realidad el Id de la fila de Carrito; se mantiene el
-- nombre para no romper la API). Ahora valida cantidad y stock.
DROP PROCEDURE IF EXISTS sp_ActualizarCantidadCarrito$$
CREATE PROCEDURE sp_ActualizarCantidadCarrito(IN p_ProductoID INT, IN p_Cantidad INT)
BEGIN
    DECLARE v_Stock INT DEFAULT NULL;
    DECLARE v_Mensaje VARCHAR(255);

    IF p_Cantidad IS NULL OR p_Cantidad <= 0 THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'La cantidad debe ser mayor a 0.';
    END IF;

    SELECT IFNULL(p.Stock, 0) INTO v_Stock
    FROM Carrito c
    INNER JOIN Productos p ON p.Id = c.ProductoId
    WHERE c.Id = p_ProductoID;

    IF v_Stock IS NOT NULL AND p_Cantidad > v_Stock THEN
        SET v_Mensaje = CONCAT('Stock insuficiente. Máximo disponible: ', v_Stock, '.');
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = v_Mensaje;
    END IF;

    UPDATE Carrito SET Cantidad = p_Cantidad WHERE Id = p_ProductoID;
END$$

-- B.8 sp_EliminarDelCarrito ---------------------------------------------
-- Igual que producción (local usaba "carrito" en minúscula).
DROP PROCEDURE IF EXISTS sp_EliminarDelCarrito$$
CREATE PROCEDURE sp_EliminarDelCarrito(IN p_DetalleID INT)
BEGIN
    DELETE FROM Carrito WHERE Id = p_DetalleID;
END$$

-- B.9 sp_ProcesarCheckout -----------------------------------------------
-- Antes: no validaba stock ni productos inactivos, nunca descontaba stock,
-- aceptaba direcciones de otros usuarios y DireccionID = 0 rompía la FK.
-- Ahora todo ocurre en una sola transacción: si algo falla, no se crea el
-- pedido ni se toca el stock ni el carrito.
DROP PROCEDURE IF EXISTS sp_ProcesarCheckout$$
CREATE PROCEDURE sp_ProcesarCheckout(
    IN p_UsuarioID INT, IN p_DireccionID INT, IN p_MetodoPago VARCHAR(100),
    OUT p_PedidoID INT, OUT p_Codigo INT, OUT p_Mensaje VARCHAR(255))
proc: BEGIN
    DECLARE v_Total DECIMAL(10,2) DEFAULT 0;
    DECLARE v_ItemsCarrito INT DEFAULT 0;
    DECLARE v_ItemsInsertados INT DEFAULT 0;
    DECLARE v_FilasStock INT DEFAULT 0;
    DECLARE v_DireccionValida INT DEFAULT 0;
    DECLARE v_ProductoSinStock VARCHAR(150) DEFAULT NULL;

    DECLARE EXIT HANDLER FOR SQLEXCEPTION
    BEGIN
        GET DIAGNOSTICS CONDITION 1 p_Mensaje = MESSAGE_TEXT;
        SET p_Codigo = -1;
        SET p_PedidoID = 0;
        ROLLBACK;
    END;

    SET p_PedidoID = 0;
    SET p_Codigo = 0;
    SET p_Mensaje = '';

    IF p_MetodoPago IS NULL OR TRIM(p_MetodoPago) = '' THEN
        SET p_Mensaje = 'Debes seleccionar un método de pago.';
        LEAVE proc;
    END IF;

    IF IFNULL(p_DireccionID, 0) > 0 THEN
        SELECT COUNT(*) INTO v_DireccionValida
        FROM Direcciones
        WHERE DireccionID = p_DireccionID AND UsuarioID = p_UsuarioID;

        IF v_DireccionValida = 0 THEN
            SET p_Mensaje = 'La dirección seleccionada no pertenece a tu cuenta.';
            LEAVE proc;
        END IF;
    END IF;

    START TRANSACTION;

    SELECT IFNULL(SUM(c.Cantidad * p.Precio), 0), COUNT(*)
      INTO v_Total, v_ItemsCarrito
    FROM Carrito c
    INNER JOIN Productos p ON p.Id = c.ProductoId
    WHERE c.UsuarioId = p_UsuarioID;

    IF v_ItemsCarrito = 0 OR v_Total <= 0 THEN
        SET p_Mensaje = 'El carrito está vacío.';
        ROLLBACK;
        LEAVE proc;
    END IF;

    SELECT p.Nombre INTO v_ProductoSinStock
    FROM Carrito c
    INNER JOIN Productos p ON p.Id = c.ProductoId
    WHERE c.UsuarioId = p_UsuarioID
      AND (IFNULL(p.Activo, 1) = 0 OR IFNULL(p.Stock, 0) < c.Cantidad)
    LIMIT 1;

    IF v_ProductoSinStock IS NOT NULL THEN
        SET p_Mensaje = CONCAT('Sin stock suficiente o no disponible: ', v_ProductoSinStock, '. Ajusta tu carrito.');
        ROLLBACK;
        LEAVE proc;
    END IF;

    -- Descuento de stock atómico: solo descuenta si sigue habiendo stock
    -- (protege contra dos compras simultáneas del último producto).
    UPDATE Productos p
    INNER JOIN Carrito c ON c.ProductoId = p.Id
       SET p.Stock = p.Stock - c.Cantidad
     WHERE c.UsuarioId = p_UsuarioID
       AND IFNULL(p.Activo, 1) = 1
       AND p.Stock >= c.Cantidad;
    SET v_FilasStock = ROW_COUNT();

    IF v_FilasStock <> v_ItemsCarrito THEN
        SET p_Mensaje = 'El stock cambió mientras confirmabas la compra. Revisa tu carrito e intenta nuevamente.';
        ROLLBACK;
        LEAVE proc;
    END IF;

    INSERT INTO Pedidos (UsuarioID, FechaPedido, Total, Estado, DireccionID, MetodoPago, StockDescontado)
    VALUES (p_UsuarioID, NOW(), v_Total, 'Pendiente', NULLIF(p_DireccionID, 0), LEFT(TRIM(p_MetodoPago), 100), 1);

    SET p_PedidoID = LAST_INSERT_ID();

    -- Se congela el precio al momento de la compra
    INSERT INTO Detalle_Pedidos (PedidoID, ProductoID, Cantidad, PrecioUnitario)
    SELECT p_PedidoID, c.ProductoId, c.Cantidad, p.Precio
    FROM Carrito c
    INNER JOIN Productos p ON p.Id = c.ProductoId
    WHERE c.UsuarioId = p_UsuarioID;

    SELECT COUNT(*) INTO v_ItemsInsertados FROM Detalle_Pedidos WHERE PedidoID = p_PedidoID;

    IF v_ItemsCarrito <> v_ItemsInsertados THEN
        SET p_Codigo = -1;
        SET p_Mensaje = CONCAT('Error de integridad: había ', v_ItemsCarrito,
                               ' productos en el carrito y se registraron ', v_ItemsInsertados, '.');
        SET p_PedidoID = 0;
        ROLLBACK;
        LEAVE proc;
    END IF;

    DELETE FROM Carrito WHERE UsuarioId = p_UsuarioID;

    SET p_Codigo = 1;
    SET p_Mensaje = 'Pedido generado correctamente.';
    COMMIT;
END$$

-- B.10 sp_ActualizarEstadoPedido ----------------------------------------
-- Aceptaba cualquier texto como estado. Ahora valida, no permite reactivar
-- un pedido cancelado y, al cancelar, devuelve el stock (solo si el pedido
-- lo había descontado).
DROP PROCEDURE IF EXISTS sp_ActualizarEstadoPedido$$
CREATE PROCEDURE sp_ActualizarEstadoPedido(IN p_PedidoID INT, IN p_Estado VARCHAR(50))
BEGIN
    DECLARE v_EstadoActual VARCHAR(50) DEFAULT NULL;
    DECLARE v_StockDescontado TINYINT DEFAULT 0;

    DECLARE EXIT HANDLER FOR SQLEXCEPTION
    BEGIN
        ROLLBACK;
        RESIGNAL;
    END;

    IF p_Estado IS NULL OR p_Estado NOT IN ('Pendiente', 'Procesando', 'Enviado', 'Entregado', 'Cancelado') THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Estado de pedido no válido.';
    END IF;

    START TRANSACTION;

    SELECT Estado, StockDescontado INTO v_EstadoActual, v_StockDescontado
    FROM Pedidos
    WHERE PedidoID = p_PedidoID
    FOR UPDATE;

    IF v_EstadoActual IS NULL THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'No se encontró el pedido.';
    END IF;

    IF v_EstadoActual = 'Cancelado' AND p_Estado <> 'Cancelado' THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Un pedido cancelado no puede reactivarse.';
    END IF;

    IF p_Estado = 'Cancelado' AND v_EstadoActual <> 'Cancelado' AND v_StockDescontado = 1 THEN
        UPDATE Productos p
        INNER JOIN Detalle_Pedidos d ON d.ProductoID = p.Id
           SET p.Stock = p.Stock + d.Cantidad
         WHERE d.PedidoID = p_PedidoID;

        UPDATE Pedidos SET StockDescontado = 0 WHERE PedidoID = p_PedidoID;
    END IF;

    UPDATE Pedidos SET Estado = p_Estado WHERE PedidoID = p_PedidoID;

    COMMIT;
END$$

-- B.11 sp_ObtenerPedidosPorUsuario --------------------------------------
-- El INNER JOIN con Detalle_Pedidos repetía cada pedido una vez por producto
-- ("Mis pedidos" mostraba pedidos duplicados).
DROP PROCEDURE IF EXISTS sp_ObtenerPedidosPorUsuario$$
CREATE PROCEDURE sp_ObtenerPedidosPorUsuario(IN p_UsuarioID INT)
BEGIN
    SELECT p.PedidoID, p.FechaPedido, p.Total, p.Estado, p.MetodoPago
    FROM Pedidos p
    WHERE p.UsuarioID = p_UsuarioID
    ORDER BY p.FechaPedido DESC;
END$$

-- B.12 sp_ObtenerDetallePedidoAdmin -------------------------------------
-- Se agrega p.UsuarioID para que la API verifique que el cliente solo vea
-- sus propios pedidos. LEFT JOIN a Productos para no ocultar líneas de
-- productos dados de baja.
DROP PROCEDURE IF EXISTS sp_ObtenerDetallePedidoAdmin$$
CREATE PROCEDURE sp_ObtenerDetallePedidoAdmin(IN p_PedidoID INT)
BEGIN
    SELECT
        p.PedidoID,
        p.UsuarioID,
        p.Total,
        p.Estado,
        p.FechaPedido AS Fecha,
        p.MetodoPago,
        u.Nombre AS ClienteNombre,
        u.Email AS ClienteEmail,
        d.Alias,
        d.DireccionCompleta,
        d.Referencias,
        IFNULL(pr.Nombre, 'Producto no disponible') AS ProductoNombre,
        dp.Cantidad,
        dp.PrecioUnitario
    FROM Pedidos p
    INNER JOIN Usuarios u ON u.UsuarioID = p.UsuarioID
    INNER JOIN Detalle_Pedidos dp ON dp.PedidoID = p.PedidoID
    LEFT JOIN Productos pr ON pr.Id = dp.ProductoID
    LEFT JOIN Direcciones d ON d.DireccionID = p.DireccionID
    WHERE p.PedidoID = p_PedidoID;
END$$

DELIMITER ;


-- =====================================================================
-- PARTE C - OPCIONAL: procedimientos que la API NO usa
-- Revisado contra todo el código C#: ningún archivo los llama.
--   * sp_RegistrarPedido: acepta el total y los precios desde el cliente
--     (permitiría pedidos con precios manipulados si alguien lo conectara).
--   * sp_RestarDelCarrito: usa un modelo antiguo (carrito = pedido Pendiente).
--   * sp_ListarPedidos: reemplazado por sp_ObtenerTodosLosPedidos/PorUsuario.
--   * sp_ActualizarUsuario: solo lo usa un método del DAL que ningún
--     endpoint llama; además permitía cambiar el Email sin verificarlo.
-- Descomenta para eliminarlos.
-- =====================================================================
-- DROP PROCEDURE IF EXISTS sp_RegistrarPedido;
-- DROP PROCEDURE IF EXISTS sp_RestarDelCarrito;
-- DROP PROCEDURE IF EXISTS sp_ListarPedidos;
-- DROP PROCEDURE IF EXISTS sp_ActualizarUsuario;
