import { apiFetch } from "./api";

const QUEUE_KEY = "spark_offline_mutation_queue";

export interface QueuedMutation {
  id: string;
  method: "POST" | "PATCH" | "PUT" | "DELETE";
  path: string;
  body?: unknown;
  createdAt: string;
}

export function getQueuedMutations(): QueuedMutation[] {
  try {
    const raw = localStorage.getItem(QUEUE_KEY);
    return raw ? (JSON.parse(raw) as QueuedMutation[]) : [];
  } catch {
    return [];
  }
}

export function enqueueMutation(mutation: Omit<QueuedMutation, "id" | "createdAt">): void {
  const queue = getQueuedMutations();
  queue.push({
    ...mutation,
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    createdAt: new Date().toISOString(),
  });
  localStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
}

export async function flushOfflineQueue(): Promise<number> {
  if (!navigator.onLine) return 0;
  const queue = getQueuedMutations();
  if (queue.length === 0) return 0;

  const remaining: QueuedMutation[] = [];
  let flushed = 0;

  for (const item of queue) {
    try {
      await apiFetch(item.path, {
        method: item.method,
        body: item.body !== undefined ? JSON.stringify(item.body) : undefined,
      });
      flushed += 1;
    } catch {
      remaining.push(item);
    }
  }

  localStorage.setItem(QUEUE_KEY, JSON.stringify(remaining));
  return flushed;
}
