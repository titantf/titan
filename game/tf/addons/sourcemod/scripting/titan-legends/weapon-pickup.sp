// titan-legends: taking a legend's signature weapon from the ground (#1348). The
// player presses TF2's own pickup key (H by default, `+use_action_slot_item`)
// at one (weapon-drop.sp); walking over it does nothing. The robot or legend
// weapon they already had in that slot goes to the ground first, so there is one
// per slot; the weapons of the other slots stay as they are (#1682).
// The weapon is saved in the player's titan inventory once: it carries whose it
// is (`keptBy`), so dropping it, taking it again or another player taking it
// makes no second one. On the ground again it is a weapon of their inventory that
// is out, and titan-robotweapons lends it like any other (#7016). A test drop (sm_legendweapon) and the weapon of a legend
// without loot are never saved. The parts titan-robotweapons shares are in
// titan/found-weapon.

/* Number of the last weapon the site was asked to keep. */
static int s_iAsked;

void WeaponPickup_RegisterNatives()
{
	CreateNative("TitanLegends_PutDown", WeaponPickup_NativePutDown);
	CreateNative("TitanLegends_HeldSlots", WeaponPickup_NativeHeldSlots);
	CreateNative("TitanLegends_KitSlots", WeaponPickup_NativeKitSlots);
	MarkNativeAsOptional("TitanRobotWeapons_PutDown");
	MarkNativeAsOptional("TitanRobotWeapons_HeldSlots");
	MarkNativeAsOptional("TitanRobotWeapons_KitSlots");
	MarkNativeAsOptional("TitanRobotWeapons_LayDown");
	TitanFound_MarkOptional();
	TitanKeep_MarkOptional();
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
		LegendWeaponSpec spec;
		bool room = WeaponHold_Spec(item, spec) && WeaponHold_PutDown(client, spec.slot) && WeaponPickup_RobotDown(client, spec.slot);
		if (room && WeaponHold_Take(client, item))
		{
			return;
		}
		WeaponDrop_PutBack(origin, item);
		if (room && GetPlayerWeaponSlot(client, spec.slot) == -1)
		{
			// The one they had is on the ground and the new one could not be made.
			WeaponHold_OwnBack(client, -1, false);
			Titan_SwitchToSlot(client, spec.slot);
		}
	}
	Titan_PrintPlain(client, "There is no room for that weapon right now. Try again in a moment.");
}

/** The robot weapon the player holds in `slot` goes to the ground (titan-robotweapons). False when it could not. */
static bool WeaponPickup_RobotDown(int client, int slot)
{
	return !TitanFound_HasNative("TitanRobotWeapons_PutDown") || TitanRobotWeapons_PutDown(client, slot);
}

/** The slots in which the player has a robot weapon now (titan-robotweapons). */
int WeaponPickup_RobotSlots(int client)
{
	return TitanFound_HasNative("TitanRobotWeapons_HeldSlots") ? TitanRobotWeapons_HeldSlots(client) : 0;
}

/** TitanLegends_PutDown(client, slot): they take a robot's weapon for that slot now. One kept for another class stays theirs. */
public any WeaponPickup_NativePutDown(Handle plugin, int params)
{
	int client = GetNativeCell(1);
	int slot = GetNativeCell(2);
	return !WeaponHold_Fits(client, slot) || WeaponHold_PutDown(client, slot);
}

/** TitanLegends_HeldSlots(client). */
public any WeaponPickup_NativeHeldSlots(Handle plugin, int params)
{
	return WeaponHold_Slots(GetNativeCell(1));
}

/** TitanLegends_KitSlots(client): a legend weapon comes before all others in its slot. */
public any WeaponPickup_NativeKitSlots(Handle plugin, int params)
{
	return WeaponHold_KitSlots(GetNativeCell(1));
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
		if (tell && item.keptBy != TITAN_FOUND_NEVER_KEPT && item.keptBy != account)
		{
			char painted[TITAN_PAINTED_BYTES];
			TitanRarity_Paint(item.rarity, item.title, painted, sizeof(painted));
			Titan_PrintPlain(client, "Another player already has %s in their Titan inventory. You can fight with it here.", painted);
		}
		return;
	}
	TitanKeptWeapon kept;
	if (!g_bApi || account == 0 || !WeaponPickup_Describe(item, kept))
	{
		return;
	}
	item.asked = ++s_iAsked;
	item.id[0] = '\0';
	if (TitanFound_Keep(client, kept, WeaponHold_OnKept, item.asked))
	{
		item.keptBy = account;
	}
}

/** What the inventory keeps of the weapon. False when no player can hold it. */
static bool WeaponPickup_Describe(const LegendWeaponItem item, TitanKeptWeapon kept)
{
	LegendWeaponSpec spec;
	if (!WeaponHold_Spec(item, spec))
	{
		return false;
	}
	kept.defindex = item.defindex;
	kept.classType = item.classType;
	kept.slot = spec.slot;
	strcopy(kept.source, sizeof(TitanKeptWeapon::source), "legend");
	strcopy(kept.entityClass, sizeof(TitanKeptWeapon::entityClass), spec.classname);
	strcopy(kept.title, sizeof(TitanKeptWeapon::title), item.title);
	for (int i = 0; i < item.attrCount; i++)
	{
		kept.attrs[i] = item.attrs[i];
		kept.values[i] = item.values[i];
	}
	kept.attrCount = item.attrCount;
	kept.scale = item.scale;
	kept.tier = item.tier;
	kept.rarity = item.rarity;
	kept.robot = item.robot;
	return true;
}

/**
 * The player lets go of a legend weapon that is in their inventory: it lies at
 * `origin` as a weapon of theirs that others borrow (titan-robotweapons, #7016).
 * 1 = it does, 0 = not now: no entity room, or the site has not answered yet. -1 = it is not
 * in their inventory or robot weapons are off here: it lies there as a Legend's (weapon-drop.sp).
 */
int WeaponPickup_LayDown(int client, const float origin[3], const LegendWeaponItem item)
{
	TitanKeptWeapon kept;
	if (LegendWeapon_IsPending(item))
	{
		return 0;
	}
	if (item.keptBy != GetSteamAccountID(client) || item.id[0] == '\0' || !TitanFound_HasNative("TitanRobotWeapons_LayDown")
		|| !WeaponPickup_Describe(item, kept))
	{
		return -1;
	}
	return TitanRobotWeapons_LayDown(client, kept, sizeof(kept), item.id, item.model, origin, item.clip);
}
