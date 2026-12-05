export const MARCH_EMOTES = [
  "hello",
  "charge",
  "help",
  "retreat",
  "thanks",
  "gg",
] as const;

export type MarchEmote = (typeof MARCH_EMOTES)[number];

export const MARCH_EMOTE_COOLDOWN_MS = 3000;

export const EMOTE_HIDDEN_STATUSES = ["arrived", "garrisoned"] as const;
