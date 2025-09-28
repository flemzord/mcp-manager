import { EventEmitter } from 'node:events';
import { MCPEvent } from '../common/types.js';

type EventListener = (_event: MCPEvent) => void;

const emitter = new EventEmitter({ captureRejections: true });

export function publishEvent(event: MCPEvent): void {
  emitter.emit('event', event);
}

export function subscribe(callback: EventListener): () => void {
  emitter.on('event', callback);
  return () => {
    emitter.off('event', callback);
  };
}

export function getEventHistory(): MCPEvent[] {
  return eventHistory.slice();
}

function addToHistory(event: MCPEvent): void {
  eventHistory.push(event);
  if (eventHistory.length > HISTORY_LIMIT) {
    eventHistory.shift();
  }
}

const HISTORY_LIMIT = 200;
const eventHistory: MCPEvent[] = [];

emitter.on('event', (event: MCPEvent) => {
  addToHistory(event);
});
