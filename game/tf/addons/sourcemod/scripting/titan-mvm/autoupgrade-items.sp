// titan-mvm auto-upgrade: what the player wears, and what TF2 asks for an upgrade on it
// (titantf/titan#1327). Used by autoupgrade.sp and autoupgrade-spend.sp. The gold copies the Golden skin
// puts over hats and the held weapon are worn items too, but never gear (titantf/titan#1594).

#undef REQUIRE_PLUGIN
#include <tf2attributes>
#define REQUIRE_PLUGIN
#include <titan/skin-copy>

/** TF2Attrib_ListDefIndices writes this many. */
#define AUTO_COPY_ATTRS 20

/** False when the player lacks what the step needs; `reason` says what. */
bool AutoUpgrade_CanTake(int client, AutoStep step, char[] reason, int size)
{
	if (step.slot >= 0 && step.slot <= 2 && AutoUpgrade_ItemIn(client, step.slot) == -1)
	{
		strcopy(reason, size, "no-item");
		return false;
	}
	if (step.slot == AUTO_SLOT_CANTEEN || StrEqual(step.attr, "powerup max charges", false))
	{
		int canteen = AutoUpgrade_Canteen(client);
		if (canteen == -1)
		{
			strcopy(reason, size, "no-canteen");
			return false;
		}
		// Another power-up would replace the charges the player bought (TF2 keeps one kind at a time).
		if (step.slot == AUTO_SLOT_CANTEEN && GetEntProp(canteen, Prop_Send, "m_usNumCharges") > 0)
		{
			strcopy(reason, size, "canteen-has-charges");
			return false;
		}
	}
	static const char charge[][] = { "charge impact damage increased", "charge time increased", "kill refills meter", "mult charge turn control" };
	for (int i = 0; step.slot == AUTO_SLOT_PLAYER && i < sizeof(charge); i++)
	{
		if (StrEqual(step.attr, charge[i], false))
		{
			switch (AutoUpgrade_ItemIn(client, 1))
			{
				case 131, 406, 1099, 1144:
				{
					return true;
				}
			}
			strcopy(reason, size, "no-shield");
			return false;
		}
	}
	return true;
}

/** The player's canteen (action slot), -1 without one. */
static int AutoUpgrade_Canteen(int client)
{
	int entity = -1;
	while ((entity = FindEntityByClassname(entity, "tf_powerup_bottle")) != -1)
	{
		if (GetEntPropEnt(entity, Prop_Send, "m_hOwnerEntity") == client)
		{
			return entity;
		}
	}
	return -1;
}

/** What TF2 asks for it, which can be half the list's price (autoupgrade-lists.sp). */
int AutoUpgrade_Price(AutoEntry entry, int slot, int class)
{
	return AutoLists_Price(entry.attr, entry.cost, slot, class);
}

/** The weapon in a slot of the station, -1 when it is empty. The Spy's revolver is not where the slot says. */
int AutoUpgrade_WeaponIn(int client, int slot)
{
	return slot < 0 ? -1 : GetPlayerWeaponSlot(client, AutoLists_WeaponSlot(view_as<int>(TF2_GetPlayerClass(client)), slot));
}

/**
 * The item definition in a slot of the station (0 to 2), -1 when it is empty. Worn items count: the shields,
 * boots and backpacks some classes have instead of a weapon take upgrades too.
 */
int AutoUpgrade_ItemIn(int client, int slot)
{
	int weapon = AutoUpgrade_WeaponIn(client, slot);
	if (weapon != -1)
	{
		return GetEntProp(weapon, Prop_Send, "m_iItemDefinitionIndex");
	}
	int entity = -1;
	while ((entity = FindEntityByClassname(entity, "tf_wearable*")) != -1)
	{
		if (GetEntPropEnt(entity, Prop_Send, "m_hOwnerEntity") != client || TitanSkinCopy_Is(entity))
		{
			continue;
		}
		int item = GetEntProp(entity, Prop_Send, "m_iItemDefinitionIndex");
		switch (item)
		{
			case 405, 608: // Ali Baba's Wee Booties, Bootlegger
			{
				if (slot == 0)
				{
					return item;
				}
			}
			case 131, 406, 1099, 1144, 133, 444, 57, 231, 642: // shields; Gunboats, Mantreads; Sniper backpacks
			{
				if (slot == 1)
				{
					return item;
				}
			}
		}
	}
	return -1;
}

/**
 * How many gold copies of the Golden skin the player wears. `upgrades` is how many attributes are on them:
 * TF2 puts a bought upgrade on its item as one, so it stays the same when none was bought for a copy.
 * -1 when they cannot be read (no tf2attributes).
 */
int AutoUpgrade_SkinCopies(int client, int &upgrades)
{
	bool reads = GetFeatureStatus(FeatureType_Native, "TF2Attrib_ListDefIndices") == FeatureStatus_Available;
	upgrades = reads ? 0 : -1;
	int copies = 0, entity = -1, attrs[AUTO_COPY_ATTRS];
	while ((entity = FindEntityByClassname(entity, "tf_wearable*")) != -1)
	{
		if (GetEntPropEnt(entity, Prop_Send, "m_hOwnerEntity") != client || !TitanSkinCopy_Is(entity))
		{
			continue;
		}
		copies++;
		if (reads)
		{
			upgrades += TF2Attrib_ListDefIndices(entity, attrs);
		}
	}
	return copies;
}

/**
 * A new bow under the Golden skin is a Golden Wrench for a quarter of a second (titan-cosmetics/skin_bow.sp).
 * Bought in that moment, its upgrades would be looked up for the wrong weapon: the next look, a second later, buys them.
 */
bool AutoUpgrade_BowComes(int client)
{
	int weapon = GetPlayerWeaponSlot(client, 0);
	char classname[32];
	return weapon != -1 && GetEntProp(weapon, Prop_Send, "m_iItemDefinitionIndex") == TITAN_SKIN_COPY_ITEM
		&& GetEntityClassname(weapon, classname, sizeof(classname)) && StrEqual(classname, "tf_weapon_compound_bow");
}

/** Changes when a weapon of the player does (a loadout change in the spawn room is no respawn). */
int AutoUpgrade_Items(int client)
{
	int items = 17;
	for (int slot = 0; slot <= 6; slot++)
	{
		int weapon = GetPlayerWeaponSlot(client, slot);
		items = items * 31 + (weapon == -1 ? -1 : GetEntProp(weapon, Prop_Send, "m_iItemDefinitionIndex"));
	}
	return items;
}
