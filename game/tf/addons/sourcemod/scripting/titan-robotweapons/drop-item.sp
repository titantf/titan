// titan-robotweapons: the weapon a robot carries as the item it drops (#894): which
// of its weapons, the exact stats, the killstreak look and the model on the ground.
// drop.sp says when one drops and puts it down.

/** The log says once that the stats of a weapon can not be read. */
static bool s_bNoStats;

/**
 * The robot's weapon to drop (the active one, else the first of slots 0-2 a
 * player can hold, with a model) as an item with its stats and its model on
 * the ground; false for none.
 */
bool Drop_ItemOf(int robot, RobotWeaponSource source, const char[] robotName, RobotWeaponItem item)
{
	int active = GetEntPropEnt(robot, Prop_Send, "m_hActiveWeapon");
	for (int i = -1; i <= 2; i++)
	{
		int weapon = i == -1 ? active : GetPlayerWeaponSlot(robot, i);
		if (weapon <= MaxClients || !IsValidEntity(weapon) || !Drop_WorldModel(weapon, item.model, sizeof(RobotWeaponItem::model)))
		{
			continue;
		}
		for (int s = 0; s <= 2; s++)
		{
			if (GetPlayerWeaponSlot(robot, s) == weapon && Drop_Fill(weapon, s, robot, source, robotName, item))
			{
				return true;
			}
		}
	}
	return false;
}

/** Fill `item` from a weapon entity: what it is, its exact stats, full durability. */
static bool Drop_Fill(int weapon, int slot, int owner, RobotWeaponSource source, const char[] robotName, RobotWeaponItem item)
{
	if (!GetEntityClassname(weapon, item.classname, sizeof(item.classname)) || !RobotWeapon_IsHoldable(item.classname)
		|| !HasEntProp(weapon, Prop_Send, "m_iItemDefinitionIndex"))
	{
		return false;
	}
	item.defindex = GetEntProp(weapon, Prop_Send, "m_iItemDefinitionIndex");
	item.slot = slot;
	item.classType = view_as<int>(TF2_GetPlayerClass(owner));
	item.source = source;
	item.here = true;
	item.maxDurability = RobotWeapon_MaxDurability(source);
	item.durability = item.maxDurability;
	char kind[32];
	TitanFound_KindName(item.classname, kind, sizeof(kind));
	TitanFound_Title(robotName, kind, item.title, sizeof(item.title));

	int stats = TitanFound_ReadStats(weapon, item.attrs, item.values, TITAN_FOUND_STATS_MAX);
	if (stats < 0)
	{
		if (!s_bNoStats)
		{
			s_bNoStats = true;
			LogError("titan-robotweapons: tf_econ_data is missing, so no robot drops its weapon");
		}
		return false;
	}
	item.attrCount = TitanFound_AddLook(item.attrs, item.values, stats, TITAN_FOUND_ATTRS_MAX, RobotWeapon_Sheen(source));
	return true;
}

/** The weapon's model on the ground: its world model, else its own model. */
bool Drop_WorldModel(int weapon, char[] model, int maxlen)
{
	model[0] = '\0';
	if (HasEntProp(weapon, Prop_Send, "m_iWorldModelIndex"))
	{
		int index = GetEntProp(weapon, Prop_Send, "m_iWorldModelIndex");
		int table = FindStringTable("modelprecache");
		if (index > 0 && table != INVALID_STRING_TABLE)
		{
			ReadStringTable(table, index, model, maxlen);
		}
	}
	if (StrContains(model, ".mdl") == -1)
	{
		GetEntPropString(weapon, Prop_Data, "m_ModelName", model, maxlen);
	}
	return StrContains(model, ".mdl") != -1;
}
