// titan-cosmetics: TF2's own gold on weapons under the Golden skin
// (titantf/titan#1659), server switch `titan_gold_stock`, on by default.
//
// The Golden Wrench's metal looks dark and blocky next to the body: its material
// puts the wrench's own texture on every model and a coarse reflection over it.
// The weapon models that have an Australium look carry a gold texture made for
// that very model. So the copy over such a weapon (skin_copy.sp) is made as an
// Australium item in its gold style, and the player's game draws the model's gold
// skin. No download. The real weapon keeps its item, so its stats, kill icon and
// what other plugins do with it stay the same.
//
// The game takes the skin number from the item of the copy and the model from
// what the copy is told to show. Two items do for all models, as their gold
// is skin 8 and 9 (red, blue) or skin 2 and 3: a weapon switch keeps the copy.
// The copy must not be linked to the weapon (m_hWeaponAssociatedWith): with a link
// the game asks the weapon's item for the skin.
//
// A weapon without such a gold gets our own gold model or a plain war paint in the
// gold tint (skin_paint.sp, SkinWeapons_Look). Hats and backpacks keep the gold tint while the
// switch is on.
// Weapons that are gold by themselves (Golden Wrench, Saxxy, Golden Frying Pan)
// stay as they are.

#include <titan/gold-items>

/** Australium items whose gold style is skin 8 and 9 (Rocket Launcher), and 2 and 3 (Black Box). */
#define SKIN_STOCK_ITEM_8 205
#define SKIN_STOCK_ITEM_2 228

static ConVar s_cvStock;

void SkinStock_Init()
{
	s_cvStock = CreateConVar("titan_gold_stock", "1",
		"Golden skin: weapons in TF2's own Australium gold, the others in our gold or a gold paint, hats in the gold tint (#1659)", _, true, 0.0, true, 1.0);
	s_cvStock.AddChangeHook(SkinStock_OnChange);
}

/** TF2's own gold comes first on weapons, and hats keep the tint. */
bool SkinStock_On()
{
	return s_cvStock.BoolValue;
}

public void SkinStock_OnChange(ConVar convar, const char[] before, const char[] after)
{
	LogMessage("Golden skin: TF2's own gold on weapons is %s now.", SkinStock_On() ? "on" : "off");
	for (int client = 1; client <= MaxClients; client++)
	{
		SkinWeapons_OnStock(client);
	}
}

/**
 * The item a copy of `entity`, which shows the model of index `model`, is made as to be gold; 0 when TF2 has no gold of it.
 * The style is an attribute, so 0 without tf2attributes too: a 64-bit server (HK Idle) has none and shows the wrench's metal.
 */
int SkinStock_Item(int entity, int model)
{
	char path[PLATFORM_MAX_PATH];
	if (!g_bAttrib || !SkinCast_Path(entity, model, path, sizeof(path)))
	{
		return 0;
	}
	switch (Titan_GoldSkin(path))
	{
		case 8: return SKIN_STOCK_ITEM_8;
		case 2: return SKIN_STOCK_ITEM_2;
	}
	return 0;
}

/** Golden Wrench, Saxxy, Golden Frying Pan: gold of their own, which a tint or a copy would only spoil. */
bool SkinStock_IsGold(int weapon)
{
	int item = GetEntProp(weapon, Prop_Send, "m_iItemDefinitionIndex");
	return item == 169 || item == 423 || item == 1071;
}
