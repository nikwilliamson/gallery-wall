import { DebugPage } from './debug/DebugPage';
import { useRoute } from './routes';

export function App() {
  const route = useRoute();
  // Until the v1 planner exists, every route shows the engine debug UI.
  switch (route.name) {
    case 'home':
    case 'debug':
    case 'share':
      return <DebugPage />;
  }
}
