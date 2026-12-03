import { distribute } from '@salon/layout';
import { errorMessage, handleRequest } from './handleRequest';
import type { AnyRequest } from './protocol';

self.addEventListener('message', (event: MessageEvent<AnyRequest>) => {
  // `handleRequest` never throws; posting an answer that cannot be cloned is the one thing left,
  // and it too is answered, so the job never hangs and the worker never dies on it.
  try {
    self.postMessage(handleRequest(event.data, distribute));
  } catch (e) {
    self.postMessage({ jobId: event.data.jobId, ok: false, error: errorMessage(e) });
  }
});
