using Dapper;
using MySqlConnector;
using PetShopApi.Mmodels;
using PetShopApi.Models;
using System.Data;

namespace PetShopApi.DAL
{
    public class UsuarioDAL
    {
        private readonly ConexionFll _conexionFll;

        public UsuarioDAL(ConexionFll conexionFll)
        {
            _conexionFll = conexionFll;
        }

        public async Task<SalidaMod> RegistrarUsuario(Usuario user, string tokenEmail, string codigoWhatsApp)
        {
            using (var conexion = _conexionFll.ObtenerConexion())
            {
                await conexion.OpenAsync();
                using (var cmd = new MySqlCommand("sp_RegistrarUsuario", conexion))
                {
                    cmd.CommandType = CommandType.StoredProcedure;

                    cmd.Parameters.AddWithValue("@p_Nombre", user.Nombre);
                    cmd.Parameters.AddWithValue("@p_Apellido", user.Apellido ?? "Sin apellido");
                    cmd.Parameters.AddWithValue("@p_Email", user.Email);
                    cmd.Parameters.AddWithValue("@p_Password", BCrypt.Net.BCrypt.HashPassword(user.Password));
                    cmd.Parameters.AddWithValue("@p_Telefono", user.Telefono);
                    cmd.Parameters.AddWithValue("@p_TokenEmail", tokenEmail);
                    cmd.Parameters.AddWithValue("@p_CodigoWS", codigoWhatsApp);

                    var pCodigo = new MySqlParameter("@p_codigo", MySqlDbType.Int32) { Direction = ParameterDirection.Output };
                    var pMensaje = new MySqlParameter("@p_mensaje", MySqlDbType.VarChar) { Size = 255, Direction = ParameterDirection.Output };
                    cmd.Parameters.Add(pCodigo);
                    cmd.Parameters.Add(pMensaje);

                    await cmd.ExecuteNonQueryAsync();

                    return new SalidaMod
                    {
                        Codigo = pCodigo.Value != null && pCodigo.Value != DBNull.Value ? Convert.ToInt32(pCodigo.Value) : 0,
                        Mensaje = pMensaje.Value?.ToString()
                    };
                }
            }
        }
        public async Task<SalidaMod> EliminaRegistroUsuario(Usuario user)
        {
            using (var conexion = _conexionFll.ObtenerConexion())
            {
                await conexion.OpenAsync();
                string sql = @"DELETE FROM Usuarios WHERE Email = @Email AND Telefono = @Telefono";
                using (var cmd = new MySqlCommand(sql, conexion))
                {
                    cmd.Parameters.AddWithValue("@Email", user.Email);
                    cmd.Parameters.AddWithValue("@Telefono", user.Telefono);

                    int filas = await cmd.ExecuteNonQueryAsync();
                    if (filas > 0)
                        return new SalidaMod { Codigo = 1, Mensaje = "Usuario eliminado correctamente." };
                    else
                        return new SalidaMod { Codigo = 0, Mensaje = "No se encontró un usuario." };
                }
            }
        }
        public async Task<bool> ConfirmarEmail(string token)
        {
            using (var conexion = _conexionFll.ObtenerConexion())
            {
                await conexion.OpenAsync();
                string sql = @"UPDATE Usuarios 
                       SET EmailValidado = 1, TokenValidacion = NULL 
                       WHERE TokenValidacion = @token";

                using (var cmd = new MySqlCommand(sql, conexion))
                {
                    cmd.Parameters.AddWithValue("@token", token);
                    int filasAfec = await cmd.ExecuteNonQueryAsync();
                    return filasAfec > 0;
                }
            }
        }
        public async Task<(Usuario? usuario, SalidaMod salida, string token)> Login(string email, string password, string token)
        {
            var salida = new SalidaMod();
            try
            {
                using (var conexion = _conexionFll.ObtenerConexion())
                {
                    await conexion.OpenAsync();

                    using (var cmd = new MySqlCommand("sp_ValidarLogin", conexion))
                    {
                        cmd.CommandType = CommandType.StoredProcedure;
                        cmd.Parameters.AddWithValue("@p_Email", email);
                        var pCodigo = new MySqlParameter("@p_Codigo", MySqlDbType.Int32) { Direction = ParameterDirection.Output };
                        var pMensaje = new MySqlParameter("@p_Mensaje", MySqlDbType.VarChar, 500) { Direction = ParameterDirection.Output };
                        cmd.Parameters.Add(pCodigo); cmd.Parameters.Add(pMensaje);
                        await cmd.ExecuteNonQueryAsync();

                        int codigo = Convert.ToInt32(pCodigo.Value);
                        if (codigo <= 0)
                        {
                            salida.Codigo = codigo; salida.Mensaje = pMensaje.Value != null ? pMensaje.Value.ToString() : string.Empty;
                            return (null, salida, token);
                        }
                    }

                    var cmdUser = new MySqlCommand("SELECT UsuarioID, Nombre, Email, PasswordHash, IntentosFallidos, Rol FROM Usuarios WHERE Email = @Email", conexion);
                    cmdUser.Parameters.AddWithValue("@Email", email);

                    using (var reader = await cmdUser.ExecuteReaderAsync())
                    {
                        if (await reader.ReadAsync())
                        {
                            var usuario = new Usuario
                            {
                                UsuarioID = (int)reader["UsuarioID"],
                                Nombre = reader["Nombre"].ToString(),
                                Rol = reader["Rol"].ToString(),
                                Email = reader["Email"].ToString(), //agregado
                                IntentosFallidos = reader["IntentosFallidos"] != DBNull.Value ? (int)reader["IntentosFallidos"] : 0
                            };
                            string hash = reader["PasswordHash"]?.ToString() ?? string.Empty;
                            reader.Close();

                            // Cuentas creadas con Google no tienen contraseña (BCrypt lanzaba excepción).
                            if (!hash.StartsWith("$2"))
                            {
                                salida.Codigo = 0;
                                salida.Mensaje = "Esta cuenta se creó con Google. Usa el botón \"Iniciar sesión con Google\".";
                                return (null, salida, token);
                            }

                            if (BCrypt.Net.BCrypt.Verify(password, hash))
                            {
                                await GuardarSesion(usuario.UsuarioID!.Value, token, conexion);
                                await EjecutarQuery("UPDATE Usuarios SET IntentosFallidos = 0, FechaBloqueo = NULL WHERE Email = @Email", email, conexion);
                                salida.Codigo = 1; salida.Mensaje = "¡Bienvenido!";
                                return (usuario, salida, token);
                            }
                            else
                            {
                                int nuevosIntentos = (usuario.IntentosFallidos ?? 0) + 1;
                                string msg = "Contraseña incorrecta.";

                                if (nuevosIntentos >= 3)
                                {
                                    await EjecutarQuery("UPDATE Usuarios SET IntentosFallidos = @Intentos, FechaBloqueo = DATE_ADD(NOW(), INTERVAL 5 MINUTE) WHERE Email = @Email", email, conexion, nuevosIntentos);
                                    msg = "Cuenta bloqueada por 5 minutos.";
                                }
                                else
                                {
                                    await EjecutarQuery("UPDATE Usuarios SET IntentosFallidos = @Intentos WHERE Email = @Email", email, conexion, nuevosIntentos);

                                    if (nuevosIntentos == 2)
                                        msg = "Contraseña incorrecta. Te queda 1 intento antes del bloqueo.";
                                }

                                // Antes se sobrescribía con "Contraseña incorrecta." y el usuario nunca veía el aviso de bloqueo.
                                salida.Codigo = 0; salida.Mensaje = msg;
                                return (null, salida, token);
                            }
                        }
                    }
                }
            }
            catch (Exception ex) { salida.Codigo = -1; salida.Mensaje = ex.Message; }
            return (null, salida, token);
        }
        private async Task EjecutarQuery(string query, string email, MySqlConnection conexion, int? intentos = null)
        {
            using (var cmd = new MySqlCommand(query, conexion))
            {
                cmd.Parameters.AddWithValue("@Email", email);
                if (intentos.HasValue)
                {
                    cmd.Parameters.AddWithValue("@Intentos", intentos.Value);
                }
                await cmd.ExecuteNonQueryAsync();
            }
        }
        public async Task<bool> ValidarCodigoWhatsApp(string email, string codigo)
        {
            using (var conexion = _conexionFll.ObtenerConexion())
            {
                await conexion.OpenAsync();

                string sql = @"UPDATE Usuarios 
                       SET EstaValidado = 1, EmailValidado = 1 
                       WHERE Email = @Email AND CodigoWhatsApp = @Codigo";

                using (var cmd = new MySqlCommand(sql, conexion))
                {
                    cmd.Parameters.AddWithValue("@Email", email);
                    cmd.Parameters.AddWithValue("@Codigo", codigo);

                    int filasAfectadas = await cmd.ExecuteNonQueryAsync();

                    return filasAfectadas > 0;
                }
            }
        }
        public async Task<(Usuario?, SalidaMod)> ObtenerPorTelefono(string telefono, SalidaMod salida)
        {
            try
            {
                Usuario usuario = new();
                using (var conexion = _conexionFll.ObtenerConexion())
                {
                    await conexion.OpenAsync();
                    string sql = "SELECT * FROM Usuarios WHERE Telefono = @Telefono LIMIT 1";

                    using var cmd = new MySqlCommand(sql, conexion);
                    cmd.Parameters.AddWithValue("@Telefono", telefono);
                    using var reader = await cmd.ExecuteReaderAsync();
                    if (await reader.ReadAsync())
                    {
                        usuario = new Usuario
                        {
                            UsuarioID = reader.GetInt32("UsuarioID"),
                            Nombre = reader.GetString("Nombre"),
                            Telefono = reader.GetString("Telefono")
                        };
                        return (usuario, new SalidaMod { Codigo = 1, Mensaje = "Usuario encontrado." });
                    }
                }
                salida = new SalidaMod { Codigo = 0, Mensaje = "No se encontró un usuario con ese teléfono." };
                return (null, salida);
            }
            catch (Exception ex)
            {
                salida = new SalidaMod { Codigo = -1, Mensaje = $"Ocurrió un error al buscar el usuario: {ex.Message}" };
                return (null, salida);
            }

        }
        public async Task<(Usuario?, SalidaMod)> ObtenerPorEmail(string email, SalidaMod salida)
        {
            Usuario? usuario = null;
            try
            {
                using (var conexion = _conexionFll.ObtenerConexion())
                {
                    await conexion.OpenAsync();
                    string query = "SELECT UsuarioID, Nombre, Apellido, Email, Telefono FROM Usuarios WHERE Email = @Email";

                    using (var cmd = new MySqlCommand(query, conexion))
                    {
                        cmd.Parameters.AddWithValue("@Email", email);
                        using (var reader = await cmd.ExecuteReaderAsync())
                        {
                            if (await reader.ReadAsync())
                            {
                                usuario = new Usuario
                                {
                                    UsuarioID = Convert.ToInt32(reader["UsuarioID"]),
                                    Nombre = reader["Nombre"].ToString(),
                                    Apellido = reader["Apellido"].ToString(),
                                    Email = reader["Email"].ToString(),
                                    Telefono = reader["Telefono"].ToString()
                                };
                            }
                        }
                    }
                }
            }
            catch (Exception ex)
            {
                salida.Codigo = -1;
                salida.Mensaje = "Error al consultar usuario: " + ex.Message;
            }
            return (usuario, salida);
        }
        public async Task<SalidaMod> ActualizarTokenRecuperacion(int idUsuario, string token)
        {
            SalidaMod salida = new SalidaMod();
            try
            {
                DateTime expiracion = DateTime.Now.AddHours(1);
                using var conexion = _conexionFll.ObtenerConexion();
                await conexion.OpenAsync();
                string sql = @"UPDATE Usuarios 
                       SET TokenRecuperacion = @Token, 
                           FechaExpiracionToken = @Expiracion 
                       WHERE UsuarioID = @Id";

                using var cmd = new MySqlCommand(sql, conexion);
                cmd.Parameters.AddWithValue("@Token", token);
                cmd.Parameters.AddWithValue("@Expiracion", expiracion);
                cmd.Parameters.AddWithValue("@Id", idUsuario);

                int filas = await cmd.ExecuteNonQueryAsync();
                salida = new SalidaMod { Codigo = filas > 0 ? 1 : 0, Mensaje = filas > 0 ? "Datos actualizados correctamente." : "No se pudo actualizar el token." };
                return (salida);
            }
            catch (Exception ex)
            {
                salida = new SalidaMod { Codigo = -1, Mensaje = "Ocurrió un error al actualizar el token: " + ex.Message };
                return (salida);
            }
        }
        public (SalidaMod, Usuario) RestablecerPasswordFinal(string token, string nuevaPassword)
        {
            try
            {
                using (var db = _conexionFll.ObtenerConexion())
                {
                    db.Open();
                    using (var cmd = new MySqlCommand("sp_ValidarYRestablecerPassword", db))
                    {
                        cmd.CommandType = CommandType.StoredProcedure;
                        cmd.Parameters.AddWithValue("@p_Token", token);
                        cmd.Parameters.AddWithValue("@p_NuevaPassword", nuevaPassword);

                        using (var reader = cmd.ExecuteReader())
                        {
                            if (reader.Read())
                            {
                                var salida = new SalidaMod
                                {
                                    Codigo = reader["Codigo"] != DBNull.Value ? Convert.ToInt32(reader["Codigo"]) : 0,
                                    Mensaje = reader["Mensaje"]?.ToString(),

                                };
                                var Usuario = new Usuario
                                {
                                    UsuarioID = Convert.ToInt32(reader["UsuarioID"]),
                                    Nombre = reader["Nombre"].ToString(),
                                    Apellido = reader["Apellido"].ToString(),
                                    Email = reader["Email"].ToString()
                                };
                                return (salida, Usuario);
                            }
                        }
                    }
                    return (new SalidaMod { Codigo = 0, Mensaje = "Error de conexión." }, new Usuario());
                }
            }
            catch (Exception ex)
            {
                return (new SalidaMod { Codigo = -1, Mensaje = ex.Message }, new Usuario());
            }
        }
        public async Task<bool> ValidarTokenEnBD(string token)
        {
            bool esValido = false;
            try
            {
                using var conexion = _conexionFll.ObtenerConexion();
                await conexion.OpenAsync();

                string deleteQuery = "DELETE FROM SesionesActivas WHERE FechaExpiracion < NOW()";
                using (var cmdDel = new MySqlCommand(deleteQuery, conexion))
                {
                    await cmdDel.ExecuteNonQueryAsync();
                }

                string sql = "SELECT COUNT(*) FROM SesionesActivas WHERE Token = @Token AND FechaExpiracion > NOW()";
                using (var cmd = new MySqlCommand(sql, conexion))
                {
                    cmd.Parameters.AddWithValue("@Token", token);
                    var result = await cmd.ExecuteScalarAsync();
                    int count = Convert.ToInt32(result ?? 0);
                    esValido = (count > 0);
                }
            }
            catch (Exception ex)
            {
                Console.WriteLine("Error validando token: " + ex.Message);
                esValido = false;
            }
            return esValido;
        }
        public SalidaMod ValidarToken(string token)
        {
            using (var conexion = _conexionFll.ObtenerConexion())
            {
                conexion.Open();

                using (var cmd = new MySqlCommand("sp_ValidarSoloToken", conexion))
                {
                    cmd.CommandType = CommandType.StoredProcedure;
                    cmd.Parameters.AddWithValue("p_Token", token);

                    using (var reader = cmd.ExecuteReader())
                    {
                        if (reader.Read())
                        {
                            return new SalidaMod
                            {
                                Codigo = 1,
                                Mensaje = "Token válido",
                            };
                        }
                    }
                }
            }

            return new SalidaMod
            {
                Codigo = 0,
                Mensaje = "Token inválido o expirado"
            };
        }
        public SalidaMod ValidaTokenRecuperacion(string token)
        {
            using (var conexion = _conexionFll.ObtenerConexion())
            {
                conexion.Open();

                using (var cmd = new MySqlCommand("sp_ValidaTokenRecuperacion", conexion))
                {
                    cmd.CommandType = CommandType.StoredProcedure;
                    cmd.Parameters.AddWithValue("p_Token", token);

                    using (var reader = cmd.ExecuteReader())
                    {
                        if (reader.Read())
                        {
                            return new SalidaMod
                            {
                                Codigo = 1,
                                Mensaje = "Token válido",
                            };
                        }
                    }
                }
            }

            return new SalidaMod
            {
                Codigo = 0,
                Mensaje = "Token inválido o expirado"
            };
        }
        public (SalidaMod, Usuario) ObtenerUsuarioPorId(int usuarioId)
        {
            try
            {
                using (var db = _conexionFll.ObtenerConexion())
                {
                    db.Open();
                    using (var cmd = new MySqlCommand("sp_ObtenerUsuarioPorId", db))
                    {
                        cmd.CommandType = CommandType.StoredProcedure;
                        cmd.Parameters.AddWithValue("@p_UsuarioID", usuarioId);
                        using (var reader = cmd.ExecuteReader())
                        {
                            if (reader.Read())
                            {
                                var salida = new SalidaMod
                                {
                                    Codigo = 1,
                                    Mensaje = "Usuario encontrado",
                                };
                                var usuario = new Usuario
                                {
                                    UsuarioID = Convert.ToInt32(reader["UsuarioID"]),
                                    Nombre = reader["Nombre"].ToString(),
                                    Apellido = reader["Apellido"].ToString(),
                                    Email = reader["Email"].ToString(),
                                    Telefono = reader["Telefono"].ToString(),
                                    FechaBloqueo = (reader["fechaBloqueo"] == DBNull.Value)
                                       ? (DateTime?)null
                                       : Convert.ToDateTime(reader["fechaBloqueo"]),
                                    // Columnas opcionales: si el procedimiento almacenado aún no las
                                    // devuelve, no se rompe la carga del usuario (bloqueo, roles, perfil).
                                    FotoURL = LeerTextoOpcional(reader, "FotoURL"),
                                    ProveedorLogin = LeerTextoOpcional(reader, "ProveedorLogin") ?? "Manual",
                                    EstaValidado = TieneColumna(reader, "EstaValidado") && reader["EstaValidado"] != DBNull.Value
                                        ? Convert.ToBoolean(reader["EstaValidado"])
                                        : null
                                };
                                return (salida, usuario);
                            }
                        }
                    }
                    return (new SalidaMod { Codigo = 0, Mensaje = "Usuario no encontrado." }, new Usuario());
                }
            }
            catch (Exception ex)
            {
                return (new SalidaMod { Codigo = -1, Mensaje = ex.Message }, new Usuario());
            }
        }
        public SalidaMod ActualizarFotoPerfil(int usuarioId, string? fotoUrl)
        {
            var salida = new SalidaMod();
            try
            {
                using var db = _conexionFll.ObtenerConexion();
                db.Open();
                using var cmd = new MySqlCommand("UPDATE Usuarios SET FotoURL = @p_FotoURL WHERE UsuarioID = @p_UsuarioID", db);
                // "" = el usuario eliminó su foto (NULL = nunca tuvo; ahí se usa la de Google).
                cmd.Parameters.AddWithValue("@p_FotoURL", fotoUrl ?? string.Empty);
                cmd.Parameters.AddWithValue("@p_UsuarioID", usuarioId);

                int filas = cmd.ExecuteNonQuery();
                salida.Codigo = filas > 0 ? 1 : 0;
                salida.Mensaje = filas > 0 ? "Foto de perfil actualizada." : "No se encontró el usuario.";
            }
            catch (Exception ex)
            {
                salida.Codigo = -1;
                salida.Mensaje = ex.Message;
            }
            return salida;
        }
        /// <summary>
        /// Devuelve la foto guardada del usuario. Si no tiene y se entrega una foto de
        /// respaldo (la de Google), la guarda primero: así no se pisa una foto que el
        /// usuario haya subido desde su perfil. Solo se usa cuando FotoURL es NULL
        /// (nunca tuvo foto); "" significa que la eliminó y no se le vuelve a poner.
        /// </summary>
        public string? ObtenerFotoUsuario(int usuarioId, string? fotoRespaldo = null)
        {
            try
            {
                using var db = _conexionFll.ObtenerConexion();
                db.Open();

                if (!string.IsNullOrWhiteSpace(fotoRespaldo)
                    && fotoRespaldo.StartsWith("https://", StringComparison.OrdinalIgnoreCase)
                    && fotoRespaldo.Length <= 500)
                {
                    using var upd = new MySqlCommand(
                        "UPDATE Usuarios SET FotoURL = @FotoURL WHERE UsuarioID = @UsuarioID AND FotoURL IS NULL", db);
                    upd.Parameters.AddWithValue("@FotoURL", fotoRespaldo);
                    upd.Parameters.AddWithValue("@UsuarioID", usuarioId);
                    upd.ExecuteNonQuery();
                }

                using var cmd = new MySqlCommand("SELECT FotoURL FROM Usuarios WHERE UsuarioID = @UsuarioID", db);
                cmd.Parameters.AddWithValue("@UsuarioID", usuarioId);
                var valor = cmd.ExecuteScalar();
                return valor == null || valor == DBNull.Value ? null : Convert.ToString(valor);
            }
            catch (Exception ex)
            {
                Console.WriteLine("Error en ObtenerFotoUsuario: " + ex.Message);
                return fotoRespaldo;
            }
        }
        public async Task<bool> GuardarCambios(Usuario usuario)
        {
            try
            {
                using (var conexion = _conexionFll.ObtenerConexion())
                {
                    await conexion.OpenAsync();
                    using (var cmd = new MySqlCommand("sp_ActualizarUsuario", conexion))
                    {
                        cmd.CommandType = CommandType.StoredProcedure;
                        cmd.Parameters.AddWithValue("@p_UsuarioID", usuario.UsuarioID);
                        cmd.Parameters.AddWithValue("@p_Nombre", usuario.Nombre);
                        cmd.Parameters.AddWithValue("@p_Apellido", usuario.Apellido);
                        cmd.Parameters.AddWithValue("@p_Email", usuario.Email);
                        cmd.Parameters.AddWithValue("@p_Telefono", usuario.Telefono);
                        int filasAfectadas = await cmd.ExecuteNonQueryAsync();
                        return filasAfectadas > 0;
                    }
                }
            }
            catch (Exception ex)
            {
                Console.WriteLine("Error al guardar cambios: " + ex.Message);
                return false;
            }
        }
        public async Task GuardarSesion(int usuarioId, string token, MySqlConnection conexion)
        {
            string sqlDelete = "DELETE FROM SesionesActivas WHERE UsuarioID = @UsuarioID";
            using (var cmdDel = new MySqlCommand(sqlDelete, conexion))
            {
                cmdDel.Parameters.AddWithValue("@UsuarioID", usuarioId);
                await cmdDel.ExecuteNonQueryAsync();
            }

            string sqlInsert = @"INSERT INTO SesionesActivas (UsuarioID, Token, FechaExpiracion, Dispositivo) 
                   VALUES (@UsuarioID, @Token, DATE_ADD(NOW(), INTERVAL 1 HOUR), 'Web Browser')";
            using (var cmd = new MySqlCommand(sqlInsert, conexion))
            {
                cmd.Parameters.AddWithValue("@UsuarioID", usuarioId);
                cmd.Parameters.AddWithValue("@Token", token);
                await cmd.ExecuteNonQueryAsync();
            }
        }
        public async Task GuardarSesion(int usuarioId, string token)
        {
            using (var conexion = _conexionFll.ObtenerConexion())
            {
                await conexion.OpenAsync();

                string sqlDelete = "DELETE FROM SesionesActivas WHERE UsuarioID = @UsuarioID";
                using (var cmdDel = new MySqlCommand(sqlDelete, conexion))
                {
                    cmdDel.Parameters.AddWithValue("@UsuarioID", usuarioId);
                    await cmdDel.ExecuteNonQueryAsync();
                }

                string sqlInsert = @"INSERT INTO SesionesActivas (UsuarioID, Token, FechaExpiracion, Dispositivo) 
                       VALUES (@UsuarioID, @Token, DATE_ADD(NOW(), INTERVAL 1 HOUR), 'Web Browser')";
                using (var cmd = new MySqlCommand(sqlInsert, conexion))
                {
                    cmd.Parameters.AddWithValue("@UsuarioID", usuarioId);
                    cmd.Parameters.AddWithValue("@Token", token);
                    await cmd.ExecuteNonQueryAsync();
                }
            }
        }
        public (SalidaMod salida, List<Usuario> usuarios) ObtenerUsuarios()
        {
            try
            {
                List<Usuario> listaUsuarios = new List<Usuario>();
                using (var conexion = _conexionFll.ObtenerConexion())
                {
                    conexion.Open();
                    string query = "SELECT UsuarioID, Nombre, Apellido, Email, Telefono, Rol, FechaBloqueo FROM Usuarios";

                    using (var cmd = new MySqlCommand(query, conexion))
                    {
                        using (var reader = cmd.ExecuteReader())
                        {
                            while (reader.Read())
                            {
                                listaUsuarios.Add(new Usuario
                                {
                                    UsuarioID = Convert.ToInt32(reader["UsuarioID"]),
                                    Nombre = reader["Nombre"].ToString(),
                                    Apellido = reader["Apellido"].ToString(),
                                    Email = reader["Email"].ToString(),
                                    Telefono = reader["Telefono"].ToString(),
                                    Rol = reader["Rol"].ToString(),
                                    FechaBloqueo = reader["FechaBloqueo"] != DBNull.Value ? (DateTime?)Convert.ToDateTime(reader["FechaBloqueo"]) : null
                                });
                            }
                        }
                    }
                }
                return (new SalidaMod { Codigo = 1, Mensaje = "Usuarios obtenidos correctamente." }, listaUsuarios);
            }
            catch (Exception ex)
            {
                return (new SalidaMod { Codigo = -1, Mensaje = ex.Message }, new List<Usuario>());
            }
        }
        public (SalidaMod salida, bool exito) ActualizarFechaBloqueo(Usuario usuario)
        {
            try
            {
                using (var conexion = _conexionFll.ObtenerConexion())
                {
                    conexion.Open();
                    string query = "UPDATE Usuarios SET FechaBloqueo = @FechaBloqueo WHERE UsuarioID = @UsuarioID";
                    using (var cmd = new MySqlCommand(query, conexion))
                    {
                        cmd.Parameters.AddWithValue("@FechaBloqueo", usuario.FechaBloqueo.HasValue ? (object)usuario.FechaBloqueo.Value : DBNull.Value);
                        cmd.Parameters.AddWithValue("@UsuarioID", usuario.UsuarioID);
                        int filasAfectadas = cmd.ExecuteNonQuery();
                        if (filasAfectadas > 0)
                            return (new SalidaMod { Codigo = 1, Mensaje = $"Usuario {(usuario.FechaBloqueo.HasValue ? "bloqueado" : "desbloqueado")} correctamente." }, true);
                        else
                            return (new SalidaMod { Codigo = 0, Mensaje = "No se encontró el usuario para actualizar." }, false);
                    }
                }
            }
            catch (Exception ex)
            {
                return (new SalidaMod { Codigo = -1, Mensaje = ex.Message }, false);
            }
        }
        public (SalidaMod salida, bool exito) ActualizarRol(Usuario usuario)
        {
            try
            {
                using (var conexion = _conexionFll.ObtenerConexion())
                {
                    conexion.Open();
                    string query = "UPDATE Usuarios SET Rol = @Rol WHERE UsuarioID = @UsuarioID";
                    using (var cmd = new MySqlCommand(query, conexion))
                    {
                        cmd.Parameters.AddWithValue("@Rol", usuario.Rol);
                        cmd.Parameters.AddWithValue("@UsuarioID", usuario.UsuarioID);
                        int filasAfectadas = cmd.ExecuteNonQuery();
                        if (filasAfectadas > 0)
                            return (new SalidaMod { Codigo = 1, Mensaje = "Rol actualizado correctamente." }, true);
                        else
                            return (new SalidaMod { Codigo = 0, Mensaje = "No se encontró el usuario para actualizar el rol." }, false);
                    }
                }
            }
            catch (Exception ex)
            {
                return (new SalidaMod { Codigo = -1, Mensaje = ex.Message }, false);
            }
        }
        public async Task<Usuario?> ObtenerUsuarioPorToken(string token)
        {
            try
            {
                using (var conexion = _conexionFll.ObtenerConexion())
                {
                    var parametros = new { p_Token = token };
                    var usuario = await conexion.QueryFirstOrDefaultAsync<Usuario>(
                        "sp_ObtenerUsuarioPorToken",
                        parametros,
                        commandType: CommandType.StoredProcedure
                    );
                    return usuario;
                }
            }
            catch (Exception ex)
            {
                Console.WriteLine("Error obteniendo usuario por token: " + ex.Message);
                return null;
            }
        }

        public async Task<(SalidaMod salida, Usuario? usuario)> LoginConGoogle(string email, string nombre)
        {
            try
            {
                using (var conexion = _conexionFll.ObtenerConexion())
                {
                    var parametros = new DynamicParameters();
                    parametros.Add("p_Email", email);
                    parametros.Add("p_Nombre", nombre);

                    var usuario = await conexion.QueryFirstOrDefaultAsync<Usuario>(
                        "sp_LoginConGoogle",
                        parametros,
                        commandType: CommandType.StoredProcedure
                    );

                    if (usuario != null)
                    {
                        return (new SalidaMod { Codigo = 1, Mensaje = "Login exitoso." }, usuario);
                    }
                    else
                    {
                        return (new SalidaMod { Codigo = 0, Mensaje = "No se pudo procesar el login o crear el usuario." }, null);
                    }
                }
            }
            catch (Exception ex)
            {
                Console.WriteLine("Error en LoginConGoogle: " + ex.Message);
                return (new SalidaMod { Codigo = -1, Mensaje = "Error en base de datos: " + ex.Message }, null);
            }
        }
        public (SalidaMod salida, List<DireccionMod> direcciones) ObtenerDireccionesPorUsuario(int usuarioId)
        {
            var direcciones = new List<DireccionMod>();
            var salida = new SalidaMod();

            try
            {
                using (var conexion = _conexionFll.ObtenerConexion())
                {
                    conexion.Open();
                    using (var cmd = new MySqlConnector.MySqlCommand("sp_ObtenerDireccionesUsuario", (MySqlConnector.MySqlConnection)conexion))
                    {
                        cmd.CommandType = System.Data.CommandType.StoredProcedure;
                        cmd.Parameters.AddWithValue("p_UsuarioID", usuarioId);

                        using (var reader = cmd.ExecuteReader())
                        {
                            while (reader.Read())
                            {
                                direcciones.Add(new DireccionMod
                                {
                                    DireccionID = Convert.ToInt32(reader["DireccionID"]),
                                    UsuarioID = Convert.ToInt32(reader["UsuarioID"]),
                                    Alias = reader["Alias"] != DBNull.Value ? reader["Alias"].ToString() : string.Empty,
                                    DireccionCompleta = reader["DireccionCompleta"].ToString() ?? string.Empty,
                                    Referencias = reader["Referencias"] != DBNull.Value ? reader["Referencias"].ToString() : string.Empty,
                                    EsPrincipal = Convert.ToBoolean(reader["EsPrincipal"])
                                });
                            }
                        }
                    }
                    salida = new SalidaMod { Codigo = 1, Mensaje = "Direcciones cargadas." };
                }
            }
            catch (Exception ex)
            {
                salida = new SalidaMod { Codigo = -1, Mensaje = ex.Message };
            }

            return (salida, direcciones);
        }
        public SalidaMod GuardarDireccion(DireccionMod direccion)
        {
            var salida = new SalidaMod();
            try
            {
                using (var conexion = _conexionFll.ObtenerConexion())
                {
                    conexion.Open();
                    using (var cmd = new MySqlConnector.MySqlCommand("sp_GuardarDireccion", (MySqlConnector.MySqlConnection)conexion))
                    {
                        cmd.CommandType = System.Data.CommandType.StoredProcedure;
                        cmd.Parameters.AddWithValue("p_DireccionID", direccion.DireccionID);
                        cmd.Parameters.AddWithValue("p_UsuarioID", direccion.UsuarioID);
                        cmd.Parameters.AddWithValue("p_Alias", string.IsNullOrEmpty(direccion.Alias) ? (object)DBNull.Value : direccion.Alias);
                        cmd.Parameters.AddWithValue("p_DireccionCompleta", direccion.DireccionCompleta);
                        cmd.Parameters.AddWithValue("p_Referencias", string.IsNullOrEmpty(direccion.Referencias) ? (object)DBNull.Value : direccion.Referencias);
                        cmd.Parameters.AddWithValue("p_EsPrincipal", direccion.EsPrincipal ? 1 : 0);

                        cmd.ExecuteNonQuery();
                        salida.Codigo = 1;
                        salida.Mensaje = "Dirección guardada con éxito.";
                    }
                }
            }
            catch (Exception ex)
            {
                salida.Codigo = -1;
                salida.Mensaje = ex.Message;
            }
            return salida;
        }

        public SalidaMod EliminarDireccion(int direccionId)
        {
            var salida = new SalidaMod();
            try
            {
                using (var conexion = _conexionFll.ObtenerConexion())
                {
                    conexion.Open();
                    using (var cmd = new MySqlConnector.MySqlCommand("sp_EliminarDireccion", (MySqlConnector.MySqlConnection)conexion))
                    {
                        cmd.CommandType = System.Data.CommandType.StoredProcedure;
                        cmd.Parameters.AddWithValue("p_DireccionID", direccionId);

                        int filas = cmd.ExecuteNonQuery();
                        if (filas > 0)
                        {
                            salida.Codigo = 1;
                            salida.Mensaje = "Dirección eliminada correctamente.";
                        }
                        else
                        {
                            salida.Codigo = 0;
                            salida.Mensaje = "No se encontró la dirección a eliminar.";
                        }
                    }
                }
            }
            catch (Exception ex)
            {
                salida = ErroresBD.ASalida(ex, string.Empty);
            }
            return salida;
        }
        /// <summary>
        /// Indica si la dirección pertenece al usuario indicado (evita que un usuario
        /// modifique o elimine direcciones de otra cuenta).
        /// </summary>
        public bool DireccionPerteneceAUsuario(int direccionId, int usuarioId)
        {
            try
            {
                using var db = _conexionFll.ObtenerConexion();
                db.Open();
                using var cmd = new MySqlCommand(
                    "SELECT COUNT(*) FROM Direcciones WHERE DireccionID = @DireccionID AND UsuarioID = @UsuarioID", db);
                cmd.Parameters.AddWithValue("@DireccionID", direccionId);
                cmd.Parameters.AddWithValue("@UsuarioID", usuarioId);
                return Convert.ToInt32(cmd.ExecuteScalar()) > 0;
            }
            catch (Exception ex)
            {
                Console.WriteLine("Error verificando propietario de dirección: " + ex.Message);
                return false;
            }
        }

        /// <summary>
        /// Actualiza los datos editables del perfil. El teléfono NO se modifica aquí:
        /// solo cambia tras verificarlo por WhatsApp (ver ActualizarTelefonoVerificado).
        /// </summary>
        public SalidaMod ActualizarPerfil(int usuarioId, string nombre, string apellido)
        {
            try
            {
                using var db = _conexionFll.ObtenerConexion();
                db.Open();
                using var cmd = new MySqlCommand(
                    "UPDATE Usuarios SET Nombre = @Nombre, Apellido = @Apellido WHERE UsuarioID = @UsuarioID", db);
                cmd.Parameters.AddWithValue("@Nombre", nombre);
                cmd.Parameters.AddWithValue("@Apellido", apellido);
                cmd.Parameters.AddWithValue("@UsuarioID", usuarioId);

                int filas = cmd.ExecuteNonQuery();
                return filas > 0
                    ? new SalidaMod { Codigo = 1, Mensaje = "Perfil actualizado correctamente." }
                    : new SalidaMod { Codigo = 0, Mensaje = "No se encontró el usuario." };
            }
            catch (Exception ex)
            {
                return new SalidaMod { Codigo = -1, Mensaje = ex.Message };
            }
        }

        /// <summary>True si el teléfono ya está registrado en otra cuenta (Telefono es UNIQUE).</summary>
        public bool TelefonoEnOtraCuenta(string telefono, int usuarioId)
        {
            using var db = _conexionFll.ObtenerConexion();
            db.Open();
            using var cmd = new MySqlCommand(
                "SELECT COUNT(*) FROM Usuarios WHERE Telefono = @Telefono AND UsuarioID <> @UsuarioID", db);
            cmd.Parameters.AddWithValue("@Telefono", telefono);
            cmd.Parameters.AddWithValue("@UsuarioID", usuarioId);
            return Convert.ToInt32(cmd.ExecuteScalar()) > 0;
        }

        /// <summary>
        /// Guarda el teléfono una vez que el código OTP fue validado y lo marca como verificado.
        /// </summary>
        public SalidaMod ActualizarTelefonoVerificado(int usuarioId, string telefono)
        {
            try
            {
                using var db = _conexionFll.ObtenerConexion();
                db.Open();
                using var cmd = new MySqlCommand(
                    @"UPDATE Usuarios
                         SET Telefono = @Telefono, EstaValidado = 1, CodigoWhatsApp = NULL
                       WHERE UsuarioID = @UsuarioID", db);
                cmd.Parameters.AddWithValue("@Telefono", telefono);
                cmd.Parameters.AddWithValue("@UsuarioID", usuarioId);

                int filas = cmd.ExecuteNonQuery();
                return filas > 0
                    ? new SalidaMod { Codigo = 1, Mensaje = "Teléfono verificado y actualizado." }
                    : new SalidaMod { Codigo = 0, Mensaje = "No se encontró el usuario." };
            }
            catch (Exception ex)
            {
                return new SalidaMod { Codigo = -1, Mensaje = ex.Message };
            }
        }

        private static bool TieneColumna(IDataRecord reader, string columna)
        {
            for (int i = 0; i < reader.FieldCount; i++)
            {
                if (reader.GetName(i).Equals(columna, StringComparison.OrdinalIgnoreCase))
                    return true;
            }
            return false;
        }

        private static string? LeerTextoOpcional(IDataRecord reader, string columna)
        {
            if (!TieneColumna(reader, columna)) return null;
            var valor = reader[columna];
            return valor == DBNull.Value ? null : valor.ToString();
        }
    }
}
