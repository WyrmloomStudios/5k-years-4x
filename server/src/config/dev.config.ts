import { BlockList, isIP } from "node:net";
import type { PlayerRole } from "../db/schema.js";

const DEV_ENVIRONMENTS = new Set(["development", "test"]);

export const DEV_ACCOUNT_EMAIL_DOMAIN = "@dev.local";

export const COMMAND_RATE_LIMIT = { max: 10, windowMs: 10_000 } as const;

export const ROLE_RANK: Record<PlayerRole, number> = {
  player: 0,
  moderator: 1,
  gamemaster: 2,
  admin: 3,
};

const LOCAL_NETWORKS = new BlockList();
LOCAL_NETWORKS.addSubnet("127.0.0.0", 8, "ipv4");
LOCAL_NETWORKS.addSubnet("10.0.0.0", 8, "ipv4");
LOCAL_NETWORKS.addSubnet("172.16.0.0", 12, "ipv4");
LOCAL_NETWORKS.addSubnet("192.168.0.0", 16, "ipv4");
LOCAL_NETWORKS.addAddress("::1", "ipv6");
LOCAL_NETWORKS.addSubnet("fc00::", 7, "ipv6");
LOCAL_NETWORKS.addSubnet("fe80::", 10, "ipv6");

export function isDevAccountEmail(email: string): boolean {
  return email.trim().toLowerCase().endsWith(DEV_ACCOUNT_EMAIL_DOMAIN);
}

export function isDevEnvironment(): boolean {
  return DEV_ENVIRONMENTS.has(process.env.NODE_ENV ?? "");
}

export function devCommandsEnabled(): boolean {
  return isDevEnvironment() || process.env.ENABLE_DEV_COMMANDS === "true";
}

export function isLocalNetworkAddress(
  address: string | null | undefined,
): boolean {
  if (!address) return false;
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
  const plain = mapped ? mapped[1]! : address;
  const family = isIP(plain);
  if (family === 4) return LOCAL_NETWORKS.check(plain, "ipv4");
  if (family === 6) return LOCAL_NETWORKS.check(plain, "ipv6");
  return false;
}

export function devToolsAllowed(address: string | null | undefined): boolean {
  return isDevEnvironment() && isLocalNetworkAddress(address);
}

export function roleAtLeast(role: PlayerRole, minimum: PlayerRole): boolean {
  return ROLE_RANK[role] >= ROLE_RANK[minimum];
}
