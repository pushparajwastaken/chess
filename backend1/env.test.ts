import { expect, test } from "bun:test";
import { intervalFromEnv } from "./env.ts";

test.each([undefined, "", " ", "abc", "0", "-5", "1.5", "NaN", "Infinity", "2147483648"])(
  "falls back for %p",
  (value) => {
    expect(intervalFromEnv(value, 25_000)).toBe(25_000);
  },
);

test("uses a valid value", () => {
  expect(intervalFromEnv("250", 25_000)).toBe(250);
});
