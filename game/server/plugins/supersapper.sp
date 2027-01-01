// supersapper: a sapper hurts the robot it is on, and a sapped giant can only fight with its melee weapon.
// The old titan MvM servers' plugin (myst, "Super Sapper", 2016), written again for SourceMod 1.12 from the
// running build, as its source was lost (titantf/titan#6849). Changed: the timer ends when the robot leaves or
// dies (it kept the slot number and wrote ten script errors a second), and a robot left with exactly 4 health
// bleeds out too. Runs where TITAN_HUB_PLUGINS has it: the MvM and Machine Attacks servers.
#pragma semicolon 1
#pragma newdecls required
#include <sourcemod>
#include <titan/version>
#include <sdktools>
#include <tf2>
#include <tf2_stocks>

#define SAP_INTERVAL 0.1
#define SAP_DAMAGE   3
#define LAST_HEALTH  4  // from here on the robot bleeds: health set to 0 does not kill
#define BUSTER_LEFT  60 // a sapped Sentry Buster's health

public Plugin myinfo =
{
	name        = "Titan.TF - Super Sapper",
	author      = "myst",
	description = "Sappers hurt robots, and sapped giants only have their melee weapon",
	version     = TITAN_VERSION,
	url         = "https://titan.tf"
};

public void TF2_OnConditionAdded(int client, TFCond condition)
{
	if (condition != TFCond_Sapped)
	{
		return;
	}
	CreateTimer(SAP_INTERVAL, Timer_Sapped, GetClientUserId(client), TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	char name[MAX_NAME_LENGTH];
	GetClientName(client, name, sizeof(name));
	if (StrEqual(name, "Sentry Buster"))
	{
		SetEntityHealth(client, BUSTER_LEFT);
	}
}

public Action Timer_Sapped(Handle timer, int userid)
{
	int client = GetClientOfUserId(userid);
	if (client == 0 || !IsClientInGame(client) || !IsPlayerAlive(client))
	{
		return Plugin_Stop;
	}
	bool giant = GetEntProp(client, Prop_Send, "m_bIsMiniBoss") == 1;
	if (!TF2_IsPlayerInCondition(client, TFCond_Sapped))
	{
		if (giant)
		{
			HoldWeapon(client, TFWeaponSlot_Primary);
		}
		return Plugin_Stop;
	}
	if (giant)
	{
		TF2_AddCondition(client, TFCond_RestrictToMelee, 2.0);
		HoldWeapon(client, TFWeaponSlot_Melee);
	}
	else
	{
		TF2_AddCondition(client, TFCond_NoHealingDamageBuff, 1.25);
	}
	int health = GetClientHealth(client);
	if (health > LAST_HEALTH)
	{
		SetEntityHealth(client, health - SAP_DAMAGE);
	}
	else
	{
		TF2_MakeBleed(client, client, 2.0);
	}
	return Plugin_Continue;
}

void HoldWeapon(int client, int slot)
{
	int weapon = GetPlayerWeaponSlot(client, slot);
	if (weapon != -1)
	{
		SetEntPropEnt(client, Prop_Send, "m_hActiveWeapon", weapon);
	}
}
