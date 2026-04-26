import { Schema } from "effect"

const multiRootWorkspaceIdSchema = Schema.String.pipe(Schema.brand("MultiRootWorkspaceID"))

export type MultiRootWorkspaceID = typeof multiRootWorkspaceIdSchema.Type

export const MultiRootWorkspaceID = multiRootWorkspaceIdSchema
