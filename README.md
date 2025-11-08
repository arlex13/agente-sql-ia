# Agente SQL con IA

Asistente inteligente para interactuar con bases de datos SQL Server usando lenguaje natural, powered by Claude AI.

## Características

- Chat en lenguaje natural con base de datos
- Validación y confirmación para operaciones de escritura
- Protocolos de seguridad para operaciones destructivas
- Interfaz web responsive

## Requisitos

- Node.js 18+
- Yarn
- SQL Server con driver nativo instalado
- API Key de Anthropic

## Instalación

```bash
yarn install
```

Crear archivo `.env.local`:

```
ANTHROPIC_API_KEY=tu_api_key
SQL_CONNECTION_STRING=Driver={SQL Server Native Client 11.0};Server=localhost;Database=NombreDB;Trusted_Connection=yes;
```

## Uso

Modo desarrollo:
```bash
yarn dev
```

Modo producción:
```bash
yarn build
yarn start
```

Abrir http://localhost:3000

## Ejemplos de Consultas

- "Muéstrame todas las tablas"
- "Cuántos usuarios hay registrados"
- "Inserta un usuario llamado Juan con email juan@test.com"
- "Actualiza el precio del producto 5 a 1500"
- "Elimina el registro con id 10"

## Estructura

```
agente_sql/
├── app/
│   ├── api/           # Endpoints REST
│   ├── components/    # Componentes React
│   └── page.tsx       # Página principal
├── lib/
│   ├── anthropic-client.ts  # Cliente de Anthropic
│   ├── sql-agent.ts         # Agente de IA
│   └── sql-logic.ts         # Operaciones SQL
└── .env.local         # Variables de entorno
```

## Seguridad

- Validación con ROLLBACK antes de COMMIT
- Confirmación explícita para operaciones destructivas
- Bloqueos automáticos para PRIMARY KEY y FOREIGN KEY
- SELECT previo para mostrar impacto de cambios

## Herramientas del Agente

- ejecutar_consulta (SELECT)
- insertar_datos (INSERT)
- actualizar_datos (UPDATE)
- eliminar_datos (DELETE)
- agregar_columna (ALTER TABLE ADD)
- eliminar_columna (ALTER TABLE DROP)
- modificar_columna (ALTER TABLE ALTER)
- crear_tabla (CREATE TABLE)
- eliminar_tabla (DROP TABLE)
- vaciar_tabla (TRUNCATE)
- obtener_esquema_completo
