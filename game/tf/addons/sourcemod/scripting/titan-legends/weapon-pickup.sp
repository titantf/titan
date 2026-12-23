// titan-legends: taking a legend's signature weapon from the ground (#1348). The
// player presses TF2's own pickup key (H by default, `+use_action_slot_item`)
// at one (weapon-drop.sp); walking over it does nothing. The robot or legend
// weapon they already had goes to the ground first, so there is one at a time.
// The weapon is saved in the player's titan inventory once: it carries whose it
// is (`keptBy`), so dropping it, taking it again or another player taking it
// makes no second one. A test drop (sm_legendweapon) and the weapon of a legend
// without loot are never saved. The parts titan-robotweapons shares are in
// titan/found-weapon.

void WeaponPickup_RegisterNatives()
{
	CreateNative("TitanLegends_DropHeld", WeaponPickup_NativeDropHeld);
	MarkNativeAsOptional("TitanRobotWeapons_DropHeld");
	TitanFound_MarkOptional();
}

/** The pickup key: ours when a legend weapon is in reach, else TF2's (its own dropped weapons, the canteen). */
public Action OnClientCommandKeyValues(int client, KeyValues kv)
{
	if (!TitanFound_IsPickupKey(kv) || !TitanFound_CanPress(client) || WeaponDrop_Best(client) == -1)
	{
		return Plugin_Continue;
	}
	RequestFrame(WeaponPickup_Frame, GetClientUserId(client));
	return Plugin_Stop;
}

/** The frame after the key press: TF2 is not in the middle of a shot then (as WeaponLetGo_DropFrame). */
public void WeaponPickup_Frame(any userId)
{
	int client = GetClientOfUserId(userId);
	int drop = TitanFound_CanPress(client) ? WeaponDrop_Best(client) : -1;
	if (drop == -1)
	{
		return; // another player was first
	}
	if (g_bAttrib && Titan_CanSpawnEntity())
	{
		// Off the ground first, so the weapon the player puts down never takes its place.
		LegendWeaponItem item;
		float origin[3];
		WeaponDrop_TakeUp(drop, origin, item);
		if (WeaponHold_DropHeld(client) && WeaponPickup_RobotDown(client) && WeaponHold_Take(client, item))
		{
			return;
		}
		WeaponDrop_PutBack(origin, item);
	}
	Titan_PrintPlain(client, "There is no room for that weapon right now. Try again in a moment.");
}

/** The robot weapon the player holds goes to the ground (titan-robotweapons). False when it could not. */
static bool WeaponPickup_RobotDown(int client)
{
	return GetFeatureStatus(FeatureType_Native, "TitanRobotWeapons_DropHeld") != FeatureStatus_Available
		|| TitanRobotWeapons_DropHeld(client);
}

/** TitanLegends_DropHeld(client): they take a robot's weapon now. */
public any WeaponPickup_NativeDropHeld(Handle plugin, int params)
{
	return WeaponHold_DropHeld(GetNativeCell(1));
}

/**
 * The weapon the player holds goes into their titan inventory, once for every
 * weapon. When the site could not be asked, the next resupply asks again. `tell`:
 * they just took it, so say when it is in another player's inventory.
 */
void WeaponPickup_Keep(int client, LegendWeaponItem item, bool tell)
{
	int account = GetSteamAccountID(client);
	if (item.keptBy != 0)
	{
		if (tell && item.keptBy > 0 && item.keptBy != account)
		{
			Titan_PrintPlain(client, "Another player already has this weapon in their Titan inventory. You can fight with it here.");
		}
		return;
	}
	LegendWeaponSpec spec;
	if (!g_bApi || account == 0 || !WeaponHold_Spec(item, spec))
	{
		return;
	}
	TitanKeptWeapon kept;
	kept.defindex = item.defindex;
	kept.classType = item.classType;
	kept.slot = spec.slot;
	strcopy(kept.source, sizeof(TitanKeptWeapon::source), "legend");
	strcopy(kept.entityClass, sizeof(TitanKeptWeapon::entityClass), spec.classname);
	char kind[32];
	TitanFound_KindName(spec.classname, kind, sizeof(kind));
	TitanFound_Title(item.title, kind, kept.title, sizeof(TitanKeptWeapon::title));
	for (int i = 0; i < item.attrCount; i++)
	{
		kept.attrs[i] = item.attrs[i];
		kept.values[i] = item.values[i];
	}
	kept.attrCount = item.attrCount;
	kept.scale = item.scale;
	if (TitanFound_Keep(client, kept))
	{
		item.keptBy = account;
	}
}
