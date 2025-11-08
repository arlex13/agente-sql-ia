import { NextRequest, NextResponse } from 'next/server';
import { SQLConfig, ejecutar_consulta } from '@/lib/sql-logic';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { sql } = body;

    // Validar que hay SQL
    if (!sql || typeof sql !== 'string') {
      return NextResponse.json(
        { error: 'Consulta SQL inválida' },
        { status: 400 }
      );
    }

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

    // Ejecutar consulta
    const resultado = await ejecutar_consulta.ejecutar(sql);

    return NextResponse.json(resultado);
  } catch (error: any) {
    console.error('Error en /api/sql/execute:', error);
    return NextResponse.json(
      { exito: false, error: error.message },
      { status: 500 }
    );
  }
}

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

