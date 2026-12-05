export const SECURE_STORAGE_BY_LEVEL: Record<number, number> = {
  1: 50000,
  2: 150000,
  3: 400000,
  4: 1000000,
  5: 2500000,
};

export const BASE_SECURE_STORAGE = 10000;

export function getSecureStorage(storehouseLevel: number): number {
  return SECURE_STORAGE_BY_LEVEL[storehouseLevel] ?? BASE_SECURE_STORAGE;
}
