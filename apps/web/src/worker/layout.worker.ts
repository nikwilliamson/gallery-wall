import { distribute } from '@salon/layout';
import { handleRequest } from './handleRequest';
import type { LayoutRequest } from './protocol';

self.addEventListener('message', (event: MessageEvent<LayoutRequest>) => {
  self.postMessage(handleRequest(event.data, distribute));
});
