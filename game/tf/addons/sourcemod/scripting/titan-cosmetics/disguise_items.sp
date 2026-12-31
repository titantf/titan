// titan-cosmetics: the hats and weapons on a disguise (#1841). TF2 copies those
// itself, with their item data, when the disguise is of the target's class. That
// data has all that a loadout made on titan.tf puts on an item (#1726): war
// paint, killstreak, Australium, paint, style and unusual effect. So nothing is
// copied a second time here: one line in the server log says what came along,
// and names each item that did not.

#define DISGUISE_ITEMS_LINE 160
/** The item number of a wearable that is no TF2 item, such as a robot's own model from a mission: TF2 never copies it. */
#define DISGUISE_ITEMS_NONE 0xFFFF

/** One line for a new disguise of `target` (in game). Nothing when the disguise is of another class: TF2 copies no items then. */
void DisguiseItems_Log(int spy, int target)
{
	if (GetEntProp(spy, Prop_Send, "m_nDisguiseClass") != view_as<int>(TF2_GetPlayerClass(target)) || !IsPlayerAlive(target))
	{
		return;
	}
	char missing[DISGUISE_ITEMS_LINE];
	int worn = 0, copied = 0, looks = 0, copiedLooks = 0, entity = -1;
	while ((entity = FindEntityByClassname(entity, "tf_wearable")) != -1)
	{
		if (!DisguiseItems_Worn(entity, target, false))
		{
			continue;
		}
		int item = GetEntProp(entity, Prop_Send, "m_iItemDefinitionIndex");
		if (item == DISGUISE_ITEMS_NONE)
		{
			continue;
		}
		int copy = DisguiseItems_CopyOf(spy, item);
		int wants = DisguiseItems_Looks(entity);
		worn++;
		looks += wants;
		if (copy == -1)
		{
			Format(missing, sizeof(missing), "%s %d", missing, item);
			continue;
		}
		copied++;
		int has = DisguiseItems_Looks(copy);
		copiedLooks += has < wants ? has : wants;
	}
	int held = GetEntPropEnt(spy, Prop_Send, "m_hDisguiseWeapon"), weapon = -1;
	if (Titan_IsValidEnt(held))
	{
		weapon = GetEntProp(held, Prop_Send, "m_iItemDefinitionIndex");
		for (int slot = 0; slot < 6; slot++)
		{
			int own = GetPlayerWeaponSlot(target, slot);
			if (own <= MaxClients || GetEntProp(own, Prop_Send, "m_iItemDefinitionIndex") != weapon)
			{
				continue;
			}
			int wants = DisguiseItems_Looks(own), has = DisguiseItems_Looks(held);
			looks += wants;
			copiedLooks += has < wants ? has : wants;
			break;
		}
	}
	LogMessage("Disguise: %N copies the items of %N for the enemy team: %d of %d worn, weapon %d, %d of %d attributes%s%s", spy, target,
		copied, worn, weapon, copiedLooks, looks, missing[0] == '\0' ? "" : ", MISSING items", missing);
}

/** `wearable` is an item on `player`, of their disguise or their own, and not one we made for a skin. */
static bool DisguiseItems_Worn(int wearable, int player, bool disguise)
{
	return GetEntPropEnt(wearable, Prop_Send, "m_hOwnerEntity") == player
		&& (GetEntProp(wearable, Prop_Send, "m_bDisguiseWearable") != 0) == disguise && !TitanSkinCopy_Is(wearable);
}

/** The disguise wearable with this item number, or -1. */
static int DisguiseItems_CopyOf(int spy, int item)
{
	int entity = -1;
	while ((entity = FindEntityByClassname(entity, "tf_wearable")) != -1)
	{
		if (DisguiseItems_Worn(entity, spy, true) && GetEntProp(entity, Prop_Send, "m_iItemDefinitionIndex") == item)
		{
			return entity;
		}
	}
	return -1;
}

/** How many attributes were put on the item in the game. */
static int DisguiseItems_Looks(int entity)
{
	int ids[20];
	return GetFeatureStatus(FeatureType_Native, "TF2Attrib_ListDefIndices") == FeatureStatus_Available
		? TF2Attrib_ListDefIndices(entity, ids) : 0;
}
