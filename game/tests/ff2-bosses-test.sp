// Test plugin of game/tests/ff2-bosses.sh (titantf/titan#3707): one round with every Freak Fortress 2 boss against one
// lone player. Never on a live server.
//
// One bot outside the quota stands for the player, tf_bot_quota adds the other one, as on the live server. Both stand
// still. In each round the boss gets a full rage and uses it with the voice command that players use; what changes in
// the next seconds is written down. The boss must be open to damage again after it. Then the boss, the player or both in
// the same moment die, in turns, and the round must end with the right winner: the players when the boss is dead (#5360). The Gentle Spy must stun the player, and Seeman, who uses a second rage in the middle of the
// first one, must walk again after it. The Blitzkrieg's damage settings and
// rocket pattern must work. The lone player has x10 weapons though he is a robot, the boss has none (#6109). Epic Scout first takes out his shield a few times (ff2-bosses-weapons.sp). It logs
// "BO ok: <check>", "BO FAILED: <check>" and "BO look: <fact>", and "BO done" at the end.
//
// With bo_maps 1 it plays one round with the first boss on each map that the server loads: the round starts, both live for
// 15 seconds, and it ends when one of them dies. "BO done" then comes once for each map.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <sdkhooks>
#include <sdktools>
#include <tf2>
#include <tf2_stocks>

#define FF2_RUNS 1
#define ROUND_WAIT 240.0 // the first round: the map, the bots, the wait for players
#define NEXT_WAIT 60.0
#define RAGE_WAIT 7.0
#define HEALTH 20000
#define LIVE 15.0         // on a map: this long both live
#define VOICE_WAIT 2.5
#define OPEN_WAIT 15.0    // the longest rage that protects a boss takes 10 seconds
#define HIT 100000.0      // more than any boss has
#define LIVES 10          // more than any boss has
#define CONDITIONS 131

native int FF2_GetBossIndex(int client);
native int FF2_GetRoundState();
native int FF2_GetBossRageDamage(int boss);
native bool FF2_GetBossSpecial(int boss, char[] name, int length, int meaning = 0);
native float FF2_GetBossCharge(int boss, int slot);
native void FF2_SetBossCharge(int boss, int slot, float value);

enum
{
	Phase_Wait = 0, // for the round of boss g_iNumber
	Phase_Shield,   // only Epic Scout
	Phase_Stand,
	Phase_Rage,
	Phase_Open,     // until the boss takes damage again
	Phase_Live,     // on a map: nothing kills one of them
	Phase_End,      // one of the two dies
	Phase_Done
}

int g_iPhase;
float g_flSince;
int g_iNumber;
int g_iFailed;    // rounds that did not come
int g_iBoss;      // userids
int g_iPlayer;
char g_sName[64];
char g_sRage[300]; // what the rage changed
bool g_bHad[2][CONDITIONS];
int g_iWeapon;
int g_iEntities;
int g_iMost;
int g_iHurt;
int g_iWinner;    // the team that won the round, 0 for a draw, -1 before its end
bool g_bHit;      // both lived until the test killed one or both
int g_iVoice;     // how often the voice command was used
int g_iMaps;
bool g_bSecond;   // Seeman has used his second rage
ConVar g_cvMaps;

#include "ff2-bosses-conditions.sp"
#include "ff2-bosses-rage.sp"
#include "ff2-bosses-weapons.sp"

public Plugin myinfo =
{
	name = "Titan test: every boss",
	author = "Titan",
	description = "A round and a rage of every boss",
	version = "1.0.0",
	url = "https://titan.tf"
};

public APLRes AskPluginLoad2(Handle self, bool late, char[] error, int length)
{
	MarkNativeAsOptional("TF2CustAttr_GetFloat");
	return APLRes_Success;
}

public void OnPluginStart()
{
	g_cvMaps = CreateConVar("bo_maps", "0", "One round on each map instead of one round with each boss");
	g_cvX10Bots = CreateConVar("bo_x10_bots", "0", "tf2x10_includebots of the live map config");
	Conditions_Start();
	HookEvent("teamplay_round_win", Event_Win);
}

void Event_Win(Event event, const char[] name, bool dontBroadcast)
{
	g_iWinner = event.GetInt("team");
}

public void OnMapStart()
{
	g_iPhase = Phase_Done;
	g_iFailed = 0;
	CreateTimer(5.0, Timer_Start, _, TIMER_FLAG_NO_MAPCHANGE);
}

Action Timer_Start(Handle timer)
{
	ServerCommand("sm_cvar ff2_game_raids 0");
	X10_Config();
	bool here = false; // still, from the last map
	char name[MAX_NAME_LENGTH];
	for (int client = 1; client <= MaxClients; client++)
	{
		here = here || (IsClientInGame(client) && GetClientName(client, name, sizeof(name)) && StrEqual(name, "Lone player"));
	}
	if (!here)
	{
		ServerCommand("tf_bot_add 1 soldier red noquota \"Lone player\"");
	}
	if (g_cvMaps.BoolValue)
	{
		ServerCommand("ff2_override #0");
		GetCurrentMap(g_sName, sizeof(g_sName));
		g_iNumber = g_iMaps++; // the boss dies on one map, the lone player on the next one
		g_iBoss = 0;
		g_iPlayer = 0;
		Go(Phase_Wait);
	}
	else
	{
		Next(0);
	}
	CreateTimer(0.1, Timer_Step, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	return Plugin_Stop;
}

void Go(int phase)
{
	g_iPhase = phase;
	g_flSince = GetGameTime();
}

float Waited()
{
	return GetGameTime() - g_flSince;
}

void Check(bool good, const char[] format, any ...)
{
	char text[420];
	VFormat(text, sizeof(text), format, 3);
	LogMessage("BO %s: %s", good ? "ok" : "FAILED", text);
}

void Next(int number)
{
	if (g_cvMaps.BoolValue)
	{
		LogMessage("BO done");
		Go(Phase_Done);
		return;
	}
	g_iNumber = number;
	g_iBoss = 0;
	g_iPlayer = 0;
	char name[64];
	if (number > 0 && !FF2_GetBossSpecial(number, name, sizeof(name), 1))
	{
		LogMessage("BO done");
		Go(Phase_Done);
		return;
	}
	ServerCommand("ff2_override #%d", number);
	Go(Phase_Wait);
}

bool RoundRuns()
{
	return GameRules_GetRoundState() == RoundState_Stalemate && GameRules_GetProp("m_bInWaitingForPlayers", 1) == 0
		&& FF2_GetRoundState() == FF2_RUNS;
}

int Find(bool boss, int &count)
{
	int found = 0;
	count = 0;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client) && IsPlayerAlive(client) && GetClientTeam(client) > 1 && (FF2_GetBossIndex(client) >= 0) == boss)
		{
			found = client;
			count++;
		}
	}
	return found;
}

Action Timer_Step(Handle timer)
{
	int boss = GetClientOfUserId(g_iBoss);
	int player = GetClientOfUserId(g_iPlayer);
	switch (g_iPhase)
	{
		case Phase_Wait:
		{
			int bosses, players;
			boss = Find(true, bosses);
			player = Find(false, players);
			if (RoundRuns() && bosses == 1 && players == 1)
			{
				Begin(boss, player);
			}
			else if (Waited() > (g_cvMaps.BoolValue || (g_iNumber == 0 && g_iFailed == 0) ? ROUND_WAIT : NEXT_WAIT))
			{
				if (g_cvMaps.BoolValue)
				{
					Check(false, "%s: a round starts (TF2 %d, FF2 %d, %d bosses, %d players)", g_sName,
						view_as<int>(GameRules_GetRoundState()), FF2_GetRoundState(), bosses, players);
					Next(0);
					return Plugin_Stop;
				}
				Check(false, "boss %d: a round runs (TF2 %d, FF2 %d, %d bosses, %d players)", g_iNumber,
					view_as<int>(GameRules_GetRoundState()), FF2_GetRoundState(), bosses, players);
				if (++g_iFailed > 2)
				{
					LogMessage("BO done");
					Go(Phase_Done);
				}
				else
				{
					ServerCommand("mp_restartgame_immediate 1");
					Next(g_iNumber + 1);
				}
			}
		}
		case Phase_Shield:
		{
			if (Both(boss, player) && Shield_Step(boss))
			{
				Go(Phase_Stand);
			}
		}
		case Phase_Stand:
		{
			if (!Both(boss, player))
			{
				return Plugin_Continue;
			}
			if (Waited() <= 2.0)
			{
				return Plugin_Continue;
			}
			int index = FF2_GetBossIndex(boss);
			if (g_iVoice == 0)
			{
				if (StrEqual(g_sName, BLITZ_BOSS))
				{
					Blitz_Check(boss, player);
				}
				Snapshot(boss, player);
				if (FF2_GetBossRageDamage(index) < 0)
				{
					LogMessage("BO look: %s: damage gives this boss no rage", g_sName);
					Go(Phase_Rage);
					return Plugin_Continue;
				}
				FF2_SetBossCharge(index, 0, 100.0);
			}
			// Again until it works: an ability list (Epic Scout) opens the rage only with its next look at the charge.
			float before = FF2_GetBossCharge(index, 0);
			g_iVoice++;
			FakeClientCommand(boss, "voicemenu 0 0");
			float after = FF2_GetBossCharge(index, 0);
			Watch(boss, player);
			bool used = after < 50.0;
			if (used || Waited() > 2.0 + VOICE_WAIT)
			{
				Check(used, "%s: the voice command uses the rage (%.0f, then %.0f, at try %d)", g_sName, before, after, g_iVoice);
				Go(Phase_Rage);
			}
		}
		case Phase_Live:
		{
			if (Waited() > LIVE)
			{
				bool bossLives = boss != 0 && IsPlayerAlive(boss), playerLives = player != 0 && IsPlayerAlive(player);
				bool good = bossLives && playerLives && RoundRuns();
				Check(good, "%s: both live after %.0f seconds (boss %s, player %s)", g_sName, LIVE, bossLives ? "alive" : "dead", playerLives ? "alive" : "dead");
				if (!good)
				{
					Next(0);
					return Plugin_Stop;
				}
				Go(Phase_End);
			}
		}
		case Phase_Rage:
		{
			if (boss != 0 && player != 0)
			{
				Watch(boss, player);
				if (StrEqual(g_sName, "Seeman"))
				{
					SecondRage(boss, player);
				}
			}
			if (Waited() > RAGE_WAIT || boss == 0 || player == 0 || !IsPlayerAlive(boss) || !IsPlayerAlive(player))
			{
				if (g_iMost > g_iEntities + 2)
				{
					Note("%d new things in the map", g_iMost - g_iEntities);
				}
				if (g_iHurt > 0)
				{
					Note("%d damage to the player", g_iHurt);
				}
				LogMessage("BO look: %s: the rage does: %s", g_sName, g_sRage[0] == '\0' ? "nothing that this test sees" : g_sRage);
				if (StrEqual(g_sName, "GentleSpy"))
				{
					Check(g_bHad[1][TFCond_Dazed], "%s: the rage stuns the player", g_sName);
				}
				Go(Phase_Open);
			}
		}
		case Phase_Open:
		{
			if (boss == 0 || player == 0 || !IsPlayerAlive(boss) || !IsPlayerAlive(player))
			{
				Go(Phase_End);
				return Plugin_Continue;
			}
			int takes = GetEntProp(boss, Prop_Data, "m_takedamage");
			bool open = takes == 2 && !Protected(boss);
			if (open || Waited() > OPEN_WAIT)
			{
				Check(open, "%s: takes damage after the rage (m_takedamage %d, %s)", g_sName, takes, Protected(boss) ? "protected" : "not protected");
				MoveType moves = GetEntityMoveType(boss);
				Check(moves == MOVETYPE_WALK, "%s: can walk after the rage%s (move type %d)", g_sName, g_bSecond ? " and a second one" : "", moves);
				Go(Phase_End);
			}
		}
		case Phase_End:
		{
			static const char who[][] = { "boss", "lone player", "boss and the lone player" };
			int dies = g_iNumber % 3;
			if (FF2_GetRoundState() != FF2_RUNS)
			{
				Check(true, "%s: the round ends when the %s dies", g_sName, who[dies]);
				int team = dies == 1 ? 3 : 2;
				Check(!g_bHit || g_iWinner == team, "%s: team %d wins when the %s dies (winner %d)", g_sName, team, who[dies], g_iWinner);
				Next(g_iNumber + 1);
			}
			else if (Waited() > 20.0)
			{
				Check(false, "%s: the round ends when the %s dies", g_sName, who[dies]);
				ForcePlayerSuicide(boss != 0 ? boss : player);
				Next(g_iNumber + 1);
			}
			else if (Waited() > 1.0 && boss != 0 && player != 0)
			{
				g_bHit = g_bHit || (IsPlayerAlive(boss) && IsPlayerAlive(player));
				// One hit that is enough, and none that a rage takes away: each hit fills the rage of a boss again.
				if (dies != 1)
				{
					// All his lives at once, so that both can die in the same moment.
					for (int hit = 0; hit < LIVES && IsPlayerAlive(boss) && !Protected(boss); hit++)
					{
						SDKHooks_TakeDamage(boss, player, player, HIT, DMG_BULLET);
					}
				}
				if (dies == 2 && !IsPlayerAlive(boss) && IsPlayerAlive(player))
				{
					ForcePlayerSuicide(player);
				}
				else if (dies == 1 && IsPlayerAlive(player) && !Protected(player))
				{
					SDKHooks_TakeDamage(player, boss, boss, HIT, DMG_BULLET);
				}
			}
		}
	}
	return g_iPhase == Phase_Done ? Plugin_Stop : Plugin_Continue;
}

/** Both are there and alive; else the round of this boss is given up. */
bool Both(int boss, int player)
{
	if (boss != 0 && player != 0 && IsPlayerAlive(boss) && IsPlayerAlive(player))
	{
		return true;
	}
	Check(false, "%s: the boss and the player live until the rage", g_sName);
	Go(Phase_End);
	return false;
}

void Begin(int boss, int player)
{
	g_iBoss = GetClientUserId(boss);
	g_iPlayer = GetClientUserId(player);
	g_iWinner = -1;
	g_bHit = false;
	if (g_cvMaps.BoolValue)
	{
		float a[3], b[3];
		GetClientAbsOrigin(boss, a);
		GetClientAbsOrigin(player, b);
		Check(true, "%s: a round starts, boss and player %.0f apart", g_sName, GetVectorDistance(a, b));
		Go(Phase_Live);
		return;
	}
	g_iVoice = 0;
	g_bSecond = false;
	FF2_GetBossSpecial(FF2_GetBossIndex(boss), g_sName, sizeof(g_sName), 0);
	char wanted[64], model[PLATFORM_MAX_PATH];
	FF2_GetBossSpecial(g_iNumber, wanted, sizeof(wanted), 1);
	Check(StrEqual(wanted, g_sName), "%s: a round with one lone player runs (wanted %s)", g_sName, wanted);
	GetEntPropString(boss, Prop_Data, "m_ModelName", model, sizeof(model));
	Check(model[0] != '\0' && StrContains(model, "error") == -1 && FileExists(model, true), "%s: has the model %s", g_sName, model);
	LogMessage("BO look: %s: %d health against one player, %d weapons, in team %d", g_sName, GetClientHealth(boss), Weapons(boss), GetClientTeam(boss));
	Check(Weapons(boss) > 0, "%s: has a weapon", g_sName);
	X10_Check(boss, player);
	SetEntityHealth(player, HEALTH);
	SDKHook(player, SDKHook_OnTakeDamageAlivePost, OnHurt);
	Together(boss, player);
	Go(Shield_Start(boss) ? Phase_Shield : Phase_Stand);
}

/** The boss next to the player, with nothing between them; where there is no room, in the player's own place. */
void Together(int boss, int player)
{
	static const float near[] = { 200.0, 140.0, 100.0, 60.0 };
	float from[3], to[3], dir[3], angles[3];
	GetClientAbsOrigin(player, from);
	from[2] += 10.0;
	for (int i = 0; i < 24 * sizeof(near); i++)
	{
		angles[1] = 15.0 * (i % 24);
		GetAngleVectors(angles, dir, NULL_VECTOR, NULL_VECTOR);
		ScaleVector(dir, near[i / 24]);
		AddVectors(from, dir, to);
		TR_TraceHullFilter(from, to, { -25.0, -25.0, 0.0 }, { 25.0, 25.0, 83.0 }, MASK_PLAYERSOLID, Filter_NoPlayers);
		if (!TR_DidHit())
		{
			angles[1] += 180.0; // at the player
			TeleportEntity(boss, to, angles, { 0.0, 0.0, 0.0 });
			return;
		}
	}
	char what[64] = "the map";
	int hit = TR_GetEntityIndex();
	if (hit > 0)
	{
		GetEntityClassname(hit, what, sizeof(what));
	}
	LogMessage("BO look: %s: no room next to the player at %.0f %.0f %.0f (%s%s), so in the same place", g_sName, from[0], from[1], from[2],
		what, TR_StartSolid() ? ", from the start" : "");
	TeleportEntity(boss, from, NULL_VECTOR, { 0.0, 0.0, 0.0 });
}

bool Filter_NoPlayers(int entity, int mask)
{
	return entity < 1 || entity > MaxClients;
}

public void OnHurt(int victim, int attacker, int inflictor, float damage, int damagetype)
{
	g_flHit = damage;
	if (g_iPhase == Phase_Rage || (g_iPhase == Phase_Stand && g_iVoice > 0))
	{
		g_iHurt += RoundFloat(damage);
	}
}

public Action OnPlayerRunCmd(int client, int &buttons, int &impulse, float vel[3], float angles[3], int &weapon)
{
	if (g_iPhase == Phase_Done || !IsFakeClient(client))
	{
		return Plugin_Continue;
	}
	buttons = 0;
	impulse = 0;
	vel[0] = 0.0;
	vel[1] = 0.0;
	vel[2] = 0.0;
	if (g_iPhase == Phase_Shield && client == GetClientOfUserId(g_iBoss))
	{
		weapon = Shield_Switch(client);
	}
	return Plugin_Changed;
}
