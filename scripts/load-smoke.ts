import assert from 'node:assert/strict';

const base = process.env.LOAD_BASE_URL;
const token = process.env.LOAD_TOKEN;
if (!base || !token)
  throw new Error('Set LOAD_BASE_URL and LOAD_TOKEN for a disposable test environment.');
const timings: number[] = [];
const requests = 100;
let next = 0;
const started = performance.now();
await Promise.all(
  Array.from({ length: 5 }, async () => {
    while (next++ < requests) {
      const before = performance.now();
      const result: Response = await fetch(`${base}/api/v1/books?pageSize=20`, {
        headers: { authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(10000),
      });
      await result.arrayBuffer();
      assert.equal(result.status, 200, 'Use a test rate limit above the smoke workload.');
      timings.push(performance.now() - before);
    }
  }),
);
timings.sort((a, b) => a - b);
console.log(
  JSON.stringify(
    {
      requests,
      concurrency: 5,
      elapsedMs: performance.now() - started,
      p50Ms: timings[49],
      p95Ms: timings[94],
      p99Ms: timings[98],
    },
    null,
    2,
  ),
);
