import { describe, expect, it } from "vitest"
import { z } from "zod"
import * as zm from "zod/mini"
import {
  createVersionedEntity,
  defineVersion,
  entityRefUptoVersion,
  entityReference,
  type InferredEntity,
  type InferredEntityUpToVersion,
  type KnownEntityVersion,
  type ParseResult,
  type VersionedEntity,
} from "../zod-v4.js"

const v1_schema = z.object({
  name: z.string(),
  v: z.literal(1),
  variables: z.array(
    z.object({
      name: z.string(),
      value: z.string(),
    })
  ),
})

type V1 = z.infer<typeof v1_schema>

const v2_schema = z.object({
  name: z.string(),
  v: z.literal(2),
  variables: z.array(
    z.union([
      z.object({
        name: z.string(),
        masked: z.literal(true),
      }),
      z.object({
        name: z.string(),
        value: z.string(),
        masked: z.literal(false),
      }),
    ])
  ),
})

type V2 = z.infer<typeof v2_schema>

const test_V1_version = defineVersion({
  initial: true,
  schema: v1_schema,
})

const test_V2_version = defineVersion({
  initial: false,
  schema: v2_schema,
  up(old: V1) {
    const x: V2 = {
      ...old,
      v: 2,
      variables: old.variables.map((v) => ({
        name: v.name,
        value: v.value,
        masked: false,
      })),
    }

    return x
  },
})

function createTestEntity() {
  return createVersionedEntity({
    latestVersion: 2,
    versionMap: {
      1: test_V1_version,
      2: test_V2_version,
    },
    getVersion(data) {
      if (typeof data !== "object" || data === null) {
        return null
      }

      const ver = (data as { v?: unknown }).v

      if (typeof ver !== "number") {
        return null
      }

      return ver
    },
  })
}

type TestEntity = ReturnType<typeof createTestEntity>

const _inferredEntity: InferredEntity<TestEntity> = {
  name: "types",
  v: 2,
  variables: [{ name: "a", value: "b", masked: false }],
}
const _inferredV1: InferredEntityUpToVersion<TestEntity, 1> = {
  name: "types",
  v: 1,
  variables: [{ name: "a", value: "b" }],
}
const _knownVersion: KnownEntityVersion<TestEntity> = 2
const _entityType: VersionedEntity<2, typeof test_V2_version & { 1: typeof test_V1_version; 2: typeof test_V2_version }> | null = null
void _inferredEntity
void _inferredV1
void _knownVersion
void _entityType

describe("zod-v4 createVersionedEntity", () => {
  it("parses an entity on the latest version", () => {
    const entity = createTestEntity()
    const data = {
      name: "test",
      v: 2,
      variables: [{ name: "test", value: "test", masked: false }],
    }

    expect(entity.safeParse(data)).toEqual({ type: "ok", value: data })
  })

  it("migrates an entity from an old version", () => {
    const entity = createTestEntity()
    const data = {
      name: "test",
      v: 1,
      variables: [{ name: "test", value: "test" }],
    }

    expect(entity.safeParse(data)).toEqual({
      type: "ok",
      value: {
        name: "test",
        v: 2,
        variables: [{ name: "test", value: "test", masked: false }],
      },
    })
  })

  it("migrates across multiple versions", () => {
    const entity = createVersionedEntity({
      latestVersion: 3,
      versionMap: {
        1: defineVersion({
          initial: true,
          schema: z.object({ v: z.literal(1), a: z.literal("b") }),
        }),
        2: defineVersion({
          initial: false,
          schema: z.object({ v: z.literal(2), a: z.literal("b") }),
          up(_old: unknown): { v: 2; a: "b" } {
            return { v: 2, a: "b" }
          },
        }),
        3: defineVersion({
          initial: false,
          schema: z.object({ v: z.literal(3), a: z.literal("b") }),
          up(_old: unknown): { v: 3; a: "b" } {
            return { v: 3, a: "b" }
          },
        }),
      },
      getVersion(data) {
        return (data as { v?: number } | null)?.v ?? null
      },
    })

    expect(entity.safeParse({ v: 1, a: "b" })).toEqual({
      type: "ok",
      value: { v: 3, a: "b" },
    })
  })

  it("returns VER_CHECK_FAIL when the version cannot be determined", () => {
    const entity = createTestEntity()

    expect(entity.safeParse({ name: "test", variables: [] })).toEqual({
      type: "err",
      error: { type: "VER_CHECK_FAIL" },
    })
  })

  it("returns INVALID_VER for an undefined version", () => {
    const entity = createTestEntity()

    expect(entity.safeParse({ name: "test", v: 3, variables: [] })).toEqual({
      type: "err",
      error: { type: "INVALID_VER" },
    })
  })

  it("returns GIVEN_VER_VALIDATION_FAIL with the Zod v4 error", () => {
    const entity = createTestEntity()
    const data = { name: "test", v: 2, variables: [{ name: "test", value: 1 }] }

    const result = entity.safeParse(data)

    expect(result).toEqual({
      type: "err",
      error: {
        type: "GIVEN_VER_VALIDATION_FAIL",
        version: 2,
        versionDef: test_V2_version,
        error: expect.anything(),
      },
    })

    if (result.type === "err" && result.error.type === "GIVEN_VER_VALIDATION_FAIL") {
      expect(result.error.error.issues.length).toBeGreaterThan(0)
    }
  })

  it("returns BUG_NO_INTERMEDIATE_FOUND when a migration step is missing", () => {
    const entity = createVersionedEntity({
      latestVersion: 3,
      versionMap: {
        1: defineVersion({
          initial: true,
          schema: z.object({ v: z.literal(1), a: z.literal("b") }),
        }),
        3: defineVersion({
          initial: false,
          schema: z.object({ v: z.literal(3), a: z.literal("b") }),
          up(old: unknown) {
            return old as { v: 3; a: "b" }
          },
        }),
      },
      getVersion(data) {
        return (data as { v?: number } | null)?.v ?? null
      },
    })

    expect(entity.safeParse({ v: 1, a: "b" })).toEqual({
      type: "err",
      error: { type: "BUG_NO_INTERMEDIATE_FOUND", missingVer: 2 },
    })
  })

  it("returns BUG_INTERMEDIATE_MARKED_INITIAL when an intermediate version is marked initial", () => {
    const entity = createVersionedEntity({
      latestVersion: 3,
      versionMap: {
        1: defineVersion({
          initial: true,
          schema: z.object({ v: z.literal(1), a: z.literal("b") }),
        }),
        2: defineVersion({
          initial: true,
          schema: z.object({ v: z.literal(2), a: z.literal("b") }),
        }),
        3: defineVersion({
          initial: false,
          schema: z.object({ v: z.literal(3), a: z.literal("b") }),
          up(_old: unknown): { v: 3; a: "b" } {
            return { v: 3, a: "b" }
          },
        }),
      },
      getVersion(data) {
        return (data as { v?: number } | null)?.v ?? null
      },
    })

    expect(entity.safeParse({ v: 1, a: "b" })).toEqual({
      type: "err",
      error: { type: "BUG_INTERMEDIATE_MARKED_INITIAL", ver: 2 },
    })
  })

  describe("is / isLatest / isUpToVersion", () => {
    it("validates any version with is", () => {
      const entity = createTestEntity()

      expect(
        entity.is({ name: "test", v: 1, variables: [{ name: "a", value: "b" }] })
      ).toBe(true)
      expect(
        entity.is({
          name: "test",
          v: 2,
          variables: [{ name: "a", value: "b", masked: false }],
        })
      ).toBe(true)
      expect(entity.is({ name: "test", v: 1, variables: "bad" })).toBe(false)
    })

    it("validates only the latest version with isLatest", () => {
      const entity = createTestEntity()

      expect(
        entity.isLatest({
          name: "test",
          v: 2,
          variables: [{ name: "a", value: "b", masked: false }],
        })
      ).toBe(true)
      expect(
        entity.isLatest({ name: "test", v: 1, variables: [{ name: "a", value: "b" }] })
      ).toBe(false)
      expect(
        entity.isLatest({
          name: "test",
          v: 1,
          variables: [{ name: "a", value: "b", masked: false }],
        })
      ).toBe(false)
    })

    it("bounds versions with isUpToVersion", () => {
      const entity = createTestEntity()
      const v1Data = { name: "test", v: 1, variables: [{ name: "a", value: "b" }] }
      const v2Data = {
        name: "test",
        v: 2,
        variables: [{ name: "a", value: "b", masked: false }],
      }

      expect(entity.isUpToVersion(v1Data, 2)).toBe(true)
      expect(entity.isUpToVersion(v2Data, 2)).toBe(true)
      expect(entity.isUpToVersion(v2Data, 1)).toBe(false)
    })
  })

  describe("safeParseUpToVersion", () => {
    it("migrates only up to the requested version", () => {
      const entity = createVersionedEntity({
        latestVersion: 3,
        versionMap: {
          1: defineVersion({
            initial: true,
            schema: z.object({ v: z.literal(1), value: z.number() }),
          }),
          2: defineVersion({
            initial: false,
            schema: z.object({ v: z.literal(2), value: z.number(), doubled: z.boolean() }),
            up(old: { v: 1; value: number }): { v: 2; value: number; doubled: boolean } {
              return { v: 2, value: old.value * 2, doubled: true }
            },
          }),
          3: defineVersion({
            initial: false,
            schema: z.object({
              v: z.literal(3),
              value: z.number(),
              doubled: z.boolean(),
              tripled: z.boolean(),
            }),
            up(old: { v: 2; value: number; doubled: boolean }): { v: 3; value: number; doubled: boolean; tripled: boolean } {
              return { v: 3, value: old.value * 1.5, doubled: old.doubled, tripled: true }
            },
          }),
        },
        getVersion(data) {
          return (data as { v?: number } | null)?.v ?? null
        },
      })

      expect(entity.safeParseUpToVersion({ v: 1, value: 10 }, 2)).toEqual({
        type: "ok",
        value: { v: 2, value: 20, doubled: true },
      })
      expect(entity.safeParseUpToVersion({ v: 3, value: 10, doubled: true, tripled: true }, 2)).toEqual({
        type: "err",
        error: { type: "INVALID_VER" },
      })
      expect(entity.safeParse({ v: 1, value: 10 })).toEqual({
        type: "ok",
        value: { v: 3, value: 30, doubled: true, tripled: true },
      })
    })
  })

  describe("latestSchema", () => {
    it("exposes the latest version schema", () => {
      const entity = createTestEntity()

      expect(entity.latestSchema).toBe(v2_schema)
      expect(entity.latestSchema.safeParse({ name: "x", v: 2, variables: [] }).success).toBe(true)
    })
  })
})

describe("zod-v4 entityReference", () => {
  const connectedSchema = z.object({
    v: z.literal(1),
    testEntity: entityReference(createTestEntity()),
  })

  it("validates and migrates nested entities", () => {
    const result = connectedSchema.safeParse({
      v: 1,
      testEntity: {
        v: 1,
        name: "test",
        variables: [{ name: "test", value: "test" }],
      },
    })

    expect(result.success).toBe(true)
    if (result.success) {
      expect(result.data.testEntity).toEqual({
        v: 2,
        name: "test",
        variables: [{ name: "test", value: "test", masked: false }],
      })
    }
  })

  it("rejects invalid entities", () => {
    const result = connectedSchema.safeParse({
      v: 1,
      testEntity: { v: 1, name: "test", variables: "bad" },
    })

    expect(result.success).toBe(false)
  })

  it("works with Zod Mini schemas", () => {
    const testEntity = createTestEntity()
    const miniSchema = zm.object({
      id: zm.string(),
      entity: entityReference(testEntity),
    })

    const result = zm.safeParse(miniSchema, {
      id: "123",
      entity: { v: 1, name: "mini", variables: [{ name: "a", value: "b" }] },
    })

    expect(result.success).toBe(true)
    if (result.success) {
      expect(result.data.entity).toEqual({
        v: 2,
        name: "mini",
        variables: [{ name: "a", value: "b", masked: false }],
      })
    }
  })
})

describe("zod-v4 entityRefUptoVersion", () => {
  it("migrates bounded references and works recursively", () => {
    type TreeV1 = { v: 1; name: string; children: TreeV1[] }
    type TreeV2 = { v: 2; name: string; depth: number; children: TreeV2[] }

    const TreeEntity: any = createVersionedEntity({
      latestVersion: 2,
      versionMap: {
        1: defineVersion({
          initial: true,
          schema: z.object({
            v: z.literal(1),
            name: z.string(),
            children: z.array(z.lazy(() => entityRefUptoVersion(TreeEntity, 1))),
          }),
        }),
        2: defineVersion({
          initial: false,
          schema: z.object({
            v: z.literal(2),
            name: z.string(),
            depth: z.number(),
            children: z.array(z.lazy(() => entityRefUptoVersion(TreeEntity, 2))),
          }),
          up(old: TreeV1): TreeV2 {
            const migratedChildren = old.children.map((child) => {
              const result = TreeEntity.safeParseUpToVersion(child, 2)
              if (result.type !== "ok") throw new Error("Failed to migrate child")
              return result.value
            })
            return { v: 2, name: old.name, depth: 0, children: migratedChildren }
          },
        }),
      },
      getVersion(data) {
        return (data as { v?: number } | null)?.v ?? null
      },
    })

    const v1Tree: TreeV1 = {
      v: 1,
      name: "root",
      children: [{ v: 1, name: "child", children: [] }],
    }

    const result = TreeEntity.safeParse(v1Tree)

    expect(result).toEqual({
      type: "ok",
      value: {
        v: 2,
        name: "root",
        depth: 0,
        children: [{ v: 2, name: "child", depth: 0, children: [] }],
      },
    })
  })

  it("bounds migration in a normal container schema", () => {
    const entity = createVersionedEntity({
      latestVersion: 2,
      versionMap: {
        1: defineVersion({
          initial: true,
          schema: z.object({ v: z.literal(1), value: z.number() }),
        }),
        2: defineVersion({
          initial: false,
          schema: z.object({ v: z.literal(2), value: z.string() }),
          up(old: { v: 1; value: number }): { v: 2; value: string } {
            return { v: 2, value: String(old.value) }
          },
        }),
      },
      getVersion(data) {
        return (data as { v?: number } | null)?.v ?? null
      },
    })

    const container = z.object({
      payload: entityRefUptoVersion(entity, 1),
    })

    expect(container.parse({ payload: { v: 1, value: 5 } })).toEqual({
      payload: { v: 1, value: 5 },
    })
    expect(container.safeParse({ payload: { v: 2, value: "5" } }).success).toBe(false)
  })
})

describe("zod-v4 Mini entity definitions", () => {
  it("supports zod/mini schema definitions", () => {
    const miniV1 = zm.object({ v: zm.literal(1), name: zm.string() })
    const miniV2 = zm.object({ v: zm.literal(2), name: zm.string(), upper: zm.boolean() })

    const entity = createVersionedEntity({
      latestVersion: 2,
      versionMap: {
        1: defineVersion({ initial: true, schema: miniV1 }),
        2: defineVersion({
          initial: false,
          schema: miniV2,
          up(old: { v: 1; name: string }): { v: 2; name: string; upper: boolean } {
            return { v: 2, name: old.name.toUpperCase(), upper: true }
          },
        }),
      },
      getVersion(data) {
        return (data as { v?: number } | null)?.v ?? null
      },
    })

    const result: ParseResult<{ v: 2; name: string; upper: boolean }> = entity.safeParse({
      v: 1,
      name: "mini",
    })

    expect(result).toEqual({
      type: "ok",
      value: { v: 2, name: "MINI", upper: true },
    })
  })
})
