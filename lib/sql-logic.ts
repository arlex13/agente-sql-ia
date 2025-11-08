import msnodesqlv8 from "msnodesqlv8";
import type {
  ResultadoConexion,
  ResultadoConsulta,
  ResultadoEsquema,
  ResultadoInsercion,
  ResultadoEliminacion,
  ResultadoAgregarColumna,
  ResultadoEliminarColumna,
  ResultadoModificarColumna,
  ResultadoCrearTabla,
  ResultadoEliminarTabla,
  ResultadoVaciarTabla,
  DefinicionColumna,
} from "./types";

class SQLConfig {
  private static connectionString: string | null = null;

  static setConnectionString(connStr: string) {
    this.connectionString = connStr;
  }

  static getConnectionString(): string {
    if (!this.connectionString) {
      throw new Error('Connection string no configurado. Llama a SQLConfig.setConnectionString() primero.');
    }
    return this.connectionString;
  }

  static isConfigured(): boolean {
    return this.connectionString !== null;
  }
}

export { SQLConfig };

export function queryPromise(connectionString: string, query: string, timeoutMs: number = 15000): Promise<any[]> {
  return new Promise((resolve, reject) => {
    let completed = false;

    const timeoutId = setTimeout(() => {
      if (!completed) {
        completed = true;
        reject(new Error(`La consulta excedió el tiempo límite de ${timeoutMs}ms. Verifica la conexión a SQL Server.`));
      }
    }, timeoutMs);

    msnodesqlv8.query(connectionString, query, (err, rows) => {
      if (!completed) {
        completed = true;
        clearTimeout(timeoutId);
        
        if (err) reject(err);
        else resolve(rows || []);
      }
    });
  });
}

export async function verificarConexion(connectionString?: string): Promise<ResultadoConexion> {
  const connStr = connectionString || SQLConfig.getConnectionString();
  
  try {
    const resultado = await queryPromise(connStr, 'SELECT DB_NAME() as base_datos');
    return {
      conectado: true,
      baseDatos: resultado[0].base_datos,
    };
  } catch (error: any) {
    return {
      conectado: false,
      error: error.message,
    };
  }
}

function parsearTabla(tabla: string): { esquema: string; nombreTabla: string; tablaCompleta: string } {
  const partes = tabla.split('.');
  const esquema = partes.length === 2 ? partes[0] : 'dbo';
  const nombreTabla = partes.length === 2 ? partes[1] : partes[0];
  const tablaCompleta = `${esquema}.${nombreTabla}`;
  return { esquema, nombreTabla, tablaCompleta };
}

function valorToSQL(valor: any): string {
  if (valor === null || valor === undefined) return 'NULL';
  if (typeof valor === 'number') return String(valor);
  if (typeof valor === 'boolean') return valor ? '1' : '0';
  if (typeof valor === 'string') return `'${valor.replace(/'/g, "''")}'`;
  return `'${JSON.stringify(valor).replace(/'/g, "''")}'`;
}

async function ejecutarConTransaccion(
  connectionString: string,
  sql: string,
  confirmar: boolean
): Promise<{ resultado: any[]; tiempoEjecucion: number }> {
  const tiempoInicio = Date.now();
  const accion = confirmar ? 'COMMIT TRANSACTION' : 'ROLLBACK TRANSACTION';
  
  const sqlTransaccion = `
    BEGIN TRANSACTION;
    ${sql};
    ${accion};
  `;
  
  const resultado = await queryPromise(connectionString, sqlTransaccion);
  const tiempoEjecucion = Date.now() - tiempoInicio;
  
  return { resultado, tiempoEjecucion };
}

export const ejecutar_consulta = {
  nombre: 'ejecutar_consulta',
  descripcion: 'Ejecuta una consulta SQL de solo lectura (SELECT) en la base de datos SQL Server. Devuelve los resultados en formato JSON.',
  async ejecutar(sql: string): Promise<ResultadoConsulta> {
    const connectionString = SQLConfig.getConnectionString();
    const sqlLimpio = sql.trim().toUpperCase();
    
    if (!sqlLimpio.startsWith('SELECT') && !sqlLimpio.startsWith('WITH')) {
      return {
        exito: false,
        error: "Solo se permiten consultas SELECT o WITH (consultas de lectura)",
        sugerencia: "Usa SELECT para consultar datos. No se permiten INSERT, UPDATE, DELETE, etc.",
      };
    }

    try {
      const tiempoInicio = Date.now();
      const resultado = await queryPromise(connectionString, sql);
      const tiempoEjecucion = Date.now() - tiempoInicio;

      return {
        exito: true,
        tiempoEjecucion: `${tiempoEjecucion}ms`,
        cantidadFilas: resultado.length,
        datos: resultado,
      };
    } catch (error: any) {
      return {
        exito: false,
        error: error.message,
      };
    }
  }
};

export const obtener_esquema_completo = {
  nombre: 'obtener_esquema_completo',
  descripcion: 'Obtiene el esquema completo de la base de datos SQL Server, incluyendo todas las tablas, columnas, tipos de datos, constraints y relaciones. Da contexto completo al LLM para generar consultas.',
  async ejecutar(): Promise<ResultadoEsquema> {
    const connectionString = SQLConfig.getConnectionString();
    
    try {
      const tablas = await queryPromise(connectionString, `
        SELECT 
          SCHEMA_NAME(t.schema_id) as esquema,
          t.name as tabla
        FROM sys.tables t
        WHERE t.is_ms_shipped = 0
        ORDER BY SCHEMA_NAME(t.schema_id), t.name
      `);

      const esquemaCompleto = await Promise.all(
        tablas.map(async (tabla: any) => {
          const columnas = await queryPromise(connectionString, `
            SELECT 
              c.name as nombre,
              TYPE_NAME(c.user_type_id) as tipo,
              c.max_length as longitud_maxima,
              c.is_nullable as es_nulo,
              OBJECT_DEFINITION(c.default_object_id) as valor_defecto
            FROM sys.columns c
            INNER JOIN sys.tables t ON c.object_id = t.object_id
            WHERE SCHEMA_NAME(t.schema_id) = '${tabla.esquema}' 
              AND t.name = '${tabla.tabla}'
            ORDER BY c.column_id
          `);

          const constraints = await queryPromise(connectionString, `
            SELECT 
              kc.name as nombre_constraint,
              kc.type_desc as tipo_constraint,
              STRING_AGG(c.name, ', ') WITHIN GROUP (ORDER BY ic.key_ordinal) as columnas
            FROM sys.key_constraints kc
            INNER JOIN sys.tables t ON kc.parent_object_id = t.object_id
            INNER JOIN sys.index_columns ic ON kc.parent_object_id = ic.object_id 
              AND kc.unique_index_id = ic.index_id
            INNER JOIN sys.columns c ON ic.object_id = c.object_id 
              AND ic.column_id = c.column_id
            WHERE SCHEMA_NAME(t.schema_id) = '${tabla.esquema}' 
              AND t.name = '${tabla.tabla}'
            GROUP BY kc.name, kc.type_desc
          `);

          const relaciones = await queryPromise(connectionString, `
            SELECT 
              COL_NAME(fkc.parent_object_id, fkc.parent_column_id) as columna_origen,
              SCHEMA_NAME(t2.schema_id) as esquema_destino,
              t2.name as tabla_destino,
              COL_NAME(fkc.referenced_object_id, fkc.referenced_column_id) as columna_destino
            FROM sys.foreign_key_columns fkc
            INNER JOIN sys.tables t1 ON fkc.parent_object_id = t1.object_id
            INNER JOIN sys.tables t2 ON fkc.referenced_object_id = t2.object_id
            WHERE SCHEMA_NAME(t1.schema_id) = '${tabla.esquema}' 
              AND t1.name = '${tabla.tabla}'
          `);

          return {
            esquema: tabla.esquema,
            tabla: tabla.tabla,
            nombreCompleto: `${tabla.esquema}.${tabla.tabla}`,
            columnas: columnas,
            constraints: constraints,
            relaciones: relaciones,
          };
        })
      );

      return {
        exito: true,
        totalTablas: esquemaCompleto.length,
        esquema: esquemaCompleto,
        resumen: `Se encontraron ${esquemaCompleto.length} tablas en la base de datos`,
      };
    } catch (error: any) {
      return {
        exito: false,
        error: error.message,
      };
    }
  }
};

export const insertar_datos = {
  nombre: 'insertar_datos',
  descripcion: 'Inserta datos en SQL Server. Usa obtener_esquema_completo para ver qué campos necesita cada tabla. Primero valida sin confirmar, luego ejecuta con confirmar:true después de la confirmación del usuario.',
  
  async ejecutar(
    tabla: string, 
    datos: Record<string, any>, 
    confirmar: boolean = false
  ): Promise<ResultadoInsercion> {
    const connectionString = SQLConfig.getConnectionString();
    const { tablaCompleta } = parsearTabla(tabla);

    try {
      const campos = Object.keys(datos);
      
      if (campos.length === 0) {
        return {
          exito: false,
          mensaje: 'No se proporcionaron datos para insertar',
        };
      }

      const camposSQL = campos.join(', ');
      const valoresSQL = Object.values(datos).map(valorToSQL).join(', ');
      const sqlGenerado = `INSERT INTO ${tablaCompleta} (${camposSQL}) VALUES (${valoresSQL})`;

      const tiempoInicio = Date.now();
      const accion = confirmar ? 'COMMIT TRANSACTION' : 'ROLLBACK TRANSACTION';
      
      const sqlTransaccion = `
        BEGIN TRANSACTION;
        BEGIN TRY
          ${sqlGenerado};
          SELECT @@ROWCOUNT as filas_afectadas, SCOPE_IDENTITY() as id_generado;
          ${accion};
        END TRY
        BEGIN CATCH
          ROLLBACK TRANSACTION;
          THROW;
        END CATCH;
      `;

      const resultado = await queryPromise(connectionString, sqlTransaccion);
      const tiempoEjecucion = Date.now() - tiempoInicio;
      const info = resultado[resultado.length - 1];

      return {
        exito: true,
        mensaje: confirmar
          ? (info?.id_generado 
              ? `Registro insertado exitosamente con ID: ${info.id_generado}`
              : `Registro insertado exitosamente`)
          : 'Datos validados correctamente. Listo para insertar.',
        tabla: tablaCompleta,
        datos: datos,
        idGenerado: confirmar ? info?.id_generado || null : null,
        idPreview: !confirmar ? info?.id_generado || null : null,
        filasAfectadas: info?.filas_afectadas || 0,
        tiempoEjecucion: `${tiempoEjecucion}ms`,
      };
    } catch (error: any) {
      return {
        exito: false,
        mensaje: confirmar 
          ? `Error al ejecutar la inserción: ${error.message}`
          : `Error de validación: ${error.message}`,
      };
    }
  }
};

export const actualizar_datos = {
  nombre: 'actualizar_datos',
  descripcion: 'Actualiza registros en SQL Server. SIEMPRE debes primero hacer un SELECT para mostrar al usuario QUÉ se va a actualizar, luego pedir confirmación con confirmar:false (ejecuta con ROLLBACK para validar), y finalmente ejecutar con confirmar:true (COMMIT).',
  
  async ejecutar(
    tabla: string,
    datos: Record<string, any>,
    condicion: string,
    confirmar: boolean = false
  ): Promise<ResultadoInsercion> {
    const connectionString = SQLConfig.getConnectionString();
    const { tablaCompleta } = parsearTabla(tabla);

    try {
      if (!condicion || condicion.trim() === '') {
        return {
          exito: false,
          mensaje: 'SEGURIDAD: Debes proporcionar una condición WHERE. No se permite actualizar todos los registros sin condición.',
        };
      }

      const campos = Object.keys(datos);
      
      if (campos.length === 0) {
        return {
          exito: false,
          mensaje: 'No se proporcionaron datos para actualizar',
        };
      }

      const condicionLimpia = condicion.trim().toUpperCase().startsWith('WHERE') 
        ? condicion.trim() 
        : `WHERE ${condicion.trim()}`;
      
      const setSQL = campos.map(campo => `${campo} = ${valorToSQL(datos[campo])}`).join(', ');
      const sqlGenerado = `UPDATE ${tablaCompleta} SET ${setSQL} ${condicionLimpia}`;

      const { tiempoEjecucion } = await ejecutarConTransaccion(connectionString, sqlGenerado, confirmar);

      return {
        exito: true,
        mensaje: confirmar
          ? 'Registro(s) actualizado(s) exitosamente (COMMIT)'
          : 'Actualización validada exitosamente (con ROLLBACK). ¿Confirmas ejecutar permanentemente?',
        tabla: tablaCompleta,
        datos: datos,
        condicion: condicionLimpia,
        tiempoEjecucion: `${tiempoEjecucion}ms`,
      };
    } catch (error: any) {
      return {
        exito: false,
        mensaje: `Error al actualizar: ${error.message}`,
      };
    }
  }
};

export const eliminar_datos = {
  nombre: 'eliminar_datos',
  descripcion: 'Elimina registros de SQL Server. SIEMPRE debes primero hacer un SELECT para mostrar al usuario QUÉ se va a eliminar, luego pedir confirmación con confirmar:false, y finalmente ejecutar con confirmar:true.',
  
  async ejecutar(
    tabla: string, 
    condicion: string, 
    confirmar: boolean = false
  ): Promise<ResultadoEliminacion> {
    const connectionString = SQLConfig.getConnectionString();
    const { tablaCompleta } = parsearTabla(tabla);

    try {
      if (!condicion || condicion.trim() === '') {
        return {
          exito: false,
          mensaje: 'SEGURIDAD: Debes proporcionar una condición WHERE. No se permite eliminar todos los registros sin condición.',
        };
      }

      const condicionLimpia = condicion.trim().toUpperCase().startsWith('WHERE') 
        ? condicion.trim() 
        : `WHERE ${condicion.trim()}`;
      
      const sqlGenerado = `DELETE FROM ${tablaCompleta} ${condicionLimpia}`;

      if (!confirmar) {
        return {
          exito: true,
          mensaje: 'Operación lista para ejecutar. ¿Confirmas la eliminación?',
          tabla: tablaCompleta,
          condicion: condicionLimpia,
        };
      }

      const tiempoInicio = Date.now();
      await queryPromise(connectionString, sqlGenerado);
      const tiempoEjecucion = Date.now() - tiempoInicio;

      return {
        exito: true,
        mensaje: 'Registro(s) eliminado(s) exitosamente',
        tabla: tablaCompleta,
        condicion: condicionLimpia,
        tiempoEjecucion: `${tiempoEjecucion}ms`,
      };
    } catch (error: any) {
      return {
        exito: false,
        mensaje: `Error al eliminar: ${error.message}`,
      };
    }
  }
};

export const agregar_columna = {
  nombre: 'agregar_columna',
  descripcion: 'Agrega una nueva columna a una tabla en SQL Server. SIEMPRE debes primero validar con confirmar:false (ejecuta con ROLLBACK para validar), y finalmente ejecutar con confirmar:true (COMMIT).',
  
  async ejecutar(
    tabla: string,
    nombreColumna: string,
    tipoDato: string,
    nullable: boolean = true,
    valorDefault?: any,
    confirmar: boolean = false
  ): Promise<ResultadoAgregarColumna> {
    const connectionString = SQLConfig.getConnectionString();
    const { esquema, nombreTabla, tablaCompleta } = parsearTabla(tabla);

    try {
      if (!nombreColumna || nombreColumna.trim() === '') {
        return {
          exito: false,
          mensaje: 'ERROR: Debes proporcionar un nombre de columna válido.',
        };
      }

      if (!tipoDato || tipoDato.trim() === '') {
        return {
          exito: false,
          mensaje: 'ERROR: Debes proporcionar un tipo de dato válido (ej: VARCHAR(50), INT, BIT, DATETIME, etc.).',
        };
      }

      const nombreColumnaLimpio = nombreColumna.trim();
      const tipoDatoLimpio = tipoDato.trim().toUpperCase();

      const tablaExiste = await queryPromise(connectionString, `
        SELECT COUNT(*) as existe 
        FROM INFORMATION_SCHEMA.TABLES 
        WHERE TABLE_SCHEMA = '${esquema}' AND TABLE_NAME = '${nombreTabla}'
      `);

      if (!tablaExiste[0]?.existe || tablaExiste[0].existe === 0) {
        return {
          exito: false,
          mensaje: `ERROR: La tabla ${tablaCompleta} no existe en la base de datos.`,
        };
      }

      const columnaExiste = await queryPromise(connectionString, `
        SELECT COUNT(*) as existe 
        FROM INFORMATION_SCHEMA.COLUMNS 
        WHERE TABLE_SCHEMA = '${esquema}' 
          AND TABLE_NAME = '${nombreTabla}' 
          AND COLUMN_NAME = '${nombreColumnaLimpio}'
      `);

      if (columnaExiste[0]?.existe && columnaExiste[0].existe > 0) {
        return {
          exito: false,
          mensaje: `ERROR: La columna '${nombreColumnaLimpio}' ya existe en la tabla ${tablaCompleta}.`,
        };
      }

      const nullConstraint = nullable ? 'NULL' : 'NOT NULL';
      const defaultConstraint = (valorDefault !== undefined && valorDefault !== null) 
        ? ` DEFAULT ${valorToSQL(valorDefault)}` 
        : '';

      const sqlGenerado = `ALTER TABLE ${tablaCompleta} ADD ${nombreColumnaLimpio} ${tipoDatoLimpio} ${nullConstraint}${defaultConstraint}`;

      const { tiempoEjecucion } = await ejecutarConTransaccion(connectionString, sqlGenerado, confirmar);

      if (!confirmar) {
        return {
          exito: true,
          mensaje: 'Operación validada exitosamente (con ROLLBACK). ¿Confirmas agregar la columna permanentemente?',
          tabla: tablaCompleta,
          nombreColumna: nombreColumnaLimpio,
          tipoDato: tipoDatoLimpio,
          nullable: nullable,
          valorDefault: valorDefault,
          sqlGenerado: sqlGenerado,
          tiempoEjecucion: `${tiempoEjecucion}ms`,
        };
      }

      const infoColumna = await queryPromise(connectionString, `
        SELECT 
          COLUMN_NAME as nombre,
          DATA_TYPE as tipo,
          CHARACTER_MAXIMUM_LENGTH as longitud_maxima,
          IS_NULLABLE as es_nullable,
          COLUMN_DEFAULT as valor_default
        FROM INFORMATION_SCHEMA.COLUMNS 
        WHERE TABLE_SCHEMA = '${esquema}' 
          AND TABLE_NAME = '${nombreTabla}' 
          AND COLUMN_NAME = '${nombreColumnaLimpio}'
      `);

      return {
        exito: true,
        mensaje: 'Columna agregada exitosamente (COMMIT)',
        tabla: tablaCompleta,
        nombreColumna: nombreColumnaLimpio,
        tipoDato: tipoDatoLimpio,
        nullable: nullable,
        valorDefault: valorDefault,
        sqlGenerado: sqlGenerado,
        tiempoEjecucion: `${tiempoEjecucion}ms`,
        infoColumna: infoColumna[0] || null,
      };
    } catch (error: any) {
      return {
        exito: false,
        mensaje: `Error al agregar columna: ${error.message}`,
      };
    }
  }
};

export const eliminar_columna = {
  nombre: 'eliminar_columna',
  descripcion: 'Elimina una columna de una tabla en SQL Server. SIEMPRE debes primero hacer un SELECT para mostrar al usuario QUÉ datos se perderán, luego validar con confirmar:false (ejecuta con ROLLBACK), y finalmente ejecutar con confirmar:true (COMMIT).',
  
  async ejecutar(
    tabla: string,
    nombreColumna: string,
    confirmar: boolean = false
  ): Promise<ResultadoEliminarColumna> {
    const connectionString = SQLConfig.getConnectionString();
    const { esquema, nombreTabla, tablaCompleta } = parsearTabla(tabla);

    try {
      if (!nombreColumna || nombreColumna.trim() === '') {
        return {
          exito: false,
          mensaje: 'ERROR: Debes proporcionar un nombre de columna válido.',
        };
      }

      const nombreColumnaLimpio = nombreColumna.trim();

      const tablaExiste = await queryPromise(connectionString, `
        SELECT COUNT(*) as existe 
        FROM INFORMATION_SCHEMA.TABLES 
        WHERE TABLE_SCHEMA = '${esquema}' AND TABLE_NAME = '${nombreTabla}'
      `);

      if (!tablaExiste[0]?.existe || tablaExiste[0].existe === 0) {
        return {
          exito: false,
          mensaje: `ERROR: La tabla ${tablaCompleta} no existe en la base de datos.`,
        };
      }

      const columnaExiste = await queryPromise(connectionString, `
        SELECT COUNT(*) as existe 
        FROM INFORMATION_SCHEMA.COLUMNS 
        WHERE TABLE_SCHEMA = '${esquema}' 
          AND TABLE_NAME = '${nombreTabla}' 
          AND COLUMN_NAME = '${nombreColumnaLimpio}'
      `);

      if (!columnaExiste[0]?.existe || columnaExiste[0].existe === 0) {
        return {
          exito: false,
          mensaje: `ERROR: La columna '${nombreColumnaLimpio}' no existe en la tabla ${tablaCompleta}.`,
        };
      }

      const infoColumna = await queryPromise(connectionString, `
        SELECT 
          COLUMN_NAME as nombre,
          DATA_TYPE as tipo,
          CHARACTER_MAXIMUM_LENGTH as longitud_maxima,
          IS_NULLABLE as es_nullable,
          COLUMN_DEFAULT as valor_default
        FROM INFORMATION_SCHEMA.COLUMNS 
        WHERE TABLE_SCHEMA = '${esquema}' 
          AND TABLE_NAME = '${nombreTabla}' 
          AND COLUMN_NAME = '${nombreColumnaLimpio}'
      `);

      const esPrimaryKey = await queryPromise(connectionString, `
        SELECT COUNT(*) as es_pk
        FROM INFORMATION_SCHEMA.KEY_COLUMN_USAGE kcu
        INNER JOIN INFORMATION_SCHEMA.TABLE_CONSTRAINTS tc 
          ON kcu.CONSTRAINT_NAME = tc.CONSTRAINT_NAME
          AND kcu.TABLE_SCHEMA = tc.TABLE_SCHEMA
          AND kcu.TABLE_NAME = tc.TABLE_NAME
        WHERE tc.CONSTRAINT_TYPE = 'PRIMARY KEY'
          AND kcu.TABLE_SCHEMA = '${esquema}'
          AND kcu.TABLE_NAME = '${nombreTabla}'
          AND kcu.COLUMN_NAME = '${nombreColumnaLimpio}'
      `);

      if (esPrimaryKey[0]?.es_pk > 0) {
        return {
          exito: false,
          mensaje: `ERROR: No se puede eliminar la columna '${nombreColumnaLimpio}' porque es parte de la PRIMARY KEY de la tabla ${tablaCompleta}.`,
          advertencias: ['La columna es PRIMARY KEY', 'Debes eliminar la constraint PRIMARY KEY primero'],
        };
      }

      const esForeignKey = await queryPromise(connectionString, `
        SELECT 
          fk.name as fk_name,
          OBJECT_NAME(fk.referenced_object_id) as tabla_referenciada
        FROM sys.foreign_keys fk
        INNER JOIN sys.foreign_key_columns fkc ON fk.object_id = fkc.constraint_object_id
        INNER JOIN sys.columns c ON fkc.parent_object_id = c.object_id AND fkc.parent_column_id = c.column_id
        INNER JOIN sys.tables t ON fk.parent_object_id = t.object_id
        WHERE SCHEMA_NAME(t.schema_id) = '${esquema}'
          AND t.name = '${nombreTabla}'
          AND c.name = '${nombreColumnaLimpio}'
      `);

      if (esForeignKey.length > 0) {
        const fkNames = esForeignKey.map((fk: any) => `${fk.fk_name} (→ ${fk.tabla_referenciada})`).join(', ');
        return {
          exito: false,
          mensaje: `ERROR: No se puede eliminar la columna '${nombreColumnaLimpio}' porque es parte de FOREIGN KEY(s): ${fkNames}`,
          advertencias: ['La columna es FOREIGN KEY', 'Debes eliminar las constraints FOREIGN KEY primero'],
        };
      }

      const esReferenciada = await queryPromise(connectionString, `
        SELECT 
          fk.name as fk_name,
          SCHEMA_NAME(t.schema_id) as esquema_origen,
          t.name as tabla_origen
        FROM sys.foreign_keys fk
        INNER JOIN sys.foreign_key_columns fkc ON fk.object_id = fkc.constraint_object_id
        INNER JOIN sys.columns c ON fkc.referenced_object_id = c.object_id AND fkc.referenced_column_id = c.column_id
        INNER JOIN sys.tables t ON fk.parent_object_id = t.object_id
        INNER JOIN sys.tables t2 ON fk.referenced_object_id = t2.object_id
        WHERE SCHEMA_NAME(t2.schema_id) = '${esquema}'
          AND t2.name = '${nombreTabla}'
          AND c.name = '${nombreColumnaLimpio}'
      `);

      if (esReferenciada.length > 0) {
        const refNames = esReferenciada.map((ref: any) => `${ref.esquema_origen}.${ref.tabla_origen} (${ref.fk_name})`).join(', ');
        return {
          exito: false,
          mensaje: `ERROR: No se puede eliminar la columna '${nombreColumnaLimpio}' porque es referenciada por FOREIGN KEY(s) desde: ${refNames}`,
          advertencias: ['La columna es referenciada por otras tablas', 'Debes eliminar las constraints FOREIGN KEY en las tablas que la referencian'],
        };
      }

      const indexes = await queryPromise(connectionString, `
        SELECT 
          i.name as index_name,
          i.is_unique,
          i.is_primary_key
        FROM sys.indexes i
        INNER JOIN sys.index_columns ic ON i.object_id = ic.object_id AND i.index_id = ic.index_id
        INNER JOIN sys.columns c ON ic.object_id = c.object_id AND ic.column_id = c.column_id
        INNER JOIN sys.tables t ON i.object_id = t.object_id
        WHERE SCHEMA_NAME(t.schema_id) = '${esquema}'
          AND t.name = '${nombreTabla}'
          AND c.name = '${nombreColumnaLimpio}'
          AND i.is_primary_key = 0
      `);

      const advertencias: string[] = [];
      if (indexes.length > 0) {
        const indexNames = indexes.map((idx: any) => idx.index_name).join(', ');
        advertencias.push(`La columna tiene ${indexes.length} índice(s): ${indexNames}`);
        advertencias.push('Los índices serán eliminados automáticamente');
      }

      const sqlGenerado = `ALTER TABLE ${tablaCompleta} DROP COLUMN ${nombreColumnaLimpio}`;

      if (!confirmar) {
        const { tiempoEjecucion } = await ejecutarConTransaccion(connectionString, sqlGenerado, false);

        return {
          exito: true,
          mensaje: 'Operación validada exitosamente (con ROLLBACK). ¿Confirmas eliminar la columna permanentemente?',
          tabla: tablaCompleta,
          nombreColumna: nombreColumnaLimpio,
          sqlGenerado: sqlGenerado,
          tiempoEjecucion: `${tiempoEjecucion}ms`,
          advertencias: advertencias.length > 0 ? advertencias : undefined,
          infoColumna: infoColumna[0] || null,
        };
      }

      const { tiempoEjecucion } = await ejecutarConTransaccion(connectionString, sqlGenerado, true);

      return {
        exito: true,
        mensaje: 'Columna eliminada exitosamente (COMMIT)',
        tabla: tablaCompleta,
        nombreColumna: nombreColumnaLimpio,
        sqlGenerado: sqlGenerado,
        tiempoEjecucion: `${tiempoEjecucion}ms`,
        advertencias: advertencias.length > 0 ? advertencias : undefined,
        infoColumna: infoColumna[0] || null,
      };
    } catch (error: any) {
      return {
        exito: false,
        mensaje: `Error al eliminar columna: ${error.message}`,
      };
    }
  }
};

export const modificar_columna = {
  nombre: 'modificar_columna',
  descripcion: 'Modifica una columna existente en SQL Server (cambiar tipo, NULL/NOT NULL, DEFAULT). SIEMPRE debes primero hacer un SELECT para mostrar datos actuales, validar con confirmar:false (ROLLBACK), y finalmente ejecutar con confirmar:true (COMMIT).',
  
  async ejecutar(
    tabla: string,
    nombreColumna: string,
    nuevoTipoDato?: string,
    nullable?: boolean,
    valorDefault?: any,
    confirmar: boolean = false
  ): Promise<ResultadoModificarColumna> {
    const connectionString = SQLConfig.getConnectionString();
    const { esquema, nombreTabla, tablaCompleta } = parsearTabla(tabla);

    try {
      if (!nombreColumna || nombreColumna.trim() === '') {
        return {
          exito: false,
          mensaje: 'ERROR: Debes proporcionar un nombre de columna válido.',
        };
      }

      if (!nuevoTipoDato && nullable === undefined && valorDefault === undefined) {
        return {
          exito: false,
          mensaje: 'ERROR: Debes especificar al menos un cambio: nuevoTipoDato, nullable o valorDefault.',
        };
      }

      const nombreColumnaLimpio = nombreColumna.trim();

      const tablaExiste = await queryPromise(connectionString, `
        SELECT COUNT(*) as existe 
        FROM INFORMATION_SCHEMA.TABLES 
        WHERE TABLE_SCHEMA = '${esquema}' AND TABLE_NAME = '${nombreTabla}'
      `);

      if (!tablaExiste[0]?.existe || tablaExiste[0].existe === 0) {
        return {
          exito: false,
          mensaje: `ERROR: La tabla ${tablaCompleta} no existe en la base de datos.`,
        };
      }

      const infoColumnaAntes = await queryPromise(connectionString, `
        SELECT 
          COLUMN_NAME as nombre,
          DATA_TYPE as tipo,
          CHARACTER_MAXIMUM_LENGTH as longitud_maxima,
          NUMERIC_PRECISION as precision_numerica,
          NUMERIC_SCALE as escala_numerica,
          IS_NULLABLE as es_nullable,
          COLUMN_DEFAULT as valor_default
        FROM INFORMATION_SCHEMA.COLUMNS 
        WHERE TABLE_SCHEMA = '${esquema}' 
          AND TABLE_NAME = '${nombreTabla}' 
          AND COLUMN_NAME = '${nombreColumnaLimpio}'
      `);

      if (infoColumnaAntes.length === 0) {
        return {
          exito: false,
          mensaje: `ERROR: La columna '${nombreColumnaLimpio}' no existe en la tabla ${tablaCompleta}.`,
        };
      }

      const columnaActual = infoColumnaAntes[0];
      const advertencias: string[] = [];

      let tipoDatoActual = columnaActual.tipo.toUpperCase();
      if (columnaActual.longitud_maxima && columnaActual.longitud_maxima > 0 && columnaActual.longitud_maxima !== -1) {
        tipoDatoActual += `(${columnaActual.longitud_maxima})`;
      } else if (columnaActual.precision_numerica) {
        if (columnaActual.escala_numerica) {
          tipoDatoActual += `(${columnaActual.precision_numerica},${columnaActual.escala_numerica})`;
        } else {
          tipoDatoActual += `(${columnaActual.precision_numerica})`;
        }
      }

      const tipoDatoFinal = nuevoTipoDato ? nuevoTipoDato.trim().toUpperCase() : tipoDatoActual;
      const nullableFinal = nullable !== undefined ? nullable : (columnaActual.es_nullable === 'YES');

      if (nuevoTipoDato && nuevoTipoDato.trim().toUpperCase() !== tipoDatoActual) {
        const hayDatos = await queryPromise(connectionString, `
          SELECT COUNT(*) as tiene_datos 
          FROM ${tablaCompleta} 
          WHERE ${nombreColumnaLimpio} IS NOT NULL
        `);

        if (hayDatos[0]?.tiene_datos > 0) {
          advertencias.push(`La columna tiene ${hayDatos[0].tiene_datos} registros con datos`);
          
          const tipoAnterior = columnaActual.tipo.toUpperCase();
          const tipoNuevo = nuevoTipoDato.split('(')[0].trim().toUpperCase();
          
          if (tipoAnterior.includes('VARCHAR') && tipoNuevo === 'INT') {
            advertencias.push('CRÍTICO: Conversión de texto a número puede fallar si hay datos no numéricos');
          } else if (tipoAnterior.includes('VARCHAR')) {
            const longitudAnterior = columnaActual.longitud_maxima;
            const matchNueva = nuevoTipoDato.match(/\((\d+)\)/);
            if (matchNueva && longitudAnterior) {
              const longitudNueva = parseInt(matchNueva[1]);
              if (longitudNueva < longitudAnterior) {
                advertencias.push(`ADVERTENCIA: Reducción de longitud de ${longitudAnterior} a ${longitudNueva} puede truncar datos`);
              }
            }
          } else if ((tipoAnterior === 'INT' || tipoAnterior === 'BIGINT') && tipoNuevo === 'SMALLINT') {
            advertencias.push('ADVERTENCIA: Conversión de INT a SMALLINT puede fallar si hay valores grandes');
          } else if (tipoAnterior.includes('DECIMAL') && tipoNuevo.includes('DECIMAL')) {
            advertencias.push('ADVERTENCIA: Cambio de precisión decimal puede causar redondeo o pérdida de datos');
          }
        }
      }

      if (nullable === false && columnaActual.es_nullable === 'YES') {
        const hayNulls = await queryPromise(connectionString, `
          SELECT COUNT(*) as registros_null 
          FROM ${tablaCompleta} 
          WHERE ${nombreColumnaLimpio} IS NULL
        `);

        if (hayNulls[0]?.registros_null > 0) {
          if (valorDefault === undefined) {
            return {
              exito: false,
              mensaje: `ERROR: No se puede cambiar a NOT NULL porque hay ${hayNulls[0].registros_null} registros con valor NULL. Debes proporcionar un valorDefault para esos registros.`,
            };
          }
          advertencias.push(`${hayNulls[0].registros_null} registros NULL recibirán el valor por defecto`);
        }
      }

      const nullConstraint = nullableFinal ? 'NULL' : 'NOT NULL';
      const sqlGenerado = `ALTER TABLE ${tablaCompleta} ALTER COLUMN ${nombreColumnaLimpio} ${tipoDatoFinal} ${nullConstraint}`;

      let sqlDefaultAntes = '';
      let sqlDefaultDespues = '';
      
      if (valorDefault !== undefined) {
        if (columnaActual.valor_default) {
          const constraintName = await queryPromise(connectionString, `
            SELECT dc.name 
            FROM sys.default_constraints dc
            INNER JOIN sys.columns c ON dc.parent_object_id = c.object_id AND dc.parent_column_id = c.column_id
            INNER JOIN sys.tables t ON c.object_id = t.object_id
            WHERE SCHEMA_NAME(t.schema_id) = '${esquema}' 
              AND t.name = '${nombreTabla}' 
              AND c.name = '${nombreColumnaLimpio}'
          `);
          
          if (constraintName.length > 0) {
            sqlDefaultAntes = `ALTER TABLE ${tablaCompleta} DROP CONSTRAINT ${constraintName[0].name};\n`;
          }
        }
        
        sqlDefaultDespues = `\nALTER TABLE ${tablaCompleta} ADD DEFAULT ${valorToSQL(valorDefault)} FOR ${nombreColumnaLimpio}`;
      }

      const sqlCompleto = sqlDefaultAntes + sqlGenerado + sqlDefaultDespues;

      if (!confirmar) {
        const { tiempoEjecucion } = await ejecutarConTransaccion(connectionString, sqlCompleto, false);

        return {
          exito: true,
          mensaje: 'Operación validada exitosamente (con ROLLBACK). ¿Confirmas modificar la columna permanentemente?',
          tabla: tablaCompleta,
          nombreColumna: nombreColumnaLimpio,
          cambios: {
            tipoDatoAnterior: tipoDatoActual,
            tipoDatoNuevo: tipoDatoFinal,
            nullableAnterior: columnaActual.es_nullable === 'YES',
            nullableNuevo: nullableFinal,
            defaultAnterior: columnaActual.valor_default,
            defaultNuevo: valorDefault,
          },
          sqlGenerado: sqlCompleto,
          tiempoEjecucion: `${tiempoEjecucion}ms`,
          advertencias: advertencias.length > 0 ? advertencias : undefined,
          infoColumnaAntes: columnaActual,
        };
      }

      const { tiempoEjecucion } = await ejecutarConTransaccion(connectionString, sqlCompleto, true);

      const infoColumnaDespues = await queryPromise(connectionString, `
        SELECT 
          COLUMN_NAME as nombre,
          DATA_TYPE as tipo,
          CHARACTER_MAXIMUM_LENGTH as longitud_maxima,
          IS_NULLABLE as es_nullable,
          COLUMN_DEFAULT as valor_default
        FROM INFORMATION_SCHEMA.COLUMNS 
        WHERE TABLE_SCHEMA = '${esquema}' 
          AND TABLE_NAME = '${nombreTabla}' 
          AND COLUMN_NAME = '${nombreColumnaLimpio}'
      `);

      return {
        exito: true,
        mensaje: 'Columna modificada exitosamente (COMMIT)',
        tabla: tablaCompleta,
        nombreColumna: nombreColumnaLimpio,
        cambios: {
          tipoDatoAnterior: tipoDatoActual,
          tipoDatoNuevo: tipoDatoFinal,
          nullableAnterior: columnaActual.es_nullable === 'YES',
          nullableNuevo: nullableFinal,
          defaultAnterior: columnaActual.valor_default,
          defaultNuevo: valorDefault,
        },
        sqlGenerado: sqlCompleto,
        tiempoEjecucion: `${tiempoEjecucion}ms`,
        advertencias: advertencias.length > 0 ? advertencias : undefined,
        infoColumnaAntes: columnaActual,
        infoColumnaDespues: infoColumnaDespues[0] || null,
      };
    } catch (error: any) {
      return {
        exito: false,
        mensaje: `Error al modificar columna: ${error.message}`,
      };
    }
  }
};

export const crear_tabla = {
  nombre: 'crear_tabla',
  descripcion: 'Crea una nueva tabla en la base de datos SQL Server. SIEMPRE validar con confirmar:false antes de ejecutar con confirmar:true.',
  async ejecutar(
    tabla: string,
    columnas: DefinicionColumna[],
    confirmar: boolean = false
  ): Promise<ResultadoCrearTabla> {
    const connectionString = SQLConfig.getConnectionString();
    const inicioTiempo = Date.now();

    try {
      if (!tabla || tabla.trim() === "") {
        return {
          exito: false,
          mensaje: "ERROR: El nombre de la tabla es requerido",
        };
      }

      if (!columnas || columnas.length === 0) {
        return {
          exito: false,
          mensaje: "ERROR: Debe especificar al menos una columna",
        };
      }

      const { esquema, nombreTabla, tablaCompleta: nombreCompleto } = parsearTabla(tabla);

      const consultaExistencia = `
        SELECT COUNT(*) as count 
        FROM INFORMATION_SCHEMA.TABLES 
        WHERE TABLE_SCHEMA = '${esquema}' AND TABLE_NAME = '${nombreTabla}'
      `;

      const existencia = await new Promise<any[]>((resolve, reject) => {
        msnodesqlv8.query(connectionString, consultaExistencia, (err, rows) => {
          if (err) reject(err);
          else resolve(rows as any[]);
        });
      });

      if (existencia[0]?.count > 0) {
        return {
          exito: false,
          mensaje: `ERROR: La tabla '${nombreCompleto}' ya existe en la base de datos`,
          tabla: nombreCompleto,
        };
      }

      const advertencias: string[] = [];
      let primaryKeyCount = 0;
      const nombresColumnas = new Set<string>();

      for (let i = 0; i < columnas.length; i++) {
        const col = columnas[i];
        
        if (!col.nombre || col.nombre.trim() === "") {
          return {
            exito: false,
            mensaje: `ERROR: La columna en posición ${i + 1} no tiene nombre`,
          };
        }

        const nombreNormalizado = col.nombre.toLowerCase();
        if (nombresColumnas.has(nombreNormalizado)) {
          return {
            exito: false,
            mensaje: `ERROR: La columna '${col.nombre}' está duplicada`,
          };
        }
        nombresColumnas.add(nombreNormalizado);

        if (!col.tipo || col.tipo.trim() === "") {
          return {
            exito: false,
            mensaje: `ERROR: La columna '${col.nombre}' no tiene tipo de dato`,
          };
        }

        if (col.primaryKey) {
          primaryKeyCount++;
        }

        if (col.identity && !col.primaryKey) {
          return {
            exito: false,
            mensaje: `ERROR: La columna '${col.nombre}' tiene IDENTITY pero no es PRIMARY KEY. IDENTITY solo se permite en columnas PRIMARY KEY`,
          };
        }

        if (col.identity) {
          const tipoUpper = col.tipo.toUpperCase();
          if (!tipoUpper.includes("INT") && !tipoUpper.includes("BIGINT") && !tipoUpper.includes("SMALLINT")) {
            return {
              exito: false,
              mensaje: `ERROR: La columna '${col.nombre}' tiene IDENTITY pero el tipo '${col.tipo}' no es numérico. IDENTITY solo se permite en tipos INT, BIGINT, SMALLINT`,
            };
          }
        }
      }

      if (primaryKeyCount === 0) {
        advertencias.push("La tabla no tiene PRIMARY KEY definida. Se recomienda siempre tener una PRIMARY KEY");
      }

      if (primaryKeyCount > 1) {
        advertencias.push(`Se definieron ${primaryKeyCount} PRIMARY KEYs. Se creará una PRIMARY KEY compuesta`);
      }

      const columnasSQL: string[] = [];
      const primaryKeyColumns: string[] = [];

      for (const col of columnas) {
        let colSQL = `[${col.nombre}] ${col.tipo}`;

        if (col.identity) {
          colSQL += " IDENTITY(1,1)";
        }

        if (col.primaryKey || col.identity) {
          colSQL += " NOT NULL";
        } else if (col.nullable === false) {
          colSQL += " NOT NULL";
        } else {
          colSQL += " NULL";
        }

        if (col.valorDefault !== undefined && col.valorDefault !== null) {
          colSQL += ` DEFAULT ${valorToSQL(col.valorDefault)}`;
        }

        columnasSQL.push(colSQL);

        if (col.primaryKey) {
          primaryKeyColumns.push(`[${col.nombre}]`);
        }
      }

      if (primaryKeyColumns.length > 0) {
        const pkName = `PK_${nombreTabla}`;
        columnasSQL.push(`CONSTRAINT [${pkName}] PRIMARY KEY (${primaryKeyColumns.join(", ")})`);
      }

      const sqlCrear = `CREATE TABLE ${nombreCompleto} (\n  ${columnasSQL.join(",\n  ")}\n)`;

      await ejecutarConTransaccion(
        connectionString,
        sqlCrear,
        confirmar
      );

      const tiempoFinal = Date.now() - inicioTiempo;

      if (confirmar) {
        return {
          exito: true,
          mensaje: `Tabla '${nombreCompleto}' creada exitosamente con ${columnas.length} columna(s)`,
          tabla: nombreCompleto,
          columnas: columnas,
          sqlGenerado: sqlCrear,
          tiempoEjecucion: `${tiempoFinal}ms`,
          advertencias: advertencias.length > 0 ? advertencias : undefined,
        };
      } else {
        return {
          exito: true,
          mensaje: `Operación validada exitosamente (con ROLLBACK). La tabla '${nombreCompleto}' se puede crear sin problemas`,
          tabla: nombreCompleto,
          columnas: columnas,
          sqlGenerado: sqlCrear,
          tiempoEjecucion: `${tiempoFinal}ms`,
          advertencias: advertencias.length > 0 ? advertencias : undefined,
        };
      }
    } catch (error: any) {
      return {
        exito: false,
        mensaje: `Error al crear tabla: ${error.message}`,
      };
    }
  }
};

export const eliminar_tabla = {
  nombre: 'eliminar_tabla',
  descripcion: 'Elimina una tabla completa de la base de datos SQL Server. OPERACIÓN EXTREMADAMENTE PELIGROSA. SIEMPRE validar primero con confirmar:false.',
  async ejecutar(
    tabla: string,
    confirmar: boolean = false
  ): Promise<ResultadoEliminarTabla> {
    const connectionString = SQLConfig.getConnectionString();
    const inicioTiempo = Date.now();

    try {

      if (!tabla || tabla.trim() === "") {
        return {
          exito: false,
          mensaje: "ERROR: El nombre de la tabla es requerido",
        };
      }

      const { esquema, nombreTabla, tablaCompleta: nombreCompleto } = parsearTabla(tabla);

      const consultaExistencia = `
        SELECT COUNT(*) as count 
        FROM INFORMATION_SCHEMA.TABLES 
        WHERE TABLE_SCHEMA = '${esquema}' AND TABLE_NAME = '${nombreTabla}'
      `;

      const existencia = await new Promise<any[]>((resolve, reject) => {
        msnodesqlv8.query(connectionString, consultaExistencia, (err, rows) => {
          if (err) reject(err);
          else resolve(rows as any[]);
        });
      });

      if (existencia[0]?.count === 0) {
        return {
          exito: false,
          mensaje: `ERROR: La tabla '${nombreCompleto}' no existe en la base de datos`,
          tabla: nombreCompleto,
        };
      }

      const consultaColumnas = `
        SELECT COUNT(*) as count
        FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_SCHEMA = '${esquema}' AND TABLE_NAME = '${nombreTabla}'
      `;

      const columnas = await new Promise<any[]>((resolve, reject) => {
        msnodesqlv8.query(connectionString, consultaColumnas, (err, rows) => {
          if (err) reject(err);
          else resolve(rows as any[]);
        });
      });

      const numeroColumnas = columnas[0]?.count || 0;

      const consultaFilas = `SELECT COUNT(*) as count FROM ${nombreCompleto}`;

      const filas = await new Promise<any[]>((resolve, reject) => {
        msnodesqlv8.query(connectionString, consultaFilas, (err, rows) => {
          if (err) reject(err);
          else resolve(rows as any[]);
        });
      });

      const numeroFilas = filas[0]?.count || 0;

      const consultaForeignKeys = `
        SELECT 
          fk.name AS FK_Nombre,
          c.name AS Columna,
          OBJECT_SCHEMA_NAME(fk.referenced_object_id) AS TablaReferenciadaEsquema,
          OBJECT_NAME(fk.referenced_object_id) AS TablaReferenciada,
          rc.name AS ColumnaReferenciada
        FROM sys.foreign_keys fk
        INNER JOIN sys.foreign_key_columns fkc ON fk.object_id = fkc.constraint_object_id
        INNER JOIN sys.columns c ON fkc.parent_object_id = c.object_id AND fkc.parent_column_id = c.column_id
        INNER JOIN sys.columns rc ON fkc.referenced_object_id = rc.object_id AND fkc.referenced_column_id = rc.column_id
        WHERE fk.parent_object_id = OBJECT_ID('${nombreCompleto}')
      `;

      const foreignKeys = await new Promise<any[]>((resolve, reject) => {
        msnodesqlv8.query(connectionString, consultaForeignKeys, (err, rows) => {
          if (err) reject(err);
          else resolve(rows as any[]);
        });
      });

      const consultaReferenciadaPor = `
        SELECT 
          OBJECT_SCHEMA_NAME(fk.parent_object_id) + '.' + OBJECT_NAME(fk.parent_object_id) AS Tabla,
          fk.name AS FK_Nombre,
          c.name AS Columna
        FROM sys.foreign_keys fk
        INNER JOIN sys.foreign_key_columns fkc ON fk.object_id = fkc.constraint_object_id
        INNER JOIN sys.columns c ON fkc.parent_object_id = c.object_id AND fkc.parent_column_id = c.column_id
        WHERE fk.referenced_object_id = OBJECT_ID('${nombreCompleto}')
      `;

      const referenciadaPor = await new Promise<any[]>((resolve, reject) => {
        msnodesqlv8.query(connectionString, consultaReferenciadaPor, (err, rows) => {
          if (err) reject(err);
          else resolve(rows as any[]);
        });
      });

      if (referenciadaPor.length > 0 && !confirmar) {
        const advertencias: string[] = [
          `CRÍTICO: Esta tabla es REFERENCIADA por ${referenciadaPor.length} FOREIGN KEY(s) de otras tablas`,
          `NO SE PUEDE ELIMINAR hasta que se eliminen primero las FOREIGN KEYs siguientes:`,
        ];

        referenciadaPor.forEach((ref: any, index: number) => {
          advertencias.push(`   ${index + 1}. ${ref.Tabla} → FK: ${ref.FK_Nombre} (columna: ${ref.Columna})`);
        });

        advertencias.push(`Debes eliminar estas FOREIGN KEYs primero usando: ALTER TABLE ... DROP CONSTRAINT`);

        return {
          exito: false,
          mensaje: "ERROR: No se puede eliminar la tabla porque es referenciada por otras tablas",
          tabla: nombreCompleto,
          infoTabla: {
            esquema: esquema,
            nombreTabla: nombreTabla,
            numeroColumnas: numeroColumnas,
            numeroFilas: numeroFilas,
          },
          dependencias: {
            tieneForeignKeys: foreignKeys.length > 0,
            foreignKeys: foreignKeys.map((fk: any) => ({
              nombre: fk.FK_Nombre,
              columna: fk.Columna,
              tablaReferenciada: `${fk.TablaReferenciadaEsquema}.${fk.TablaReferenciada}`,
              columnaReferenciada: fk.ColumnaReferenciada,
            })),
            esReferenciadaPor: referenciadaPor.map((ref: any) => ({
              tabla: ref.Tabla,
              foreignKey: ref.FK_Nombre,
              columna: ref.Columna,
            })),
          },
          advertencias: advertencias,
        };
      }

      const advertencias: string[] = [];

      if (numeroFilas > 0) {
        advertencias.push(`La tabla contiene ${numeroFilas.toLocaleString()} fila(s) de datos que serán ELIMINADAS PERMANENTEMENTE`);
      }

      if (foreignKeys.length > 0) {
        advertencias.push(`La tabla tiene ${foreignKeys.length} FOREIGN KEY(s) que apuntan a otras tablas. Estas también se eliminarán`);
      }

      if (!confirmar) {
        const sqlDrop = `DROP TABLE ${nombreCompleto}`;

        return {
          exito: true,
          mensaje: `Validación completada. La tabla '${nombreCompleto}' se puede eliminar`,
          tabla: nombreCompleto,
          infoTabla: {
            esquema: esquema,
            nombreTabla: nombreTabla,
            numeroColumnas: numeroColumnas,
            numeroFilas: numeroFilas,
          },
          dependencias: {
            tieneForeignKeys: foreignKeys.length > 0,
            foreignKeys: foreignKeys.map((fk: any) => ({
              nombre: fk.FK_Nombre,
              columna: fk.Columna,
              tablaReferenciada: `${fk.TablaReferenciadaEsquema}.${fk.TablaReferenciada}`,
              columnaReferenciada: fk.ColumnaReferenciada,
            })),
            esReferenciadaPor: [],
          },
          sqlGenerado: sqlDrop,
          advertencias: advertencias.length > 0 ? advertencias : undefined,
        };
      }

      const sqlDrop = `DROP TABLE ${nombreCompleto}`;

      await new Promise<void>((resolve, reject) => {
        msnodesqlv8.query(connectionString, sqlDrop, (err) => {
          if (err) reject(err);
          else resolve();
        });
      });

      const tiempoFinal = Date.now() - inicioTiempo;

      return {
        exito: true,
        mensaje: `Tabla '${nombreCompleto}' eliminada exitosamente`,
        tabla: nombreCompleto,
        infoTabla: {
          esquema: esquema,
          nombreTabla: nombreTabla,
          numeroColumnas: numeroColumnas,
          numeroFilas: numeroFilas,
        },
        dependencias: {
          tieneForeignKeys: foreignKeys.length > 0,
          foreignKeys: foreignKeys.map((fk: any) => ({
            nombre: fk.FK_Nombre,
            columna: fk.Columna,
            tablaReferenciada: `${fk.TablaReferenciadaEsquema}.${fk.TablaReferenciada}`,
            columnaReferenciada: fk.ColumnaReferenciada,
          })),
          esReferenciadaPor: [],
        },
        sqlGenerado: sqlDrop,
        tiempoEjecucion: `${tiempoFinal}ms`,
        advertencias: advertencias.length > 0 ? advertencias : undefined,
      };
    } catch (error: any) {
      return {
        exito: false,
        mensaje: `Error al eliminar tabla: ${error.message}`,
      };
    }
  }
};

export const vaciar_tabla = {
  nombre: 'vaciar_tabla',
  descripcion: 'Vacía todos los datos de una tabla (TRUNCATE TABLE) manteniendo su estructura. OPERACIÓN PELIGROSA. SIEMPRE validar primero.',
  async ejecutar(
    tabla: string,
    confirmar: boolean = false
  ): Promise<ResultadoVaciarTabla> {
    const connectionString = SQLConfig.getConnectionString();
    const inicioTiempo = Date.now();

    try {

      if (!tabla || tabla.trim() === "") {
        return {
          exito: false,
          mensaje: "ERROR: El nombre de la tabla es requerido",
        };
      }

      const { esquema, nombreTabla, tablaCompleta: nombreCompleto } = parsearTabla(tabla);

      const consultaExistencia = `
        SELECT COUNT(*) as count 
        FROM INFORMATION_SCHEMA.TABLES 
        WHERE TABLE_SCHEMA = '${esquema}' AND TABLE_NAME = '${nombreTabla}'
      `;

      const existencia = await new Promise<any[]>((resolve, reject) => {
        msnodesqlv8.query(connectionString, consultaExistencia, (err, rows) => {
          if (err) reject(err);
          else resolve(rows as any[]);
        });
      });

      if (existencia[0]?.count === 0) {
        return {
          exito: false,
          mensaje: `ERROR: La tabla '${nombreCompleto}' no existe en la base de datos`,
          tabla: nombreCompleto,
        };
      }

      const consultaColumnas = `
        SELECT COUNT(*) as count
        FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_SCHEMA = '${esquema}' AND TABLE_NAME = '${nombreTabla}'
      `;

      const columnas = await new Promise<any[]>((resolve, reject) => {
        msnodesqlv8.query(connectionString, consultaColumnas, (err, rows) => {
          if (err) reject(err);
          else resolve(rows as any[]);
        });
      });

      const numeroColumnas = columnas[0]?.count || 0;

      const consultaFilas = `SELECT COUNT(*) as count FROM ${nombreCompleto}`;

      const filas = await new Promise<any[]>((resolve, reject) => {
        msnodesqlv8.query(connectionString, consultaFilas, (err, rows) => {
          if (err) reject(err);
          else resolve(rows as any[]);
        });
      });

      const numeroFilasAntes = filas[0]?.count || 0;

      const consultaIdentity = `
        SELECT COUNT(*) as count
        FROM sys.identity_columns ic
        INNER JOIN sys.tables t ON ic.object_id = t.object_id
        INNER JOIN sys.schemas s ON t.schema_id = s.schema_id
        WHERE s.name = '${esquema}' AND t.name = '${nombreTabla}'
      `;

      const identity = await new Promise<any[]>((resolve, reject) => {
        msnodesqlv8.query(connectionString, consultaIdentity, (err, rows) => {
          if (err) reject(err);
          else resolve(rows as any[]);
        });
      });

      const tieneIdentity = identity[0]?.count > 0;

      const consultaReferenciadaPor = `
        SELECT 
          OBJECT_SCHEMA_NAME(fk.parent_object_id) + '.' + OBJECT_NAME(fk.parent_object_id) AS Tabla,
          fk.name AS FK_Nombre,
          c.name AS Columna
        FROM sys.foreign_keys fk
        INNER JOIN sys.foreign_key_columns fkc ON fk.object_id = fkc.constraint_object_id
        INNER JOIN sys.columns c ON fkc.parent_object_id = c.object_id AND fkc.parent_column_id = c.column_id
        WHERE fk.referenced_object_id = OBJECT_ID('${nombreCompleto}')
      `;

      const referenciadaPor = await new Promise<any[]>((resolve, reject) => {
        msnodesqlv8.query(connectionString, consultaReferenciadaPor, (err, rows) => {
          if (err) reject(err);
          else resolve(rows as any[]);
        });
      });

      if (referenciadaPor.length > 0 && !confirmar) {
        const advertencias: string[] = [
          `CRÍTICO: Esta tabla es REFERENCIADA por ${referenciadaPor.length} FOREIGN KEY(s) de otras tablas`,
          `NO SE PUEDE VACIAR hasta que se eliminen primero las FOREIGN KEYs siguientes:`,
        ];

        referenciadaPor.forEach((ref: any, index: number) => {
          advertencias.push(`   ${index + 1}. ${ref.Tabla} → FK: ${ref.FK_Nombre} (columna: ${ref.Columna})`);
        });

        advertencias.push(`Debes eliminar estas FOREIGN KEYs primero usando: ALTER TABLE ... DROP CONSTRAINT`);
        advertencias.push(`O elimina/vacía primero las tablas que referencian a ésta`);

        return {
          exito: false,
          mensaje: "ERROR: No se puede vaciar la tabla porque es referenciada por otras tablas",
          tabla: nombreCompleto,
          infoTabla: {
            esquema: esquema,
            nombreTabla: nombreTabla,
            numeroColumnas: numeroColumnas,
            numeroFilasAntes: numeroFilasAntes,
            tieneIdentity: tieneIdentity,
          },
          dependencias: {
            esReferenciadaPor: referenciadaPor.map((ref: any) => ({
              tabla: ref.Tabla,
              foreignKey: ref.FK_Nombre,
              columna: ref.Columna,
            })),
          },
          advertencias: advertencias,
        };
      }

      const advertencias: string[] = [];

      if (numeroFilasAntes > 0) {
        advertencias.push(`La tabla contiene ${numeroFilasAntes.toLocaleString()} fila(s) de datos que serán ELIMINADAS PERMANENTEMENTE`);
      }

      if (tieneIdentity) {
        advertencias.push(`La tabla tiene columna IDENTITY. El contador se REINICIARÁ a 1`);
      }

      if (numeroFilasAntes === 0) {
        advertencias.push(`La tabla está vacía (0 filas). TRUNCATE no tendrá efecto visible`);
      }

      if (!confirmar) {
        const sqlTruncate = `TRUNCATE TABLE ${nombreCompleto}`;

        return {
          exito: true,
          mensaje: `Validación completada. La tabla '${nombreCompleto}' se puede vaciar`,
          tabla: nombreCompleto,
          infoTabla: {
            esquema: esquema,
            nombreTabla: nombreTabla,
            numeroColumnas: numeroColumnas,
            numeroFilasAntes: numeroFilasAntes,
            numeroFilasDespues: 0,
            tieneIdentity: tieneIdentity,
          },
          dependencias: {
            esReferenciadaPor: [],
          },
          sqlGenerado: sqlTruncate,
          advertencias: advertencias.length > 0 ? advertencias : undefined,
        };
      }

      const sqlTruncate = `TRUNCATE TABLE ${nombreCompleto}`;

      await new Promise<void>((resolve, reject) => {
        msnodesqlv8.query(connectionString, sqlTruncate, (err) => {
          if (err) reject(err);
          else resolve();
        });
      });

      const filasDespues = await new Promise<any[]>((resolve, reject) => {
        msnodesqlv8.query(connectionString, consultaFilas, (err, rows) => {
          if (err) reject(err);
          else resolve(rows as any[]);
        });
      });

      const numeroFilasDespues = filasDespues[0]?.count || 0;

      const tiempoFinal = Date.now() - inicioTiempo;

      return {
        exito: true,
        mensaje: `Tabla '${nombreCompleto}' vaciada exitosamente. ${numeroFilasAntes.toLocaleString()} fila(s) eliminadas`,
        tabla: nombreCompleto,
        infoTabla: {
          esquema: esquema,
          nombreTabla: nombreTabla,
          numeroColumnas: numeroColumnas,
          numeroFilasAntes: numeroFilasAntes,
          numeroFilasDespues: numeroFilasDespues,
          tieneIdentity: tieneIdentity,
        },
        dependencias: {
          esReferenciadaPor: [],
        },
        sqlGenerado: sqlTruncate,
        tiempoEjecucion: `${tiempoFinal}ms`,
        advertencias: tieneIdentity ? ["El contador IDENTITY ha sido reiniciado a 1"] : undefined,
      };
    } catch (error: any) {
      return {
        exito: false,
        mensaje: `Error al vaciar tabla: ${error.message}`,
      };
    }
  }
};
