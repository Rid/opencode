import { createSimpleContext } from "@opencode-ai/ui/context"
import type { Session } from "@opencode-ai/sdk/v2/client"
import { batch, createMemo } from "solid-js"
import { createStore } from "solid-js/store"
import { useServerSDK } from "./server-sdk"
import { useLayout } from "./layout"
import { Persist, persisted } from "@/utils/persist"

type WorkspaceFolder = { path: string; name?: string }

type Workspace = {
  id: string
  name: string
  filePath: string
  folders: WorkspaceFolder[]
}

type WorkspaceState = {
  workspaces: Workspace[]
  currentWorkspaceId: string | undefined
}

async function workspaceRequest<T>(serverSdk: ReturnType<typeof useServerSDK>, path = "", init?: RequestInit): Promise<T | undefined> {
  const url = new URL(`/workspace${path}`, serverSdk.url)
  const res = await fetch(url, init)
  if (!res.ok) return undefined
  return (await res.json()) as T
}

export const { use: useWorkspace, provider: WorkspaceProvider } = createSimpleContext({
  name: "Workspace",
  init: () => {
    const serverSdk = useServerSDK()
    const layout = useLayout()

    const [store, setStore] = persisted(
      Persist.global("workspace", ["workspace.v1"]),
      createStore<WorkspaceState>({
        workspaces: [],
        currentWorkspaceId: undefined,
      }),
    )

    const currentWorkspace = createMemo(() =>
      store.workspaces.find((w) => w.id === store.currentWorkspaceId),
    )

    async function create(name: string, folders: WorkspaceFolder[]): Promise<Workspace | undefined> {
      const workspace = await workspaceRequest<Workspace>(serverSdk, "", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, folders }),
      })
      if (!workspace) return
      setStore("workspaces", (prev) => [workspace, ...prev])
      return workspace
    }

    async function open(workspaceId: string): Promise<void> {
      const workspace = store.workspaces.find((w) => w.id === workspaceId)
      if (!workspace) {
        const fetched = await workspaceRequest<Workspace>(serverSdk, `/${workspaceId}`)
        if (!fetched) return
        setStore("workspaces", (prev) => {
          const exists = prev.find((w) => w.id === fetched.id)
          if (exists) return prev
          return [...prev, fetched]
        })
        setStore("currentWorkspaceId", fetched.id)
        batch(() => {
          for (const folder of fetched.folders) {
            layout.projects.open(folder.path)
          }
        })
        return
      }

      setStore("currentWorkspaceId", workspaceId)
      batch(() => {
        for (const folder of workspace.folders) {
          layout.projects.open(folder.path)
        }
      })
    }

    function close(): void {
      setStore("currentWorkspaceId", undefined)
    }

    async function addFolder(
      workspaceId: string,
      folder: WorkspaceFolder,
    ): Promise<Workspace | undefined> {
      const current = store.workspaces.find((w) => w.id === workspaceId)
      if (!current) return
      const updated: Workspace = {
        ...current,
        folders: [...current.folders.filter((f) => f.path !== folder.path), folder],
      }
      setStore(
        "workspaces",
        (w) => w.id === workspaceId,
        (w) => ({ ...w, folders: updated.folders }),
      )
      return updated
    }

    async function removeFolder(workspaceId: string, path: string): Promise<Workspace | undefined> {
      const current = store.workspaces.find((w) => w.id === workspaceId)
      if (!current) return
      const updated: Workspace = {
        ...current,
        folders: current.folders.filter((f) => f.path !== path),
      }
      setStore(
        "workspaces",
        (w) => w.id === workspaceId,
        (w) => ({ ...w, folders: updated.folders }),
      )
      return updated
    }

    async function createSession(title: string): Promise<Session | undefined> {
      const workspace = currentWorkspace()
      const directory = workspace?.folders[0]?.path
      if (!workspace || !directory) return
      return serverSdk
        .createClient({
          directory,
          multiRootWorkspaceID: workspace.id,
          throwOnError: true,
        })
        .session.create({
          title,
          multiRootWorkspaceID: workspace.id,
        })
        .then((result) => result.data)
    }

    return {
      current: currentWorkspace,
      workspaces: {
        list: () => store.workspaces,
        current: () => currentWorkspace(),
        open,
        create,
        close,
        addFolder,
        removeFolder,
        createSession,
      },
    }
  },
})
