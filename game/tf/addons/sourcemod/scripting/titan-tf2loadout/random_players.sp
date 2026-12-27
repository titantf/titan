// titan-tf2loadout: the random loadout event (#212) for one player: when they
// can get a change, the weapons, and what stays of their health, ammo, metal,
// cloak and UberCharge. The switch and the clock are in random.sp.

native int TitanRobotWeapons_HeldSlots(int client);
native int TitanLegends_HeldSlots(int client);
native void TitanRobotWeapons_KeepAmmo(int client);
native void TitanLegends_KeepAmmo(int client);

/** Health and ammo are put right after every plugin gave its weapons (titan-legends: 0.2 s). */
#define RAND_SETTLE 0.5

/* TF2 gives them their items because of a change. */
static bool s_bGiving[MAXPLAYERS + 1];
/* What they had before a change, until RAND_SETTLE after it. */
static Handle s_hSettle[MAXPLAYERS + 1];
static int s_iHealth[MAXPLAYERS + 1];
static int s_iMost[MAXPLAYERS + 1];
static bool s_bCapped[MAXPLAYERS + 1];
/* Reserve ammo of types 1 and 2 (primary, secondary), and the most of each. */
static bool s_bAmmo[MAXPLAYERS + 1];
static int s_iAmmo[MAXPLAYERS + 1][3];
static int s_iAmmoMost[MAXPLAYERS + 1][3];

void Random_MarkOptional()
{
	MarkNativeAsOptional("TitanRobotWeapons_HeldSlots");
	MarkNativeAsOptional("TitanLegends_HeldSlots");
	MarkNativeAsOptional("TitanRobotWeapons_KeepAmmo");
	MarkNativeAsOptional("TitanLegends_KeepAmmo");
}

/** Forget what they had before a change. `mapEnd`: SourceMod ends the timer itself. */
void Random_DropNote(int client, bool mapEnd = false)
{
	if (mapEnd)
	{
		s_hSettle[client] = null;
	}
	delete s_hSettle[client];
	s_bAmmo[client] = false;
}

/** A player on a team with a class. */
bool Random_Plays(int client)
{
	return Tf2L_IsHuman(client) && GetClientTeam(client) > 1 && TF2_GetPlayerClass(client) != TFClass_Unknown;
}

/** A change now would break off what they do, or give weapons to the losers of a round. */
bool Random_IsBusy(int client)
{
	static const TFCond conditions[] = {
		TFCond_Taunting, TFCond_Cloaked, TFCond_CloakFlicker, TFCond_DeadRingered, TFCond_Charging, TFCond_Parachute,
		TFCond_HalloweenKart, TFCond_HalloweenGhostMode, TFCond_HalloweenThriller
	};
	for (int i = 0; i < sizeof(conditions); i++)
	{
		if (TF2_IsPlayerInCondition(client, conditions[i]))
		{
			return true;
		}
	}
	if (GameRules_GetRoundState() == RoundState_TeamWin
		|| (HasEntProp(client, Prop_Send, "m_bCarryingObject") && GetEntProp(client, Prop_Send, "m_bCarryingObject") != 0))
	{
		return true;
	}
	int medigun = GetPlayerWeaponSlot(client, 1);
	return medigun != -1 && HasEntProp(medigun, Prop_Send, "m_bChargeRelease") && GetEntProp(medigun, Prop_Send, "m_bChargeRelease") != 0;
}

/** The event fills this slot: not one with a found or Legend's weapon, nor an Engineer's Gunslinger. */
bool Random_IsOpen(int client, int slot)
{
	int held = 0;
	if (GetFeatureStatus(FeatureType_Native, "TitanRobotWeapons_HeldSlots") == FeatureStatus_Available)
	{
		held |= TitanRobotWeapons_HeldSlots(client);
	}
	if (GetFeatureStatus(FeatureType_Native, "TitanLegends_HeldSlots") == FeatureStatus_Available)
	{
		held |= TitanLegends_HeldSlots(client);
	}
	if ((held & Tf2L_SlotBit(slot)) != 0 || !Tf2L_GivesIn(Rand_SlotKind(slot), Tf2L_OffNow()))
	{
		return false;
	}
	int weapon = GetPlayerWeaponSlot(client, slot);
	return slot != 2 || weapon == -1 || GetEntProp(weapon, Prop_Send, "m_iItemDefinitionIndex") != RAND_GUNSLINGER;
}

void Random_AddName(char[] names, int maxlen, int defindex)
{
	char name[64];
	Rand_Name(defindex, name, sizeof(name));
	int length = strlen(names);
	FormatEx(names[length], maxlen - length, "%s%s", length > 0 ? ", " : "", name);
}

/** The change for one player, now or at a later tick. */
void Random_Serve(int client)
{
	if (!Random_Plays(client) || !IsPlayerAlive(client))
	{
		g_bRandWait[client] = false; // they get the weapons when they spawn
		return;
	}
	if (!Give_Fits(client, Tf2L_OffNow()) || Random_IsBusy(client))
	{
		return;
	}
	if (!g_bRandHas[client])
	{
		// The weapons they kept from MvM or of their TF2 loadout go first, each by its own
		// plugin; Timer_Give puts the event's on.
		Random_GiveOwn(client);
		g_bRandWait[client] = false;
		return;
	}
	char list[512];
	Random_Note(client, false);
	Random_Give(client, TF2_GetPlayerClass(client), Tf2L_OffNow(), list, sizeof(list));
	if (list[0] != '\0')
	{
		Give_Tell(client);
	}
}

/** The event is over: own weapons for everybody alive who still has its weapons. True while someone waits. */
bool Random_PutBack()
{
	bool waits = false;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!g_bRandHas[client])
		{
			continue;
		}
		if (!Tf2L_IsHuman(client) || !IsPlayerAlive(client))
		{
			g_bRandHas[client] = false;
		}
		else if (!Give_Fits(client, Tf2L_OffNow()) || Random_IsBusy(client))
		{
			waits = true;
		}
		else
		{
			Random_GiveOwn(client);
			g_bRandHas[client] = false;
		}
	}
	return waits;
}

/** TF2 gives the player their own items, with no more health, ammo, metal or cloak than they had. */
static void Random_GiveOwn(int client)
{
	Random_Note(client, true);
	Random_Regenerate(client);
}

void Random_Regenerate(int client)
{
	int medigun = GetPlayerWeaponSlot(client, 1);
	float charge = TitanAmmo_HasCharge(medigun) ? GetEntPropFloat(medigun, Prop_Send, "m_flChargeLevel") : 0.0;
	if (GetFeatureStatus(FeatureType_Native, "TitanRobotWeapons_KeepAmmo") == FeatureStatus_Available)
	{
		TitanRobotWeapons_KeepAmmo(client);
	}
	if (GetFeatureStatus(FeatureType_Native, "TitanLegends_KeepAmmo") == FeatureStatus_Available)
	{
		TitanLegends_KeepAmmo(client);
	}
	int active = GetEntPropEnt(client, Prop_Send, "m_hActiveWeapon");
	s_bGiving[client] = true;
	TitanLetGo_Restore(client, active == -1 ? 0 : active, false);
	s_bGiving[client] = false;
	TitanAmmo_ForgetKept(client);
	medigun = GetPlayerWeaponSlot(client, 1);
	if (charge > 0.0 && TitanAmmo_HasCharge(medigun))
	{
		SetEntPropFloat(medigun, Prop_Send, "m_flChargeLevel", charge);
	}
}

/** TF2 gave them their items (post_inventory_application): Timer_Give comes next, and a resupply refills. */
void Random_OnInventory(int client)
{
	g_bRandHas[client] = false;
	g_bRandWait[client] = false;
	if (!s_bGiving[client])
	{
		Random_DropNote(client);
	}
}

/** The event's weapons for this class, in place of what stands there; what was given goes on `list`. */
void Random_Give(int client, TFClassType cls, PvpOff off, char[] list, int maxlen)
{
	g_bRandHas[client] = true;
	g_bRandWait[client] = Random_IsBusy(client);
	if (g_bRandWait[client])
	{
		return;
	}
	int active;
	int out = Weapons_SlotInHands(client, active);
	int metal = GetEntProp(client, Prop_Send, "m_iAmmo", _, TITAN_LETGO_METAL);
	char names[160];
	for (int slot = 0; slot < TF2L_SLOTS; slot++)
	{
		int defindex = g_iRandSet[view_as<int>(cls) * TF2L_SLOTS + slot];
		if (defindex == 0 || !Tf2L_GivesIn(Rand_SlotKind(slot), off) || !Random_IsOpen(client, slot)
			|| Tf2L_WeaponSlot(view_as<int>(cls), TF2Econ_GetItemLoadoutSlot(defindex, cls)) != slot)
		{
			continue;
		}
		Tf2Item item;
		item.classType = view_as<int>(cls);
		item.slot = Rand_SlotKind(slot);
		item.defindex = defindex;
		item.style = -1;
		item.quality = -1;
		if (Weapons_Put(client, slot, cls, item))
		{
			Give_AddName(list, maxlen, defindex);
			Random_AddName(names, sizeof(names), defindex);
			Random_FillThrown(client, GetPlayerWeaponSlot(client, slot));
			if (slot == 4 && HasEntProp(client, Prop_Send, "m_bFeignDeathReady"))
			{
				SetEntProp(client, Prop_Send, "m_bFeignDeathReady", 0); // a Dead Ringer that was held up
			}
		}
	}
	SetEntProp(client, Prop_Send, "m_iAmmo", metal, _, TITAN_LETGO_METAL);
	Random_SettleAmmo(client);
	Weapons_BackInHands(client, active, out);
	int told = g_iRandRound * RAND_CLASSES + view_as<int>(cls);
	if (names[0] != '\0' && g_iRandTold[client] != told)
	{
		g_iRandTold[client] = told;
		Titan_PrintPlain(client, "Your random weapons: %s.", names);
	}
}

/* ----------------------------- health and ammo ---------------------------- */

/** Something to throw, eat or drink (ammo types 4 and up) comes with one: TF2 only recharges one that was used. */
static void Random_FillThrown(int client, int weapon)
{
	if (weapon == -1)
	{
		return;
	}
	int types[2];
	types[0] = GetEntProp(weapon, Prop_Send, "m_iPrimaryAmmoType");
	types[1] = GetEntProp(weapon, Prop_Send, "m_iSecondaryAmmoType");
	for (int i = 0; i < sizeof(types); i++)
	{
		if (types[i] > TITAN_LETGO_METAL && GetEntProp(client, Prop_Send, "m_iAmmo", _, types[i]) <= 0)
		{
			GivePlayerAmmo(client, 1, types[i], true);
		}
	}
}

/** Remember the player's health and reserve ammo before a change. One that is still pending counts from its start. */
static void Random_Note(int client, bool capped)
{
	if (s_hSettle[client] != null)
	{
		s_bCapped[client] = s_bCapped[client] || capped;
		return;
	}
	s_iHealth[client] = GetClientHealth(client);
	s_iMost[client] = Random_MostHealth(client);
	s_bCapped[client] = capped;
	for (int type = 1; type <= 2; type++)
	{
		s_iAmmo[client][type] = GetEntProp(client, Prop_Send, "m_iAmmo", _, type);
		s_iAmmoMost[client][type] = Random_MostAmmo(client, type);
	}
	s_bAmmo[client] = true;
	s_hSettle[client] = CreateTimer(RAND_SETTLE, Random_OnSettle, GetClientUserId(client), TIMER_FLAG_NO_MAPCHANGE);
}

public Action Random_OnSettle(Handle timer, any userId)
{
	for (int i = 1; i <= MaxClients; i++)
	{
		if (s_hSettle[i] != timer)
		{
			continue;
		}
		s_hSettle[i] = null;
		if (GetClientOfUserId(userId) == i && IsClientInGame(i) && IsPlayerAlive(i))
		{
			Random_SettleAmmo(i);
			int now = GetClientHealth(i);
			int health = Rand_Health(s_iHealth[i], s_iMost[i], now, Random_MostHealth(i), s_bCapped[i]);
			if (health != now)
			{
				SetEntityHealth(i, health);
			}
		}
		s_bAmmo[i] = false;
	}
	return Plugin_Stop;
}

/** The same share of reserve ammo as before the change, once per change. */
static void Random_SettleAmmo(int client)
{
	if (!s_bAmmo[client])
	{
		return;
	}
	s_bAmmo[client] = false;
	for (int type = 1; type <= 2; type++)
	{
		int ammo = Rand_Share(s_iAmmo[client][type], s_iAmmoMost[client][type], Random_MostAmmo(client, type));
		SetEntProp(client, Prop_Send, "m_iAmmo", ammo, _, type);
	}
}

/** Full health without overheal, as the scoreboard has it. */
static int Random_MostHealth(int client)
{
	int resource = GetPlayerResourceEntity();
	if (resource > MaxClients && HasEntProp(resource, Prop_Send, "m_iMaxHealth"))
	{
		return GetEntProp(resource, Prop_Send, "m_iMaxHealth", _, client);
	}
	return GetEntProp(client, Prop_Data, "m_iMaxHealth");
}

/** The most reserve ammo TF2 lets the player carry with the weapons they have. */
static int Random_MostAmmo(int client, int type)
{
	int before = GetEntProp(client, Prop_Send, "m_iAmmo", _, type);
	SetEntProp(client, Prop_Send, "m_iAmmo", 0, _, type);
	GivePlayerAmmo(client, 999999, type, true);
	int most = GetEntProp(client, Prop_Send, "m_iAmmo", _, type);
	SetEntProp(client, Prop_Send, "m_iAmmo", before, _, type);
	return most;
}
