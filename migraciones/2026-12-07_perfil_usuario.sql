-- =====================================================================
-- Migración: perfil de usuario (foto, proveedor de login y verificación
-- de teléfono por WhatsApp).
--
-- sp_ObtenerUsuarioPorId ahora devuelve FotoURL, ProveedorLogin y
-- EstaValidado, que usa la página "Mi Perfil".
--
-- La API funciona aunque no se aplique (lee estas columnas como
-- opcionales), pero sin ella la foto y el estado "verificado" no se
-- mostrarán. Ejecutar una vez en cada base de datos (local y producción).
-- =====================================================================

DROP PROCEDURE IF EXISTS sp_ObtenerUsuarioPorId;

DELIMITER $$

CREATE PROCEDURE sp_ObtenerUsuarioPorId (IN `p_UsuarioID` int)
BEGIN
  SELECT
    UsuarioID,
    Nombre,
    Apellido,
    Email,
    Telefono,
    fechaBloqueo,
    FotoURL,
    ProveedorLogin,
    EstaValidado
  FROM Usuarios
  WHERE UsuarioID = p_UsuarioID;
END
$$

DELIMITER ;
