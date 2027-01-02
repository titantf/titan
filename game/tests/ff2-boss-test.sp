// Test plugin of game/tests/ff2-climb.sh (titantf/titan#6298): what a sniper rifle, the Disciplinary Action, the
// Market Gardener, the Kunai and an airblast do in a fight against a boss of the real Freak Fortress 2 with tf2x10. Never on a live server.
//
// Bots join and stand still. When a round runs, this plugin gives one of them the number of a weapon and lets it hit the
// boss. It starts by itself and logs "CL ok: <check>", "CL FAILED: <check>", "CL look: <fact>" and "CL done".
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <sdktools>
#include <sdkhooks>
#include <tf2>
#include <tf2_stocks>

#define FF2_RUNS 1
#define ROUND_WAIT 240.0 // the map, the bots, the wait for players and the first round
#define STAB_WAIT 8.0    // the knife is slow after a stab
#define BEHIND 60.0
#define BOTS "2 spy red;2 soldier red;2 sniper red;1 spy blue;1 soldier blue"

native int FF2_GetBossIndex(int client);
native int FF2_GetRoundState();
native float FF2_GetClientGlow(int client);
native float FF2_GetBossCharge(int boss, int slot);
native void FF2_SetBossCharge(int boss, int slot, float value);
native bool TF2Attrib_SetByName(int entity, const char[] name, float value);

enum
{
	Step_Wait = 0, // for a round
	Step_Machina,
	Step_Rifle,
	Step_Shovel,
	Step_Whip,
	Step_Rocket,
	Step_Ground,
	Step_Air,
	Step_Kunai,
	Step_Decay,
	Step_Blast,
	Step_Crit,
	Step_NoCrit,
	Step_Done
}

int g_iStep;
float g_flSince;
int g_iBoss;         // userid
int g_iWho;          // userid of the player whose turn it is
int g_iSlot;         // of the weapon they hold
bool g_bAttack;
float g_flLook[3];   // of the boss and of the one behind him
int g_iStab;         // damage of the last backstab, 0 for none since the step began
int g_iHealth;       // of the Spy
float g_flSwitched;  // when the soldier had the rocket launcher in the hand
float g_flReady;     // how long until it could fire then
float g_flCrits;     // when he last had crits
bool g_bAir;         // he is to hit in a rocket jump
float g_flHang[3];   // where he hangs in it
int g_iTexts[2];     // Market Gardener or backstab texts since the step began: the player's and the boss's
int g_iDonks[2];     // and sounds
int g_iOthers;       // texts and sounds that came to anybody else
bool g_bCrit;        // the last hit was a crit
bool g_bJump;        // and he was in a rocket jump then

#include "ff2-boss-test/garden.sp"
#include "ff2-boss-test/blast.sp"

public Plugin myinfo =
{
	name = "Titan test: hits on the boss",
	author = "Titan",
	description = "What four weapons do in a fight against a boss",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	HookEvent("player_hurt", OnHurt);
	HookEvent("object_deflected", OnBlast);
	HookUserMessage(GetUserMessageId("HudMsg"), OnText);
	AddNormalSoundHook(OnSound);
}

public void OnMapStart()
{
	CreateTimer(5.0, Timer_Start, _, TIMER_FLAG_NO_MAPCHANGE);
}

Action Timer_Start(Handle timer)
{
	char bots[8][32];
	int count = ExplodeString(BOTS, ";", bots, sizeof(bots), sizeof(bots[]));
	for (int i = 0; i < count; i++)
	{
		ServerCommand("tf_bot_add %s noquota", bots[i]);
	}
	Go(Step_Wait);
	CreateTimer(0.1, Timer_Step, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	return Plugin_Stop;
}

void Go(int step)
{
	g_iStep = step;
	g_flSince = GetGameTime();
}

void Check(bool good, const char[] format, any ...)
{
	char text[220];
	VFormat(text, sizeof(text), format, 3);
	LogMessage("CL %s: boss: %s", good ? "ok" : "FAILED", text);
}

void Finish()
{
	Go(Step_Done);
	LogMessage("CL done");
}

bool RoundRuns()
{
	return GameRules_GetRoundState() == RoundState_Stalemate && GameRules_GetProp("m_bInWaitingForPlayers", 1) == 0
		&& FF2_GetRoundState() == FF2_RUNS;
}

/** The turn of a living player of this class who is not the boss, with the weapon of this slot. Another one takes the class when nobody has it. */
bool Turn(TFClassType class, int slot)
{
	int found, other;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client) && IsPlayerAlive(client) && FF2_GetBossIndex(client) == -1)
		{
			other = client;
			if (TF2_GetPlayerClass(client) == class)
			{
				found = client;
			}
		}
	}
	if (found == 0 && other != 0)
	{
		found = other;
		TF2_SetPlayerClass(found, class, _, true);
		TF2_RespawnPlayer(found);
	}
	g_iWho = found == 0 ? 0 : GetClientUserId(found);
	g_iSlot = slot;
	return found != 0;
}

/** The player's weapon is this item from now on. */
void Item(int client, int slot, int index)
{
	SetEntProp(GetPlayerWeaponSlot(client, slot), Prop_Send, "m_iItemDefinitionIndex", index);
}

bool Holds(int client)
{
	return GetEntPropEnt(client, Prop_Send, "m_hActiveWeapon") == GetPlayerWeaponSlot(client, g_iSlot);
}

float Shot(int boss, int client, int index, float charge)
{
	Item(client, TFWeaponSlot_Primary, index);
	SetEntPropFloat(GetPlayerWeaponSlot(client, TFWeaponSlot_Primary), Prop_Send, "m_flChargedDamage", charge);
	SDKHooks_TakeDamage(boss, client, client, 50.0, DMG_BULLET, GetPlayerWeaponSlot(client, TFWeaponSlot_Primary), _, _, false);
	return FF2_GetClientGlow(boss);
}

bool Crits(int client)
{
	return TF2_IsPlayerInCondition(client, TFCond_CritOnDamage);
}

/** The Spy goes right behind the boss, where there is room, and holds the attack button. */
bool Behind(int boss, int client)
{
	float at[3], spot[3], low[3] = { -25.0, -25.0, 4.0 }, high[3] = { 25.0, 25.0, 82.0 };
	GetClientAbsOrigin(boss, at);
	g_flLook[0] = 0.0;
	for (int turn = 0; turn < 360; turn += 15)
	{
		g_flLook[1] = float(turn);
		GetAngleVectors(g_flLook, spot, NULL_VECTOR, NULL_VECTOR);
		ScaleVector(spot, -BEHIND);
		AddVectors(at, spot, spot);
		Handle trace = TR_TraceHullFilterEx(at, spot, low, high, MASK_PLAYERSOLID, NoPlayer);
		bool free = !TR_DidHit(trace);
		delete trace;
		if (free)
		{
			MakeWay(boss, client);
			TeleportEntity(boss, NULL_VECTOR, g_flLook, { 0.0, 0.0, 0.0 });
			TeleportEntity(client, spot, g_flLook, { 0.0, 0.0, 0.0 });
			TF2_RemoveCondition(client, TFCond_Cloaked); // a Spy bot cloaks before its turn, and cannot stab then
			TF2_RemoveCondition(client, TFCond_Disguised);
			g_iStab = 0;
			SDKUnhook(client, SDKHook_WeaponCanSwitchTo, OnSwitch);
			SDKHook(client, SDKHook_WeaponCanSwitchTo, OnSwitch);
			g_bAttack = true;
			return true;
		}
	}
	return false;
}

/** Who had a turn before still stands at the boss, and a melee weapon hits him first. He goes to where this player comes from. */
void MakeWay(int boss, int client)
{
	float at[3], from[3], his[3];
	GetClientAbsOrigin(boss, at);
	GetClientAbsOrigin(client, from);
	for (int other = 1; other <= MaxClients; other++)
	{
		if (other != boss && other != client && IsClientInGame(other) && IsPlayerAlive(other))
		{
			GetClientAbsOrigin(other, his);
			if (GetVectorDistance(at, his) < 200.0)
			{
				TeleportEntity(other, from, NULL_VECTOR, { 0.0, 0.0, 0.0 });
			}
		}
	}
}

bool NoPlayer(int entity, int mask)
{
	return entity < 1 || entity > MaxClients;
}

void OnHurt(Event event, const char[] name, bool dontBroadcast)
{
	if (event.GetInt("userid") != g_iBoss || !g_bAttack)
	{
		return;
	}
	if (event.GetInt("custom") == TF_CUSTOM_BACKSTAB || g_iStep == Step_Ground || g_iStep == Step_Air ||
		g_iStep == Step_Crit || g_iStep == Step_NoCrit)
	{
		g_iStab = event.GetInt("damageamount");
		g_bCrit = event.GetBool("crit");
		g_bJump = TF2_IsPlayerInCondition(GetClientOfUserId(g_iWho), TFCond_BlastJumping);
		g_bAttack = false;
	}
}

/** The Spy keeps the knife while he stabs: his bot takes the revolver again and again, and each change stops the next stab for half a second. */
Action OnSwitch(int client, int weapon)
{
	return g_bAttack && weapon != GetPlayerWeaponSlot(client, g_iSlot) ? Plugin_Handled : Plugin_Continue;
}

/** There was a hit, for the Spy a backstab. False while there is none yet. */
bool Stabbed(int boss, const char[] what)
{
	if (g_iStab == 0)
	{
		if (GetGameTime() - g_flSince > STAB_WAIT)
		{
			int client = GetClientOfUserId(g_iWho);
			float from[3], to[3];
			GetClientAbsOrigin(client, from);
			GetClientAbsOrigin(boss, to);
			Check(false, "%s: there is a hit (%.0f units apart, knife in the hand %d, cloaked %d, next attack in %.1f)", what,
				GetVectorDistance(from, to), Holds(client), TF2_IsPlayerInCondition(client, TFCond_Cloaked),
				GetEntPropFloat(GetPlayerWeaponSlot(client, g_iSlot), Prop_Send, "m_flNextPrimaryAttack") - GetGameTime());
			Finish();
		}
		return false;
	}
	return true;
}

Action Timer_Step(Handle timer)
{
	float waited = GetGameTime() - g_flSince;
	if (g_iStep == Step_Wait)
	{
		if (waited > ROUND_WAIT)
		{
			Check(false, "a round runs (TF2 %d, FF2 %d)", view_as<int>(GameRules_GetRoundState()), FF2_GetRoundState());
			Finish();
		}
		else if (RoundRuns())
		{
			for (int client = 1; client <= MaxClients; client++)
			{
				if (IsClientInGame(client) && IsPlayerAlive(client) && FF2_GetBossIndex(client) != -1)
				{
					g_iBoss = GetClientUserId(client);
				}
			}
			if (g_iBoss != 0 && Turn(TFClass_Sniper, TFWeaponSlot_Primary))
			{
				Go(Step_Machina);
			}
		}
		return Plugin_Continue;
	}
	if (g_iStep == Step_Done)
	{
		return Plugin_Stop;
	}

	int boss = GetClientOfUserId(g_iBoss), client = GetClientOfUserId(g_iWho);
	if (boss == 0 || client == 0 || !IsPlayerAlive(boss) || !IsPlayerAlive(client) || !RoundRuns())
	{
		Check(false, "step %d: both live and the round still runs", g_iStep);
		Finish();
		return Plugin_Stop;
	}
	Step(boss, client, waited);
	return Plugin_Continue;
}

void Step(int boss, int client, float waited)
{
	switch (g_iStep)
	{
		case Step_Machina:
		{
			if (waited < 1.5)
			{
				return;
			}
			Check(Holds(client), "the Sniper has the rifle in the hand");
			float before = FF2_GetClientGlow(boss);
			float glow = Shot(boss, client, 526, 150.0);
			Check(before < 0.1 && glow < 0.1, "a hit with the Machina gives no outline (%.2f, then %.2f seconds)", before, glow);
			Go(Step_Rifle);
		}
		case Step_Rifle:
		{
			float glow = Shot(boss, client, 851, 0.0), half = Shot(boss, client, 851, 75.0), full = Shot(boss, client, 851, 150.0);
			float after = Shot(boss, client, 851, 0.0);
			Check(glow > 1.9 && glow < 2.1, "a hit with the AWPer Hand outlines the boss (%.2f seconds)", glow);
			Check(half > 4.9 && half < 5.1 && full > 7.9 && full < 8.1, "a charge makes it longer (half %.2f, full %.2f seconds)", half, full);
			Check(after > 7.9, "a hit without a charge makes it no shorter (%.2f seconds)", after);
			Turn(TFClass_Soldier, TFWeaponSlot_Melee);
			Go(Step_Shovel);
		}
		case Step_Shovel:
		{
			if (waited < 1.5)
			{
				return;
			}
			Check(Holds(client) && !Crits(client), "the shovel gives no crits");
			Item(client, TFWeaponSlot_Melee, 447);
			TF2Attrib_SetByName(GetPlayerWeaponSlot(client, TFWeaponSlot_Melee), "deploy time decreased", 0.05); // as in the weapon list
			Go(Step_Whip);
		}
		case Step_Whip:
		{
			if (waited < 1.5)
			{
				return;
			}
			Check(Holds(client) && Crits(client), "the Disciplinary Action gives crits");
			g_iSlot = TFWeaponSlot_Primary;
			g_flSwitched = 0.0;
			Go(Step_Rocket);
		}
		case Step_Rocket:
		{
			if (waited < 2.0)
			{
				return;
			}
			float crits = g_flCrits - g_flSwitched;
			Check(g_flSwitched > 0.0 && crits > 0.33 && crits < 0.5, "the crits stay 0.4 seconds after the switch to the rocket launcher (%.2f)", crits);
			Check(g_flReady < 0.3, "the rocket launcher can fire before that (after %.2f)", g_flReady);
			g_iSlot = TFWeaponSlot_Melee;
			Item(client, TFWeaponSlot_Melee, 416);
			TF2Attrib_SetByName(GetPlayerWeaponSlot(client, TFWeaponSlot_Melee), "mod crit while airborne", 1.0);
			Go(Step_Ground);
		}
		case Step_Ground:
		{
			Garden(boss, client, waited, false);
		}
		case Step_Air:
		{
			Garden(boss, client, waited, true);
		}
		case Step_Kunai:
		{
			Stab(boss, client, waited);
		}
		case Step_Decay:
		{
			if (waited < 5.0)
			{
				return;
			}
			int now = GetClientHealth(client);
			Check(now <= g_iHealth && now >= g_iHealth - 1, "the health stays: %d, and %d five seconds later", g_iHealth, now);
			if (!Turn(TFClass_Pyro, TFWeaponSlot_Primary))
			{
				Check(false, "there is a Pyro");
				Finish();
				return;
			}
			Go(Step_Blast);
		}
		case Step_Blast:
		{
			Blast(boss, client, waited);
		}
		case Step_Crit, Step_NoCrit:
		{
			Swing(boss, client, waited);
		}
	}
}

void Stab(int boss, int client, float waited)
{
	if (!g_bAttack && g_iStab == 0)
	{
		if (waited < 1.5)
		{
			return;
		}
		g_iTexts[0] = g_iTexts[1] = g_iOthers = 0;
		if (!Behind(boss, client))
		{
			Check(false, "there is room behind the boss");
			Finish();
			return;
		}
		g_iHealth = GetClientHealth(client);
		return;
	}
	if (!Stabbed(boss, "with the Kunai"))
	{
		return;
	}
	g_iStab = 0;
	Check(g_iTexts[0] == 1 && g_iTexts[1] == 1 && g_iOthers == 0, "backstab: %d text for the Spy, %d for the boss, %d for others", g_iTexts[0], g_iTexts[1], g_iOthers);
	int now = GetClientHealth(client);
	int most = GetEntProp(GetPlayerResourceEntity(), Prop_Send, "m_iMaxHealth", _, client) + 500;
	Check(now >= g_iHealth + 199 && now <= most, "the Kunai gives 200 health, at most %d (%d, then %d)", most, g_iHealth, now);
	g_iHealth = now;
	Go(Step_Decay);
}

public Action OnPlayerRunCmd(int client, int &buttons, int &impulse, float vel[3], float angles[3], int &weapon)
{
	buttons = 0;
	impulse = 0;
	weapon = 0;
	vel[0] = 0.0;
	vel[1] = 0.0;
	vel[2] = 0.0;
	if (g_iStep == Step_Wait || g_iStep == Step_Done || !IsPlayerAlive(client))
	{
		return Plugin_Changed;
	}
	int who = GetClientUserId(client);
	if (g_bAttack && (who == g_iBoss || who == g_iWho))
	{
		angles = g_flLook;
		TeleportEntity(client, NULL_VECTOR, g_flLook, NULL_VECTOR); // a bot hits where its own head looks
	}
	if (who == g_iWho)
	{
		bool ready = !g_bAir || Hang(client);
		if (g_iStep == Step_Rocket && Holds(client))
		{
			if (g_flSwitched == 0.0)
			{
				g_flSwitched = GetGameTime();
				g_flReady = GetEntPropFloat(GetPlayerWeaponSlot(client, g_iSlot), Prop_Send, "m_flNextPrimaryAttack") - g_flSwitched;
			}
			if (Crits(client))
			{
				g_flCrits = GetGameTime();
			}
		}
		int held = GetPlayerWeaponSlot(client, g_iSlot);
		if (held > 0 && GetEntPropEnt(client, Prop_Send, "m_hActiveWeapon") != held)
		{
			weapon = held; // take it in the hand
		}
		else if (g_bAttack && ready)
		{
			buttons = g_iStep == Step_Blast ? IN_ATTACK2 : IN_ATTACK;
		}
	}
	return Plugin_Changed;
}
