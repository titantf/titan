// titan-consumables: the body of a player boss (#1229): the model and size, the
// attributes, the weapons, and the damage it takes. The state is in
// playerboss_state.sp; playerboss.sp calls everything here only for the boss.

#include "rearm.sp"

#define PLAYERBOSS_DRESS 0.3      // after TF2 and the loadout plugins gave their weapons
#define PLAYERBOSS_HIT_CAP 150.0  // one hit, the limit of the eggs' bosses
#define PLAYERBOSS_BACKSTAB 0.1   // a backstab may take this part of the full health

/** Attributes of a boss: 252 and 329 less knockback and airblast, 69 and 109 no healing from Medics and packs, 400 no Intelligence. */
static const int s_iBossAttribs[] = { 252, 329, 69, 109, 400 };
static const float s_flBossAttribs[] = { 0.4, 0.4, 0.0, 0.0, 1.0 };
/** The melee weapon by row (Headtaker, Merasmus's staff, Saxton Hale's fists): 2 damage, 264 reach, 263 width of the swing, 5 time between swings. */
static const int s_iMeleeAttribs[] = { 2, 264, 263, 5 };
static const float s_flMeleeAttribs[][] = { { 8.0, 2.0, 1.5, 1.25 }, { 2.0, 1.4, 1.2, 1.0 }, { 3.0, 1.3, 1.3, 1.0 } };

static int s_iBossMask = INVALID_ENT_REFERENCE; // Saxton Hale's

/* ---------------------------------- look ---------------------------------- */

void PlayerBoss_SetAttributes(int client, bool on)
{
	if (!g_bAttrib)
	{
		return;
	}
	for (int i = 0; i < sizeof(s_iBossAttribs); i++)
	{
		if (on)
		{
			TF2Attrib_SetByDefIndex(client, s_iBossAttribs[i], s_flBossAttribs[i]);
		}
		else
		{
			TF2Attrib_RemoveByDefIndex(client, s_iBossAttribs[i]);
		}
	}
	if (on)
	{
		TF2Attrib_SetByDefIndex(client, 107, g_flPBossSpeed[g_iPBossRow]);
	}
	else
	{
		TF2Attrib_RemoveByDefIndex(client, 107);
	}
	if (IsPlayerAlive(client))
	{
		TF2_AddCondition(client, TFCond_SpeedBuffAlly, 0.01); // TF2 works out the speed again
	}
}

void PlayerBoss_SetModel(int client, const char[] model)
{
	SetVariantString(model);
	AcceptEntityInput(client, "SetCustomModel");
	SetEntProp(client, Prop_Send, "m_bUseClassAnimations", model[0] != '\0');
}

/** The boss's model and size, put back when another plugin changed them. */
void PlayerBoss_KeepLook(int client)
{
	char model[PLATFORM_MAX_PATH];
	GetEntPropString(client, Prop_Send, "m_iszCustomModel", model, sizeof(model));
	if (!StrEqual(model, g_sPBossModel, false))
	{
		PlayerBoss_SetModel(client, g_sPBossModel);
	}
	if (FloatAbs(GetEntPropFloat(client, Prop_Send, "m_flModelScale") - g_flPBossScale[g_iPBossRow]) > 0.01)
	{
		Giant_SetScale(client, g_flPBossScale[g_iPBossRow]);
	}
	if (GetEntProp(client, Prop_Send, "m_nRenderFX") != 0)
	{
		SetEntProp(client, Prop_Send, "m_nRenderFX", 0); // a player skin hides the body under it
	}
}

static void PlayerBoss_WeaponPower(int weapon)
{
	for (int i = 0; i < sizeof(s_iMeleeAttribs); i++)
	{
		// On top of what the new weapon has: a x1000 server gave it more damage a moment ago.
		Address own = TF2Attrib_GetByDefIndex(weapon, s_iMeleeAttribs[i]);
		float value = own == Address_Null ? 1.0 : TF2Attrib_GetValue(own);
		TF2Attrib_SetByDefIndex(weapon, s_iMeleeAttribs[i], value * s_flMeleeAttribs[g_iPBossRow][i]);
	}
}

/** The way back: what the boss had in the hand and on the head. */
void PlayerBoss_Undress(int client)
{
	int melee = GetPlayerWeaponSlot(client, 2);
	if (g_bAttrib && g_iPBossSlot == 0 && melee > MaxClients)
	{
		for (int i = 0; i < sizeof(s_iMeleeAttribs); i++)
		{
			TF2Attrib_RemoveByDefIndex(melee, s_iMeleeAttribs[i]); // not in a weapon someone could pick up
		}
	}
	if (g_iPBossRow == PLAYERBOSS_HORSEMANN)
	{
		SetEntProp(client, Prop_Send, "m_iDecapitations", 0);
	}
	int mask = EntRefToEntIndex(s_iBossMask);
	s_iBossMask = INVALID_ENT_REFERENCE;
	if (mask > MaxClients)
	{
		TF2_RemoveWearable(client, mask);
	}
}

void PlayerBoss_DressSoon()
{
	CreateTimer(PLAYERBOSS_DRESS, Timer_PlayerBossDress, ++g_iPBossDress, TIMER_FLAG_NO_MAPCHANGE);
}

public Action Timer_PlayerBossDress(Handle timer, int serial)
{
	int client = g_iPBossClient;
	if (serial != g_iPBossDress || !PlayerBoss_IsOn(client) || !IsPlayerAlive(client) || TF2_GetPlayerClass(client) != g_PBossClass)
	{
		return Plugin_Stop;
	}
	if (g_iPBossSlot != 0)
	{
		TitanLegends_DressPlayer(client, g_iPBossSlot); // false = asleep since: the class's own weapons stay
	}
	else
	{
		TitanLegends_ArmPlayer(client, g_iPBossMelee[g_iPBossRow]);
		int melee = GetPlayerWeaponSlot(client, 2);
		if (melee > MaxClients && g_bAttrib)
		{
			PlayerBoss_WeaponPower(melee);
		}
		if (melee > MaxClients && g_iPBossRow == PLAYERBOSS_MERASMUS)
		{
			SetEntityRenderMode(melee, RENDER_NONE); // Merasmus holds his own staff
		}
		if (g_iPBossRow == PLAYERBOSS_SAXTON)
		{
			s_iBossMask = Saxton_NewMask(client); // TitanLegends_ArmPlayer took the last one off
		}
	}
	PlayerBoss_KeepLook(client);
	return Plugin_Stop;
}

/* --------------------------------- health --------------------------------- */

public Action PlayerBoss_OnMaxHealth(int client, int &maxhealth)
{
	if (!PlayerBoss_IsOn(client))
	{
		return Plugin_Continue;
	}
	g_iPBossOwnMax = maxhealth;
	maxhealth = g_iPBossMax;
	return Plugin_Changed;
}

public Action PlayerBoss_OnHurt(int victim, int &attacker, int &inflictor, float &damage, int &damagetype, int &weapon,
	float damageForce[3], float damagePosition[3], int damagecustom)
{
	if (!PlayerBoss_IsOn(victim))
	{
		return Plugin_Continue;
	}
	if ((damagetype & DMG_FALL) && inflictor <= 0)
	{
		return Plugin_Handled;
	}
	if (attacker < 1 || attacker > MaxClients || attacker == victim || (damagetype & DMG_CRUSH))
	{
		return Plugin_Continue; // the map, the boss itself, and a telefrag keep their damage
	}
	if (g_iPBossRow == PLAYERBOSS_HORSEMANN)
	{
		PlayerHorse_OnHurt(victim);
	}
	float cap = PLAYERBOSS_HIT_CAP;
	if (damagecustom == TF_CUSTOM_BACKSTAB && float(g_iPBossMax) * PLAYERBOSS_BACKSTAB > cap)
	{
		cap = float(g_iPBossMax) * PLAYERBOSS_BACKSTAB;
	}
	if (damage <= cap)
	{
		return Plugin_Continue;
	}
	damage = cap;
	return Plugin_Changed;
}
