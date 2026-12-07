using MySqlConnector;
using PetShopApi.Models;

namespace PetShopApi.DAL
{
    /// <summary>
    /// Convierte excepciones de MySQL en SalidaMod. Los procedimientos almacenados lanzan
    /// errores de negocio con SIGNAL SQLSTATE '45000' (stock insuficiente, dirección en uso, etc.):
    /// esos mensajes se muestran tal cual al usuario con Codigo = 0. El resto son errores técnicos.
    /// </summary>
    public static class ErroresBD
    {
        public const string SqlStateNegocio = "45000";

        public static SalidaMod ASalida(Exception ex, string prefijoTecnico = "Error BD: ")
        {
            if (ex is MySqlException mysql && mysql.SqlState == SqlStateNegocio)
                return new SalidaMod { Codigo = 0, Mensaje = mysql.Message };

            return new SalidaMod { Codigo = -1, Mensaje = prefijoTecnico + ex.Message };
        }
    }
}
