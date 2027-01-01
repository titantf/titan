// titan-robotweapons: taking a robot weapon from the ground (#1348). The player
// presses TF2's own pickup key (H by default, `+use_action_slot_item`) at one
// (drop.sp); walking over it does nothing. The robot or Legend weapon they
// already had in that slot goes to the ground first, so there is one per slot;
// the weapons of the other slots stay as they are (#1682). The weapon is
// saved in the player's titan inventory once: it carries whose it is (`keptBy`)
// and the number of its record (`copy`, copies.sp), so dropping it, taking it
// again or another player taking it makes no second one and mends nothing
// (#1599). The parts titan-legends shares are in titan/found-weapon.

void Pickup_RegisterNatives()
{
	CreateNative("TitanRobotWeapons_PutDown", Pickup_NativePutDown);
	CreateNative("TitanRobotWeapons_HeldSlots", Pickup_NativeHeldSlots);
	CreateNative("TitanRobotWeapons_KeepAmmo", Pickup_NativeKeepAmmo);
	MarkNativeAsOptional("TitanLegends_PutDown");
	MarkNativeAsOptional("TitanLegends_HeldSlots");
	MarkNativeAsOptional("TitanLegends_KeepAmmo");
	TitanFound_MarkOptional();
}

/** The pickup key: ours when a robot weapon is in reach, else TF2's (its own dropped weapons, the canteen). */
public Action OnClientCommandKeyValues(int client, KeyValues kv)
{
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
	if (!TitanFound_CanPress(client))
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
		int slot = item.slot;
		bool room = !Hold_IsBreaking(client, slot) && Hold_PutDown(client, slot) && Pickup_LegendDown(client, slot);
		if (room && Hold_Take(client, item))
		{
			return;
		}
		Drop_PutBack(origin, item);
		if (room && GetPlayerWeaponSlot(client, slot) == -1)
		{
			// The one they had is on the ground and the new one could not be made.
			Hold_OwnBack(client, -1, false);
			Titan_SwitchToSlot(client, slot);
		}
	}
	Titan_PrintPlain(client, "There is no room for that weapon right now. Try again in a moment.");
}

/** The Legend weapon the player holds in `slot` goes to the ground (titan-legends). False when it could not. */
bool Pickup_LegendDown(int client, int slot)
{
	return !TitanFound_HasNative("TitanLegends_PutDown") || TitanLegends_PutDown(client, slot);
}

/** The slots in which the player has a Legend weapon now (titan-legends). */
int Pickup_LegendSlots(int client)
{
	return TitanFound_HasNative("TitanLegends_HeldSlots") ? TitanLegends_HeldSlots(client) : 0;
}

/**
 * TitanRobotWeapons_PutDown(client, slot): they take a Legend's weapon for that
 * slot now. One kept for another class stays theirs, and one that wore out
 * breaks by itself.
 */
public any Pickup_NativePutDown(Handle plugin, int params)
{
	int client = GetNativeCell(1);
	int slot = GetNativeCell(2);
	return !Hold_Fits(client, slot) || Hold_IsBreaking(client, slot) || Hold_PutDown(client, slot);
}

/** TitanRobotWeapons_HeldSlots(client). */
public any Pickup_NativeHeldSlots(Handle plugin, int params)
{
	return Hold_Slots(GetNativeCell(1));
}

/** TitanRobotWeapons_KeepAmmo(client): they let go of a Legend's weapon; ours come back with the rounds they have now. */
public any Pickup_NativeKeepAmmo(Handle plugin, int params)
{
	TitanAmmo_Keep(GetNativeCell(1));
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
		if (tell && item.keptBy != TITAN_FOUND_NEVER_KEPT && item.keptBy != account)
		{
			char painted[TITAN_PAINTED_BYTES];
			TitanRarity_Paint(item.rarity, item.title, painted, sizeof(painted));
			Titan_PrintPlain(client, "Another player already has %s in their Titan inventory. You can fight with it here until it wears out.",
				painted);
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
	kept.tier = item.tier;
	kept.rarity = item.rarity;
	kept.robot = item.robot;
	// The record first: the weapon wears before the site has answered.
	item.copy = Copies_Open(account, "", item.durability, item.maxDurability, 0);
	if (TitanFound_Keep(client, kept, Copies_OnKept, item.copy))
	{
		item.keptBy = account;
		return;
	}
	Copies_Close(item.copy);
	item.copy = 0;
}
