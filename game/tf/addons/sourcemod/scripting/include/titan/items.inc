// Natives, forward and stocks of titan-items (items domain,
// docs/game/ARCHITECTURE.md §10.1, §15.2).
//
// - TitanItems_AnnounceItem: the item-received chat line of the legacy
//   Item_Create (titan/item/function/item.sp), for plugins that show a grant
//   the server made (loot, contract rewards, unboxing). It never grants.
// - TitanItems_OnItemUse: the inventory's "Use" button for item types owned by
//   other plugins (consumables, miscellaneous items such as chests and gifts).
// - TitanItems_RarityColor: legacy GetRarityColor (titan/item/function/rarity.sp).
//
// Optional dependency: include with REQUIRE_PLUGIN undefined and guard native
// calls with LibraryExists(TITAN_ITEMS_LIBRARY).
#if defined _titan_items_included
 #endinput
#endif
#define _titan_items_included

#define TITAN_ITEMS_LIBRARY "titan-items"

/**
 * Print "<name> has <method>: <item>" in the item's rarity color (and a hint
 * to the receiver) to players with item notifications on.
 *
 * @param client      Receiver.
 * @param method      Verb, e.g. "found", "unboxed", "received".
 * @param quality     Rarity name (color).
 * @param name        Item name (legacy #RRGGBB codes are stripped).
 * @param quantity    Copies (> 1 adds "(xN)").
 * @param announceAll Everyone (true) or only the receiver.
 */
native void TitanItems_AnnounceItem(int client, const char[] method, const char[] quality, const char[] name, int quantity = 1, bool announceAll = true);

/**
 * The player pressed "Use" on an inventory item that titan-items does not use
 * itself (types "Consumable" and "Miscellaneous").
 *
 * @return Plugin_Handled when a plugin handled it; otherwise the player is told
 *         the item cannot be used from here.
 */
forward Action TitanItems_OnItemUse(int client, const char[] inventoryId, const char[] itemRef, const char[] type, const char[] itemFunction);

/** Hex color (no '#') of a rarity; grey for unknown ones. */
stock void TitanItems_RarityColor(const char[] rarity, char[] out, int maxlen)
{
	static const char names[][] = { "Common", "Uncommon", "Rare", "Epic", "Legendary", "Mythic", "Holy", "Divine", "Grand", "Sacred", "Exotic", "Corrupted", "Lost", "Titanium" };
	static const char colors[][] = { "7E7E7E", "00AA4C", "008EC1", "ac00e6", "DB9E1C", "FFD700", "1AA691", "6C70E8", "E66E32", "c887ec", "921B54", "7A1515", "332075", "EB4B4B" };
	for (int i = 0; i < sizeof(names); i++)
	{
		if (StrEqual(rarity, names[i]))
		{
			strcopy(out, maxlen, colors[i]);
			return;
		}
	}
	strcopy(out, maxlen, "7E7E7E");
}

public SharedPlugin __pl_titan_items =
{
	name = TITAN_ITEMS_LIBRARY,
	file = "titan-items.smx",
#if defined REQUIRE_PLUGIN
	required = 1,
#else
	required = 0,
#endif
};

#if !defined REQUIRE_PLUGIN
public void __pl_titan_items_SetNTVOptional()
{
	MarkNativeAsOptional("TitanItems_AnnounceItem");
}
#endif
