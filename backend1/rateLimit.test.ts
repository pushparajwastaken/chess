import { expect, test } from "bun:test";
import { TokenBucket } from "./rateLimit.ts";

const takeMany = (bucket: TokenBucket, count: number) =>
  Array.from({ length: count }, () => bucket.take()).filter(Boolean).length;

test("allows the burst, refuses the next, and refills over time", () => {
  let now = 0;
  const bucket = new TokenBucket(20, 10, () => now);

  expect(takeMany(bucket, 20)).toBe(20);
  expect(bucket.take()).toBe(false);

  now += 1_000;
  expect(takeMany(bucket, 11)).toBe(10);
});

test("accumulates partial refills", () => {
  let now = 0;
  const bucket = new TokenBucket(1, 10, () => now);
  expect(bucket.take()).toBe(true);

  now += 50;
  expect(bucket.take()).toBe(false);
  now += 50;
  expect(bucket.take()).toBe(true);
});

test("never holds more than its capacity", () => {
  let now = 0;
  const bucket = new TokenBucket(20, 10, () => now);
  now += 3_600_000;
  expect(takeMany(bucket, 50)).toBe(20);
});

test("a clock that steps backwards does not drain the bucket", () => {
  let now = 10_000;
  const bucket = new TokenBucket(2, 10, () => now);
  now = 0;
  expect(takeMany(bucket, 3)).toBe(2);
});
