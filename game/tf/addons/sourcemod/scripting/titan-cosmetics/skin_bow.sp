// titan-cosmetics: the Huntsman, its Festive version and the Fortified Compound
// in gold in first person under the Golden skin (titantf/titan#1659).
//
// TF2 draws these three the other way round in first person (`flip_viewmodel`),
// and only the weapon itself, not a copy over it: of our copy (skin_copy.sp) the
// player saw the inside alone, which the bow hides. So the bow itself has to be
// gold there. A player's game reads the material of an item once, when the item
// first arrives, and keeps it. So a new bow goes out as a Golden Wrench and is a
// bow again a moment later: same entity, stats, arrows and kill icon, and the
// arrow on it is gold too. Until then it can not shoot and is not drawn.
//
// A bow that is out already can only be made again: TF2 gives the loadout anew,
// with the health and ammo the player has. That happens once when the skin goes
// on or off, never while the player holds a weapon found in the fight.
// A player whose game missed that moment sees the plain bow, as before.
//
// Robots need none of this: nobody sees their first person view.

#include <titan/letgo>

/** What a new bow goes out as: the Golden Wrench brings its metal along. */
#define SKIN_BOW_GOLD_ITEM TITAN_SKIN_COPY_ITEM
/** How long: every player's game has the bow by then. */
#define SKIN_BOW_SECONDS 0.25
#define SKIN_BOW_LOOK_SECONDS 0.5
/** A bow is made again after this many looks that found it wrong, and at most once in this time. */
#define SKIN_BOW_LOOKS 2
#define SKIN_BOW_RETRY 10.0

// Optional (Globals_MarkOptional): the weapons found in the fight, by slot.
native int TitanRobotWeapons_HeldSlots(int client);
native int TitanLegends_HeldSlots(int client);

/** The bow that went out in gold, and the one that is still a wrench, with its own item number. */
static int s_iGoldBow[MAXPLAYERS + 1] = { INVALID_ENT_REFERENCE, ... };
static int s_iBow[MAXPLAYERS + 1] = { INVALID_ENT_REFERENCE, ... };
static int s_iBowItem[MAXPLAYERS + 1];
static int s_iWrong[MAXPLAYERS + 1];
static bool s_bLoggedBow[MAXPLAYERS + 1];
static float s_fMade[MAXPLAYERS + 1];

void SkinBow_Init()
{
	CreateTimer(SKIN_BOW_LOOK_SECONDS, Timer_SkinBowLook, _, TIMER_REPEAT);
}

void SkinBow_Reset(int client)
{
	s_iGoldBow[client] = INVALID_ENT_REFERENCE;
	s_iBow[client] = INVALID_ENT_REFERENCE;
	s_iWrong[client] = 0;
	s_bLoggedBow[client] = false;
	s_fMade[client] = 0.0;
}

/** A plugin reload may not leave a wrench behind. */
void SkinBow_OnPluginEnd()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		SkinBow_Back(client);
	}
}

/** The items TF2 draws the other way round (items_game.txt, all of them). */
static bool SkinBow_IsItem(int item)
{
	return item == 56 || item == 1005 || item == 1092;
}

void SkinBow_OnCreated(int entity, const char[] classname)
{
	if (StrEqual(classname, "tf_weapon_compound_bow"))
	{
		SDKHook(entity, SDKHook_SetTransmit, SkinBow_OnFirstSend);
	}
}

/** Just before anyone gets the new bow, and after the game and other plugins are done giving it. */
public Action SkinBow_OnFirstSend(int bow, int viewer)
{
	SDKUnhook(bow, SDKHook_SetTransmit, SkinBow_OnFirstSend);
	int client = GetEntPropEnt(bow, Prop_Send, "m_hOwnerEntity");
	if (Cosmetics_IsHuman(client) && IsPlayerAlive(client) && SkinBow_Wants(client))
	{
		SkinBow_Dress(client, bow);
	}
	return Plugin_Continue;
}

/** The player chose Golden for this class and lets skins cover weapons. A cloak or taunt changes nothing here. */
static bool SkinBow_Wants(int client)
{
	return SkinWeapons_On(client) && Skin_Statue(g_sSkinLive[client]) == STATUE_GOLD && SkinApply_Allowed(client);
}

static void SkinBow_Dress(int client, int bow)
{
	int item = GetEntProp(bow, Prop_Send, "m_iItemDefinitionIndex");
	if (!SkinBow_IsItem(item))
	{
		return;
	}
	SkinBow_Back(client);
	s_iBow[client] = EntIndexToEntRef(bow);
	s_iGoldBow[client] = s_iBow[client];
	s_iBowItem[client] = item;
	// The flag keeps the player's game from building the bow in the hands while it is a wrench: it would keep the wrench's side.
	SetEntProp(bow, Prop_Send, "m_bBeingRepurposedForTaunt", 1);
	SetEntProp(bow, Prop_Send, "m_iItemDefinitionIndex", SKIN_BOW_GOLD_ITEM);
	float ready = GetGameTime() + SKIN_BOW_SECONDS;
	if (GetEntPropFloat(bow, Prop_Send, "m_flNextPrimaryAttack") < ready)
	{
		SetEntPropFloat(bow, Prop_Send, "m_flNextPrimaryAttack", ready);
	}
	SDKHook(client, SDKHook_OnTakeDamageAlive, SkinBow_OnHurt);
	CreateTimer(SKIN_BOW_SECONDS, Timer_SkinBowBack, s_iBow[client], TIMER_FLAG_NO_MAPCHANGE);
}

public Action Timer_SkinBowBack(Handle timer, int ref)
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (s_iBow[client] == ref)
		{
			SkinBow_Back(client);
		}
	}
	return Plugin_Stop;
}

/** A hit that kills: the player drops a bow, not a wrench. */
public Action SkinBow_OnHurt(int victim, int &attacker, int &inflictor, float &damage, int &damagetype, int &weapon, float damageForce[3], float damagePosition[3], int damagecustom)
{
	if (damage >= float(GetClientHealth(victim)))
	{
		SkinBow_Back(victim);
	}
	return Plugin_Continue;
}

/** The wrench is a bow again. */
static void SkinBow_Back(int client)
{
	if (s_iBow[client] == INVALID_ENT_REFERENCE)
	{
		return;
	}
	int bow = EntRefToEntIndex(s_iBow[client]);
	s_iBow[client] = INVALID_ENT_REFERENCE;
	if (IsClientInGame(client))
	{
		SDKUnhook(client, SDKHook_OnTakeDamageAlive, SkinBow_OnHurt);
	}
	if (bow <= MaxClients || !IsValidEntity(bow))
	{
		return;
	}
	SetEntProp(bow, Prop_Send, "m_iItemDefinitionIndex", s_iBowItem[client]);
	SetEntProp(bow, Prop_Send, "m_bBeingRepurposedForTaunt", 0);
	if (!s_bLoggedBow[client])
	{
		s_bLoggedBow[client] = true;
		LogMessage("Golden skin: a player's bow went out in gold metal and is item %d again.", s_iBowItem[client]);
	}
	if (g_bAttrib)
	{
		// Both sides asked for the stats of a wrench meanwhile.
		TF2Attrib_ClearCache(bow);
	}
}

/** The player's bow, or -1; not one that nobody has got yet or that is a wrench now. */
static int SkinBow_Of(int client)
{
	int bow = GetPlayerWeaponSlot(client, 0);
	return Titan_IsValidEnt(bow) && SkinBow_IsItem(GetEntProp(bow, Prop_Send, "m_iItemDefinitionIndex")) ? bow : -1;
}

/** A bow that went out before the skin was put on, or that is still gold after it came off, is made again. */
public Action Timer_SkinBowLook(Handle timer)
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!Cosmetics_IsHuman(client) || !IsPlayerAlive(client) || TF2_GetPlayerClass(client) != TFClass_Sniper)
		{
			continue;
		}
		int bow = SkinBow_Of(client);
		bool gold = bow != -1 && s_iGoldBow[client] == EntIndexToEntRef(bow);
		if (bow == -1 || gold == SkinBow_Wants(client))
		{
			s_iWrong[client] = 0;
		}
		else if (++s_iWrong[client] >= SKIN_BOW_LOOKS && SkinBow_CanMake(client))
		{
			s_iWrong[client] = 0;
			s_fMade[client] = GetGameTime();
			TitanLetGo_Restore(client, bow, false);
			LogMessage("Golden skin: a player's bow was made again, %s.", gold ? "plain" : "gold in first person");
		}
	}
	return Plugin_Continue;
}

/** Not in a taunt or the upgrade station, not with a weapon found in the fight, and not again and again. */
static bool SkinBow_CanMake(int client)
{
	return (s_fMade[client] == 0.0 || GetGameTime() - s_fMade[client] >= SKIN_BOW_RETRY)
		&& !TF2_IsPlayerInCondition(client, TFCond_Taunting) && GetEntProp(client, Prop_Send, "m_bInUpgradeZone") == 0
		&& (GetFeatureStatus(FeatureType_Native, "TitanRobotWeapons_HeldSlots") != FeatureStatus_Available || TitanRobotWeapons_HeldSlots(client) == 0)
		&& (GetFeatureStatus(FeatureType_Native, "TitanLegends_HeldSlots") != FeatureStatus_Available || TitanLegends_HeldSlots(client) == 0);
}

/** The player's bow went out in gold, so it is gold in first person: the copy is not (the log). */
bool SkinBow_IsGold(int client, int weapon)
{
	return s_iGoldBow[client] == EntIndexToEntRef(weapon);
}

/** `weapon` is one of the three that a copy can not cover in first person. */
bool SkinBow_Is(int weapon)
{
	return SkinBow_IsItem(GetEntProp(weapon, Prop_Send, "m_iItemDefinitionIndex"));
}
