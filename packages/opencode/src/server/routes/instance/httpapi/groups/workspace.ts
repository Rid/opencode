import { Workspace } from "@/control-plane/workspace"
import { WorkspaceAdapterEntry } from "@/control-plane/types"
import { MultiRootWorkspace } from "@/workspace"
import { MultiRootWorkspaceID } from "@/workspace/schema"
import { Schema, Struct } from "effect"
import { HttpApi, HttpApiEndpoint, HttpApiError, HttpApiGroup, HttpApiSchema, OpenApi } from "effect/unstable/httpapi"
import { ApiVcsApplyError } from "./instance"
import { ApiNotFoundError } from "../errors"
import { Authorization } from "../middleware/authorization"
import { InstanceContextMiddleware } from "../middleware/instance-context"
import { WorkspaceRoutingMiddleware, WorkspaceRoutingQuery } from "../middleware/workspace-routing"
import { described } from "./metadata"

const root = "/experimental/workspace"
const multiRoot = "/workspace"
export const CreatePayload = Schema.Struct(Struct.omit(Workspace.CreateInput.fields, ["projectID"]))
export const WarpPayload = Schema.Struct({
  id: Schema.NullOr(Workspace.Info.fields.id),
  sessionID: Workspace.SessionWarpInput.fields.sessionID,
  copyChanges: Workspace.SessionWarpInput.fields.copyChanges,
})
export const MultiRootCreatePayload = Schema.Struct({
  name: Schema.String,
  folders: MultiRootWorkspace.Info.fields.folders,
})
export const MultiRootUpdatePayload = Schema.Union([
  Schema.Struct({
    action: Schema.Literal("addFolder"),
    folder: Schema.Struct({
      path: Schema.String,
      name: Schema.optional(Schema.String),
    }),
  }),
  Schema.Struct({
    action: Schema.Literal("removeFolder"),
    path: Schema.String,
  }),
  Schema.Struct({
    action: Schema.Literal("rename"),
    name: Schema.String,
  }),
])

export class ApiWorkspaceWarpError extends Schema.ErrorClass<ApiWorkspaceWarpError>("WorkspaceWarpError")(
  {
    name: Schema.Literal("WorkspaceWarpError"),
    data: Schema.Struct({
      message: Schema.String,
    }),
  },
  { httpApiStatus: 400 },
) {}

export class ApiWorkspaceCreateError extends Schema.ErrorClass<ApiWorkspaceCreateError>("WorkspaceCreateError")(
  {
    name: Schema.Literal("WorkspaceCreateError"),
    data: Schema.Struct({
      message: Schema.String,
    }),
  },
  { httpApiStatus: 400 },
) {}

export const WorkspacePaths = {
  adapters: `${root}/adapter`,
  list: root,
  syncList: `${root}/sync-list`,
  status: `${root}/status`,
  remove: `${root}/:id`,
  warp: `${root}/warp`,
  multiRootList: multiRoot,
  multiRootCreate: multiRoot,
  multiRootGet: `${multiRoot}/:id`,
  multiRootUpdate: `${multiRoot}/:id`,
  multiRootDelete: `${multiRoot}/:id`,
} as const

export const WorkspaceApi = HttpApi.make("workspace")
  .add(
    HttpApiGroup.make("workspace")
      .add(
        HttpApiEndpoint.get("adapters", WorkspacePaths.adapters, {
          query: WorkspaceRoutingQuery,
          success: described(Schema.Array(WorkspaceAdapterEntry), "Workspace adapters"),
        }).annotateMerge(
          OpenApi.annotations({
            identifier: "experimental.workspace.adapter.list",
            summary: "List workspace adapters",
            description: "List all available workspace adapters for the current project.",
          }),
        ),
        HttpApiEndpoint.get("list", WorkspacePaths.list, {
          query: WorkspaceRoutingQuery,
          success: described(Schema.Array(Workspace.Info), "Workspaces"),
        }).annotateMerge(
          OpenApi.annotations({
            identifier: "experimental.workspace.list",
            summary: "List workspaces",
            description: "List all workspaces.",
          }),
        ),
        HttpApiEndpoint.post("create", WorkspacePaths.list, {
          query: WorkspaceRoutingQuery,
          payload: CreatePayload,
          success: described(Workspace.Info, "Workspace created"),
          error: [ApiWorkspaceCreateError, HttpApiError.BadRequest],
        }).annotateMerge(
          OpenApi.annotations({
            identifier: "experimental.workspace.create",
            summary: "Create workspace",
            description: "Create a workspace for the current project.",
          }),
        ),
        HttpApiEndpoint.post("syncList", WorkspacePaths.syncList, {
          query: WorkspaceRoutingQuery,
          success: described(HttpApiSchema.NoContent, "Workspace list synced"),
        }).annotateMerge(
          OpenApi.annotations({
            identifier: "experimental.workspace.syncList",
            summary: "Sync workspace list",
            description: "Register missing workspaces returned by workspace adapters.",
          }),
        ),
        HttpApiEndpoint.get("status", WorkspacePaths.status, {
          query: WorkspaceRoutingQuery,
          success: described(Schema.Array(Workspace.ConnectionStatus), "Workspace status"),
        }).annotateMerge(
          OpenApi.annotations({
            identifier: "experimental.workspace.status",
            summary: "Workspace status",
            description: "Get connection status for workspaces in the current project.",
          }),
        ),
        HttpApiEndpoint.delete("remove", WorkspacePaths.remove, {
          params: { id: Workspace.Info.fields.id },
          query: WorkspaceRoutingQuery,
          success: described(Schema.UndefinedOr(Workspace.Info), "Workspace removed"),
          error: HttpApiError.BadRequest,
        }).annotateMerge(
          OpenApi.annotations({
            identifier: "experimental.workspace.remove",
            summary: "Remove workspace",
            description: "Remove an existing workspace.",
          }),
        ),
        HttpApiEndpoint.post("warp", WorkspacePaths.warp, {
          query: WorkspaceRoutingQuery,
          payload: WarpPayload,
          success: described(HttpApiSchema.NoContent, "Session warped"),
          error: [ApiWorkspaceWarpError, ApiVcsApplyError, ApiNotFoundError],
        }).annotateMerge(
          OpenApi.annotations({
            identifier: "experimental.workspace.warp",
            summary: "Warp session into workspace",
            description: "Move a session's sync history into the target workspace, or detach it to the local project.",
          }),
        ),
        HttpApiEndpoint.get("multiRootList", WorkspacePaths.multiRootList, {
          query: WorkspaceRoutingQuery,
          success: described(Schema.Array(MultiRootWorkspace.Info), "Multi-root workspaces"),
        }).annotateMerge(
          OpenApi.annotations({
            identifier: "workspace.list",
            summary: "List multi-root workspaces",
            description: "List all multi-root workspaces.",
          }),
        ),
        HttpApiEndpoint.post("multiRootCreate", WorkspacePaths.multiRootCreate, {
          query: WorkspaceRoutingQuery,
          payload: MultiRootCreatePayload,
          success: described(MultiRootWorkspace.Info, "Multi-root workspace created"),
          error: HttpApiError.BadRequest,
        }).annotateMerge(
          OpenApi.annotations({
            identifier: "workspace.create",
            summary: "Create multi-root workspace",
            description: "Create a new multi-root workspace with folders.",
          }),
        ),
        HttpApiEndpoint.get("multiRootGet", WorkspacePaths.multiRootGet, {
          params: { id: MultiRootWorkspaceID },
          query: WorkspaceRoutingQuery,
          success: described(MultiRootWorkspace.Info, "Multi-root workspace"),
          error: ApiNotFoundError,
        }).annotateMerge(
          OpenApi.annotations({
            identifier: "workspace.get",
            summary: "Get multi-root workspace",
            description: "Get a multi-root workspace by ID.",
          }),
        ),
        HttpApiEndpoint.put("multiRootUpdate", WorkspacePaths.multiRootUpdate, {
          params: { id: MultiRootWorkspaceID },
          query: WorkspaceRoutingQuery,
          payload: MultiRootUpdatePayload,
          success: described(MultiRootWorkspace.Info, "Multi-root workspace updated"),
          error: [HttpApiError.BadRequest, ApiNotFoundError],
        }).annotateMerge(
          OpenApi.annotations({
            identifier: "workspace.update",
            summary: "Update multi-root workspace",
            description: "Update a multi-root workspace by adding or removing folders, or renaming it.",
          }),
        ),
        HttpApiEndpoint.delete("multiRootDelete", WorkspacePaths.multiRootDelete, {
          params: { id: MultiRootWorkspaceID },
          query: WorkspaceRoutingQuery,
          success: described(HttpApiSchema.NoContent, "Multi-root workspace deleted"),
          error: ApiNotFoundError,
        }).annotateMerge(
          OpenApi.annotations({
            identifier: "workspace.delete",
            summary: "Delete multi-root workspace",
            description: "Delete a multi-root workspace by ID.",
          }),
        ),
      )
      .annotateMerge(OpenApi.annotations({ title: "workspace", description: "Experimental HttpApi workspace routes." }))
      .middleware(InstanceContextMiddleware)
      .middleware(WorkspaceRoutingMiddleware)
      .middleware(Authorization),
  )
  .annotateMerge(
    OpenApi.annotations({
      title: "opencode experimental HttpApi",
      version: "0.0.1",
      description: "Experimental HttpApi surface for selected instance routes.",
    }),
  )
