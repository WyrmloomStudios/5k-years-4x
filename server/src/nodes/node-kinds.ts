import type { NodeCategory, NodeKind } from "./node-kind.js";
import { resourceNodeKind } from "./kinds/resource.kind.js";
import { wildNodeKind } from "./kinds/wild.kind.js";

export const NODE_KINDS = {
  resource: resourceNodeKind,
  wild: wildNodeKind,
} satisfies Record<NodeCategory, NodeKind>;

export function getNodeKind(category: NodeCategory): NodeKind {
  return NODE_KINDS[category];
}
