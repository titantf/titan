// titan-robotweapons: Titan loadout weapons on every map, not only MvM (#1648).
// They are off in modes with their own weapons, in matches, in Medieval mode, in
// melee-only Sudden Death and in the random loadout event (#212); the player reads why in chat. Where players fight
// players a custom weapon's stats stay within the list in pvp-rules.sp, on x1000
// servers they do not. A weapon a server bans (Machine Attacks) is taken away by
// that server's own plugin, which says why.

#include <titan/weapon-powers>

/* What the player was told in this life: the class and why, 0 for nothing. */
static int s_iPvpTold[MAXPLAYERS + 1];

void Pvp_Start()
{
	HookEvent("player_death", Pvp_OnDeath);
}

public void Pvp_OnDeath(Event event, const char[] name, bool dontBroadcast)
{
	Pvp_ForgetTold(GetClientOfUserId(event.GetInt("userid")));
}

void Pvp_ForgetTold(int client)
{
	s_iPvpTold[client] = 0;
}

/** Whether to tell the player now why they do not get a weapon: once per life and class, not at every resupply. */
bool Pvp_MayTell(int client, int classType, PvpOff off)
{
	return s_iPvpTold[client] != Pvp_ToldKey(classType, off);
}

void Pvp_SetTold(int client, int classType, PvpOff off)
{
	s_iPvpTold[client] = Pvp_ToldKey(classType, off);
}

/** Why the player does not get a weapon they picked for the class they play (#1648). */
void Pvp_TellRefused(int client)
{
	int classType = view_as<int>(TF2_GetPlayerClass(client));
	PvpOff off = Pvp_Off();
	if (!Loadout_Active() || !Pvp_MayTell(client, classType, off))
	{
		return;
	}
	RobotWeaponItem item;
	for (int slot = 0; slot < ROBOTLOADOUT_SLOTS; slot++)
	{
		if (Own_Has(client, slot) || !Loadout_Find(client, slot, item))
		{
			continue;
		}
		if (off != PvpOff_None)
		{
			char reason[64];
			Pvp_Reason(off, reason, sizeof(reason));
			Titan_PrintPlain(client, "Your Game loadout weapons are off here: %s.", reason);
			Pvp_SetTold(client, classType, off);
			return;
		}
		if (Loadout_IsTooStrong(item))
		{
			char painted[TITAN_PAINTED_BYTES];
			TitanRarity_Paint(item.rarity, item.title, painted, sizeof(painted));
			Titan_PrintPlain(client, "%s has x1000 stats, so your Game loadout gives it on x1000 servers only.", painted);
			Pvp_SetTold(client, classType, off);
		}
	}
}

static int Pvp_ToldKey(int classType, PvpOff off)
{
	return classType * 16 + view_as<int>(off);
}

/**
 * Why loadout weapons are off now, PvpOff_None when they are on. titan_robotweapons_loadout 2: on everywhere but in the
 * random loadout event.
 */
PvpOff Pvp_Off()
{
	if (TitanTf2Loadout_RandomRuns())
	{
		return PvpOff_Event;
	}
	if (g_cvLoadout.IntValue == 2)
	{
		return PvpOff_None;
	}
	char mode[64];
	if (GetFeatureStatus(FeatureType_Native, "TitanMode_GetId") == FeatureStatus_Available)
	{
		TitanMode_GetId(mode, sizeof(mode));
	}
	return Pvp_OffFor(Titan_IsMvM(), mode, Pvp_IsOn("mp_tournament"), GameRules_GetProp("m_bPlayingMedieval") != 0,
		Pvp_IsOn("mp_stalemate_meleeonly") && GameRules_GetRoundState() == RoundState_Stalemate);
}

static bool Pvp_IsOn(const char[] convar)
{
	ConVar cv = FindConVar(convar);
	return cv != null && cv.BoolValue;
}

/** The mode is known a moment after the map starts: weapons given before that go when it has its own. */
public void TitanMode_OnChanged(const char[] id, const char[] gamemode)
{
	if (Pvp_Off() == PvpOff_None)
	{
		return;
	}
	if (!Hold_IsOn())
	{
		Lend_AllHome();
	}
	for (int client = 1; client <= MaxClients; client++)
	{
		if (RobotWeapons_IsHuman(client) && IsPlayerAlive(client) && Loadout_HasGiven(client))
		{
			Hold_OwnBack(client, -1, false); // nothing keeps them now (Loadout_Pick)
		}
	}
}

/** Players fight players here with normal weapons, so a custom weapon keeps to the limits. */
static bool Pvp_IsLimited()
{
	return !Titan_IsMvM() && !Pvp_IsOn("tf2x1000_enabled");
}

/**
 * Put a custom weapon's stats on it, and the powers of its robot that its tier
 * gives (titan/weapon-powers, #1657): all of them in MvM and on x1000 servers,
 * the two together within the limits against players.
 */
void Pvp_SetStats(int weapon, const RobotWeaponItem item)
{
	for (int i = 0; i < item.attrCount; i++)
	{
		TF2Attrib_SetByDefIndex(weapon, item.attrs[i], item.values[i]);
	}
	bool powers = TitanPowers_Put(weapon, item.defindex, item.tier, item.robot) > 0;
	if (!Pvp_IsLimited())
	{
		return;
	}
	int listed[TITAN_FOUND_LISTED];
	int attrs[TITAN_FOUND_LISTED];
	float values[TITAN_FOUND_LISTED];
	int total = TF2Attrib_ListDefIndices(weapon, listed);
	int count = 0;
	for (int i = 0; i < total && i < sizeof(listed); i++)
	{
		Address attr = TF2Attrib_GetByDefIndex(weapon, listed[i]);
		if (attr != Address_Null)
		{
			attrs[count] = listed[i];
			values[count++] = TF2Attrib_GetValue(attr);
		}
	}
	count = Pvp_Limit(item.classname, attrs, values, count);
	TF2Attrib_RemoveAll(weapon);
	for (int i = 0; i < count; i++)
	{
		TF2Attrib_SetByDefIndex(weapon, attrs[i], values[i]);
	}
	if (powers)
	{
		TF2Attrib_SetByDefIndex(weapon, TITAN_POWER_IN_HAND, 1.0);
	}
}
