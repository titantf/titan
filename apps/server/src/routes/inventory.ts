// Work package: inventory
//
// Inventory, loadout, chests, trading cards, collection book, the
// Titanium distributor and the found-items inbox. Mounted at /api/inventory
// (see ./index.ts).
// Handlers only validate and authorize; business logic lives in
// ../services/inventory, whose InventoryError (a DomainError) is rendered by
// the global onError. Retry-sensitive mutations use `idempotent()`.
import { Hono } from "hono";

import type { AppEnv } from "../lib/http";
import { inventoryAdminRoutes } from "./inventory/admin";
import { chestContentsRoutes } from "./inventory/chest-contents";
import { collectionRoutes } from "./inventory/collection";
import { foundRoutes } from "./inventory/found";
import { itemTextRoutes } from "./inventory/item-text";
import { itemRoutes } from "./inventory/items";
import { loadoutRoutes } from "./inventory/loadout";
import { redPacketRoutes } from "./inventory/red-packet";
import { staffItemRoutes } from "./inventory/staff-items";

export const inventoryRoutes = new Hono<AppEnv>()
	.route("/", itemRoutes)
	.route("/", itemTextRoutes)
	.route("/", chestContentsRoutes)
	.route("/", redPacketRoutes)
	.route("/", collectionRoutes)
	.route("/", foundRoutes)
	.route("/", loadoutRoutes)
	.route("/", inventoryAdminRoutes)
	// Staff Items manager and Item Editor: /api/inventory/admin/items*.
	.route("/admin", staffItemRoutes);
