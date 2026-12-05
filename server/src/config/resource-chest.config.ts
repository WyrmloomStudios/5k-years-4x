export const RESOURCE_CHEST_AMOUNTS = [
  1_000, 10_000, 50_000, 100_000, 500_000, 1_000_000, 5_000_000,
] as const;

export function resourceChestLabel(amount: number): string {
  return amount >= 1_000_000 ? `${amount / 1_000_000}M` : `${amount / 1_000}K`;
}

export function resourceChestKey(amount: number): string {
  return `random_resource_chest_${resourceChestLabel(amount).toLowerCase()}`;
}
