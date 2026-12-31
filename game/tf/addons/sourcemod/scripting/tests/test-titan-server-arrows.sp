// Tests of titan-server/arrows.sp (#6316) with a bot and a real bow: nine arrows in the air at once.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <sdktools>
#include <sdkhooks>
#include <tf2>
#include <tf2_stocks>

#include "harness.sp"
#include "../titan-server/arrows.sp"

public Plugin myinfo =
{
	name = "Titan tests: titan-server arrows",
	author = "Titan",
	description = "SourceMod tests of titan-server/arrows.sp",
	version = "1.0.0",
	url = "https://titan.tf"
};

#define SHOTS 9
#define COMPOUND_BOW 61 // TF_WEAPON_COMPOUND_BOW

static int s_iBot;
static int s_iBow;
static bool s_bFix;
static int s_iArrows[SHOTS];
static int s_iShot;
static Handle s_hFire;
static Handle s_hWeaponId;

public void OnPluginStart()
{
	Tests_Begin("titan-server-arrows");
	Tests_Run("a bot with a bow", Test_Bow);
	Tests_Run("TF2 alone breaks the first of nine arrows", Test_Without);
	Tests_Run("with the fix all nine stay arrows", Test_With);
	Tests_Run("a list that is somewhere else stays as it is", Test_Moved);
	Tests_End();
	if (s_iBot > 0 && IsClientInGame(s_iBot))
	{
		KickClient(s_iBot);
	}
}

public void OnEntityCreated(int entity, const char[] classname)
{
	if (s_iShot >= 0 && s_iShot < SHOTS && StrEqual(classname, "tf_projectile_arrow"))
	{
		s_iArrows[s_iShot] = EntIndexToEntRef(entity);
	}
	if (s_bFix)
	{
		Arrows_OnEntityCreated(entity, classname);
	}
}

Handle Call(const char[] symbol, bool player)
{
	StartPrepSDKCall(SDKCall_Entity);
	PrepSDKCall_SetSignature(SDKLibrary_Server, symbol, 0);
	if (player)
	{
		PrepSDKCall_AddParameter(SDKType_CBasePlayer, SDKPass_Pointer);
	}
	PrepSDKCall_SetReturnInfo(SDKType_PlainOldData, SDKPass_Plain);
	return EndPrepSDKCall();
}

void Test_Bow()
{
	s_iShot = -1;
	s_hFire = Call("@_ZN19CTFPipebombLauncher14FireProjectileEP9CTFPlayer", true);
	s_hWeaponId = Call("@_ZNK19CTFProjectile_Arrow11GetWeaponIDEv", false);
	AssertTrue("the server has both functions", s_hFire != null && s_hWeaponId != null);
	s_iBot = CreateFakeClient("Arrows");
	AssertTrue("a bot joins", s_iBot > 0 && IsClientInGame(s_iBot));
	ChangeClientTeam(s_iBot, view_as<int>(TFTeam_Red));
	TF2_SetPlayerClass(s_iBot, TFClass_Sniper);
	TF2_RespawnPlayer(s_iBot);
	AssertTrue("it lives", IsPlayerAlive(s_iBot));
	TF2_RemoveWeaponSlot(s_iBot, TFWeaponSlot_Primary);
	s_iBow = CreateEntityByName("tf_weapon_compound_bow");
	SetEntProp(s_iBow, Prop_Send, "m_iItemDefinitionIndex", 56);
	SetEntProp(s_iBow, Prop_Send, "m_bInitialized", 1);
	DispatchSpawn(s_iBow);
	EquipPlayerWeapon(s_iBot, s_iBow);
	SetEntPropEnt(s_iBot, Prop_Send, "m_hActiveWeapon", s_iBow);
	AssertTrue("it holds the bow", GetPlayerWeaponSlot(s_iBot, TFWeaponSlot_Primary) == s_iBow);
}

/** Nine arrows at once; how many of them still have the number of the bow. */
int Shoot()
{
	Arrows_Forget(s_iBow);
	for (s_iShot = 0; s_iShot < SHOTS; s_iShot++)
	{
		s_iArrows[s_iShot] = INVALID_ENT_REFERENCE;
		SDKCall(s_hFire, s_iBow, s_iBot);
	}
	s_iShot = -1;
	int good;
	for (int i = 0; i < SHOTS; i++)
	{
		int arrow = EntRefToEntIndex(s_iArrows[i]);
		if (arrow == INVALID_ENT_REFERENCE)
		{
			PrintToServer("arrow %d: none", i + 1);
			continue;
		}
		int id = SDKCall(s_hWeaponId, arrow);
		PrintToServer("arrow %d: weapon %d", i + 1, id);
		good += id == COMPOUND_BOW ? 1 : 0;
		RemoveEntity(arrow); // a broken one must hit nobody
	}
	return good;
}

void Test_Without()
{
	s_bFix = false;
	AssertEq("eight of nine are right", Shoot(), SHOTS - 1);
	AssertEq("the bow counts eight", GetEntProp(s_iBow, Prop_Send, "m_iPipebombCount"), SHOTS - 1);
}

void Test_With()
{
	s_bFix = true;
	AssertEq("all nine are right", Shoot(), SHOTS);
	AssertEq("the bow counts only the last one", GetEntProp(s_iBow, Prop_Send, "m_iPipebombCount"), 1);
	AssertTrue("and forgets it", Arrows_Forget(s_iBow));
	AssertEq("none is left", GetEntProp(s_iBow, Prop_Send, "m_iPipebombCount"), 0);
}

void Test_Moved()
{
	int at = GetEntSendPropOffs(s_iBow, "m_iPipebombCount", true);
	SetEntData(s_iBow, at, 3);
	AssertFalse("three counted, none in the list", Arrows_Forget(s_iBow));
	AssertEq("the count stays", GetEntData(s_iBow, at), 3);
	SetEntData(s_iBow, at, 0);
}
