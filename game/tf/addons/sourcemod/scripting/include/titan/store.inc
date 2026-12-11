// titan-store — in-game shop, item use (chests, fragments, gifts, EXP packs, …)
// and the web hand-offs (docs/game/ARCHITECTURE.md §10.1 "titan-store", §13 "store").
// Owned by the store domain; implemented by titan-store (library "titan-store").
#if defined _titan_store_included
 #endinput
#endif
#define _titan_store_included

#define TITAN_STORE_LIBRARY "titan-store"

/**
 * Use a miscellaneous item (inventory "Use" button of titan-items): chests,
 * supply fragments, gift cards, Titan+ gift, EXP packs, refund, mystery bundle,
 * backpack expander, quest alter. Emits `store.use`; the opening animation and
 * the result are shown by titan-store. Item fields are for display only.
 *
 * @return false when refused locally (cooldown, offline, unknown item kind).
 */
native bool TitanStore_UseItem(int client, const char[] inventoryId, const char[] itemFunction,
                               const char[] itemName, const char[] quality);

/** Open the item shop main menu. */
native void TitanStore_OpenShop(int client);

/** Open the shop panel of one item (itemRef: legacy id or StoreItem id). */
native bool TitanStore_InspectItem(int client, const char[] itemRef);

public SharedPlugin __pl_titan_store = { name = "titan-store", file = "titan-store.smx",
#if defined REQUIRE_PLUGIN
	required = 1,
#else
	required = 0,
#endif
};

#if !defined REQUIRE_PLUGIN
public void __pl_titan_store_SetNTVOptional()
{
	MarkNativeAsOptional("TitanStore_UseItem");
	MarkNativeAsOptional("TitanStore_OpenShop");
	MarkNativeAsOptional("TitanStore_InspectItem");
}
#endif
