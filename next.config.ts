import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  webpack: (config: any, { isServer }: any) => {
    if (isServer) {
      // Marcar msnodesqlv8 como external para que no sea empaquetado
      config.externals = config.externals || [];
      config.externals.push('msnodesqlv8');
      
      // Configurar loader para archivos .node (módulos nativos)
      config.module = config.module || {};
      config.module.rules = config.module.rules || [];
      config.module.rules.push({
        test: /\.node$/,
        loader: 'node-loader',
      });
    }

    return config;
  },
  // Indicar que msnodesqlv8 es un paquete externo del servidor
  serverExternalPackages: ['msnodesqlv8'],
};

export default nextConfig;
