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
	CreateNative("TitanRobotWeapons_KitSlots", Pickup_NativeKitSlots);
	CreateNative("TitanRobotWeapons_LayDown", Pickup_NativeLayDown);
	MarkNativeAsOptional("TitanLegends_PutDown");
	MarkNativeAsOptional("TitanLegends_HeldSlots");
	MarkNativeAsOptional("TitanLegends_KitSlots");
	TitanFound_MarkOptional();
	TitanKeep_MarkOptional();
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

/** TitanRobotWeapons_KitSlots(client). */
public any Pickup_NativeKitSlots(Handle plugin, int params)
{
	return Regive_Slots(GetNativeCell(1));
}

/** TitanRobotWeapons_LayDown: a Legend's weapon out of the player's inventory lies on the ground, as one of their loadout (#7016). */
public any Pickup_NativeLayDown(Handle plugin, int params)
{
	int client = GetNativeCell(1);
	TitanKeptWeapon kept;
	if (GetNativeCell(3) != sizeof(kept) || !Hold_IsOn() || Pvp_Off() != PvpOff_None)
	{
		return -1;
	}
	GetNativeArray(2, kept, sizeof(kept));
	RobotWeaponItem item;
	item.here = true;
	item.defindex = kept.defindex;
	item.slot = kept.slot;
	item.classType = kept.classType;
	item.source = RobotWeapon_SourceOfName(kept.source);
	item.scale = kept.scale;
	for (int i = 0; i < kept.attrCount; i++)
	{
		item.attrs[i] = kept.attrs[i];
		item.values[i] = kept.values[i];
	}
	item.attrCount = kept.attrCount;
	item.tier = kept.tier;
	item.rarity = kept.rarity;
	item.robot = kept.robot;
	strcopy(item.classname, sizeof(RobotWeaponItem::classname), kept.entityClass);
	strcopy(item.title, sizeof(RobotWeaponItem::title), kept.title);
	GetNativeString(5, item.model, sizeof(RobotWeaponItem::model));
	item.used = true;
	item.clip = GetNativeCell(7);
	char id[32];
	GetNativeString(4, id, sizeof(id));
	item.keptBy = GetSteamAccountID(client);
	item.copy = Copies_Open(item.keptBy, id, 0, 0, 0);
	float origin[3];
	GetNativeArray(6, origin, sizeof(origin));
	return Drop_LetGo(client, origin, item) ? 1 : 0;
}

/** A Legend's weapon has this slot of the player, or gets it with this kit (titan-legends). */
bool Pickup_LegendHasSlot(int client, int slot)
{
	return TitanFound_HasNative("TitanLegends_KitSlots") && (TitanLegends_KitSlots(client) & TitanFound_SlotBit(slot)) != 0;
}

/**
 * The weapon the player holds goes into their titan inventory, once for every
 * weapon: who borrows one never has it there (lend.sp). When the site could not be
 * asked, the next resupply asks again.
 */
void Pickup_Keep(int client, RobotWeaponItem item)
{
	int account = GetSteamAccountID(client);
	if (item.keptBy != 0 || !g_bApi || account == 0 || item.durability <= 0)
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
