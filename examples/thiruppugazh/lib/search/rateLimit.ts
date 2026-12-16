const capacity = 30;
const maxAddresses = 10_000;
const refillMs = 60_000 / capacity;
const buckets = new Map<string, { tokens: number; at: number }>();

// This bucket is per Node process. Restarts reset it, and multiple instances
// have independent allowances. A deployment-wide limit needs a shared store.
export function rateLimit(ip: string, now = performance.now()): boolean {
  // Refresh insertion order on each access. A bucket idle for a minute
  // would be full at the next request and can be removed without changing it.
  for (const [key, bucket] of buckets) {
    if (now - bucket.at < 60_000) break;
    buckets.delete(key);
  }
  const previous = buckets.get(ip);
  const available = previous
    ? Math.min(capacity, previous.tokens + (now - previous.at) / refillMs)
    : capacity;
  const allowed = available >= 1;
  buckets.delete(ip);
  // Bound memory during bursts. A displaced address starts with a full bucket.
  if (buckets.size >= maxAddresses) buckets.delete(buckets.keys().next().value!);
  buckets.set(ip, { tokens: allowed ? available - 1 : available, at: now });
  return allowed;
}
