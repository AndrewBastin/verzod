import * as z4 from "zod/v4/core"
import {
  VersionedEntity as CoreVersionedEntity,
  createVersionedEntity as createCoreVersionedEntity,
  type AllSchemasOfEntity as CoreAllSchemasOfEntity,
  type InferredEntity as CoreInferredEntity,
  type InferredEntityUpToVersion as CoreInferredEntityUpToVersion,
  type KnownEntityVersion as CoreKnownEntityVersion,
  type ParseResult as CoreParseResult,
  type SchemaOf as CoreSchemaOf,
} from "./core.js"
import type { VersionsUpTo } from "./types.js"

export type { VersionsUpTo }

/**
 * Defines a version of a Verzod entity schema and how to upgrade from the previous version.
 */
export type Version<NewScheme extends z4.$ZodType, OldScheme> = {
  /**
   * The schema for this version of the entity.
   */
  schema: NewScheme
} & (
  | {
      /**
       * Whether this version is the initial version of the entity.
       */
      initial: true
    }
  | {
      /**
       * Whether this version is the initial version of the entity.
       */
      initial: false

      /**
       * Migrate from the previous version of the schema
       * @param old The data as in the previous version of the schema
       *
       * @returns The data as in the new version of the schema
       *
       * Note: This function is not expected to be fallible (throw errors) because
       * the data has already been validated against the previous version's schema
       * before this function is called. The getVersion function helps ensure the
       * correct version is identified and validated before migration.
       */
      up: (old: OldScheme) => NewScheme["_zod"]["output"]
    }
)

/**
 * A helper function to define a version of a Verzod entity schema
 * and how to upgrade from the previous version.
 *
 * NOTE: This function is a simple identity function that returns the given parameter.
 * This is only used to help TypeScript infer the type of the given parameter cleanly.
 * @param def The version definition
 */
export const defineVersion = <NewScheme extends z4.$ZodType, OldScheme>(
  def: Version<NewScheme, OldScheme>
) => def

/**
 * Extracts the final type from a version definition
 */
export type SchemaOf<T extends Version<any, any>> = CoreSchemaOf<T>

/**
 * The definition of a result derived from parsing a Verzod entity.
 */
export type ParseResult<T> = CoreParseResult<T, z4.$ZodError>

export type VersionedEntity<
  LatestVer extends number,
  M extends Record<LatestVer, Version<any, any>> & Record<number, Version<any, any>>
> = CoreVersionedEntity<LatestVer, M, z4.$ZodError>

export const VersionedEntity = CoreVersionedEntity

/**
 * Provides the effective type of the given Verzod Entity.
 * This will resolve to the type of the latest version of the entity.
 */
export type InferredEntity<Entity extends VersionedEntity<any, any>> =
  CoreInferredEntity<Entity>

/**
 * Infers the TypeScript type of an entity at a specific version.
 * This is useful when you need to work with a specific version of an entity
 * rather than always using the latest version.
 *
 * @template Entity The VersionedEntity to infer from
 * @template Version The specific version number to infer
 *
 * @example
 * ```ts
 * const UserEntity = createVersionedEntity({ ... })
 *
 * // Get the type of User at version 2 specifically
 * type UserV2 = InferredEntityUpToVersion<typeof UserEntity, 2>
 * ```
 */
export type InferredEntityUpToVersion<
  Entity extends VersionedEntity<any, any>,
  Version extends KnownEntityVersion<Entity>
> = CoreInferredEntityUpToVersion<Entity, Version>

/**
 * Provides a union type of all the versions of an entity.
 */
export type AllSchemasOfEntity<Entity extends VersionedEntity<any, any>> =
  CoreAllSchemasOfEntity<Entity>

/**
 * Extracts all valid version numbers from a VersionedEntity.
 * This type helper provides a union of all version numbers that exist
 * in the entity's version map.
 *
 * @template Entity The VersionedEntity to extract versions from
 *
 * @example
 * ```ts
 * const UserEntity = createVersionedEntity({
 *   latestVersion: 3,
 *   versionMap: { 1: v1Def, 2: v2Def, 3: v3Def }
 * })
 *
 * type UserVersions = KnownEntityVersion<typeof UserEntity> // 1 | 2 | 3
 * ```
 */
export type KnownEntityVersion<Entity extends VersionedEntity<any, any>> =
  CoreKnownEntityVersion<Entity>

/**
 * Creates a Verzod Versioned entity
 * @param def The definition of the entity
 */
export function createVersionedEntity<
  LatestVer extends number,
  VersionMap extends Record<LatestVer, Version<any, any>> &
    Record<number | LatestVer, Version<any, any>>
>(def: {
  versionMap: VersionMap
  latestVersion: LatestVer
  getVersion: (data: unknown) => number | null
}): VersionedEntity<LatestVer, VersionMap> {
  return createCoreVersionedEntity<LatestVer, VersionMap, z4.$ZodError>(
    def,
    (schema, data) => z4.safeParse(schema, data)
  )
}

/**
 * Creates a Zod schema that validates an entity reference. The schema will
 * also provide a transform that will migrate the entity to the latest version on successful validation.
 *
 * @param entity The instance of `VersionedEntity` to reference.
 *
 * NOTE: This assumes the schema has a floating (not dependent) version to the entity.
 */
export function entityReference<Entity extends VersionedEntity<any, any>>(entity: Entity) {
  const check = z4._custom<unknown, unknown>(
    z4.$ZodCustom,
    (data) => entity.is(data),
    undefined
  )

  const migrate = z4._transform<unknown, InferredEntity<Entity>>(
    z4.$ZodTransform,
    (data) => {
      const parseResult = entity.safeParse(data)

      if (parseResult.type !== "ok") {
        // This should never happen unless you have a very weird/bad entity definition.
        throw new Error(
          "Invalid entity definition. `entity.is` returned success, safeParse failed."
        )
      }

      return parseResult.value as InferredEntity<Entity>
    }
  )

  return z4._pipe(z4.$ZodPipe, check, migrate)
}

/**
 * Creates a Zod schema that validates and parses a versioned entity up to a specific version.
 * Unlike `entityReference()` which always migrates to the latest version,
 * this function ensures entities are migrated only up to the specified version.
 *
 * @param entity The VersionedEntity to create a reference for
 * @param upToVersion The maximum version to migrate to
 * @returns A Zod schema that validates and migrates up to the specified version
 *
 * @example
 * ```ts
 * // Validate data is at most version 2
 * const schema = z.object({
 *   user: entityRefUptoVersion(UserEntity, 2),
 *   metadata: z.record(z.string(), z.string())
 * })
 * ```
 *
 * Note: This is particularly useful for recursive entity definitions where entities reference
 * themselves, as it prevents migration functions from receiving future versions they weren't
 * designed to handle.
 */
export function entityRefUptoVersion<
  Entity extends VersionedEntity<any, any>,
  Version extends KnownEntityVersion<Entity>,
>(entity: Entity, upToVersion: Version) {
  const check = z4._custom<unknown, unknown>(
    z4.$ZodCustom,
    (data) => entity.isUpToVersion(data, upToVersion),
    undefined
  )

  const migrate = z4._transform<unknown, InferredEntityUpToVersion<Entity, Version>>(
    z4.$ZodTransform,
    (data) => {
      const parseResult = entity.safeParseUpToVersion(data, upToVersion)

      if (parseResult.type !== "ok") {
        // This should never happen unless you have a very weird/bad entity definition.
        throw new Error(
          "Invalid entity definition. `entity.isUpToVersion` returned success, safeParse failed."
        )
      }

      return parseResult.value
    }
  )

  return z4._pipe(z4.$ZodPipe, check, migrate)
}
