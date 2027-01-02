// titan-legends: who holds a legend's signature weapon (#863; the drop itself
// is weapon-drop.sp, the key weapon-pickup.sp). The player who picks it up gets
// the weapon with the stats it had on the legend (weapon-drop.sp) in place of
// theirs of that slot (boots, shield or backpack included, no other slot,
// #1348), made active. A player has one per slot, next to robot weapons in the
// other slots (titan-robotweapons, #1682). They keep it until the round ends (on
// Machine Attacks: the wave): a death or a resupply gives their own loadout, so
// the legend weapon comes back with it in the same frame (same class), and a class change
// keeps it for when they return, all as with a robot weapon. The MvM upgrades of
// the slot work on it too (titan/mvm-upgrades, #1647). A swap for a weapon on the
// ground puts the legend weapon itself there, and so does letting go of it
// (weapon-letgo.sp, #1468); from then on titan-robotweapons has it, as it is in their
// inventory and another player only borrows it (#7016). How one is made is in weapon-give.sp, and what
// happens to TF2's own copies in weapon-copies.sp.
// While it is out it has the size it had on the legend: the hands grow with it
// and go back to the player's own size after (titan/giant-hands, #1422). It
// keeps its giant sounds too, if TF2 has any (titan/giant-sounds, #1520). A Mythic
// or Exotic one gives the Legend's powers meanwhile (titan/weapon-powers, #1657),
// an Exotic one its health, size and look too (titan/weapon-body).

#include <titan/giant-hands>
#include <titan/giant-sounds>
#include <titan/keep-weapon>
#include <titan/letgo>
#include <titan/weapon-powers>

#define WEAPONHOLD_SOUND "mvm/mvm_bought_upgrade.wav"

/* Who holds which legend weapon in which slot (TitanFound_At, defindex 0 = none); checked by user id, so a reused client number is not a holder. */
static LegendWeaponItem s_Held[(MAXPLAYERS + 1) * TITAN_FOUND_SLOTS];
static int s_iHeldUserId[MAXPLAYERS + 1];
/* The weapon entity (reference) the holder has now. INVALID_ENT_REFERENCE: not given (back) yet. */
static int s_iHeldWeapon[(MAXPLAYERS + 1) * TITAN_FOUND_SLOTS] = { INVALID_ENT_REFERENCE, ... };
/* The weapon the hands and sounds are set for (reference). */
static int s_iCarried[MAXPLAYERS + 1] = { INVALID_ENT_REFERENCE, ... };

void WeaponHold_Start()
{
	HookEvent("post_inventory_application", WeaponHold_OnInventory);
	TitanKeep_Start(WeaponHold_OnKeep);
}

void WeaponHold_Precache()
{
	PrecacheSound(WEAPONHOLD_SOUND);
	TitanGiantSounds_Precache();
	TitanBody_Precache();
}

/** Map end: the map change frees the weapons. */
void WeaponHold_Reset()
{
	for (int client = 0; client <= MaxClients; client++)
	{
		WeaponHold_Forget(client);
	}
	WeaponCopies_Reset();
}

void WeaponHold_OnDisconnect(int client)
{
	WeaponHold_Forget(client);
}

/** Every legend weapon of the player is gone (round over, map end, disconnect). */
static void WeaponHold_Forget(int client)
{
	for (int slot = 0; slot < TITAN_FOUND_SLOTS; slot++)
	{
		WeaponHold_ForgetSlot(client, slot);
	}
	s_iHeldUserId[client] = 0;
}

/** The player's legend weapon of `slot` is gone; those of the other slots stay. */
void WeaponHold_ForgetSlot(int client, int slot)
{
	WeaponHold_Uncarry(client);
	int at = TitanFound_At(client, slot);
	s_Held[at].defindex = 0;
	s_iHeldWeapon[at] = INVALID_ENT_REFERENCE;
}

/** The holder died or got a refund: what they hold must be made again (WeaponHold_GiveBack). */
void WeaponHold_ForgetEntities(int client)
{
	WeaponHold_Uncarry(client);
	for (int slot = 0; slot < TITAN_FOUND_SLOTS; slot++)
	{
		s_iHeldWeapon[TitanFound_At(client, slot)] = INVALID_ENT_REFERENCE;
	}
}

/** The player holds a legend weapon for `slot`. */
bool WeaponHold_Has(int client, int slot)
{
	return client > 0 && client <= MaxClients && TitanFound_IsSlot(slot) && s_Held[TitanFound_At(client, slot)].defindex > 0
		&& IsClientInGame(client) && s_iHeldUserId[client] == GetClientUserId(client);
}

bool WeaponHold_IsHolder(int client)
{
	return WeaponHold_Has(client, 0) || WeaponHold_Has(client, 1) || WeaponHold_Has(client, 2);
}

/** The player's legend weapon of `slot` is one for the class they play now: it has that slot. */
bool WeaponHold_Fits(int client, int slot)
{
	return WeaponHold_Has(client, slot) && view_as<int>(TF2_GetPlayerClass(client)) == s_Held[TitanFound_At(client, slot)].classType;
}

/** The entity of the player's legend weapon of `slot`, -1 when it is not among their weapons now. */
int WeaponHold_Weapon(int client, int slot)
{
	return WeaponHold_Has(client, slot) ? TitanKeep_Standing(client, s_iHeldWeapon[TitanFound_At(client, slot)]) : -1;
}

/** The slots (TitanFound_SlotBit) a legend weapon takes with a kit TF2 hands out (TitanLegends_KitSlots). */
int WeaponHold_KitSlots(int client)
{
	int slots = 0;
	for (int slot = 0; slot < TITAN_FOUND_SLOTS; slot++)
	{
		if (WeaponHold_Fits(client, slot))
		{
			slots |= TitanFound_SlotBit(slot);
		}
	}
	return slots;
}

/** The slots (TitanFound_SlotBit) in which the player has a legend weapon now. */
int WeaponHold_Slots(int client)
{
	int slots = 0;
	for (int slot = 0; slot < TITAN_FOUND_SLOTS; slot++)
	{
		if (WeaponHold_Weapon(client, slot) != -1)
		{
			slots |= TitanFound_SlotBit(slot);
		}
	}
	return slots;
}

/** The slot of the legend weapon in the player's hands, -1 when another weapon is out. */
static int WeaponHold_OutSlot(int client)
{
	int active = client > 0 && client <= MaxClients && IsClientInGame(client) && IsPlayerAlive(client)
		? GetEntPropEnt(client, Prop_Send, "m_hActiveWeapon") : -1;
	for (int slot = 0; active != -1 && slot < TITAN_FOUND_SLOTS; slot++)
	{
		if (WeaponHold_Weapon(client, slot) == active)
		{
			return slot;
		}
	}
	return -1;
}

/**
 * The player, who holds no legend weapon of that slot now, takes this one (it
 * moves out of `item`): it replaces theirs of that slot, with the legend's
 * stats, and chat says who took it. Their other weapons stay as they are, ammo
 * included. False when it could not be made (entity limit): it stays in `item`.
 */
bool WeaponHold_Take(int client, LegendWeaponItem item)
{
	if (s_iHeldUserId[client] != GetClientUserId(client))
	{
		WeaponHold_Forget(client); // what is there is of who had this client number before
	}
	TitanAmmo ammo;
	TitanAmmo_Save(client, ammo);
	LegendWeaponSpec spec;
	int weapon = WeaponHold_Give(client, item, spec);
	if (weapon == -1)
	{
		return false;
	}
	int at = TitanFound_At(client, spec.slot);
	LegendWeapon_Move(item, s_Held[at]);
	s_iHeldUserId[client] = GetClientUserId(client);
	s_iHeldWeapon[at] = EntIndexToEntRef(weapon);
	TitanAmmo_Taken(client, ammo, weapon, spec.slot, s_Held[at].used, s_Held[at].clip);
	s_Held[at].used = false;
	Titan_SwitchToSlot(client, spec.slot);
	SDKUnhook(client, SDKHook_WeaponSwitchPost, WeaponHold_OnWeaponSwitch);
	SDKHook(client, SDKHook_WeaponSwitchPost, WeaponHold_OnWeaponSwitch);
	WeaponHold_Carry(client, true);
	WeaponHold_CarryPowers(client, true);

	EmitSoundToAll(WEAPONHOLD_SOUND, client);
	char name[TITAN_CHAT_NAME_BYTES], painted[TITAN_PAINTED_BYTES];
	TitanChat_StyledName(client, name, sizeof(name), "\x05");
	TitanRarity_Paint(s_Held[at].rarity, s_Held[at].title, painted, sizeof(painted));
	Titan_PrintNamed(0, "\x01%s\x01 picked up %s!", name, painted);
	PrintHintText(client, "Legend weapon: the very stats it had on the Legend.\nYours until the round or wave ends.");
	TitanLetGo_Hint(client);
	RequestFrame(WeaponNames_Frame, GetClientUserId(client));
	char tier[8], rarity[16];
	TitanFound_TierName(s_Held[at].tier, tier, sizeof(tier));
	TitanRarity_Name(s_Held[at].rarity, rarity, sizeof(rarity));
	LogMessage("legend weapon taken by \"%L\": item %d, %s, tier %s, rarity %s", client, s_Held[at].defindex, s_Held[at].title,
		tier, rarity);
	TitanFound_LogPair(WeaponHold_Slots(client) | WeaponPickup_RobotSlots(client), spec.slot);
	WeaponPickup_Keep(client, s_Held[at], true);
	return true;
}

/* ----------------------- a giant weapon in the hands ---------------------- */

/** Another weapon in the hands: the size of the hands and the sounds are those of the legend weapon that is out. */
public void WeaponHold_OnWeaponSwitch(int client, int weapon)
{
	if (WeaponHold_IsHolder(client))
	{
		RequestFrame(WeaponHold_CarryFrame, GetClientUserId(client));
	}
}

/** The frame after a switch: not while TF2 still changes the weapon. */
public void WeaponHold_CarryFrame(any userId)
{
	int client = GetClientOfUserId(userId);
	if (WeaponHold_IsHolder(client))
	{
		WeaponHold_Carry(client, false);
	}
}

/** `picked`: just taken, so the server log gets its lines. */
void WeaponHold_Carry(int client, bool picked)
{
	int slot = WeaponHold_OutSlot(client);
	int weapon = slot == -1 ? -1 : WeaponHold_Weapon(client, slot);
	if (weapon == -1 || (!picked && EntRefToEntIndex(s_iCarried[client]) == weapon))
	{
		return;
	}
	int at = TitanFound_At(client, slot);
	s_iCarried[client] = EntIndexToEntRef(weapon);
	TitanHands_Carry(client, weapon, s_Held[at].scale, picked);
	TitanGiantSounds_Carry(client, weapon, s_Held[at].defindex, s_Held[at].scale, picked);
}

/** A legend weapon of the player went with TF2's kit: the hands, sounds and powers are set anew. */
void WeaponHold_UncarryGone(int client)
{
	for (int slot = 0; slot < TITAN_FOUND_SLOTS; slot++)
	{
		int at = TitanFound_At(client, slot);
		if (s_iHeldWeapon[at] != INVALID_ENT_REFERENCE && WeaponHold_Weapon(client, slot) == -1)
		{
			s_iHeldWeapon[at] = INVALID_ENT_REFERENCE;
			WeaponHold_Uncarry(client);
		}
	}
}

static void WeaponHold_Uncarry(int client)
{
	TitanHands_Forget(client);
	TitanGiantSounds_Forget(client);
	TitanPowers_Forget(client);
	s_iCarried[client] = INVALID_ENT_REFERENCE;
}

/**
 * Give a living player their own loadout back in place of `weapon` (nothing when
 * it is not theirs any more), their ammo filled up with `refill`. The legend
 * weapons of the other slots come back right after, and so do robot weapons.
 */
static void WeaponHold_Restore(int client, int weapon, bool refill)
{
	if (IsClientInGame(client) && IsPlayerAlive(client) && weapon > MaxClients
		&& GetEntPropEnt(weapon, Prop_Send, "m_hOwnerEntity") == client)
	{
		WeaponHold_OwnBack(client, weapon, refill);
	}
}

/** As WeaponHold_Restore; `weapon` is -1 when it is gone already. */
void WeaponHold_OwnBack(int client, int weapon, bool refill)
{
	TitanLetGo_Restore(client, weapon, refill);
}

/** The player has a legend weapon in their hands: they can let go of it. */
bool WeaponHold_IsOut(int client)
{
	return WeaponHold_OutSlot(client) != -1;
}

/** The legend weapon in the player's hands gives its powers, any other weapon does not. `picked`: just taken. */
void WeaponHold_CarryPowers(int client, bool picked)
{
	int slot = WeaponHold_OutSlot(client);
	int at = TitanFound_At(client, slot == -1 ? 0 : slot);
	TitanPowers_Carry(client, slot == -1 ? -1 : WeaponHold_Weapon(client, slot), s_Held[at].tier, s_Held[at].robot,
		s_Held[at].title, picked);
}

/** The legend weapon in the player's hands goes into `item` too (WeaponHold_IsOut); false when it is not out. */
bool WeaponHold_Out(int client, LegendWeaponItem item)
{
	if (!WeaponHold_IsOut(client))
	{
		return false;
	}
	item = s_Held[TitanFound_At(client, WeaponHold_OutSlot(client))];
	return true;
}

/**
 * The player lets go of the legend weapon in their hands (WeaponHold_IsOut): it
 * lies on the floor under them as it is, and they get their own back. False
 * when there is no entity room: they keep it.
 */
bool WeaponHold_LetGo(int client)
{
	int slot = WeaponHold_OutSlot(client);
	int weapon = WeaponHold_Weapon(client, slot);
	if (!WeaponHold_ToGround(client, slot))
	{
		return false;
	}
	WeaponHold_Restore(client, weapon, false);
	return true;
}

/**
 * Another weapon takes `slot`: the player's legend weapon there (kept for
 * another class too) goes to the floor under them, as it is. Their other slots
 * stay as they are, so they get nothing back here. True when they hold none
 * there now, false when there is no entity room: they keep it.
 */
bool WeaponHold_PutDown(int client, int slot)
{
	if (!WeaponHold_Has(client, slot))
	{
		return true;
	}
	bool fits = WeaponHold_Fits(client, slot);
	if (!WeaponHold_ToGround(client, slot))
	{
		return false;
	}
	if (fits)
	{
		TitanFound_ClearSlot(client, slot); // it is on the ground now, so not in the hands as well
	}
	return true;
}

/** The legend weapon of `slot` goes from the player to the floor under them, with the rounds left in it. */
bool WeaponHold_ToGround(int client, int slot)
{
	int at = TitanFound_At(client, slot);
	int weapon = EntRefToEntIndex(s_iHeldWeapon[at]);
	s_Held[at].used = weapon != INVALID_ENT_REFERENCE;
	s_Held[at].clip = TitanAmmo_Clip(weapon);
	float origin[3];
	TitanLetGo_Floor(client, origin);
	int laid = WeaponPickup_LayDown(client, origin, s_Held[at]);
	if (laid == 0 || (laid == -1 && !WeaponDrop_LetGo(client, origin, s_Held[at])))
	{
		return false;
	}
	WeaponHold_ForgetSlot(client, slot);
	return true;
}

/** The site answered question `asked` (WeaponPickup_Keep): who holds that weapon has it in their inventory as `id`, or not (""). */
public void WeaponHold_OnKept(int asked, const char[] id)
{
	for (int at = 0; at < sizeof(s_Held); at++)
	{
		if (s_Held[at].defindex > 0 && s_Held[at].asked == asked)
		{
			LegendWeapon_Answered(s_Held[at], id);
		}
	}
}

/** Round or wave over, or the plugin unloads: every holder gets their own weapons back. */
void WeaponHold_LoseAll()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!WeaponHold_IsHolder(client))
		{
			continue;
		}
		int refs[TITAN_FOUND_SLOTS];
		for (int slot = 0; slot < TITAN_FOUND_SLOTS; slot++)
		{
			refs[slot] = s_iHeldWeapon[TitanFound_At(client, slot)];
		}
		// They hold none any more, so nothing gives them again.
		WeaponHold_Forget(client);
		for (int slot = 0; slot < TITAN_FOUND_SLOTS; slot++)
		{
			WeaponHold_Restore(client, EntRefToEntIndex(refs[slot]), true);
		}
	}
}

/** A holder died (player_death, before the game drops their weapon): TF2's copy goes, ours come back at the next spawn. */
void WeaponHold_OnDeath(int victim, const float origin[3], bool feign)
{
	if (!WeaponHold_IsHolder(victim))
	{
		return;
	}
	for (int slot = 0; slot < TITAN_FOUND_SLOTS; slot++)
	{
		if (WeaponHold_Weapon(victim, slot) != -1)
		{
			WeaponHold_Remember(origin, s_Held[TitanFound_At(victim, slot)].defindex);
		}
	}
	if (!feign) // after a feign death they still have them
	{
		WeaponHold_ForgetEntities(victim);
	}
}

/** With a kit (weapon-give.sp): the legend weapons are back in their slots (same class only). True when one was made. */
bool WeaponHold_GiveBack(int client)
{
	bool given = false;
	for (int slot = 0; slot < TITAN_FOUND_SLOTS; slot++)
	{
		if (!WeaponHold_Fits(client, slot) || WeaponHold_Weapon(client, slot) != -1)
		{
			continue;
		}
		int at = TitanFound_At(client, slot);
		LegendWeaponSpec spec;
		int weapon = WeaponHold_Give(client, s_Held[at], spec);
		if (weapon != -1)
		{
			s_iHeldWeapon[at] = EntIndexToEntRef(weapon);
			WeaponPickup_Keep(client, s_Held[at], false);
			given = true;
		}
	}
	return given;
}

/**
 * The slot whose legend weapon with this item number the player does not have any
 * more, -1 for none. One that waits to come back after a death or resupply
 * is not swapped away.
 */
int WeaponHold_SwappedSlot(int client, int defindex)
{
	for (int slot = 0; slot < TITAN_FOUND_SLOTS; slot++)
	{
		int at = TitanFound_At(client, slot);
		if (WeaponHold_Fits(client, slot) && s_Held[at].defindex == defindex && s_iHeldWeapon[at] != INVALID_ENT_REFERENCE
			&& IsPlayerAlive(client) && WeaponHold_Weapon(client, slot) == -1)
		{
			return slot;
		}
	}
	return -1;
}
