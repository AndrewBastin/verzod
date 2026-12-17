import { defineConfig } from "tsup"

export default defineConfig({
  entry: ["src/index.ts", "src/zod-v3.ts", "src/zod-v4.ts"],
  splitting: true,
  sourcemap: true,
  clean: true,
  outDir: "dist",
  dts: true,
  format: ["esm"]
})