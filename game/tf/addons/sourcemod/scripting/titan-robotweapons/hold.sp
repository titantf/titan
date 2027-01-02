// titan-robotweapons: the robot weapon in a player's hands (#894; the drop
// is drop.sp, the key pickup.sp). Picking one up puts it in place of the
// player's weapon of that slot (boots, shield or backpack included, no other
// slot, #1348), made active, with the robot's stats. It wears with use (wear.sp).
// At zero it breaks: chat and a hint say so, it is Broken in the inventory
// of the player who kept it (copies.sp, #1599) and they get their own weapon back
// (health kept). Until then it is theirs for the map, or until they put it away
// (own.sp, #1851): a death or a
// resupply gives it back (regive.sp, same class), a class change keeps it for
// when they return. One that is in another player's inventory is borrowed (lend.sp,
// #7016): it goes back to its owner when they die, leave or change class. A player has
// one robot weapon per slot at a time (#1682): a new one puts only the one of its own
// slot on the ground. The ones from their Titan loadout (loadout.sp) fill the other slots.
// A swap puts the robot weapon itself on the ground, and so does letting go of it
// (letgo.sp, #1468). TF2's own dropped copy of it goes (tf2-copies.sp).

#define ROBOTHOLD_SOUND_TAKE      "mvm/mvm_bought_upgrade.wav"
#define ROBOTHOLD_SOUND_BREAK     "weapons/sentry_damage1.wav"

/* The robot weapon each player has in each slot (TitanFound_At; `here`; Hold_Has). */
RobotWeaponItem g_Held[(MAXPLAYERS + 1) * TITAN_FOUND_SLOTS];
static int s_iHeldUserId[MAXPLAYERS + 1];
/* The weapon entity (reference) the holder has now. INVALID_ENT_REFERENCE: not given (back) yet. */
static int s_iHeldWeapon[(MAXPLAYERS + 1) * TITAN_FOUND_SLOTS] = { INVALID_ENT_REFERENCE, ... };

void Hold_Start()
{
	Tf2Copies_Start();
	Hold_WearStart();
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client))
		{
			Hold_OnPutInServer(client);
		}
	}
}

void Hold_OnPutInServer(int client)
{
	SDKHook(client, SDKHook_OnTakeDamageAlivePost, Wear_OnHurt); // robots too: they are who gets hit
	if (!IsFakeClient(client))
	{
		SDKHook(client, SDKHook_WeaponSwitchPost, Hold_OnWeaponSwitch);
	}
}

/** Another weapon in the hands: its name comes on the screen, and the giant hands come or go. */
public void Hold_OnWeaponSwitch(int client, int weapon)
{
	if (Hold_HasAny(client) || Loadout_HasGiven(client))
	{
		RequestFrame(Carry_Frame, GetClientUserId(client));
	}
}

void Hold_Precache()
{
	PrecacheSound(ROBOTHOLD_SOUND_TAKE);
	PrecacheSound(ROBOTHOLD_SOUND_BREAK);
	TitanGiantSounds_Precache();
	TitanBody_Precache();
}

/** Map end: robot weapons last one map. */
void Hold_Reset()
{
	for (int client = 0; client <= MaxClients; client++)
	{
		Hold_Forget(client);
	}
}

/** Every robot weapon of the player is gone (map end, disconnect, plugin end). */
void Hold_Forget(int client)
{
	for (int slot = 0; slot < TITAN_FOUND_SLOTS; slot++)
	{
		Hold_ForgetSlot(client, slot);
	}
	s_iHeldUserId[client] = 0;
	Tf2Copies_Forget(client);
}

/** The player's robot weapon of `slot` is gone; those of the other slots stay. */
void Hold_ForgetSlot(int client, int slot)
{
	Carry_Forget(client);
	TitanWeaponName_Hide(client);
	int at = TitanFound_At(client, slot);
	g_Held[at].here = false;
	s_iHeldWeapon[at] = INVALID_ENT_REFERENCE;
	Lend_Changed();
}

/** The player's robot weapon of `slot` was made for them (it may be gone since). */
bool Hold_WasMade(int client, int slot)
{
	return s_iHeldWeapon[TitanFound_At(client, slot)] != INVALID_ENT_REFERENCE;
}

/** The robot weapons the player does not have any more (TF2's kit took them) wait to be made again. True when there was one. */
bool Hold_ForgetGone(int client)
{
	bool gone = false;
	for (int slot = 0; slot < TITAN_FOUND_SLOTS; slot++)
	{
		int at = TitanFound_At(client, slot);
		if (s_iHeldWeapon[at] != INVALID_ENT_REFERENCE && Hold_Weapon(client, slot) == -1)
		{
			s_iHeldWeapon[at] = INVALID_ENT_REFERENCE;
			gone = true;
		}
	}
	return gone;
}

/** What they hold must be made again (Hold_Regive). */
void Hold_ForgetEntities(int client)
{
	for (int slot = 0; slot < TITAN_FOUND_SLOTS; slot++)
	{
		s_iHeldWeapon[TitanFound_At(client, slot)] = INVALID_ENT_REFERENCE;
	}
}

/** The player holds a robot weapon for `slot` (checked by user id, so a reused client number is not a holder). */
bool Hold_Has(int client, int slot)
{
	return client > 0 && client <= MaxClients && TitanFound_IsSlot(slot) && g_Held[TitanFound_At(client, slot)].here
		&& IsClientInGame(client) && s_iHeldUserId[client] == GetClientUserId(client);
}

bool Hold_HasAny(int client)
{
	return Hold_Has(client, 0) || Hold_Has(client, 1) || Hold_Has(client, 2);
}

/** Custom weapons are on here: always in MvM, and wherever the loadout gives them. */
bool Hold_IsOn()
{
	return Titan_IsMvM() || Pvp_Off() == PvpOff_None;
}

/** The player's robot weapon of `slot` is one for the class they play now: it has that slot. */
bool Hold_Fits(int client, int slot)
{
	return Hold_Has(client, slot) && Hold_IsOn() && view_as<int>(TF2_GetPlayerClass(client)) == g_Held[TitanFound_At(client, slot)].classType;
}

/** The entity of the player's robot weapon of `slot`, -1 when it is not among their weapons now. */
int Hold_Weapon(int client, int slot)
{
	return Hold_Has(client, slot) ? TitanKeep_Standing(client, s_iHeldWeapon[TitanFound_At(client, slot)]) : -1;
}

/** The slots (TitanFound_SlotBit) in which the player has a robot weapon now. */
int Hold_Slots(int client)
{
	int slots = 0;
	for (int slot = 0; slot < TITAN_FOUND_SLOTS; slot++)
	{
		if (Hold_Weapon(client, slot) != -1)
		{
			slots |= TitanFound_SlotBit(slot);
		}
	}
	return slots;
}

/** The slot of the robot weapon in the player's hands, -1 when another weapon is out. */
static int Hold_OutSlot(int client)
{
	int active = client > 0 && client <= MaxClients && IsClientInGame(client) && IsPlayerAlive(client)
		? GetEntPropEnt(client, Prop_Send, "m_hActiveWeapon") : -1;
	for (int slot = 0; active != -1 && slot < TITAN_FOUND_SLOTS; slot++)
	{
		if (Hold_Weapon(client, slot) == active)
		{
			return slot;
		}
	}
	return -1;
}

/** The player's robot weapon of `slot` wore out this very moment and breaks in the next frame. */
bool Hold_IsBreaking(int client, int slot)
{
	int at = TitanFound_At(client, slot);
	return Hold_Has(client, slot) && g_Held[at].maxDurability > 0 && g_Held[at].durability <= 0;
}

/**
 * The player, who holds no robot weapon of that slot now, takes this one: it
 * moves out of `item`. False when it could not be made (entity limit): it stays
 * in `item`. Their other weapons stay as they are, ammo included.
 */
bool Hold_Take(int client, RobotWeaponItem item)
{
	int slot = item.slot;
	if (!TitanFound_IsSlot(slot))
	{
		return false;
	}
	if (s_iHeldUserId[client] != GetClientUserId(client))
	{
		Hold_Forget(client); // what is there is of who had this client number before
	}
	int at = TitanFound_At(client, slot);
	RobotWeapon_Move(item, g_Held[at]);
	TitanAmmo ammo;
	TitanAmmo_Save(client, ammo);
	bool borrowed = Lend_IsBorrowed(client, g_Held[at]);
	if (g_Held[at].copy != 0)
	{
		// Taking up a dropped weapon mends nothing, also not after another player used it.
		int left = Copies_Left(client, g_Held[at]);
		g_Held[at].durability = left > 1 ? left : 1;
	}
	int weapon = RobotWeapons_Equip(client, g_Held[at]);
	if (weapon == -1)
	{
		RobotWeapon_Move(g_Held[at], item);
		return false;
	}
	s_iHeldUserId[client] = GetClientUserId(client);
	s_iHeldWeapon[at] = EntIndexToEntRef(weapon);
	TitanAmmo_Taken(client, ammo, weapon, slot, g_Held[at].used, g_Held[at].clip);
	g_Held[at].used = false;
	Titan_SwitchToSlot(client, slot);
	Carry_Update(client, true);

	EmitSoundToAll(ROBOTHOLD_SOUND_TAKE, client);
	char name[TITAN_CHAT_NAME_BYTES], painted[TITAN_PAINTED_BYTES];
	TitanChat_StyledName(client, name, sizeof(name), "\x05");
	TitanRarity_Paint(g_Held[at].rarity, g_Held[at].title, painted, sizeof(painted));
	Titan_PrintNamed(0, "\x01%s\x01 picked up %s!", name, painted);
	if (borrowed)
	{
		Lend_OnTaken(client, g_Held[at]);
	}
	else
	{
		Titan_FitHint(client, "robot weapon", FIT_NAME ... ": yours for this map until it wears out.\nShots, hits and time held wear it down.", g_Held[at].title);
	}
	TitanLetGo_Hint(client);
	Lend_Changed();
	char tier[8], rarity[16];
	TitanFound_TierName(g_Held[at].tier, tier, sizeof(tier));
	TitanRarity_Name(g_Held[at].rarity, rarity, sizeof(rarity));
	LogMessage("robot weapon taken by \"%L\": %s, tier %s, rarity %s, durability %d/%d", client, g_Held[at].title, tier, rarity,
		g_Held[at].durability, g_Held[at].maxDurability);
	TitanFound_LogPair(Hold_Slots(client) | Pickup_LegendSlots(client), slot);
	Pickup_Keep(client, g_Held[at]);
	RequestFrame(Carry_Frame, GetClientUserId(client));
	return true;
}

/** Durability gone: the weapon of `slot` breaks and the player gets their own back, health kept. */
void Hold_Break(int client, int slot)
{
	if (Lend_IsBorrowed(client, g_Held[TitanFound_At(client, slot)]))
	{
		Lend_OnWornOut(client, slot);
		return;
	}
	int at = TitanFound_At(client, slot);
	int weapon = Hold_Weapon(client, slot);
	RobotWeaponItem broken;
	RobotWeapon_Move(g_Held[at], broken);
	Hold_ForgetSlot(client, slot);
	Hold_Restore(client, weapon, true);
	Hold_SayBroken(client, broken);
	Hold_LogBroken(client, broken, weapon);
}

/** The player's weapon broke, a robot weapon or one of their loadout: the inventory hears it, and so does the server. */
void Hold_SayBroken(int client, const RobotWeaponItem broken)
{
	bool saved = Copies_IsSaved(client, broken.copy);
	Copies_Report(client);
	Loadout_Unpick(client, broken.copy);
	EmitSoundToAll(ROBOTHOLD_SOUND_BREAK, client);
	char name[TITAN_CHAT_NAME_BYTES], painted[TITAN_PAINTED_BYTES];
	TitanChat_StyledName(client, name, sizeof(name), "\x05");
	TitanRarity_Paint(broken.rarity, broken.title, painted, sizeof(painted));
	Titan_PrintNamed(0, "\x01%s\x01's %s wore out and broke.", name, painted);
	if (saved)
	{
		Titan_PrintPlain(client, "%s is now Broken in your Titan inventory.", painted);
	}
	Titan_FitHint(client, "broken weapon", FIT_NAME ... " broke%s. Pick up another from a robot!", broken.title, saved ? " and is now Broken in your Titan inventory" : "");
}

/**
 * Give a living player their own loadout back in place of `weapon` (nothing when
 * it is not theirs any more), keeping their health (and their ammo, without
 * `refill`). The robot weapons of the other slots stay (regive.sp), and so do a
 * Legend's.
 */
void Hold_Restore(int client, int weapon, bool refill)
{
	if (IsClientInGame(client) && IsPlayerAlive(client) && weapon > MaxClients
		&& GetEntPropEnt(weapon, Prop_Send, "m_hOwnerEntity") == client)
	{
		Hold_OwnBack(client, weapon, refill);
	}
}

/** As Hold_Restore; `weapon` is -1 when it is gone already. */
void Hold_OwnBack(int client, int weapon, bool refill)
{
	Carry_Forget(client); // a loadout weapon in the hands gives a robot's health: the player's own is kept, not that
	TitanLetGo_Restore(client, weapon, refill);
}

/** The player has a robot weapon in their hands and it is not about to break: they can let go of it. */
bool Hold_IsOut(int client)
{
	int slot = Hold_OutSlot(client);
	return slot != -1 && !Hold_IsBreaking(client, slot);
}

/** The robot weapon in the player's hands (Hold_IsOut) is another player's. */
bool Hold_OutIsBorrowed(int client)
{
	return Lend_IsBorrowed(client, g_Held[TitanFound_At(client, Hold_OutSlot(client))]);
}

/**
 * The player lets go of the robot weapon in their hands (Hold_IsOut): it lies on
 * the floor under them as it is, and they get their own back. `painted` is its
 * name for chat. False when there is no entity room: they keep it.
 */
bool Hold_LetGo(int client, char[] painted, int maxlen)
{
	int slot = Hold_OutSlot(client);
	int weapon = Hold_Weapon(client, slot);
	int at = TitanFound_At(client, slot);
	TitanRarity_Paint(g_Held[at].rarity, g_Held[at].title, painted, maxlen);
	if (!Hold_ToGround(client, slot))
	{
		return false;
	}
	Hold_Restore(client, weapon, false);
	return true;
}

/**
 * Another weapon takes `slot`: the player's robot weapon there (kept for another
 * class too) goes to the floor under them, as it is. Their other slots stay as
 * they are, so they get nothing back here. True when they hold none there now,
 * false when there is no entity room: they keep it.
 */
bool Hold_PutDown(int client, int slot)
{
	if (!Hold_Has(client, slot))
	{
		return true;
	}
	bool fits = Hold_Fits(client, slot);
	if (!Hold_ToGround(client, slot))
	{
		return false;
	}
	if (fits)
	{
		TitanFound_ClearSlot(client, slot); // it is on the ground now, so not in the hands as well
	}
	return true;
}

/** The robot weapon of `slot` goes from the player to the floor under them, with the rounds left in it. Who borrowed it too: its owner or another player can take it there. */
bool Hold_ToGround(int client, int slot)
{
	int at = TitanFound_At(client, slot);
	int weapon = EntRefToEntIndex(s_iHeldWeapon[at]);
	g_Held[at].used = weapon != INVALID_ENT_REFERENCE;
	g_Held[at].clip = TitanAmmo_Clip(weapon);
	float origin[3];
	TitanLetGo_Floor(client, origin);
	if (!Drop_LetGo(client, origin, g_Held[at]))
	{
		return false;
	}
	Hold_ForgetSlot(client, slot);
	Copies_Report(client);
	return true;
}

/* ----------------------- respawns, deaths, copies ----------------------- */

/** With a kit (regive.sp): the robot weapons are back in their slots (same class only). True when one was given. */
bool Hold_Regive(int client)
{
	bool given = false;
	for (int slot = 0; slot < TITAN_FOUND_SLOTS; slot++)
	{
		if (!Hold_Fits(client, slot) || Hold_IsBreaking(client, slot) || Hold_Weapon(client, slot) != -1)
		{
			continue;
		}
		int at = TitanFound_At(client, slot);
		int weapon = RobotWeapons_Equip(client, g_Held[at]);
		if (weapon == -1)
		{
			continue;
		}
		s_iHeldWeapon[at] = EntIndexToEntRef(weapon);
		Pickup_Keep(client, g_Held[at]);
		given = true;
	}
	return given;
}

/** Somebody has the weapon with this record (copies.sp) as a robot weapon. */
bool Hold_AnyHas(int serial)
{
	for (int client = 1; serial != 0 && client <= MaxClients; client++)
	{
		for (int slot = 0; slot < TITAN_FOUND_SLOTS; slot++)
		{
			if (Hold_Has(client, slot) && g_Held[TitanFound_At(client, slot)].copy == serial)
			{
				return true;
			}
		}
	}
	return false;
}
