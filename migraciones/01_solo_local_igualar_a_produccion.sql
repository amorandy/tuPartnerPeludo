-- =====================================================================
-- 01 - SOLO AMBIENTE LOCAL (MariaDB 10.4 / XAMPP)
--
-- Iguala la estructura local con la de producción (MySQL 8.4).
-- NO ejecutar en producción: allí estos cambios ya existen.
--
-- Diferencias corregidas:
--   * Productos sin PRIMARY KEY ni AUTO_INCREMENT (los productos nuevos
--     quedaban con Id = 0 en local).
--   * Faltaban FK Carrito -> Productos y Detalle_Pedidos -> Productos.
--   * Pedidos.MetodoPago era VARCHAR(50) (en producción VARCHAR(100)).
--
-- Ejecutar ANTES del script 02, y solo si 00_verificaciones_previas.sql
-- no devolvió filas en las consultas 1, 2 y 4.
--
-- Nota: los nombres de tabla se escriben como en producción (Usuarios,
-- Productos...). En Windows, MariaDB no distingue mayúsculas, así que
-- funcionan igual sobre tus tablas en minúsculas.
-- =====================================================================

-- 1) Productos: clave primaria + autoincremento
ALTER TABLE Productos
  MODIFY Id INT NOT NULL AUTO_INCREMENT,
  ADD PRIMARY KEY (Id);

-- 2) Claves foráneas que existen en producción
ALTER TABLE Carrito
  ADD CONSTRAINT Carrito_ibfk_1 FOREIGN KEY (ProductoId)
    REFERENCES Productos (Id);

ALTER TABLE Detalle_Pedidos
  ADD CONSTRAINT Detalle_Pedidos_ibfk_2 FOREIGN KEY (ProductoID)
    REFERENCES Productos (Id);

-- 3) Mismo largo que producción
ALTER TABLE Pedidos
  MODIFY MetodoPago VARCHAR(100) DEFAULT NULL;

-- ---------------------------------------------------------------------
-- RECOMENDADO (no se ejecuta aquí): tu MariaDB local corre SIN modo
-- estricto y producción CON STRICT_TRANS_TABLES. Por eso hay errores que
-- en local pasan desapercibidos (por ejemplo, insertar sin un campo
-- NOT NULL) y en producción fallan. Para igualarlo, en
-- C:\xampp\mysql\bin\my.ini, sección [mysqld], agrega o cambia:
--
--   sql_mode = STRICT_TRANS_TABLES,NO_ZERO_IN_DATE,NO_ZERO_DATE,ERROR_FOR_DIVISION_BY_ZERO,NO_ENGINE_SUBSTITUTION
--
-- y reinicia MySQL desde el panel de XAMPP.
-- ---------------------------------------------------------------------
