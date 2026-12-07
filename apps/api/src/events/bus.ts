import { Event } from "@dairis/contracts";

type Listener = (event: Event) => void;

/** In-process event bus. Every event is validated against the contract before anyone sees it. */
export class EventBus {
  private listeners = new Set<Listener>();

  publish(event: Event): Event {
    const valid = Event.parse(event);
    for (const l of [...this.listeners]) {
      try {
        l(valid);
      } catch {
        // a broken subscriber must not stop the others
      }
    }
    return valid;
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  get size() {
    return this.listeners.size;
  }
}
