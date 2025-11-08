import { NextRequest, NextResponse } from 'next/server';
import { SQLConfig, verificarConexion } from '@/lib/sql-logic';

export async function GET(request: NextRequest) {
  try {
    console.log('[Verify] Iniciando verificación de conexión...');
    
    // Obtener connection string
    const connectionString = process.env.SQL_CONNECTION_STRING;
    if (!connectionString) {
      console.error('[Verify] SQL_CONNECTION_STRING no configurado');
      return NextResponse.json(
        { conectado: false, error: 'SQL_CONNECTION_STRING no configurado en variables de entorno' },
        { status: 500 }
      );
    }

    console.log('[Verify] Connection string encontrado');

    // Configurar si no está configurado
    if (!SQLConfig.isConfigured()) {
      console.log('[Verify] Configurando SQLConfig...');
      SQLConfig.setConnectionString(connectionString);
    }

    // Verificar conexión
    console.log('[Verify] Ejecutando verificación de conexión a SQL Server...');
    const resultado = await verificarConexion();

    if (resultado.conectado) {
      console.log('[Verify] Conexión exitosa a la base de datos:', resultado.baseDatos);
    } else {
      console.error('[Verify] Error de conexión:', resultado.error);
    }

    return NextResponse.json(resultado);
  } catch (error: any) {
    console.error('[Verify] Error inesperado en /api/connection/verify:', error);
    return NextResponse.json(
      { conectado: false, error: error.message || 'Error al verificar conexión' },
      { status: 500 }
    );
  }
}

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

