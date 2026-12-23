// The "Death ragdoll" kind of the Staff Item Editor (#1485), apart from
// ./staff-item-kinds so that file stays short. Its function is one of the
// looks of ./death-ragdolls.

import { DEATH_RAGDOLL_ITEM_TYPE } from "./death-ragdolls";
import type { ItemKindDef } from "./staff-item-kinds";

export const DEATH_RAGDOLL_ITEM_KIND: ItemKindDef = {
	group: "cosmetic",
	hint: "How a dead body looks: the owner's own, or those of the players they kill.",
	id: "deathRagdoll",
	input: "ragdoll",
	label: "Death ragdoll",
	types: [DEATH_RAGDOLL_ITEM_TYPE],
};
