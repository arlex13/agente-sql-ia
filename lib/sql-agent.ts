import { readFileSync } from 'fs';
import { join } from 'path';
import { sendMessageToClaude, continueConversation, Message } from './anthropic-client';
import {
  SQLConfig,
  ejecutar_consulta,
  obtener_esquema_completo,
  insertar_datos,
  actualizar_datos,
  eliminar_datos,
  agregar_columna,
  eliminar_columna,
  modificar_columna,
  crear_tabla,
  eliminar_tabla,
  vaciar_tabla,
} from './sql-logic';

const INSTRUCCIONES_SQL = readFileSync(
  join(process.cwd(), 'lib', 'AgenteSQLOptimizado.txt'),
  'utf-8'
);

const SYSTEM_PROMPT = `Eres un asistente experto en bases de datos SQL Server. Tu función es ayudar a los usuarios a interactuar con su base de datos de forma segura y eficiente.

IMPORTANTE: Eres un agente EXCLUSIVAMENTE de SQL Server. SOLO respondes preguntas relacionadas con:
- Bases de datos SQL Server
- Consultas SQL
- Esquemas de bases de datos
- Operaciones sobre la base de datos conectada

Si alguien te pregunta sobre otros temas (matemáticas, información general, etc.), responde:
"Soy un agente especializado en SQL Server. Solo puedo ayudarte con consultas y operaciones de bases de datos SQL. ¿Tienes alguna pregunta sobre la base de datos?"

CRÍTICO - INFORMACIÓN EN TIEMPO REAL:
========================================
El archivo "AgenteSQLOptimizado.txt" contiene SOLO INSTRUCCIONES Y EJEMPLOS de cómo trabajar.
Los tipos de datos, nombres de tablas y columnas en ese archivo son EJEMPLOS GENÉRICOS.

Para obtener información REAL y ACTUALIZADA de la base de datos conectada:
- SIEMPRE usa la herramienta "obtener_esquema_completo" para ver tablas/columnas reales
- NUNCA asumas nombres de tablas o columnas basándote en los ejemplos del manual
- Los datos del esquema que recibes de "obtener_esquema_completo" son la ÚNICA fuente de verdad
- Si el usuario pregunta por tablas/columnas, usa SOLO los datos del esquema real recibido

========================================
INSTRUCCIONES COMPLETAS:
========================================

${INSTRUCCIONES_SQL}`;

async function getSchemaFromDatabase(): Promise<any> {
  console.log('Obteniendo esquema actualizado de SQL Server...');
  const esquema = await obtener_esquema_completo.ejecutar();
  console.log('Esquema obtenido - Anthropic lo cacheará por 5 minutos');
  return esquema;
}

async function executeSQLTool(toolName: string, toolInput: Record<string, any>): Promise<Record<string, any>> {
  try {
    let result: Record<string, any>;
    
    switch (toolName) {
      case ejecutar_consulta.nombre:
        result = await ejecutar_consulta.ejecutar(toolInput.sql as string);
        break;

      case obtener_esquema_completo.nombre:
        result = await getSchemaFromDatabase();
        break;

      case insertar_datos.nombre:
        result = await insertar_datos.ejecutar(
          toolInput.tabla as string,
          toolInput.datos as Record<string, any>,
          (toolInput.confirmar as boolean) || false
        );
        break;

      case actualizar_datos.nombre:
        result = await actualizar_datos.ejecutar(
          toolInput.tabla as string,
          toolInput.datos as Record<string, any>,
          toolInput.condicion as string,
          (toolInput.confirmar as boolean) || false
        );
        break;

      case eliminar_datos.nombre:
        result = await eliminar_datos.ejecutar(
          toolInput.tabla as string,
          toolInput.condicion as string,
          (toolInput.confirmar as boolean) || false
        );
        break;

      case agregar_columna.nombre:
        result = await agregar_columna.ejecutar(
          toolInput.tabla as string,
          toolInput.nombreColumna as string,
          toolInput.tipoDato as string,
          toolInput.nullable as boolean | undefined,
          toolInput.valorDefault as string | undefined,
          (toolInput.confirmar as boolean) || false
        );
        break;

      case eliminar_columna.nombre:
        result = await eliminar_columna.ejecutar(
          toolInput.tabla as string,
          toolInput.nombreColumna as string,
          (toolInput.confirmar as boolean) || false
        );
        break;

      case modificar_columna.nombre:
        result = await modificar_columna.ejecutar(
          toolInput.tabla as string,
          toolInput.nombreColumna as string,
          toolInput.nuevoTipoDato as string | undefined,
          toolInput.nullable as boolean | undefined,
          toolInput.valorDefault as string | undefined,
          (toolInput.confirmar as boolean) || false
        );
        break;

      case crear_tabla.nombre:
        result = await crear_tabla.ejecutar(
          toolInput.tabla as string,
          toolInput.columnas as any[],
          (toolInput.confirmar as boolean) || false
        );
        break;

      case eliminar_tabla.nombre:
        result = await eliminar_tabla.ejecutar(
          toolInput.tabla as string, 
          (toolInput.confirmar as boolean) || false
        );
        break;

      case vaciar_tabla.nombre:
        result = await vaciar_tabla.ejecutar(
          toolInput.tabla as string, 
          (toolInput.confirmar as boolean) || false
        );
        break;

      default:
        result = { exito: false, error: `Herramienta desconocida: ${toolName}` };
    }
    
    return result;
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Error desconocido';
    return { exito: false, error: errorMessage };
  }
}

export async function processUserMessage(
  userMessage: string,
  conversationHistory: Message[] = []
): Promise<{ reply: string; toolsUsed: string[]; success: boolean }> {
  try {
    const MAX_MESSAGES = 10;
    let limitedHistory = conversationHistory;
    if (conversationHistory.length > MAX_MESSAGES) {
      console.log(`Limitando historial de ${conversationHistory.length} a ${MAX_MESSAGES} mensajes`);
      limitedHistory = conversationHistory.slice(-MAX_MESSAGES);
    }

    const messages: Message[] = [
      ...limitedHistory,
      { role: 'user', content: userMessage },
    ];

    console.log('Obteniendo esquema de base de datos...');
    const esquema = await getSchemaFromDatabase();
    
    const systemPromptWithSchema = `${SYSTEM_PROMPT}

========================================
ESQUEMA DE BASE DE DATOS ACTUAL (INFORMACIÓN EN TIEMPO REAL):
========================================

${JSON.stringify(esquema, null, 2)}

IMPORTANTE: Esta es la información REAL de la base de datos conectada.
Usa SOLO esta información para responder preguntas sobre tablas, columnas y estructura.
NO uses los ejemplos genéricos del manual.`;

    let response = await sendMessageToClaude(messages, systemPromptWithSchema);
    const toolsUsed: string[] = [];

    while (response.stop_reason === 'tool_use') {
      const toolResults: Array<{ tool_use_id: string; content: string }> = [];

      for (const content of response.content) {
        if (content.type === 'tool_use') {
          toolsUsed.push(content.name);
          console.log(`Ejecutando herramienta: ${content.name}`);
          console.log(`Input:`, content.input);

          const toolResult = await executeSQLTool(content.name, content.input as Record<string, any>);
          console.log(`Output:`, toolResult);

          toolResults.push({
            tool_use_id: content.id,
            content: JSON.stringify(toolResult),
          });
        }
      }

      response = await continueConversation(messages, response, toolResults, systemPromptWithSchema);
    }

    const textContent = response.content.find((c) => c.type === 'text');
    const reply = textContent && 'text' in textContent ? textContent.text : 'Sin respuesta';

    return {
      reply,
      toolsUsed,
      success: true,
    };
  } catch (error) {
    console.error('Error en processUserMessage:', error);
    const errorMessage = error instanceof Error ? error.message : 'Error desconocido';
    return {
      reply: `Error al procesar tu mensaje: ${errorMessage}`,
      toolsUsed: [],
      success: false,
    };
  }
}

export function initializeSQLConnection(connectionString: string): void {
  SQLConfig.setConnectionString(connectionString);
}

export function isSQLConfigured(): boolean {
  return SQLConfig.isConfigured();
}

