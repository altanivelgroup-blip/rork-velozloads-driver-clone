declare module 'bun:test' {
  type TestCallback = () => void | Promise<void>;

  export function describe(name: string, callback: TestCallback): void;
  export function test(name: string, callback: TestCallback): void;
  export function expect(value: unknown): {
    toBe(expected: unknown): void;
    toBeNull(): void;
    toContain(expected: string): void;
    toEqual(expected: unknown): void;
    toHaveProperty(property: string): void;
    toBeLessThan(expected: number): void;
    toBeLessThanOrEqual(expected: number): void;
    toBeGreaterThan(expected: number): void;
    toBeGreaterThanOrEqual(expected: number): void;
    toBeTruthy(): void;
    toBeFalsy(): void;
    not: {
      toBe(expected: unknown): void;
      toBeNull(): void;
      toContain(expected: string): void;
      toEqual(expected: unknown): void;
      toHaveProperty(property: string): void;
      toBeLessThan(expected: number): void;
      toBeLessThanOrEqual(expected: number): void;
      toBeGreaterThan(expected: number): void;
      toBeGreaterThanOrEqual(expected: number): void;
      toBeTruthy(): void;
      toBeFalsy(): void;
    };
  };
  export const mock: {
    module(name: string, factory: () => unknown): void;
  };
}
