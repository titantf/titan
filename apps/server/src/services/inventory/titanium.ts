// titanium.php / external/admin/titanium.php: staff grant of a Titanium
// variant (found or created once by ./variants), with a notification and a
// staff audit log row.
import type { TitaniumGrant } from "@hype/contracts/inventory";
import { cleanItemName, StoreItemModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import { SUPPORT_SENDER } from "../../lib/site";
import { logStaffAction } from "../admin/logs";
import { toItemDefView } from "./catalog";
import { InventoryError } from "./errors";
import { recordFound } from "./found";
import type { Id, Owner, StoreItemDoc } from "./items";
import { grantItems } from "./items";
import { findOrCreateVariant, loadBase } from "./variants";

/**
 * titanium.php: staff grants the Titanium variant of a base item (creating
 * the variant definition with price 0 when missing), notifies the player and
 * writes the staff audit log (legacy serverlogs row, shown on /admin/logs).
 */
export function grantTitanium(
	staff: { name: string; steamId: string; userId: Id },
	recipient: Owner,
	baseItemId: Id
): Promise<TitaniumGrant> {
	return withTransaction(async (session) => {
		const picked = await StoreItemModel.findById(baseItemId, null, {
			session,
		}).lean<StoreItemDoc>();
		const base = picked && (await loadBase(picked, session));
		if (!base || base.quality === "Titanium") {
			throw new InventoryError(404, "ITEM_NOT_FOUND", "Item not found.");
		}
		// The shared variant helper: one Titanium definition per base
		// (parentId), linking a legacy same-name Titanium definition if any.
		const { created, variant } = await findOrCreateVariant(
			base,
			"Titanium",
			session,
			{ adoptUnlinkedByName: true }
		);
		const [inventoryId] = await grantItems(recipient, variant._id, 1, session, {
			cause: { actorId: staff.userId, origin: "staff" },
		});
		const displayName = cleanItemName(variant.name);
		await recordFound(
			{
				method: "staff",
				notice: () => ({
					message: `${SUPPORT_SENDER} has granted you: Titanium ${displayName}`,
					payload: {
						inventoryId: String(inventoryId),
						itemId: String(variant._id),
					},
					title: "New Item Acquired",
					type: "inventory.titanium",
				}),
				recipients: [
					{
						...recipient,
						refs: [
							{ id: String(inventoryId), itemId: variant._id, kind: "item" },
						],
					},
				],
			},
			session
		);
		await logStaffAction(
			{ id: staff.userId, name: staff.name, steamId: staff.steamId },
			`granted "${recipient.steamId}" a Titanium ${displayName}`,
			{ session }
		);
		return {
			created,
			inventoryId: String(inventoryId),
			item: toItemDefView(variant),
		};
	});
}
