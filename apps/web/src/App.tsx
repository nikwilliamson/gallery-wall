import { PlannerPage } from './app/PlannerPage';
import { DebugPage } from './debug/DebugPage';
import { useRoute } from './routes';

export function App() {
  const route = useRoute();
  switch (route.name) {
    case 'debug':
      return <DebugPage />;
    // Share links are not decoded until v1.5; the route is reserved and shows the planner.
    case 'share':
    case 'home':
      return <PlannerPage />;
  }
}
