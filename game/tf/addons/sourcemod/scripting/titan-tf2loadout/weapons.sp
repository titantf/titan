// titan-tf2loadout: the weapons of a loadout (#1726), each in place of the
// player's own weapon of that slot. A weapon of titan-robotweapons (0.15 s
// after the resupply) stands in its slot already and stays; a Legend's comes
// after ours (0.2 s) and takes the slot. A Spy keeps their Sapper and Disguise
// Kit, an Engineer their PDAs and toolbox. No free ammo: a slot that was not
// full stays as it was (a weapon let go of in the field, #1468). A slot in which the
// player wants their own weapon (titan/own-weapon, #1851) is left alone. A
// Strange Sapper or Construction PDA lends its look and counts to the player's
// own (#1911).

/* What stood in the slot when TF2 gave the player their items (client * TF2L_SLOTS + slot): 0 for
   no weapon, INVALID_ENT_REFERENCE when the slot is not ours to fill. */
static int s_iOwnRef[(MAXPLAYERS + 1) * TF2L_SLOTS];
/* What this plugin put there (a weapon, or boots, a shield or a backpack). */
static int s_iGivenRef[(MAXPLAYERS + 1) * TF2L_SLOTS];
/* It has a killstreak of its own. */
static bool s_bStreak[(MAXPLAYERS + 1) * TF2L_SLOTS];
/* Its item number when it is Strange and counts kills (#1886), else -1. */
static int s_iStrange[(MAXPLAYERS + 1) * TF2L_SLOTS];
/* Its Strange Parts (#1911), also those it had no room to show. */
static int s_iPartCount[(MAXPLAYERS + 1) * TF2L_SLOTS];
static int s_iPartTypes[(MAXPLAYERS + 1) * TF2L_SLOTS][TF2L_PARTS];

void Weapons_Forget(int client)
{
	Counters_ForgetWeapons(client);
	for (int slot = 0; slot < TF2L_SLOTS; slot++)
	{
		int i = client * TF2L_SLOTS + slot;
		s_iOwnRef[i] = INVALID_ENT_REFERENCE;
		s_iGivenRef[i] = INVALID_ENT_REFERENCE;
		s_bStreak[i] = false;
		s_iStrange[i] = -1;
		s_iPartCount[i] = 0;
	}
}

/** The weapon in the slot as a reference, 0 for none. */
static int Weapons_InSlot(int client, int slot)
{
	int weapon = GetPlayerWeaponSlot(client, slot);
	return weapon == -1 ? 0 : EntIndexToEntRef(weapon);
}

/** `own`: TF2 gave the player their items just now. Else (upgrades refunded) only our weapons are made again. */
void Weapons_Remember(int client, bool own)
{
	if (own)
	{
		Counters_ForgetWeapons(client);
	}
	for (int slot = 0; slot < TF2L_SLOTS; slot++)
	{
		int i = client * TF2L_SLOTS + slot;
		int now = Weapons_InSlot(client, slot);
		s_iOwnRef[i] = own || (now != 0 && now == s_iGivenRef[i]) ? now : INVALID_ENT_REFERENCE;
		if (own)
		{
			Charge_Keep(client, EntRefToEntIndex(s_iGivenRef[i]));
			s_iGivenRef[i] = INVALID_ENT_REFERENCE;
			s_bStreak[i] = false;
			s_iStrange[i] = -1;
			s_iPartCount[i] = 0;
		}
	}
}

/** TF2's weapon still stands in the slot, and the player does not want their own there. */
bool Weapons_IsOpen(int client, int slot, int ownSlots)
{
	return Tf2L_FillsSlot(slot, ownSlots) && s_iOwnRef[client * TF2L_SLOTS + slot] == Weapons_InSlot(client, slot);
}

/** The weapon in the slot is one of the loadout. */
bool Weapons_IsOurs(int client, int slot)
{
	int weapon = EntRefToEntIndex(s_iGivenRef[client * TF2L_SLOTS + slot]);
	return weapon > MaxClients && weapon == GetPlayerWeaponSlot(client, slot);
}

/** Something of the loadout still stands in one of the player's slots. */
bool Weapons_HasAny(int client)
{
	for (int slot = 0; slot < TF2L_SLOTS; slot++)
	{
		if (EntRefToEntIndex(s_iGivenRef[client * TF2L_SLOTS + slot]) > MaxClients)
		{
			return true;
		}
	}
	return false;
}

bool Weapons_HasKillstreak(int client, int weapon)
{
	if (!Tf2L_IsHuman(client) || weapon <= MaxClients)
	{
		return false;
	}
	for (int slot = 0; slot < TF2L_SLOTS; slot++)
	{
		int i = client * TF2L_SLOTS + slot;
		if (s_bStreak[i] && EntRefToEntIndex(s_iGivenRef[i]) == weapon)
		{
			return true;
		}
	}
	return false;
}

/**
 * A kill with the weapon of this item number (#1886): when it is a Strange one of the player's loadout, its counter goes
 * up. A rocket can still hit after their death, when TF2 took the weapon already. The kill of a sentry gun is none of the
 * wrench or Wrangler (false): it has a counter of its own (Events_OnDeath), only the parts count it.
 */
bool Weapons_StrangeKill(int client, int defindex)
{
	int i = Weapons_StrangeSlot(client, defindex);
	if (i == -1)
	{
		return false;
	}
	Kills_CountParts(client, i);
	if (Kills_IsSentry())
	{
		return false;
	}
	int slot = i - client * TF2L_SLOTS;
	int kills = Counts_Add(client, defindex, TF2L_KILLS, 1);
	Counters_ShowPlace(client, slot);
	if (Counters_RanksKills(client, slot))
	{
		Counts_TellRank(client, defindex, Counters_Main(client, slot), kills, 1);
	}
	return true;
}

/** Where (client * TF2L_SLOTS + slot) the player's Strange weapon of this item number is, -1 for none. */
int Weapons_StrangeSlot(int client, int defindex)
{
	if (!Tf2L_IsHuman(client) || defindex < 0)
	{
		return -1;
	}
	for (int slot = 0; slot < TF2L_SLOTS; slot++)
	{
		int i = client * TF2L_SLOTS + slot;
		int weapon = EntRefToEntIndex(s_iGivenRef[i]);
		if (s_iStrange[i] == defindex && (weapon > MaxClients || !IsPlayerAlive(client)))
		{
			return i;
		}
	}
	return -1;
}

/** The same for the weapon itself (or the shield or boots); -1 when it is not a Strange one of the player's loadout. */
int Weapons_StrangeOf(int client, int weapon)
{
	for (int slot = 0; weapon > MaxClients && slot < TF2L_SLOTS; slot++)
	{
		int i = client * TF2L_SLOTS + slot;
		if (s_iStrange[i] != -1 && EntRefToEntIndex(s_iGivenRef[i]) == weapon)
		{
			return i;
		}
	}
	return -1;
}

/** Item number of the Strange weapon at `i` (Weapons_StrangeSlot, Weapons_StrangeOf). */
int Weapons_StrangeItem(int i)
{
	return s_iStrange[i];
}

/** How many Strange Parts it has, and what one of them counts. */
int Weapons_PartCount(int i)
{
	return s_iPartCount[i];
}

int Weapons_PartType(int i, int part)
{
	return s_iPartTypes[i][part];
}

bool Weapons_HasPart(int i, int type)
{
	for (int part = 0; part < s_iPartCount[i]; part++)
	{
		if (s_iPartTypes[i][part] == type)
		{
			return true;
		}
	}
	return false;
}

/** The newest counts go on the parts of the player's Strange weapons. */
void Weapons_ShowParts(int client)
{
	if (!g_bAttrib || !Tf2L_IsHuman(client))
	{
		return;
	}
	for (int slot = 0; slot < TF2L_SLOTS; slot++)
	{
		int i = client * TF2L_SLOTS + slot;
		int weapon = EntRefToEntIndex(s_iGivenRef[i]);
		if (s_iStrange[i] != -1 && weapon > MaxClients)
		{
			Items_ShowParts(client, weapon, s_iStrange[i]);
		}
	}
}

/** The loadout's weapons for this class; what was given goes on `list`. */
void Weapons_Give(int client, TFClassType cls, PvpOff off, char[] list, int maxlen)
{
	int active;
	int out = Weapons_SlotInHands(client, active);
	int ownSlots = TitanOwnWeapon_Slots(client);
	int count = Worn_Count(client);
	for (int i = 0; i < count; i++)
	{
		Tf2Item item;
		Worn_Get(client, i, item);
		if (item.classType != view_as<int>(cls) || !Tf2L_IsWeapon(item.slot) || !Tf2L_GivesIn(item.slot, off))
		{
			continue;
		}
		int place = TF2Econ_GetItemLoadoutSlot(item.defindex, cls);
		int slot = Tf2L_WeaponSlot(item.classType, place);
		if (slot == -1)
		{
			slot = Tf2L_DressSlot(item.classType, place);
			if (Tf2L_FillsSlot(slot, ownSlots) && s_iOwnRef[client * TF2L_SLOTS + slot] == Weapons_InSlot(client, slot)
				&& Weapons_Dress(client, slot, item))
			{
				Give_AddName(list, maxlen, item.defindex, GetPlayerWeaponSlot(client, slot));
			}
			continue;
		}
		if (!Tf2L_FillsSlot(slot, ownSlots) || s_iOwnRef[client * TF2L_SLOTS + slot] != Weapons_InSlot(client, slot)
			|| (slot == 4 && TF2_IsPlayerInCondition(client, TFCond_Cloaked)))
		{
			continue;
		}
		if (Weapons_Put(client, slot, cls, item))
		{
			Give_AddName(list, maxlen, item.defindex, EntRefToEntIndex(s_iGivenRef[client * TF2L_SLOTS + slot]));
		}
	}
	Weapons_BackInHands(client, active, out);
}

/** The slot of the weapon in the player's hands, -1 for none of ours to fill. `active`: that weapon. */
int Weapons_SlotInHands(int client, int &active)
{
	active = GetEntPropEnt(client, Prop_Send, "m_hActiveWeapon");
	int out = -1;
	for (int slot = 0; slot < TF2L_SLOTS; slot++)
	{
		if (active != -1 && GetPlayerWeaponSlot(client, slot) == active)
		{
			out = slot;
		}
	}
	return out;
}

/** After a change: the weapon that now stands in the slot they had in their hands (Weapons_SlotInHands). */
void Weapons_BackInHands(int client, int active, int out)
{
	if (out == -1 || GetPlayerWeaponSlot(client, out) == active)
	{
		return;
	}
	// The weapon in their hands was replaced; by boots or a shield: the first weapon they have.
	for (int slot = 0; slot <= 2 && GetPlayerWeaponSlot(client, out) == -1; slot++)
	{
		out = slot;
	}
	Titan_SwitchToSlot(client, out);
}

/**
 * A Strange Sapper or Construction PDA: the player's own one gets its number, quality and counts. A new one would lose
 * what TF2 ties to it (their buildings, the upgrades of MvM). In MvM the number stays too: the upgrades are bought for it.
 */
static bool Weapons_Dress(int client, int slot, const Tf2Item item)
{
	int entity = GetPlayerWeaponSlot(client, slot);
	char has[64], wants[64];
	if (entity == -1 || item.counterCount == 0 || !GetEntityClassname(entity, has, sizeof(has)) || (!StrEqual(has, "tf_weapon_builder")
		&& !StrEqual(has, "tf_weapon_sapper") && !StrEqual(has, "tf_weapon_pda_engineer_build")))
	{
		return false;
	}
	SetEntProp(entity, Prop_Send, "m_iEntityQuality", Tf2L_Quality(item.quality, item.unusual));
	if (!Titan_IsMvM())
	{
		if (TF2Econ_GetItemClassName(item.defindex, wants, sizeof(wants)) && StrEqual(has, wants))
		{
			SetEntProp(entity, Prop_Send, "m_iItemDefinitionIndex", item.defindex);
		}
		SetEntProp(entity, Prop_Send, "m_iEntityLevel", Tf2L_Level(item.quality));
		SetEntProp(entity, Prop_Send, "m_iItemIDHigh", 0);
		SetEntProp(entity, Prop_Send, "m_iItemIDLow", 0);
	}
	Items_SetCounters(entity, item);
	Counters_Put(client, slot, entity, item, true);
	return true;
}

/** Weapons_Put can make this item. */
bool Weapons_CanMake(int defindex)
{
	char classname[64];
	return TF2Econ_GetItemClassName(defindex, classname, sizeof(classname)) && Weapons_IsMakeable(classname);
}

static bool Weapons_IsMakeable(const char[] classname)
{
	if (StrContains(classname, "tf_wearable") == 0)
	{
		return g_hSDKEquipWearable != null;
	}
	return StrContains(classname, "tf_weapon_") == 0 && !StrEqual(classname, "tf_weapon_builder")
		&& !StrEqual(classname, "tf_weapon_sapper");
}

/** One item in its slot, in place of what is there. */
bool Weapons_Put(int client, int slot, TFClassType cls, const Tf2Item item)
{
	char classname[64];
	if (!TF2Econ_GetItemClassName(item.defindex, classname, sizeof(classname)))
	{
		return false;
	}
	// Changes a name that depends on the class (a shotgun). False only says that this one does not.
	TF2Econ_TranslateWeaponEntForClass(classname, sizeof(classname), cls);
	if (!Weapons_IsMakeable(classname))
	{
		return false;
	}
	bool worn = StrContains(classname, "tf_wearable") == 0;
	int own = GetPlayerWeaponSlot(client, slot);
	bool full = worn || Weapons_IsFull(client, own);
	int clip = own != -1 && HasEntProp(own, Prop_Send, "m_iClip1") ? GetEntProp(own, Prop_Send, "m_iClip1") : -1;
	float charge = own != -1 && HasEntProp(own, Prop_Send, "m_flChargeLevel") ? GetEntPropFloat(own, Prop_Send, "m_flChargeLevel") : 0.0;
	int weapon = Items_Create(client, classname, item);
	if (weapon == -1)
	{
		return false;
	}
	if (HasEntProp(weapon, Prop_Send, "m_flChargeLevel"))
	{
		charge = Charge_Take(client, item.defindex, charge);
	}
	Items_SetLook(weapon, item);
	Wrench_Before(client, slot);
	Weapons_ClearSlot(client, slot);
	int i = client * TF2L_SLOTS + slot;
	s_iGivenRef[i] = EntIndexToEntRef(weapon);
	s_bStreak[i] = item.killstreak > 0;
	Counters_Put(client, slot, weapon, item);
	s_iStrange[i] = Tf2L_CountsKills(item.quality, item.slot) ? item.defindex : -1;
	s_iPartCount[i] = s_iStrange[i] == -1 ? 0 : item.partCount;
	for (int part = 0; part < s_iPartCount[i]; part++)
	{
		s_iPartTypes[i][part] = item.partTypes[part];
	}
	if (worn)
	{
		SDKCall(g_hSDKEquipWearable, client, weapon);
		Items_SetParts(weapon, item);
		return true;
	}
	EquipPlayerWeapon(client, weapon);
	Wrench_After(client, slot);
	// TF2 may have put upgrades bought for this item number on it already (#1647): back to its own look, so
	// TitanMvm_Carry puts each on once.
	TF2Attrib_RemoveAll(weapon);
	Items_SetLook(weapon, item);
	TitanX1000_Boost(client, weapon);   // #1601
	if (TitanMvm_Carry(client, weapon)) // #1647, after the x1000 stats: an upgrade goes on top of them
	{
		Worn_OnUpgraded(client);
	}
	Items_SetParts(weapon, item);       // #1911, last: only with room for them
	if (charge > 0.0 && HasEntProp(weapon, Prop_Send, "m_flChargeLevel"))
	{
		SetEntPropFloat(weapon, Prop_Send, "m_flChargeLevel", charge);
	}
	if (item.custom > 0)
	{
		Custom_Refill(client, weapon, full);
	}
	Weapons_Fill(client, weapon, full, clip);
	return true;
}

/** Full ammo when the player's own weapon was full, else no more in the clip than that one had. */
static void Weapons_Fill(int client, int weapon, bool full, int clip)
{
	if (!full)
	{
		if (clip >= 0 && GetEntProp(weapon, Prop_Send, "m_iClip1") > clip)
		{
			SetEntProp(weapon, Prop_Send, "m_iClip1", clip);
		}
		return;
	}
	int type = GetEntProp(weapon, Prop_Send, "m_iPrimaryAmmoType");
	if (type >= 0)
	{
		GivePlayerAmmo(client, 999, type, true);
	}
}

/** No more ammo goes in for this weapon: TF2 just filled it. A slot without a weapon counts as full. */
static bool Weapons_IsFull(int client, int weapon)
{
	int type = weapon == -1 ? -1 : GetEntProp(weapon, Prop_Send, "m_iPrimaryAmmoType");
	if (type < 0)
	{
		return true;
	}
	int before = GetEntProp(client, Prop_Send, "m_iAmmo", _, type);
	if (GivePlayerAmmo(client, 999, type, true) <= 0)
	{
		return true;
	}
	SetEntProp(client, Prop_Send, "m_iAmmo", before, _, type);
	// x1000 stats raise what a weapon holds after TF2 filled it.
	return Tf2L_IsOn("tf2x1000_enabled");
}

/** The weapon of the slot goes, and the boots, shield or backpack worn in it (as TitanFound_ClearSlot). */
static void Weapons_ClearSlot(int client, int slot)
{
	int active = GetEntPropEnt(client, Prop_Send, "m_hActiveWeapon");
	if (active > MaxClients && GetPlayerWeaponSlot(client, slot) == active)
	{
		// A spinning minigun and a sniper's zoom slow the player down.
		TF2_RemoveCondition(client, TFCond_Slowed);
		TF2_RemoveCondition(client, TFCond_Zoomed);
	}
	TF2_RemoveWeaponSlot(client, slot);
	int worn[8];
	int count = 0;
	int entity = -1;
	while (count < sizeof(worn) && (entity = FindEntityByClassname(entity, "tf_wearable*")) != -1)
	{
		if (HasEntProp(entity, Prop_Send, "m_iItemDefinitionIndex") && GetEntPropEnt(entity, Prop_Send, "m_hOwnerEntity") == client
			&& TitanFound_WornSlot(GetEntProp(entity, Prop_Send, "m_iItemDefinitionIndex")) == slot)
		{
			worn[count++] = entity;
		}
	}
	for (int i = 0; i < count; i++)
	{
		TF2_RemoveCondition(client, TFCond_Charging);
		TF2_RemoveWearable(client, worn[i]);
	}
}

/* --------------------------------- drops ---------------------------------- */

/** A weapon of ours on the ground (a death) goes away: nobody picks up what no backpack has. */
void Weapons_OnEntityCreated(int entity, const char[] classname)
{
	if (StrEqual(classname, "tf_dropped_weapon"))
	{
		SDKHook(entity, SDKHook_SpawnPost, Weapons_OnDropSpawned);
	}
}

public void Weapons_OnDropSpawned(int entity)
{
	RequestFrame(Weapons_CheckDrop, EntIndexToEntRef(entity));
}

public void Weapons_CheckDrop(any ref)
{
	int entity = EntRefToEntIndex(ref);
	if (entity > MaxClients && Tf2L_IsOurDrop(GetEntProp(entity, Prop_Send, "m_iEntityQuality"),
		GetEntProp(entity, Prop_Send, "m_iEntityLevel"), GetEntProp(entity, Prop_Send, "m_iAccountID"),
		GetEntProp(entity, Prop_Send, "m_iItemIDLow"), GetEntProp(entity, Prop_Send, "m_iItemIDHigh")))
	{
		RemoveEntity(entity);
	}
}
