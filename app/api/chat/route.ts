import { NextRequest, NextResponse } from 'next/server';
import { processUserMessage, initializeSQLConnection, isSQLConfigured } from '@/lib/sql-agent';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { message, history = [] } = body;

    // Validar que hay mensaje
    if (!message || typeof message !== 'string') {
      return NextResponse.json(
        { error: 'Mensaje inválido' },
        { status: 400 }
      );
    }

    // Inicializar conexión SQL si no está configurada
    if (!isSQLConfigured()) {
      const connectionString = process.env.SQL_CONNECTION_STRING;
      if (!connectionString) {
        return NextResponse.json(
          { error: 'SQL_CONNECTION_STRING no configurado en variables de entorno' },
          { status: 500 }
        );
      }
      initializeSQLConnection(connectionString);
    }

    if (!process.env.ANTHROPIC_API_KEY) {
      return NextResponse.json(
        { error: 'ANTHROPIC_API_KEY no configurado en variables de entorno' },
        { status: 500 }
      );
    }

    // Procesar mensaje con el agente
    const result = await processUserMessage(message, history);

    return NextResponse.json({
      reply: result.reply,
      toolsUsed: result.toolsUsed,
      success: result.success,
    });
  } catch (error: any) {
    console.error('Error en /api/chat:', error);
    return NextResponse.json(
      { error: error.message || 'Error interno del servidor' },
      { status: 500 }
    );
  }
}

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

