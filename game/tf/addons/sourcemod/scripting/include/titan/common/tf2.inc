// Shared TF2 stocks (ported from titan/stock/tf2.sp). FROZEN for domains (§10.1.1).
#if defined _titan_common_tf2_included
 #endinput
#endif
#define _titan_common_tf2_included

#include <sdktools>
#include <tf2>
#include <tf2_stocks>
#include <titan/common/entity>

/** Item definition index of a weapon entity (-1 if invalid). */
stock int Titan_GetWeaponIndex(int weapon)
{
	return Titan_IsValidEnt(weapon) && HasEntProp(weapon, Prop_Send, "m_iItemDefinitionIndex")
		? GetEntProp(weapon, Prop_Send, "m_iItemDefinitionIndex") : -1;
}

stock int Titan_GetActiveWeaponIndex(int client)
{
	return Titan_GetWeaponIndex(GetEntPropEnt(client, Prop_Send, "m_hActiveWeapon"));
}

/** The player a medic is healing with a medigun (-1 when none). */
stock int Titan_GetHealingTarget(int client)
{
	int medigun = GetPlayerWeaponSlot(client, TFWeaponSlot_Secondary);
	if (!Titan_IsValidEnt(medigun))
	{
		return -1;
	}
	char classname[64];
	GetEntityClassname(medigun, classname, sizeof(classname));
	if (!StrEqual(classname, "tf_weapon_medigun", false) || !HasEntProp(medigun, Prop_Send, "m_bHealing")
		|| !GetEntProp(medigun, Prop_Send, "m_bHealing"))
	{
		return -1;
	}
	return GetEntPropEnt(medigun, Prop_Send, "m_hHealingTarget");
}

/** First medic healing `client` (-1 when none). */
stock int Titan_GetHealer(int client)
{
	for (int i = 1; i <= MaxClients; i++)
	{
		if (Titan_IsValidClient(i) && Titan_GetHealingTarget(i) == client)
		{
			return i;
		}
	}
	return -1;
}

/** Healed by a dispenser (more healers than medics healing the player). */
stock bool Titan_IsNearDispenser(int client)
{
	int medics = 0;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (Titan_IsValidClient(i) && Titan_GetHealingTarget(i) == client)
		{
			medics++;
		}
	}
	return GetEntProp(client, Prop_Send, "m_nNumHealers") > medics;
}

stock bool Titan_IsInvisible(int client)
{
	return (TF2_IsPlayerInCondition(client, TFCond_Cloaked)
		|| TF2_IsPlayerInCondition(client, TFCond_DeadRingered)
		|| TF2_IsPlayerInCondition(client, TFCond_Stealthed))
		&& !TF2_IsPlayerInCondition(client, TFCond_StealthedUserBuffFade)
		&& !TF2_IsPlayerInCondition(client, TFCond_CloakFlicker);
}

stock void Titan_SwitchToSlot(int client, int slot)
{
	if (slot < 0 || slot > 5 || !Titan_IsValidClient(client) || !IsPlayerAlive(client))
	{
		return;
	}
	int weapon = GetPlayerWeaponSlot(client, slot);
	char classname[64];
	if (weapon > MaxClients && IsValidEdict(weapon) && GetEdictClassname(weapon, classname, sizeof(classname)))
	{
		FakeClientCommandEx(client, "use %s", classname);
		SetEntPropEnt(client, Prop_Send, "m_hActiveWeapon", weapon);
	}
}

stock void Titan_SpeakConcept(int client, const char[] concept)
{
	SetVariantString(concept);
	AcceptEntityInput(client, "SpeakResponseConcept");
}

/** Lower-case class name ("scout"…), "" for unknown. */
stock void Titan_ClassName(TFClassType class, char[] out, int maxlen)
{
	static const char names[][] = { "", "scout", "sniper", "soldier", "demoman", "medic", "heavy", "pyro", "spy", "engineer" };
	int i = view_as<int>(class);
	strcopy(out, maxlen, i >= 0 && i < sizeof(names) ? names[i] : "");
}

stock bool Titan_IsMvM()
{
	return GameRules_GetProp("m_bPlayingMannVsMachine") != 0;
}
