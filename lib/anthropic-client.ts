import Anthropic from '@anthropic-ai/sdk';
import {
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

const anthropic = new Anthropic({
  apiKey: process.env.ANTHROPIC_API_KEY || '',
  defaultHeaders: {
    'anthropic-beta': 'prompt-caching-2024-07-31,extended-cache-ttl-2025-04-11',
  },
});

export interface Message {
  role: 'user' | 'assistant';
  content: string;
}

export interface Tool {
  name: string;
  description: string;
  input_schema: {
    type: string;
    properties: Record<string, any>;
    required?: string[];
  };
}

export const SQL_TOOLS: Tool[] = [
  {
    name: ejecutar_consulta.nombre,
    description: ejecutar_consulta.descripcion,
    input_schema: {
      type: 'object',
      properties: {
        sql: {
          type: 'string',
          description: 'La consulta SQL SELECT que deseas ejecutar',
        },
      },
      required: ['sql'],
    },
  },
  {
    name: obtener_esquema_completo.nombre,
    description: obtener_esquema_completo.descripcion,
    input_schema: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: insertar_datos.nombre,
    description: insertar_datos.descripcion,
    input_schema: {
      type: 'object',
      properties: {
        tabla: {
          type: 'string',
          description: "Nombre de la tabla (ej: 'Usuarios' o 'dbo.Usuarios')",
        },
        datos: {
          type: 'object',
          description: 'Objeto con los datos a insertar. Las claves son nombres de columnas.',
        },
        confirmar: {
          type: 'boolean',
          description: 'true para ejecutar con COMMIT, false para validar con ROLLBACK',
        },
      },
      required: ['tabla', 'datos'],
    },
  },
  {
    name: actualizar_datos.nombre,
    description: actualizar_datos.descripcion,
    input_schema: {
      type: 'object',
      properties: {
        tabla: {
          type: 'string',
          description: "Nombre de la tabla (ej: 'Usuarios' o 'dbo.Usuarios')",
        },
        datos: {
          type: 'object',
          description: 'Objeto con los campos a actualizar.',
        },
        condicion: {
          type: 'string',
          description: "Condición WHERE (ej: 'id = 5' o 'WHERE id = 5'). NUNCA vacío por seguridad.",
        },
        confirmar: {
          type: 'boolean',
          description: 'true para ejecutar con COMMIT, false para validar',
        },
      },
      required: ['tabla', 'datos', 'condicion'],
    },
  },
  {
    name: eliminar_datos.nombre,
    description: eliminar_datos.descripcion,
    input_schema: {
      type: 'object',
      properties: {
        tabla: {
          type: 'string',
          description: "Nombre de la tabla (ej: 'Usuarios' o 'dbo.Usuarios')",
        },
        condicion: {
          type: 'string',
          description: "Condición WHERE (ej: 'id = 5'). NUNCA vacío por seguridad.",
        },
        confirmar: {
          type: 'boolean',
          description: 'true para ejecutar DELETE, false para pedir confirmación',
        },
      },
      required: ['tabla', 'condicion'],
    },
  },
  {
    name: agregar_columna.nombre,
    description: agregar_columna.descripcion,
    input_schema: {
      type: 'object',
      properties: {
        tabla: {
          type: 'string',
          description: "Nombre de la tabla (ej: 'Usuarios' o 'dbo.Usuarios')",
        },
        nombreColumna: {
          type: 'string',
          description: "Nombre de la nueva columna (ej: 'telefono', 'direccion')",
        },
        tipoDato: {
          type: 'string',
          description: "Tipo de dato SQL Server (ej: 'VARCHAR(50)', 'INT', 'BIT', 'DATETIME')",
        },
        nullable: {
          type: 'boolean',
          description: 'true para permitir NULL, false para NOT NULL',
        },
        valorDefault: {
          type: 'string',
          description: 'Valor por defecto para la columna (opcional)',
        },
        confirmar: {
          type: 'boolean',
          description: 'true para ejecutar con COMMIT, false para validar',
        },
      },
      required: ['tabla', 'nombreColumna', 'tipoDato'],
    },
  },
  {
    name: eliminar_columna.nombre,
    description: eliminar_columna.descripcion,
    input_schema: {
      type: 'object',
      properties: {
        tabla: {
          type: 'string',
          description: "Nombre de la tabla (ej: 'Usuarios')",
        },
        nombreColumna: {
          type: 'string',
          description: "Nombre de la columna a eliminar (ej: 'telefono')",
        },
        confirmar: {
          type: 'boolean',
          description: 'true para ejecutar con COMMIT, false para validar',
        },
      },
      required: ['tabla', 'nombreColumna'],
    },
  },
  {
    name: modificar_columna.nombre,
    description: modificar_columna.descripcion,
    input_schema: {
      type: 'object',
      properties: {
        tabla: {
          type: 'string',
          description: "Nombre de la tabla (ej: 'Usuarios')",
        },
        nombreColumna: {
          type: 'string',
          description: 'Nombre de la columna a modificar',
        },
        nuevoTipoDato: {
          type: 'string',
          description: "Nuevo tipo de dato (ej: 'VARCHAR(100)', 'INT'). Opcional.",
        },
        nullable: {
          type: 'boolean',
          description: 'true para permitir NULL, false para NOT NULL. Opcional.',
        },
        valorDefault: {
          type: 'string',
          description: 'Nuevo valor por defecto. Opcional.',
        },
        confirmar: {
          type: 'boolean',
          description: 'true para ejecutar con COMMIT, false para validar',
        },
      },
      required: ['tabla', 'nombreColumna'],
    },
  },
  {
    name: crear_tabla.nombre,
    description: crear_tabla.descripcion,
    input_schema: {
      type: 'object',
      properties: {
        tabla: {
          type: 'string',
          description: "Nombre de la tabla a crear (ej: 'Productos' o 'dbo.Productos')",
        },
        columnas: {
          type: 'array',
          description: 'Array de definiciones de columnas',
          items: {
            type: 'object',
            properties: {
              nombre: { type: 'string' },
              tipo: { type: 'string' },
              nullable: { type: 'boolean' },
              primaryKey: { type: 'boolean' },
              identity: { type: 'boolean' },
              valorDefault: { type: 'string' },
            },
            required: ['nombre', 'tipo'],
          },
        },
        confirmar: {
          type: 'boolean',
          description: 'true para ejecutar con COMMIT, false para validar',
        },
      },
      required: ['tabla', 'columnas'],
    },
  },
  {
    name: eliminar_tabla.nombre,
    description: eliminar_tabla.descripcion,
    input_schema: {
      type: 'object',
      properties: {
        tabla: {
          type: 'string',
          description: "Nombre de la tabla a eliminar (ej: 'Productos')",
        },
        confirmar: {
          type: 'boolean',
          description: 'true para ejecutar DROP TABLE, false para solo validar',
        },
      },
      required: ['tabla'],
    },
  },
  {
    name: vaciar_tabla.nombre,
    description: vaciar_tabla.descripcion,
    input_schema: {
      type: 'object',
      properties: {
        tabla: {
          type: 'string',
          description: "Nombre de la tabla a vaciar (ej: 'Logs')",
        },
        confirmar: {
          type: 'boolean',
          description: 'true para ejecutar TRUNCATE, false para validar',
        },
      },
      required: ['tabla'],
    },
  },
];

export async function sendMessageToClaude(
  messages: Message[],
  systemPrompt: string,
  schemaInfo?: string,
  tools: Tool[] = SQL_TOOLS
): Promise<Anthropic.Messages.Message> {
  const systemBlocks: any[] = [];
  
  const parts = systemPrompt.split('ESQUEMA DE BASE DE DATOS ACTUAL');
  const baseInstructions = parts[0].trim();
  const schemaSection = parts.length > 1 ? 'ESQUEMA DE BASE DE DATOS ACTUAL' + parts[1] : '';
  
  systemBlocks.push({
    type: 'text',
    text: baseInstructions,
    cache_control: { 
      type: 'ephemeral',
      ttl: '1h' as any,
    },
  });
  
  if (schemaSection) {
    systemBlocks.push({
      type: 'text',
      text: schemaSection,
      cache_control: { 
        type: 'ephemeral',
        ttl: '5m' as any,
      },
    });
  }

  const response = await anthropic.messages.create({
    model: 'claude-sonnet-4-5-20250929',
    max_tokens: 8096,
    system: systemBlocks,
    messages: messages.map((msg) => ({
      role: msg.role,
      content: msg.content,
    })),
    tools: tools as any,
  });

  return response;
}

export async function continueConversation(
  messages: Message[],
  assistantResponse: Anthropic.Messages.Message,
  toolResults: Array<{ tool_use_id: string; content: string }>,
  systemPrompt: string,
  schemaInfo?: string
): Promise<Anthropic.Messages.Message> {
  const systemBlocks: any[] = [];
  
  const parts = systemPrompt.split('ESQUEMA DE BASE DE DATOS ACTUAL');
  const baseInstructions = parts[0].trim();
  const schemaSection = parts.length > 1 ? 'ESQUEMA DE BASE DE DATOS ACTUAL' + parts[1] : '';
  
  systemBlocks.push({
    type: 'text',
    text: baseInstructions,
    cache_control: { 
      type: 'ephemeral',
      ttl: '1h' as any,
    },
  });
  
  if (schemaSection) {
    systemBlocks.push({
      type: 'text',
      text: schemaSection,
      cache_control: { 
        type: 'ephemeral',
        ttl: '5m' as any,
      },
    });
  }

  const response = await anthropic.messages.create({
    model: 'claude-sonnet-4-5-20250929',
    max_tokens: 8096,
    system: systemBlocks,
    messages: [
      ...messages.map((msg) => ({
        role: msg.role as 'user' | 'assistant',
        content: msg.content,
      })),
      {
        role: 'assistant' as const,
        content: assistantResponse.content,
      },
      {
        role: 'user' as const,
        content: toolResults.map((result) => ({
          type: 'tool_result' as const,
          tool_use_id: result.tool_use_id,
          content: result.content,
        })),
      },
    ],
    tools: SQL_TOOLS as any,
  });

  return response;
}

export { anthropic };
