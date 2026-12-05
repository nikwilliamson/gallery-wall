import { lazy, Suspense } from 'react';
import { PlannerPage } from './app/PlannerPage';
import { DebugPage } from './debug/DebugPage';
import { useRoute } from './routes';

// The retailer list is large and only this QA page reads it, so it loads with the page.
const FramesPage = lazy(() => import('./frames/FramesPage').then((m) => ({ default: m.FramesPage })));
// Likewise the object list, which the planner otherwise loads only when asked.
const ObjectsPage = lazy(() => import('./objects/ObjectsPage').then((m) => ({ default: m.ObjectsPage })));

export function App() {
  const route = useRoute();
  switch (route.name) {
    case 'debug':
      return <DebugPage />;
    case 'frames':
      return (
        <Suspense fallback={null}>
          <FramesPage />
        </Suspense>
      );
    case 'objects':
      return (
        <Suspense fallback={null}>
          <ObjectsPage />
        </Suspense>
      );
    // Share links are not decoded until v1.5; the route is reserved and shows the planner.
    case 'share':
    case 'home':
      return <PlannerPage />;
  }
}
