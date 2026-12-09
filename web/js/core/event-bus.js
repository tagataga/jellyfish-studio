export class EventBus {
  constructor() {
    this.listeners = new Map();
  }

  on(type, listener) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    const listeners = this.listeners.get(type);
    listeners.add(listener);
    return () => listeners.delete(listener);
  }

  emit(type, event) {
    this.listeners.get(type)?.forEach((listener) => listener(event));
  }
}
