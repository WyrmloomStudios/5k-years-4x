export interface TroopCost {
  food: number;
  wood: number;
  stone: number;
  gold: number;
  trainingSeconds: number;
}

export const TROOP_CONFIG: Record<string, TroopCost> = {
  infantry: {
    food: 50,
    wood: 20,
    stone: 0,
    gold: 10,
    trainingSeconds: 30,
  },
  cavalry: {
    food: 100,
    wood: 50,
    stone: 0,
    gold: 30,
    trainingSeconds: 60,
  },
  archer: {
    food: 40,
    wood: 60,
    stone: 0,
    gold: 20,
    trainingSeconds: 45,
  },
  spearmen: {
    food: 40,
    wood: 30,
    stone: 0,
    gold: 10,
    trainingSeconds: 35,
  },
  siege: {
    food: 80,
    wood: 150,
    stone: 100,
    gold: 50,
    trainingSeconds: 120,
  },
};

export const BARRACKS_SPEED_MULTIPLIER: Record<number, number> = {
  1: 1.0,
  2: 0.85,
  3: 0.7,
  4: 0.6,
  5: 0.5,
};

export const MAX_QUEUE_SIZE = 5;
