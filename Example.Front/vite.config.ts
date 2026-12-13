import { getDefaultConfig } from "@elyspio/vite-eslint-config";
import { defineConfig } from "vite-plus";

const config = getDefaultConfig({ basePath: import.meta.dirname, useMkcert: !process.env.CI });

export default defineConfig(config);
