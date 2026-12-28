// Test plugin of slender-maps.sh: plays one round on the Slender Fortress map that is on, or on one map a round of every
// special round. It only logs what happens, slender-maps.py judges it. The map settings load it after the mode, and unload
// it first, so every map starts with a fresh plugin.
#pragma semicolon 1
#pragma newdecls required
#include <sourcemod>
#include <sdktools>
#include <sdkhooks>
#include <titan/slender-map>

public Plugin myinfo = { name = "Slender maps test" };

native int SF2_GetRoundState();
native bool SF2_IsClientEliminated(int client);
native bool SF2_DidClientEscape(int client);
native void SF2_ForceClientEscape(int client);
native int SF2_GetMaxBossCount();
native int SF2_BossIndexToBossID(int bossIndex);
native int SF2_BossIndexToEntIndex(int bossIndex);
native void SF2_GetBossName(int bossIndex, char[] buffer, int length);
native void SF2_SpawnBoss(int bossIndex, const float position[3]);
native void SF2_RemoveBoss(int bossIndex);
native int SF2_GetSpecialRoundType();
native bool SF2_IsSurvivalMap();
native bool SF2_IsBoxingMap();
native bool SF2_IsRaidMap();
native bool SF2_IsProxyMap();
native bool SF2_IsRenevantMap();
native bool SF2_IsSlaughterRunMap();

#define ROUND_ACTIVE 3
#define ROUND_ESCAPE 4
#define ROUND_OUTRO 5
#define MAX_PAGES 64
#define BOTS 8
#define SPECIAL_ROUNDS 38 // SPECIALROUND_MAXROUNDS of sf2.inc

enum Step
{
	Step_Start,    // until a round runs with players in it
	Step_Special,  // until the special round is chosen, then some seconds of play
	Step_Boss,     // a boss appears by itself, or is put on the map
	Step_Walk,     // it moves
	Step_Pages,    // every page is hit with a melee weapon
	Step_Exit,     // the exit is open
	Step_Leave,    // everybody touches it
	Step_End,      // the round is won
	Step_Done
}

Step g_Step;
float g_Since;      // of this step
float g_Begin;      // of this map or special round
int g_Pages;
bool g_Escape;
int g_Boss = -1;
float g_BossAt[3];
bool g_BossPut;
bool g_Lured;       // a player was put next to the boss that stood still
bool g_AtPage;      // the players were put at a page: no boss came near their start
float g_Moved;
float g_Came[MAXPLAYERS + 1][3]; // where a player stood before the exit
int g_Tries;
int g_Special;      // the special round that is on, 0 in a test of maps
int g_LastSpecial;
bool g_Chosen;
bool g_Ready;
bool g_Round;       // a round has started for this map or special round
int g_Winner;
ConVar g_From, g_To;

#include "slender-maps/places.sp"

public void OnPluginStart()
{
	g_From = FindConVar("slender_maps_special_from");
	g_To = FindConVar("slender_maps_special_to");
	if (g_From == null) g_From = CreateConVar("slender_maps_special_from", "0");
	if (g_To == null) g_To = CreateConVar("slender_maps_special_to", "0");
	HookEvent("teamplay_round_start", Event_Start, EventHookMode_Pre);
	HookEvent("teamplay_round_win", Event_Win);
	g_Since = g_Begin = GetGameTime();
	CreateTimer(0.5, Look, _, TIMER_REPEAT);
}

/** In the first look, half a second after the load: then the map settings have set both settings of this test. */
void Ready()
{
	g_Ready = true;
	g_Since = g_Begin = GetGameTime();
	g_Special = g_From.IntValue;
	g_LastSpecial = g_To.IntValue < SPECIAL_ROUNDS ? g_To.IntValue : SPECIAL_ROUNDS - 1;
	Set("nb_player_stop", 1);
	Say("ready");
}

void Set(const char[] name, int value)
{
	ConVar cvar = FindConVar(name);
	if (cvar != null) cvar.SetInt(value);
	else Say("no setting %s", name);
}

Action Event_Start(Event event, const char[] name, bool dontBroadcast)
{
	if (!g_Ready) Ready();
	g_Round = true;
	if (g_Special > 0)
	{
		Set("sf2_specialround_forceenable", 1);
		Set("sf2_specialround_forcetype", g_Special);
	}
	else
	{
		Set("sf2_specialround_forceenable", 0);
	}
	return Plugin_Continue;
}

void Event_Win(Event event, const char[] name, bool dontBroadcast)
{
	g_Winner = event.GetInt("team");
	Say("winner %d", g_Winner);
}

public void SF2_OnRoundStateChange(int before, int after)
{
	Say("round %d to %d", before, after);
}

void Say(const char[] format, any ...)
{
	char line[256], map[64];
	VFormat(line, sizeof(line), format, 2);
	GetCurrentMap(map, sizeof(map));
	if (g_Special > 0) LogMessage("Slender maps test: special_%d: %s", g_Special, line);
	else LogMessage("Slender maps test: %s: %s", map, line);
}

void Next(Step step)
{
	g_Step = step;
	g_Since = GetGameTime();
	g_Tries = 0;
}

/** The movements of the two repaired models come from a file of the game (titantf/titan#4300): the number of each, 0 is none. */
void SayMovements()
{
	static const char models[][] = { "tinkywinky", "slendytubbie" }, names[][] = { "idle_subtle", "walk_all", "run_all" };
	char path[PLATFORM_MAX_PATH];
	for (int i = 0; i < sizeof(models); i++)
	{
		Format(path, sizeof(path), "models/titan/sf2/%s/%s.mdl", models[i], models[i]);
		int found[sizeof(names)], prop = CreateEntityByName("prop_dynamic_override");
		PrecacheModel(path);
		DispatchKeyValue(prop, "model", path);
		DispatchSpawn(prop);
		for (int j = 0; j < sizeof(names); j++)
		{
			SetEntProp(prop, Prop_Send, "m_nSequence", 0);
			SetVariantString(names[j]);
			AcceptEntityInput(prop, "SetAnimation");
			found[j] = GetEntProp(prop, Prop_Send, "m_nSequence");
		}
		RemoveEntity(prop);
		Say("movements %s idle %d walk %d run %d", models[i], found[0], found[1], found[2]);
	}
}

/** The special rounds that become another one: double roulette, surprise and vote. */
bool Becomes(int special)
{
	return special == 9 || special == 18 || special == 25;
}

/** The game adds no bots by itself while nobody is on, and an empty server stands still. One in each look. */
void AddBots()
{
	static const char classes[][] = { "soldier", "scout", "heavyweapons", "medic", "demoman", "pyro", "sniper", "engineer" };
	int count;
	for (int client = 1; client <= MaxClients; client++) if (IsClientConnected(client)) count++;
	if (count < BOTS) ServerCommand("tf_bot_add 1 %s red normal noquota", classes[count]);
}

int FindBosses(bool say)
{
	char name[64];
	int count, most = SF2_GetMaxBossCount();
	g_Boss = -1;
	for (int i = 0; i < most; i++)
	{
		if (SF2_BossIndexToBossID(i) == -1) continue;
		count++;
		if (g_Boss == -1) g_Boss = i;
		if (say)
		{
			SF2_GetBossName(i, name, sizeof(name));
			Say("boss %d %s", i, name);
		}
	}
	return count;
}

void RemoveBosses()
{
	int most = SF2_GetMaxBossCount();
	for (int i = 0; i < most; i++) if (SF2_BossIndexToBossID(i) != -1) SF2_RemoveBoss(i);
}

/** A boss of the round that stands on the map, -1 when none does. */
int BossOnMap()
{
	int most = SF2_GetMaxBossCount();
	for (int i = 0; i < most; i++)
	{
		if (SF2_BossIndexToBossID(i) == -1) continue;
		int entity = SF2_BossIndexToEntIndex(i);
		if (entity > MaxClients && IsValidEntity(entity)) return i;
	}
	return -1;
}

Action Look(Handle timer)
{
	if (g_Step == Step_Done) return Plugin_Stop;
	if (!g_Ready) Ready();
	float now = GetGameTime(), time = now - g_Since;
	int state = SF2_GetRoundState(), first, count = Players(first);
	if (now - g_Begin > (g_Special > 0 ? 150.0 : 420.0))
	{
		Say("too long: step %d, round state %d, %d players", g_Step, state, count);
		Finish();
		return Plugin_Continue;
	}
	if (state == ROUND_OUTRO && g_Step > Step_Start && g_Step < Step_Pages)
	{
		Say("over early: step %d, winner %d", g_Step, g_Winner);
		Finish();
		return Plugin_Continue;
	}
	switch (g_Step)
	{
		case Step_Start:
		{
			AddBots();
			if (time > 60.0 && g_Tries == 0)
			{
				g_Tries++;
				Say("no round after 60 seconds: round state %d, %d players", state, count);
				ServerCommand("mp_restartgame_immediate 1");
			}
			if (!g_Round || state != ROUND_ACTIVE || count == 0) return Plugin_Continue;
			g_Winner = 0;
			g_Escape = TitanSlender_MapGoals(g_Pages);
			int pages[MAX_PAGES];
			Say("players %d after %.0f seconds", count, now - g_Begin);
			if (g_Special > 0)
			{
				g_Chosen = false;
				Next(Step_Special);
				return Plugin_Continue;
			}
			Say("goal pages %d placed %d escape %d", g_Pages, FindPages(pages), g_Escape);
			Say("kind survival %d boxing %d raid %d proxy %d renevant %d slaughter %d", SF2_IsSurvivalMap(), SF2_IsBoxingMap(),
				SF2_IsRaidMap(), SF2_IsProxyMap(), SF2_IsRenevantMap(), SF2_IsSlaughterRunMap());
			SayStuck("start", false);
			SayMovements();
			char own[64], usual[64];
			ConVar mainBoss = FindConVar("sf2_boss_main");
			mainBoss.GetString(own, sizeof(own));
			mainBoss.GetDefault(usual, sizeof(usual));
			if (!StrEqual(own, usual, false)) Say("own boss %s", own);
			Say("bosses %d", FindBosses(true));
			Next(Step_Boss);
		}
		case Step_Special:
		{
			if (!g_Chosen)
			{
				int type = SF2_GetSpecialRoundType();
				if (type != g_Special && time < 40.0 && !(Becomes(g_Special) && type > 0 && time > 10.0)) return Plugin_Continue;
				Say("chosen %d after %.0f seconds", type, time);
				g_Chosen = true;
				g_Since = now;
				return Plugin_Continue;
			}
			if (time < (Becomes(g_Special) ? 5.0 : 8.0)) return Plugin_Continue;
			Say("bosses %d", FindBosses(false));
			RemoveBosses();
			Next(Step_Pages);
		}
		case Step_Boss:
		{
			int boss = BossOnMap();
			Safe(true);
			// The clock of the map runs on, 60 seconds on some maps: this step and the next have to fit in it.
			if (boss == -1 && time < (g_AtPage ? 30.0 : 15.0)) return Plugin_Continue;
			if (boss == -1 && !g_AtPage)
			{
				g_AtPage = true;
				Say("%d players put at a page", ToPage());
				return Plugin_Continue;
			}
			if (boss == -1 && !g_BossPut)
			{
				if (FindBosses(false) == 0)
				{
					Say("boss none");
					Next(Step_Pages);
					return Plugin_Continue;
				}
				float at[3];
				int pages[MAX_PAGES], pageCount = FindPages(pages);
				if (pageCount > 0) GetEntPropVector(pages[0], Prop_Data, "m_vecAbsOrigin", at);
				else GetClientAbsOrigin(first, at);
				Ground(at);
				g_BossPut = true;
				SF2_SpawnBoss(g_Boss, at);
				return Plugin_Continue;
			}
			if (boss == -1)
			{
				if (time < 35.0) return Plugin_Continue;
				Say("boss not on the map, also when put there");
				RemoveBosses();
				Next(Step_Pages);
				return Plugin_Continue;
			}
			g_Boss = boss;
			GetEntPropVector(SF2_BossIndexToEntIndex(boss), Prop_Data, "m_vecAbsOrigin", g_BossAt);
			Say("boss on the map after %.0f seconds, by itself %d", time, !g_BossPut);
			g_Moved = 0.0;
			Next(Step_Walk);
		}
		case Step_Walk:
		{
			int entity = SF2_BossIndexToBossID(g_Boss) == -1 ? -1 : SF2_BossIndexToEntIndex(g_Boss);
			if (entity > MaxClients && IsValidEntity(entity))
			{
				float at[3];
				GetEntPropVector(entity, Prop_Data, "m_vecAbsOrigin", at);
				float far = GetVectorDistance(at, g_BossAt);
				if (far > g_Moved) g_Moved = far;
			}
			if (time < (g_Lured ? 16.0 : 8.0) && g_Moved < 100.0) return Plugin_Continue;
			if (g_Moved < 100.0 && !g_Lured && entity > MaxClients && IsValidEntity(entity))
			{
				// A boss that nobody is near may wait where it is: with a player in its sight it has to go.
				g_Lured = true;
				Say("a player next to the boss, %.0f units away", Lure(first, entity));
				return Plugin_Continue;
			}
			Say("boss moved %.0f units, with a player next to it %d", g_Moved, g_Lured);
			RemoveBosses();
			Next(Step_Pages);
		}
		case Step_Pages:
		{
			RemoveBosses(); // none ends the round from here on
			Safe(false);
			int pages[MAX_PAGES], left = FindPages(pages);
			if (left == 0 || state != ROUND_ACTIVE)
			{
				if (time < 2.0) return Plugin_Continue;
				Say("pages left %d, round state %d, escaped %d", left, state, Escaped());
				Next(state == ROUND_ESCAPE ? Step_Exit : Step_End);
				return Plugin_Continue;
			}
			if (count == 0 || time > 40.0)
			{
				Say("pages cannot be taken: %d left, %d players", left, count);
				Next(Step_End);
				return Plugin_Continue;
			}
			// Slender Fortress takes a page in its own damage hook, which this call skips unless told not to.
			SDKHooks_TakeDamage(pages[0], first, first, 50.0, DMG_CLUB, _, _, _, false);
		}
		case Step_Exit:
		{
			RemoveBosses();
			int open;
			float middle[3];
			int all = Exits(open, middle);
			if (open == 0 && time < (g_Special > 0 ? 1.0 : 120.0)) return Plugin_Continue;
			Say("exits %d open %d after %.0f seconds", all, open, time);
			if (open == 0 || g_Special > 0)
			{
				for (int client = 1; client <= MaxClients; client++) if (InRound(client)) SF2_ForceClientEscape(client);
				Next(Step_End);
				return Plugin_Continue;
			}
			Next(Step_Leave);
		}
		case Step_Leave:
		{
			RemoveBosses();
			if (count == 0 || state == ROUND_OUTRO)
			{
				Say("left by the exit %d, tries %d", Escaped(), g_Tries);
				SayStuck("outside", true);
				Next(Step_End);
				return Plugin_Continue;
			}
			if (g_Tries >= 16)
			{
				Say("left by the exit %d, still in %d", Escaped(), count);
				for (int client = 1; client <= MaxClients; client++)
				{
					if (!InRound(client)) continue;
					float at[3];
					GetClientAbsOrigin(client, at);
					Say("still in: came from %.0f %.0f %.0f, is at %.0f %.0f %.0f", g_Came[client][0], g_Came[client][1], g_Came[client][2], at[0], at[1], at[2]);
					SF2_ForceClientEscape(client);
				}
				Next(Step_End);
				return Plugin_Continue;
			}
			int open;
			float middle[3];
			Exits(open, middle);
			if (open == 0) return Plugin_Continue;
			// An exit counts who walks into it, not who already stands in it: in, and out again for the next try. Out is
			// where the map puts who escaped: some maps have a spawn that touches the exit.
			float away[3];
			bool known = EscapePoint(away);
			for (int client = 1; client <= MaxClients; client++)
			{
				if (!InRound(client)) continue;
				if (g_Tries == 0) GetClientAbsOrigin(client, g_Came[client]);
				TeleportEntity(client, g_Tries % 2 == 0 ? middle : known ? away : g_Came[client], NULL_VECTOR, NULL_VECTOR);
			}
			g_Tries++;
		}
		case Step_End:
		{
			if (state != ROUND_OUTRO && time < 12.0) return Plugin_Continue;
			if (state == ROUND_OUTRO && time < 2.0) return Plugin_Continue;
			Say("end: round state %d, winner %d, escaped %d", state, g_Winner, Escaped());
			Finish();
		}
	}
	return Plugin_Continue;
}

int Escaped()
{
	int count;
	for (int client = 1; client <= MaxClients; client++) if (IsClientInGame(client) && SF2_DidClientEscape(client)) count++;
	return count;
}

/** A boss must not end the round before it has been seen to move. */
void Safe(bool on)
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (InRound(client)) SetEntProp(client, Prop_Data, "m_takedamage", on ? 0 : 2);
	}
}

/** The map or the special round is through: the next special round, or the end. */
void Finish()
{
	Say("done");
	if (g_Special > 0 && g_Special < g_LastSpecial)
	{
		g_Special++;
		g_Begin = GetGameTime();
		g_Round = false;
		if (SF2_GetRoundState() != ROUND_OUTRO) ServerCommand("mp_restartgame_immediate 1");
		Next(Step_Start);
		return;
	}
	Next(Step_Done);
}
