import type { Endpoint } from 'comlink';

import type { NodeWorker } from './types.ts';

type Port = Pick<NodeWorker, 'postMessage' | 'on' | 'off'>;
type Listener = EventListenerOrEventListenerObject;

/** Node's messages with the events of the web, which Comlink expects. */
export function portEndpoint(port: Port): Endpoint {
  const listeners = new Map<Listener, (data: unknown) => void>();
  return {
    postMessage: (message, transfer) => port.postMessage(message, transfer as never),
    addEventListener(_type, listener) {
      const receive = (data: unknown) => {
        const event = { data } as MessageEvent;
        if (typeof listener === 'function') listener(event);
        else listener.handleEvent(event);
      };
      listeners.set(listener, receive);
      port.on('message', receive);
    },
    removeEventListener(_type, listener) {
      const receive = listeners.get(listener);
      if (receive) port.off('message', receive);
      listeners.delete(listener);
    },
  };
}
