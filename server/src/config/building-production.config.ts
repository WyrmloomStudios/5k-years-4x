export interface ProductionRates {
  foodPerHour: number;
  woodPerHour: number;
  stonePerHour: number;
  ironPerHour: number;
  goldPerHour: number;
}

export const BUILDING_PRODUCTION: Record<
  string,
  Record<number, Partial<ProductionRates>>
> = {
  farm: {
    1: { foodPerHour: 100 },
    2: { foodPerHour: 250 },
    3: { foodPerHour: 500 },
    4: { foodPerHour: 900 },
    5: { foodPerHour: 1500 },
  },
  lumber_mill: {
    1: { woodPerHour: 100 },
    2: { woodPerHour: 250 },
    3: { woodPerHour: 500 },
    4: { woodPerHour: 900 },
    5: { woodPerHour: 1500 },
  },
  mine: {
    1: { stonePerHour: 100 },
    2: { stonePerHour: 250 },
    3: { stonePerHour: 500 },
    4: { stonePerHour: 900 },
    5: { stonePerHour: 1500 },
  },
  iron_mine: {
    1: { ironPerHour: 100 },
    2: { ironPerHour: 250 },
    3: { ironPerHour: 500 },
    4: { ironPerHour: 900 },
    5: { ironPerHour: 1500 },
  },
  gold_vault: {
    1: { goldPerHour: 50 },
    2: { goldPerHour: 120 },
    3: { goldPerHour: 250 },
    4: { goldPerHour: 450 },
    5: { goldPerHour: 750 },
  },
};

export const BASE_PRODUCTION: ProductionRates = {
  foodPerHour: 100,
  woodPerHour: 100,
  stonePerHour: 100,
  ironPerHour: 100,
  goldPerHour: 50,
};
