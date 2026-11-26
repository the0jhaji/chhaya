import type { NextConfig } from "next";
import path from "node:path";
import webpack from "webpack";

const nextConfig: NextConfig = {
  transpilePackages: ["cesium"],
  webpack: (config, { isServer }) => {
    config.resolve = config.resolve ?? {};
    config.resolve.alias = {
      ...(config.resolve.alias ?? {}),
      cesium: path.join(process.cwd(), "node_modules/cesium"),
    };
    config.resolve.fallback = {
      ...(config.resolve.fallback ?? {}),
      fs: false,
      http: false,
      https: false,
      zlib: false,
      url: false,
    };
    config.module = {
      ...config.module,
      unknownContextCritical: false,
    };
    config.amd = {
      ...(config.amd ?? {}),
      toUrlUndefined: true,
    };
    if (!isServer) {
      config.output = config.output ?? {};
      config.output.sourcePrefix = "";
      config.plugins.push(
        new webpack.DefinePlugin({
          CESIUM_BASE_URL: JSON.stringify("/cesium/"),
        }),
      );
    }
    return config;
  },
};

export default nextConfig;
