import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import * as resumeToken from "./resumeToken";

const original = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");

function installStorage(storage: Partial<Storage> | (() => never)) {
  Object.defineProperty(globalThis, "sessionStorage", {
    configurable: true,
    get: typeof storage === "function" ? storage : () => storage,
  });
}

function workingStorage() {
  const data = new Map<string, string>();
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  };
}

beforeEach(() => {
  installStorage(workingStorage());
  resumeToken.clear();
});
afterEach(() => {
  resumeToken.clear();
  if (original) Object.defineProperty(globalThis, "sessionStorage", original);
  else Reflect.deleteProperty(globalThis, "sessionStorage");
});

describe("resumeToken", () => {
  test("saves, loads and clears", () => {
    expect(resumeToken.load()).toBeNull();
    resumeToken.save("t1");
    expect(resumeToken.load()).toBe("t1");
    expect(resumeToken.survivesReload()).toBe(true);
    resumeToken.clear();
    expect(resumeToken.load()).toBeNull();
    expect(resumeToken.survivesReload()).toBe(false);
  });

  test("reads a token left by the page before a reload", () => {
    const storage = workingStorage();
    installStorage(storage);
    resumeToken.save("t1");
    const key = "nocturne.resumeToken";
    expect(storage.getItem(key)).toBe("t1");
    resumeToken.clear();
    storage.setItem(key, "from-before");
    expect(resumeToken.load()).toBe("from-before");
  });

  test.each([
    ["access throws", (): never => { throw new Error("denied"); }],
    [
      "writes throw",
      { getItem: () => null, setItem: () => { throw new Error("quota"); }, removeItem: () => {} },
    ],
  ] as const)("falls back to memory when %s", (_name, storage) => {
    installStorage(storage);
    resumeToken.save("t2");
    expect(resumeToken.load()).toBe("t2");
    expect(resumeToken.survivesReload()).toBe(false);
    resumeToken.clear();
    expect(resumeToken.load()).toBeNull();
  });
});
