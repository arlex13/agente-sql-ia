export type RegistroSQL = Record<string, any>;

export interface ResultadoConexion {
  conectado: boolean;
  baseDatos?: string;
  error?: string;
}

export interface ResultadoConsulta {
  exito: boolean;
  tiempoEjecucion?: string;
  cantidadFilas?: number;
  datos?: RegistroSQL[];
  error?: string;
  sugerencia?: string;
}

export interface ResultadoEsquema {
  exito: boolean;
  totalTablas?: number;
  esquema?: any[];
  resumen?: string;
  error?: string;
}

export interface ResultadoInsercion {
  exito: boolean;
  mensaje: string;
  [key: string]: any;
}

export interface ResultadoEliminacion {
  exito: boolean;
  mensaje: string;
  [key: string]: any;
}

export interface ResultadoAgregarColumna {
  exito: boolean;
  mensaje: string;
  tabla?: string;
  nombreColumna?: string;
  tipoDato?: string;
  nullable?: boolean;
  valorDefault?: any;
  sqlGenerado?: string;
  tiempoEjecucion?: string;
  [key: string]: any;
}

export interface ResultadoEliminarColumna {
  exito: boolean;
  mensaje: string;
  tabla?: string;
  nombreColumna?: string;
  sqlGenerado?: string;
  tiempoEjecucion?: string;
  advertencias?: string[];
  infoColumna?: any;
  [key: string]: any;
}

export interface ResultadoModificarColumna {
  exito: boolean;
  mensaje: string;
  tabla?: string;
  nombreColumna?: string;
  cambios?: {
    tipoDatoAnterior?: string;
    tipoDatoNuevo?: string;
    nullableAnterior?: boolean;
    nullableNuevo?: boolean;
    defaultAnterior?: any;
    defaultNuevo?: any;
  };
  sqlGenerado?: string;
  tiempoEjecucion?: string;
  advertencias?: string[];
  infoColumnaAntes?: any;
  infoColumnaDespues?: any;
  [key: string]: any;
}

export interface DefinicionColumna {
  nombre: string;
  tipo: string;
  nullable?: boolean;
  primaryKey?: boolean;
  identity?: boolean;
  valorDefault?: any;
}

export interface ResultadoCrearTabla {
  exito: boolean;
  mensaje: string;
  tabla?: string;
  columnas?: DefinicionColumna[];
  sqlGenerado?: string;
  tiempoEjecucion?: string;
  advertencias?: string[];
  [key: string]: any;
}

export interface ResultadoEliminarTabla {
  exito: boolean;
  mensaje: string;
  tabla?: string;
  infoTabla?: {
    esquema?: string;
    nombreTabla?: string;
    numeroColumnas?: number;
    numeroFilas?: number;
  };
  dependencias?: {
    tieneForeignKeys?: boolean;
    foreignKeys?: Array<{
      nombre: string;
      columna: string;
      tablaReferenciada: string;
      columnaReferenciada: string;
    }>;
    esReferenciadaPor?: Array<{
      tabla: string;
      foreignKey: string;
      columna: string;
    }>;
  };
  sqlGenerado?: string;
  tiempoEjecucion?: string;
  advertencias?: string[];
  [key: string]: any;
}

export interface ResultadoVaciarTabla {
  exito: boolean;
  mensaje: string;
  tabla?: string;
  infoTabla?: {
    esquema?: string;
    nombreTabla?: string;
    numeroColumnas?: number;
    numeroFilasAntes?: number;
    numeroFilasDespues?: number;
    tieneIdentity?: boolean;
  };
  dependencias?: {
    esReferenciadaPor?: Array<{
      tabla: string;
      foreignKey: string;
      columna: string;
    }>;
  };
  sqlGenerado?: string;
  tiempoEjecucion?: string;
  advertencias?: string[];
  [key: string]: any;
}

