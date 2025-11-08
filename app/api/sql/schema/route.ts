import { NextRequest, NextResponse } from 'next/server';
import { SQLConfig, obtener_esquema_completo } from '@/lib/sql-logic';

export async function GET(request: NextRequest) {
  try {
    // Inicializar conexión si no está configurada
    if (!SQLConfig.isConfigured()) {
      const connectionString = process.env.SQL_CONNECTION_STRING;
      if (!connectionString) {
        return NextResponse.json(
          { error: 'SQL_CONNECTION_STRING no configurado' },
          { status: 500 }
        );
      }
      SQLConfig.setConnectionString(connectionString);
    }

    // Obtener esquema
    const resultado = await obtener_esquema_completo.ejecutar();

    return NextResponse.json(resultado);
  } catch (error: any) {
    console.error('Error en /api/sql/schema:', error);
    return NextResponse.json(
      { exito: false, error: error.message },
      { status: 500 }
    );
  }
}

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

