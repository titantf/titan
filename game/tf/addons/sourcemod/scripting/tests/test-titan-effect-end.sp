// In-server tests of include/titan/effect-end.inc (titantf/titan#4448): an effect that ends is hidden from everybody,
// then sent to everybody stopped, then gone, whatever happens to its owner meanwhile.
// Run: game/tests/plugin-tests.sh "titan-effect-end" <out>.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <sdktools>
#include <sdkhooks>
#include <tf2>
#include <tf2_stocks>
#include <titan/common/entity>
#include <titan/common/particle>
#include <titan/effect-end>
#include "harness.sp"

#define EFFECT "utaunt_poison_parent_orange"
#define MANY 40

int s_iBot, s_iBefore;
bool s_bRunning;
int s_iWorn = INVALID_ENT_REFERENCE, s_iOnHat = INVALID_ENT_REFERENCE, s_iOther = INVALID_ENT_REFERENCE;
int s_iTimed = INVALID_ENT_REFERENCE, s_iLast = INVALID_ENT_REFERENCE;

public Plugin myinfo =
{
	name = "test-titan-effect-end",
	author = "titan.tf",
	description = "Tests of titan/effect-end.inc",
	version = "1.0.0"
};

public void OnPluginStart()
{
	Tests_Begin("titan-effect-end");
	HookEvent("teamplay_round_start", Event_RoundStart);
	s_iBot = CreateFakeClient("effect end");
	ChangeClientTeam(s_iBot, view_as<int>(TFTeam_Red));
	TF2_SetPlayerClass(s_iBot, TFClass_Scout);
	// The first player starts a new round, and the game removes every effect for it. So the test comes after that.
	ServerCommand("mp_waitingforplayers_cancel 1");
	CreateTimer(12.0, Timer_Start);
}

public void Event_RoundStart(Event event, const char[] name, bool dontBroadcast)
{
	PrintToServer("a round starts%s", s_bRunning ? " DURING THE TEST: the game removed the effects" : "");
}

Action Timer_Start(Handle timer)
{
	s_bRunning = true;
	TF2_RespawnPlayer(s_iBot);
	Tests_Run("hidden first", Test_Hidden);
	CreateTimer(0.25, Timer_Hidden);
	CreateTimer(0.75, Timer_Stopped);
	CreateTimer(2.0, Timer_Gone);
	CreateTimer(3.5, Timer_Done);
	return Plugin_Stop;
}

Action Timer_Hidden(Handle timer)
{
	Tests_Run("still hidden, the owner dies", Test_StillHidden);
	return Plugin_Stop;
}

Action Timer_Stopped(Handle timer)
{
	Tests_Run("sent to everybody, stopped", Test_Stopped);
	KickClient(s_iBot);
	return Plugin_Stop;
}

Action Timer_Gone(Handle timer)
{
	Tests_Run("gone, as many effects as before", Test_Gone);
	Tests_Run("all at once when the plugin ends", Test_Now);
	return Plugin_Stop;
}

Action Timer_Done(Handle timer)
{
	Tests_Run("nothing is left", Test_Nothing);
	Tests_End();
	return Plugin_Stop;
}

void Test_Hidden()
{
	s_iBefore = Effects();
	int hat = CreateEntityByName("info_target");
	DispatchSpawn(hat);
	Titan_SetParent(s_iBot, hat);
	int worn = Worn(s_iBot), onHat = Worn(hat), other = Worn(s_iBot), timed = Worn(s_iBot);
	s_iWorn = EntIndexToEntRef(worn);
	s_iOnHat = EntIndexToEntRef(onHat);
	s_iOther = EntIndexToEntRef(other);
	s_iTimed = EntIndexToEntRef(timed);
	for (int i = 0; i < MANY; i++)
	{
		Titan_EndEffect(Worn(s_iBot));
	}
	AssertEq("effects of the test", Effects(), s_iBefore + MANY + 4);

	char name[64];
	GetEntPropString(other, Prop_Data, "m_iszEffectName", name, sizeof(name));
	AssertTrue("an effect knows its particle (Lost_Renew)", StrEqual(name, EFFECT));

	Titan_EndEffect(worn);
	Titan_EndEffect(worn); // twice is once
	Titan_EndEffectsUnder(hat);
	Titan_EndEffectIn(timed, 0.1);
	Titan_EndEffect(-1);
	Titan_EndEffect(s_iBot);
	AssertTrue("the effect is hidden", Is(worn, FL_EDICT_DONTSEND));
	AssertTrue("the effect on the hat too", Is(onHat, FL_EDICT_DONTSEND));
	AssertTrue("another effect is not", !Is(other, FL_EDICT_DONTSEND));
	AssertTrue("it left its owner", GetEntPropEnt(worn, Prop_Send, "moveparent") == -1);
	AssertTrue("it still plays, so the stop is news later", GetEntProp(worn, Prop_Send, "m_bActive") != 0);
	RemoveEntity(hat);
	Titan_EndEffect(other);
}

void Test_StillHidden()
{
	int worn = EntRefToEntIndex(s_iWorn), timed = EntRefToEntIndex(s_iTimed);
	AssertTrue("the effect is there", worn > MaxClients);
	AssertTrue("it is hidden", Is(worn, FL_EDICT_DONTSEND));
	AssertTrue("only hidden", !Is(worn, FL_EDICT_ALWAYS));
	AssertTrue("it plays", GetEntProp(worn, Prop_Send, "m_bActive") != 0);
	AssertTrue("the one with a time is hidden now", timed > MaxClients && Is(timed, FL_EDICT_DONTSEND));
	ForcePlayerSuicide(s_iBot);
}

void Test_Stopped()
{
	int refs[3];
	refs[0] = s_iWorn;
	refs[1] = s_iOnHat;
	refs[2] = s_iOther;
	for (int i = 0; i < sizeof(refs); i++)
	{
		int effect = EntRefToEntIndex(refs[i]);
		AssertTrue("the effect outlives its owner", effect > MaxClients);
		AssertTrue("it is sent to everybody", Is(effect, FL_EDICT_ALWAYS));
		AssertTrue("not hidden", !Is(effect, FL_EDICT_DONTSEND));
		AssertTrue("it is stopped", GetEntProp(effect, Prop_Send, "m_bActive") == 0);
	}
}

void Test_Gone()
{
	AssertEq("the effect", EntRefToEntIndex(s_iWorn), INVALID_ENT_REFERENCE);
	AssertEq("the one on the hat", EntRefToEntIndex(s_iOnHat), INVALID_ENT_REFERENCE);
	AssertEq("the one with a time", EntRefToEntIndex(s_iTimed), INVALID_ENT_REFERENCE);
	AssertEq("effects", Effects(), s_iBefore);
}

void Test_Now()
{
	float pos[3];
	int last = Titan_CreateParticleAt(EFFECT, pos);
	AssertTrue("an effect", last > MaxClients);
	s_iLast = EntIndexToEntRef(last);
	Titan_EndEffect(last);
	Titan_EndEffectsNow();
	Titan_EndEffectsNow();
}

void Test_Nothing()
{
	AssertEq("the last effect", EntRefToEntIndex(s_iLast), INVALID_ENT_REFERENCE);
	AssertEq("effects", Effects(), s_iBefore);
	Titan_EffectsLogMap();
}

int Worn(int parent)
{
	int effect = Titan_AttachParticle(parent, EFFECT);
	AssertTrue("an effect", effect > MaxClients);
	return effect;
}

bool Is(int entity, int flag)
{
	return (GetEdictFlags(entity) & flag) != 0;
}

int Effects()
{
	int count = 0, effect = -1;
	while ((effect = FindEntityByClassname(effect, "info_particle_system")) != -1)
	{
		count++;
	}
	return count;
}