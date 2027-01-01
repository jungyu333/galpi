import { useState } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router'
import { Projects } from '../pages/projects/Projects'
import { QuickPopup } from '../pages/projects/popup/QuickPopup'
import { NoteCapture } from '../pages/projects/capture/NoteCapture'
import { api } from '../shared/api/api'

const root = createRootRoute({
  validateSearch: (search): { project?: string } => ({
    project: typeof search.project === 'string' ? search.project : undefined,
  }),
  component: Workspace,
})
function Workspace() {
  const { project } = root.useSearch()
  const navigate = root.useNavigate()
  return (
    <Projects
      selected={project}
      select={(id) => void navigate({ search: { project: id }, replace: true })}
    />
  )
}

function WorkspaceRouter() {
  // Keep the document URL fixed for Main's sender validation.
  const [router] = useState(() =>
    createRouter({ routeTree: root, history: createMemoryHistory({ initialEntries: ['/'] }) }),
  )
  return <RouterProvider router={router} />
}

export function App() {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
      }),
  )
  return (
    <QueryClientProvider client={client}>
      {api.capture?.isCapture ? (
        <NoteCapture />
      ) : api.popup?.isPopup ? (
        <QuickPopup />
      ) : (
        <WorkspaceRouter />
      )}
    </QueryClientProvider>
  )
}
