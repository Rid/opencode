import { listAdapters } from "@/control-plane/adapters"
import { Workspace } from "@/control-plane/workspace"
import * as InstanceState from "@/effect/instance-state"
import { MultiRootWorkspace } from "@/workspace"
import { Vcs } from "@/project/vcs"
import { Cause, Effect } from "effect"
import { HttpApiBuilder, HttpApiError } from "effect/unstable/httpapi"
import { InstanceHttpApi } from "../api"
import { InvalidRequestError, notFound } from "../errors"
import { ApiVcsApplyError } from "../groups/instance"
import {
  ApiWorkspaceCreateError,
  ApiWorkspaceWarpError,
  CreatePayload,
  MultiRootCreatePayload,
  MultiRootUpdatePayload,
  WarpPayload,
} from "../groups/workspace"

function mapMultiRootError(error: unknown) {
  if (error instanceof MultiRootWorkspace.WorkspaceNotFoundError) return notFound(`Workspace not found: ${error.id}`)
  if (error instanceof MultiRootWorkspace.WorkspaceDuplicateNameError) return new HttpApiError.BadRequest({})
  if (error instanceof Error) return new InvalidRequestError({ message: error.message })
  return new InvalidRequestError({ message: "Workspace operation failed" })
}

function mapMultiRootListError(error: unknown) {
  if (error instanceof Error) return new InvalidRequestError({ message: error.message })
  return new InvalidRequestError({ message: "Workspace operation failed" })
}

function mapMultiRootCreateError(error: unknown) {
  if (error instanceof MultiRootWorkspace.WorkspaceDuplicateNameError) return new HttpApiError.BadRequest({})
  if (error instanceof Error) return new InvalidRequestError({ message: error.message })
  return new InvalidRequestError({ message: "Workspace operation failed" })
}

function mapMultiRootGetError(error: unknown) {
  if (error instanceof Error) return new InvalidRequestError({ message: error.message })
  return new InvalidRequestError({ message: "Workspace operation failed" })
}

function mapMultiRootDeleteError(error: unknown) {
  if (error instanceof MultiRootWorkspace.WorkspaceNotFoundError) return notFound(`Workspace not found: ${error.id}`)
  if (error instanceof Error) return new InvalidRequestError({ message: error.message })
  return new InvalidRequestError({ message: "Workspace operation failed" })
}

export const workspaceHandlers = HttpApiBuilder.group(InstanceHttpApi, "workspace", (handlers) =>
  Effect.gen(function* () {
    const workspace = yield* Workspace.Service

    const adapters = Effect.fn("WorkspaceHttpApi.adapters")(function* () {
      const instance = yield* InstanceState.context
      return yield* Effect.sync(() => listAdapters(instance.project.id))
    })

    const list = Effect.fn("WorkspaceHttpApi.list")(function* () {
      return yield* workspace.list((yield* InstanceState.context).project)
    })

    const create = Effect.fn("WorkspaceHttpApi.create")(function* (ctx: { payload: typeof CreatePayload.Type }) {
      const instance = yield* InstanceState.context
      return yield* workspace
        .create({
          ...ctx.payload,
          extra: ctx.payload.extra ?? null,
          projectID: instance.project.id,
        })
        .pipe(
          Effect.catchCause((cause) => {
            // Plugin throws surface as defects (because EffectBridge.fromPromise uses Effect.promise),
            // bypassing Effect.mapError. Walk the cause to surface the real error to the client.
            const die = cause.reasons.find(Cause.isDieReason)
            const fail = cause.reasons.find(Cause.isFailReason)
            const reason: unknown = die?.defect ?? fail?.error
            const message = reason instanceof Error ? reason.message : "Workspace creation failed"
            return Effect.fail(
              new ApiWorkspaceCreateError({
                name: "WorkspaceCreateError",
                data: { message },
              }),
            )
          }),
        )
    })

    const syncList = Effect.fn("WorkspaceHttpApi.syncList")(function* () {
      yield* workspace.syncList((yield* InstanceState.context).project)
    })

    const status = Effect.fn("WorkspaceHttpApi.status")(function* () {
      const ids = new Set((yield* workspace.list((yield* InstanceState.context).project)).map((item) => item.id))
      return (yield* workspace.status()).filter((item) => ids.has(item.workspaceID))
    })

    const remove = Effect.fn("WorkspaceHttpApi.remove")(function* (ctx: { params: { id: Workspace.Info["id"] } }) {
      return yield* workspace.remove(ctx.params.id)
    })

    const warp = Effect.fn("WorkspaceHttpApi.warp")(function* (ctx: { payload: typeof WarpPayload.Type }) {
      yield* workspace
        .sessionWarp({
          workspaceID: ctx.payload.id,
          sessionID: ctx.payload.sessionID,
          copyChanges: ctx.payload.copyChanges,
        })
        .pipe(
          Effect.mapError((error) => {
            if (error instanceof Workspace.WorkspaceNotFoundError) return notFound(error.message)
            if (error instanceof Vcs.PatchApplyError) {
              return new ApiVcsApplyError({
                name: "VcsApplyError",
                data: {
                  message: error.message,
                  reason: error.reason,
                },
              })
            }
            return new ApiWorkspaceWarpError({
              name: "WorkspaceWarpError",
              data: {
                message: error.message,
              },
            })
          }),
        )
    })

    const multiRootList = Effect.fn("WorkspaceHttpApi.multiRootList")(function* () {
      const svc = yield* MultiRootWorkspace.Service
      return yield* svc.list().pipe(Effect.mapError(mapMultiRootListError))
    })

    const multiRootCreate = Effect.fn("WorkspaceHttpApi.multiRootCreate")(function* (ctx: {
      payload: typeof MultiRootCreatePayload.Type
    }) {
      const svc = yield* MultiRootWorkspace.Service
      return yield* svc
        .create({
          name: ctx.payload.name,
          folders: ctx.payload.folders.map((folder) => ({ path: folder.path, name: folder.name })),
        })
        .pipe(Effect.mapError(mapMultiRootCreateError))
    })

    const multiRootGet = Effect.fn("WorkspaceHttpApi.multiRootGet")(function* (ctx: {
      params: { id: MultiRootWorkspace.Info["id"] }
    }) {
      const svc = yield* MultiRootWorkspace.Service
      const result = yield* svc.open(ctx.params.id).pipe(Effect.mapError(mapMultiRootGetError))
      if (!result) return yield* notFound(`Workspace not found: ${ctx.params.id}`)
      return result
    })

    const multiRootUpdate = Effect.fn("WorkspaceHttpApi.multiRootUpdate")(function* (ctx: {
      params: { id: MultiRootWorkspace.Info["id"] }
      payload: typeof MultiRootUpdatePayload.Type
    }) {
      const svc = yield* MultiRootWorkspace.Service
      const effect =
        ctx.payload.action === "addFolder"
          ? svc.addFolder(ctx.params.id, { path: ctx.payload.folder.path, name: ctx.payload.folder.name })
          : ctx.payload.action === "rename"
            ? svc.rename(ctx.params.id, ctx.payload.name)
            : svc.removeFolder(ctx.params.id, ctx.payload.path)
      return yield* effect.pipe(Effect.mapError(mapMultiRootError))
    })

    const multiRootDelete = Effect.fn("WorkspaceHttpApi.multiRootDelete")(function* (ctx: {
      params: { id: MultiRootWorkspace.Info["id"] }
    }) {
      const svc = yield* MultiRootWorkspace.Service
      yield* svc.delete(ctx.params.id).pipe(Effect.mapError(mapMultiRootDeleteError))
    })

    return handlers
      .handle("adapters", adapters)
      .handle("list", list)
      .handle("create", create)
      .handle("syncList", syncList)
      .handle("status", status)
      .handle("remove", remove)
      .handle("warp", warp)
      .handle("multiRootList", multiRootList)
      .handle("multiRootCreate", multiRootCreate)
      .handle("multiRootGet", multiRootGet)
      .handle("multiRootUpdate", multiRootUpdate)
      .handle("multiRootDelete", multiRootDelete)
  }),
)
