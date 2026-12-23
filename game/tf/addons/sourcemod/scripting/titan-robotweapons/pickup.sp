// titan-robotweapons: taking a robot weapon from the ground (#1348). The player
// presses TF2's own pickup key (H by default, `+use_action_slot_item`) at one
// (drop.sp); walking over it does nothing. The robot or Legend weapon they
// already had goes to the ground first, so there is one at a time. The weapon is
// saved in the player's titan inventory once: it carries whose it is (`keptBy`)
// and the number of its record (`copy`, copies.sp), so dropping it, taking it
// again or another player taking it makes no second one and mends nothing
// (#1599). The parts titan-legends shares are in titan/found-weapon.

void Pickup_RegisterNatives()
{
	CreateNative("TitanRobotWeapons_DropHeld", Pickup_NativeDropHeld);
	CreateNative("TitanRobotWeapons_ForgetUpgrades", Pickup_NativeForgetUpgrades);
	MarkNativeAsOptional("TitanLegends_DropHeld");
	TitanFound_MarkOptional();
}

/** The pickup key: ours when a robot weapon is in reach, else TF2's (its own dropped weapons, the canteen). */
public Action OnClientCommandKeyValues(int client, KeyValues kv)
{
	if (!Upgrades_Before(client, kv))
	{
		return Plugin_Handled;
	}
	if (!TitanFound_IsPickupKey(kv) || !TitanFound_CanPress(client) || Drop_Best(client) == -1)
	{
		return Plugin_Continue;
	}
	RequestFrame(Pickup_Frame, GetClientUserId(client));
	return Plugin_Stop;
}

/** The frame after the key press: TF2 is not in the middle of a shot then (as Hold_BreakFrame). */
public void Pickup_Frame(any userId)
{
	int client = GetClientOfUserId(userId);
	if (!TitanFound_CanPress(client) || Hold_IsBreaking(client))
	{
		return;
	}
	int drop = Drop_Best(client);
	if (drop == -1)
	{
		return; // another player was first
	}
	if (g_bAttrib && Titan_CanSpawnEntity())
	{
		// Off the ground first, so the weapon the player puts down never takes its place.
		RobotWeaponItem item;
		float origin[3];
		Drop_TakeUp(drop, origin, item);
		if (Hold_DropHeld(client) && Pickup_LegendDown(client) && Hold_Take(client, item))
		{
			return;
		}
		Drop_PutBack(origin, item);
	}
	Titan_PrintPlain(client, "There is no room for that weapon right now. Try again in a moment.");
}

/** The Legend weapon the player holds goes to the ground (titan-legends). False when it could not. */
static bool Pickup_LegendDown(int client)
{
	return GetFeatureStatus(FeatureType_Native, "TitanLegends_DropHeld") != FeatureStatus_Available
		|| TitanLegends_DropHeld(client);
}

/**
 * TitanRobotWeapons_DropHeld(client): they take a Legend's weapon now. One kept
 * for another class stays theirs, and one that wore out breaks by itself.
 */
public any Pickup_NativeDropHeld(Handle plugin, int params)
{
	int client = GetNativeCell(1);
	return !Hold_FitsClass(client) || Hold_IsBreaking(client) || Hold_DropHeld(client);
}

/** TitanRobotWeapons_ForgetUpgrades(client): titan-mvm refunded their upgrades (autoupgrade-refund.sp). */
public any Pickup_NativeForgetUpgrades(Handle plugin, int params)
{
	int client = GetNativeCell(1);
	if (RobotWeapons_IsHuman(client))
	{
		Upgrades_Forget(client);
	}
	return 0;
}

/**
 * The weapon the player holds goes into their titan inventory, once for every
 * weapon. When the site could not be asked, the next resupply asks again. `tell`:
 * they just took it, so say when it is in another player's inventory.
 */
void Pickup_Keep(int client, RobotWeaponItem item, bool tell)
{
	int account = GetSteamAccountID(client);
	if (item.keptBy != 0)
	{
		if (tell && item.keptBy > 0 && item.keptBy != account)
		{
			Titan_PrintPlain(client, "Another player already has \x05%s\x01 in their Titan inventory. You can fight with it here until it wears out.",
				item.title);
		}
		return;
	}
	if (!g_bApi || account == 0 || item.durability <= 0)
	{
		return;
	}
	TitanKeptWeapon kept;
	kept.defindex = item.defindex;
	kept.classType = item.classType;
	kept.slot = item.slot;
	RobotWeapon_SourceName(item.source, kept.source, sizeof(TitanKeptWeapon::source));
	strcopy(kept.entityClass, sizeof(TitanKeptWeapon::entityClass), item.classname);
	strcopy(kept.title, sizeof(TitanKeptWeapon::title), item.title);
	for (int i = 0; i < item.attrCount && i < TITAN_FOUND_ATTRS_MAX; i++)
	{
		kept.attrs[i] = item.attrs[i];
		kept.values[i] = item.values[i];
		kept.attrCount = i + 1;
	}
	kept.scale = item.scale;
	kept.durability = item.durability;
	kept.maxDurability = item.maxDurability;
	// The record first: the weapon wears before the site has answered.
	item.copy = Copies_Open(account, "", item.durability, item.maxDurability);
	if (TitanFound_Keep(client, kept, Copies_OnKept, item.copy))
	{
		item.keptBy = account;
		return;
	}
	Copies_Close(item.copy);
	item.copy = 0;
}
