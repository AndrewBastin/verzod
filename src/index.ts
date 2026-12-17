/**
 * @deprecated The default `verzod` entrypoint targets Zod v3 and will switch to Zod v4 in a
 * future major version. Import from `verzod/zod-v3` to stay on Zod v3, or from `verzod/zod-v4`
 * to use Zod v4.
 */
export * from "./zod-v3.js"

if (
  typeof console !== "undefined" &&
  (globalThis as any).process?.env?.NODE_ENV !== "production"
) {
  console.warn(
    '[verzod] The "verzod" entrypoint is deprecated and will target Zod v4 in a future major version. Import from "verzod/zod-v3" to stay on Zod v3, or "verzod/zod-v4" to use Zod v4.'
  )
}
