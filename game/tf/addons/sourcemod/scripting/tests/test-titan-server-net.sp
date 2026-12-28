// Tests of titan-server/netlimits.sp on a living bot (#1580). tests/test-titan-server.sp
// checks only its sums: a property that TF2 does not have shows only on a real
// player, and then as an error on every command of every player.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <sdktools>
#include <sdkhooks>
#include <tf2>
#include <tf2_stocks>
#include <titan/common/entity>

#include "harness.sp"
#include "../titan-server/pure.sp"
#include "../titan-server/netlimits.sp"

public Plugin myinfo =
{
	name = "Titan tests: titan-server on a bot",
	author = "Titan",
	description = "SourceMod tests of titan-server/netlimits.sp",
	version = "1.0.0",
	url = "https://titan.tf"
};

static int s_iBot;
static int s_iSent;   // m_nActiveWpnClip; the last number sent is at +2, the time of the next send at +4

public void OnPluginStart()
{
	Tests_Begin("titan-server-net");
	Tests_Run("a living bot with a weapon", Test_Bot);
	Tests_Run("NetLimits_OnPlayerRunCmd caps and frees the Medic's ammo", Test_MedicAmmoClip);
	Tests_Run("a minigun counts its ammo pool, also with a clip number", Test_MedicAmmoPool);
	Tests_Run("a disguised Spy's fake ammo", Test_MedicAmmoDisguise);
	Tests_Run("NetLimits_OnPostThinkPost turns 359 degrees into -1", Test_Pitch);
	Tests_Run("NetLimits_OnPostThinkPost caps the speed of the hands", Test_Hands);
	Tests_Run("NetLimits_OnGiantTransmit and RestoreEyes", Test_GiantEyes);
	Tests_Run("the entity count follows what is made and removed", Test_EntityCount);
	Tests_End();
	if (s_iBot > 0 && IsClientInGame(s_iBot))
	{
		KickClient(s_iBot);
	}
}

void Test_Bot()
{
	s_iBot = CreateFakeClient("Net limits");
	AssertTrue("a bot joins", s_iBot > 0 && IsClientInGame(s_iBot));
	ChangeClientTeam(s_iBot, view_as<int>(TFTeam_Red));
	TF2_SetPlayerClass(s_iBot, TFClass_Scout);
	TF2_RespawnPlayer(s_iBot);
	AssertTrue("it lives", IsPlayerAlive(s_iBot));
	AssertTrue("it holds a weapon", GetEntPropEnt(s_iBot, Prop_Send, "m_hActiveWeapon") != -1);
}

void BecomeClass(TFClassType class)
{
	TF2_SetPlayerClass(s_iBot, class);
	TF2_RespawnPlayer(s_iBot);
	TF2_RegeneratePlayer(s_iBot);
	NetLimits_OnPlayerRunCmd(s_iBot, 0);
}

float CommandTime()
{
	return GetEntData(s_iBot, FindSendPropInfo("CTFPlayer", "m_nTickBase")) * GetTickInterval();
}

/** As if TF2 just sent 6 and may send again: nothing here comes from this module. */
void SentSix()
{
	SetEntData(s_iBot, s_iSent, 6, 2);
	SetEntData(s_iBot, s_iSent + 2, 6, 2);
	SetEntDataFloat(s_iBot, s_iSent + 4, CommandTime() - 1.0);
}

bool IsCapped()
{
	return GetEntData(s_iBot, s_iSent, 2) == NETLIMIT_AMMO && GetEntData(s_iBot, s_iSent + 2, 2) == NETLIMIT_AMMO
		&& GetEntDataFloat(s_iBot, s_iSent + 4) > CommandTime() + 0.4;
}

bool IsFree()
{
	return GetEntDataFloat(s_iBot, s_iSent + 4) <= CommandTime() + 0.01;
}

void SetPool(int weapon, int amount)
{
	SetEntProp(s_iBot, Prop_Data, "m_iAmmo", amount, _, GetEntProp(weapon, Prop_Data, "m_iPrimaryAmmoType"));
}

void Test_MedicAmmoClip()
{
	s_iSent = FindSendPropInfo("CTFPlayer", "m_nActiveWpnClip");
	AssertTrue("TF2 has the ammo field", s_iSent > 0);
	AssertTrue("TF2 has the player's clock", FindSendPropInfo("CTFPlayer", "m_nTickBase") > 0);
	int weapon = GetEntPropEnt(s_iBot, Prop_Send, "m_hActiveWeapon");

	SentSix();
	SetEntProp(weapon, Prop_Data, "m_iClip1", 5000);
	NetLimits_OnPlayerRunCmd(s_iBot, 0);
	AssertTrue("500 stands there before TF2 looks", IsCapped());
	AssertTrue("the clip itself is untouched", GetEntProp(weapon, Prop_Data, "m_iClip1") == 5000);
	AssertTrue("the weapon's health is back", GetEntProp(weapon, Prop_Data, "m_iHealth") == 0);

	SetEntProp(weapon, Prop_Data, "m_iClip1", 6);
	NetLimits_OnPlayerRunCmd(s_iBot, 0);
	AssertTrue("6 is sent at once", IsFree());

	SentSix();
	SetPool(weapon, 5000);
	NetLimits_OnPlayerRunCmd(s_iBot, 0);
	AssertTrue("a full pool beside a clip of 6 changes nothing", IsFree() && GetEntData(s_iBot, s_iSent, 2) == 6);
}

void Test_MedicAmmoPool()
{
	BecomeClass(TFClass_Heavy);
	int minigun = GetPlayerWeaponSlot(s_iBot, 0);
	int shotgun = GetPlayerWeaponSlot(s_iBot, 1);
	AssertTrue("a Heavy with two weapons", minigun != -1 && shotgun != -1);
	SetEntPropEnt(s_iBot, Prop_Send, "m_hActiveWeapon", minigun);
	SetEntProp(minigun, Prop_Data, "m_iClip1", 0);
	SetPool(minigun, 5000);
	SetPool(shotgun, 32);

	SentSix();
	NetLimits_OnPlayerRunCmd(s_iBot, 0);
	AssertTrue("the pool is capped", IsCapped());
	NetLimits_OnPlayerRunCmd(s_iBot, shotgun);
	AssertTrue("free with the command that takes the shotgun", IsFree());
	SentSix();
	SetEntPropEnt(s_iBot, Prop_Send, "m_hActiveWeapon", shotgun);
	NetLimits_OnPlayerRunCmd(s_iBot, minigun);
	AssertTrue("capped with the command that takes the minigun", IsCapped());
}

void Test_MedicAmmoDisguise()
{
	BecomeClass(TFClass_Spy);
	TF2_AddCondition(s_iBot, TFCond_Disguised);
	AssertTrue("disguised", TF2_IsPlayerInCondition(s_iBot, TFCond_Disguised));
	int before = GetEntPropEnt(s_iBot, Prop_Send, "m_hDisguiseWeapon");
	SetEntPropEnt(s_iBot, Prop_Send, "m_hDisguiseWeapon", GetPlayerWeaponSlot(s_iBot, 2));
	SetVariantString("self.SetDisguiseAmmoCount(600)");
	AcceptEntityInput(s_iBot, "RunScriptCode");
	AssertTrue("the copied Engineer has 600 metal", DisguiseAmmo() == 600);
	NetLimits_OnPlayerRunCmd(s_iBot, 0);
	AssertTrue("500 is shown", DisguiseAmmo() == NETLIMIT_AMMO);
	SetEntPropEnt(s_iBot, Prop_Send, "m_hDisguiseWeapon", before);   // TF2 removes its disguise weapon with the disguise
	TF2_RemoveCondition(s_iBot, TFCond_Disguised);
}

/** The number comes back in the bot's health. */
int DisguiseAmmo()
{
	int health = GetClientHealth(s_iBot);
	SetVariantString("self.SetHealth(self.GetDisguiseAmmoCount())");
	AcceptEntityInput(s_iBot, "RunScriptCode");
	int ammo = GetClientHealth(s_iBot);
	SetEntityHealth(s_iBot, health);
	return ammo;
}

void Test_Pitch()
{
	SetEntPropFloat(s_iBot, Prop_Send, "m_angEyeAngles[0]", 359.0);
	NetLimits_OnPostThinkPost(s_iBot);
	AssertTrue("-1", GetEntPropFloat(s_iBot, Prop_Send, "m_angEyeAngles[0]") == -1.0);
}

void Test_Hands()
{
	int hands = GetEntPropEnt(s_iBot, Prop_Data, "m_hViewModel", 0);
	AssertTrue("the bot has hands", hands != -1);
	SetEntPropFloat(hands, Prop_Send, "m_flPlaybackRate", 40.0);
	NetLimits_OnPostThinkPost(s_iBot);
	AssertTrue("40 becomes 12", GetEntPropFloat(hands, Prop_Send, "m_flPlaybackRate") == NETLIMIT_RATE_HIGH);
	SetEntPropFloat(hands, Prop_Send, "m_flPlaybackRate", 1.5);
	NetLimits_OnPostThinkPost(s_iBot);
	AssertTrue("1.5 stays", GetEntPropFloat(hands, Prop_Send, "m_flPlaybackRate") == 1.5);
}

/** The engine's own number, printed next to ours: it was wrong after RemoveEdict() (#3971). */
void PrintCounts(const char[] when)
{
	PrintToServer("entities %s: ours %d, the engine's %d", when, Titan_GetEntityCount(), GetEntityCount() - MaxClients - 1);
}

void Test_EntityCount()
{
	int before = Titan_GetEntityCount();
	AssertTrue("the map has entities", before > 20);
	PrintCounts("before");
	int made[20];
	for (int i = 0; i < sizeof(made); i++)
	{
		made[i] = CreateEntityByName("prop_dynamic_override");
	}
	PrintCounts("with 20 more");
	AssertTrue("20 more", Titan_GetEntityCount() == before + 20);
	for (int i = 0; i < sizeof(made); i++)
	{
		RemoveEdict(made[i]);   // at once, not at the end of the frame
	}
	PrintCounts("with the 20 gone");
	AssertTrue("and gone again", Titan_GetEntityCount() == before);
}

void Test_GiantEyes()
{
	SetEntPropFloat(s_iBot, Prop_Send, "m_vecViewOffset[2]", 300.0);
	NetLimits_OnGiantTransmit(s_iBot, s_iBot);
	AssertTrue("256 is sent", GetEntPropFloat(s_iBot, Prop_Send, "m_vecViewOffset[2]") == NETLIMIT_EYE_HEIGHT);
	NetLimits_RestoreEyes();
	AssertTrue("the real height is back", GetEntPropFloat(s_iBot, Prop_Send, "m_vecViewOffset[2]") == 300.0);
}
