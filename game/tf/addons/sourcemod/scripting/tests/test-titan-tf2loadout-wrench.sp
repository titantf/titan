// titan-tf2loadout/wrench.sp: an Engineer's sentry and the swap of the wrench, with a bot and TF2's own code. Run by hand:
// .github/workflows/plugin-tests.yml.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <sdktools>
#include <dhooks>
#include <tf2>
#include <tf2_stocks>
#include "harness.sp"

#define RAND_GUNSLINGER 142
#include "../titan-tf2loadout/wrench.sp"

#define WRENCH 7
#define KILLME 1

static int s_iBot;
static bool s_bOurs;

public Plugin myinfo =
{
	name = "test-titan-tf2loadout-wrench",
	author = "Titan",
	description = "Tests for the sentry of a loadout's wrench",
	version = "1.0",
	url = "https://titan.tf"
};

/* What wrench.sp takes from the rest of the plugin. */
bool Tf2L_IsHuman(int client)
{
	return client > 0 && client <= MaxClients && IsClientInGame(client);
}

bool Weapons_IsOurs(int client, int slot)
{
	return client == s_iBot && slot == WRENCH_SLOT && s_bOurs;
}

bool Give_IsDue(int client)
{
	return client == s_iBot;
}

public void OnPluginStart()
{
	Tests_Begin("titan-tf2loadout-wrench");
	Wrench_Start();
	s_iBot = CreateFakeClient("Wrench");
	ChangeClientTeam(s_iBot, 2);
	SetEntProp(s_iBot, Prop_Send, "m_iDesiredPlayerClass", view_as<int>(TFClass_Engineer));
	TF2_RespawnPlayer(s_iBot);
	Tests_Run("TF2 takes the sentry", Test_Tf2);
	Tests_Run("a resupply with a loadout does not", Test_Resupply);
	Tests_Run("the other wrench at the end does", Test_Changed);
	Tests_Run("the first time that the loadout comes", Test_First);
	KickClient(s_iBot);
	Tests_End();
}

/** The wrench of the slot goes, this one comes. */
static void Swap(int defindex)
{
	TF2_RemoveWeaponSlot(s_iBot, WRENCH_SLOT);
	int weapon = CreateEntityByName(defindex == RAND_GUNSLINGER ? "tf_weapon_robot_arm" : "tf_weapon_wrench");
	SetEntProp(weapon, Prop_Send, "m_iItemDefinitionIndex", defindex);
	SetEntProp(weapon, Prop_Send, "m_bInitialized", 1);
	SetEntProp(weapon, Prop_Send, "m_bValidatedAttachedEntity", 1);
	DispatchSpawn(weapon);
	EquipPlayerWeapon(s_iBot, weapon);
	AssertEq("the wrench is in the slot", GetPlayerWeaponSlot(s_iBot, WRENCH_SLOT), weapon);
}

static int Sentry()
{
	int sentry = CreateEntityByName("obj_sentrygun");
	DispatchSpawn(sentry);
	AcceptEntityInput(sentry, "SetBuilder", s_iBot);
	AssertEq("the bot's sentry", GetEntPropEnt(sentry, Prop_Send, "m_hBuilder"), s_iBot);
	return EntIndexToEntRef(sentry);
}

static bool Stands(int ref)
{
	int sentry = EntRefToEntIndex(ref);
	return sentry > MaxClients && !(GetEntProp(sentry, Prop_Data, "m_iEFlags") & KILLME);
}

public void Test_Tf2()
{
	AssertTrue("the bot is alive", IsPlayerAlive(s_iBot));
	Wrench_Forget(s_iBot);
	s_bOurs = false;
	Swap(WRENCH);
	int sentry = Sentry();
	Swap(WRENCH);
	AssertTrue("a wrench for a wrench", Stands(sentry));
	Swap(RAND_GUNSLINGER);
	AssertFalse("a Gunslinger comes", Stands(sentry));
	sentry = Sentry();
	Swap(WRENCH);
	AssertFalse("a Gunslinger goes", Stands(sentry));
}

public void Test_Resupply()
{
	Wrench_Forget(s_iBot);
	s_bOurs = true;
	Swap(RAND_GUNSLINGER);
	Wrench_After(s_iBot, WRENCH_SLOT);
	int sentry = Sentry();
	for (int i = 0; i < 2; i++)
	{
		Swap(WRENCH); // TF2's own one
		AssertTrue("ours goes", Stands(sentry));
		Wrench_Before(s_iBot, WRENCH_SLOT);
		Swap(RAND_GUNSLINGER);
		Wrench_After(s_iBot, WRENCH_SLOT);
		AssertTrue("ours is back", Stands(sentry));
	}
	AssertEq("no disposable one", GetEntProp(EntRefToEntIndex(sentry), Prop_Send, "m_bDisposableBuilding"), 0);
	RemoveEntity(EntRefToEntIndex(sentry));
}

public void Test_Changed()
{
	Wrench_Forget(s_iBot);
	s_bOurs = true;
	Swap(RAND_GUNSLINGER);
	Wrench_After(s_iBot, WRENCH_SLOT);
	int sentry = Sentry();
	s_bOurs = false;
	Swap(WRENCH);
	AssertTrue("the loadout can still come", Stands(sentry));
	Wrench_After(s_iBot, WRENCH_SLOT);
	AssertFalse("it did not", Stands(sentry));
}

public void Test_First()
{
	Wrench_Forget(s_iBot);
	Swap(WRENCH);
	int sentry = Sentry();
	Wrench_Before(s_iBot, WRENCH_SLOT);
	s_bOurs = true;
	Swap(WRENCH);
	Wrench_After(s_iBot, WRENCH_SLOT);
	AssertTrue("another wrench", Stands(sentry));
	Swap(RAND_GUNSLINGER);
	Wrench_After(s_iBot, WRENCH_SLOT);
	AssertFalse("a Gunslinger", Stands(sentry));
}
