// Test plugin for backbling.sh (titantf/titan#332): are backblings on the back, and who is sent them. Never on a live server.
//
// It stands in for titan-api (it is compiled as titan-api.smx) and gives titan-effects a loadout, so everything from
// "the loadout came" on is the real plugin. Nine bots, one of each class, wear them; a friend and an enemy stand beside
// them. The engine makes a snapshot for each bot (sv_stressbots), and after CheckTransmit this plugin reads which
// entities are in it. What a client draws of it is not tested here.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <sdktools>
#include <dhooks>
#include <tf2>
#include <tf2_stocks>

#define WEARERS 9
#define FRIEND 9
#define ENEMY 10
#define BOTS 11
#define STAND 110.0
#define ATTACHMENT "flag"

char g_sSlugs[WEARERS][] = { "traffic_cone", "bucket", "milk_jug", "wall_clock", "oil_drum", "lantern", "jack_o_lantern", "gargoyle", "great_sword" };
char g_sModels[WEARERS][] =
{
	"models/props_gameplay/orange_cone001.mdl",
	"models/props_2fort/metalbucket001.mdl",
	"models/props_2fort/milkjug001.mdl",
	"models/props_spytech/wall_clock.mdl",
	"models/props_2fort/oildrum.mdl",
	"models/props_2fort/lantern001_off.mdl",
	"models/props_halloween/jackolantern_01.mdl",
	"models/props_halloween/gargoyle_backpack.mdl",
	"models/weapons/c_models/c_claymore/c_claymore.mdl"
};
/** By TFClassType; the wearer of row i is class i + 1. */
char g_sClasses[WEARERS + 1][] = { "?", "Scout", "Sniper", "Soldier", "Demoman", "Medic", "Heavy", "Pyro", "Spy", "Engineer" };

int g_iBot[BOTS];
char g_sSlot[MAXPLAYERS + 1][32];
bool g_bLow[MAXPLAYERS + 1];
bool g_bOld[MAXPLAYERS + 1];    // their Titan content is outdated
bool g_bLoaded[MAXPLAYERS + 1];
GlobalForward g_hOnLoaded, g_hOnSection;
float g_vStand[BOTS][3];
int g_iProp[WEARERS];          // the newest model of each wearer, as a reference
int g_iProps[WEARERS];         // how many they own now
int g_iSnaps[BOTS];            // snapshots since bb_watch
int g_iSent[WEARERS][BOTS];    // of those, with the model of this wearer
int g_iLost;                   // snapshots without the viewer: the offsets are wrong
DynamicHook g_hTransmit;

public Plugin myinfo = { name = "Backbling test", author = "titan.tf", description = "CI only", version = "1", url = "https://titan.tf" };

public APLRes AskPluginLoad2(Handle myself, bool late, char[] error, int errMax)
{
	RegPluginLibrary("titan-api");
	CreateNative("TitanAPI_IsPlayerLoaded", Native_IsPlayerLoaded);
	CreateNative("TitanAPI_GetString", Native_GetString);
	CreateNative("TitanAPI_GetSetting", Native_GetSetting);
	CreateNative("TitanAPI_SetSetting", Native_SetSetting);
	CreateNative("TitanAPI_IsPlayerFromCache", Native_No);
	CreateNative("TitanAPI_GetBool", Native_No);
	g_hOnLoaded = new GlobalForward("TitanAPI_OnPlayerLoaded", ET_Ignore, Param_Cell, Param_Cell);
	g_hOnSection = new GlobalForward("TitanAPI_OnPlayerSectionUpdated", ET_Ignore, Param_Cell, Param_String);
	return APLRes_Success;
}

public void OnPluginStart()
{
	RegServerCmd("bb_bots", Command_Bots);
	RegServerCmd("bb_join", Command_Join);
	RegServerCmd("bb_round", Command_Round);
	RegServerCmd("bb_slot", Command_Slot);
	RegServerCmd("bb_low", Command_Low);
	RegServerCmd("bb_old", Command_Old);
	RegServerCmd("bb_do", Command_Do);
	RegServerCmd("bb_watch", Command_Watch);
	RegServerCmd("bb_judge", Command_Judge);
	RegServerCmd("bb_expect", Command_Expect);
	HookUserMessage(GetUserMessageId("SayText2"), Message_Chat);
	HookUserMessage(GetUserMessageId("SayText"), Message_Chat);
	HookUserMessage(GetUserMessageId("TextMsg"), Message_Chat);
	ConVar stress = FindConVar("sv_stressbots");
	if (stress != null)
	{
		stress.Flags &= ~FCVAR_CHEAT;
		stress.IntValue = 1;
	}
	HookTransmit();
	LogMessage("BB loaded, sv_stressbots %s", stress == null ? "is gone" : "on");
}

public void OnMapStart()
{
	char map[64];
	GetCurrentMap(map, sizeof(map));
	LogMessage("BB map %s", map);
}

void Judge(bool good, const char[] format, any ...)
{
	char text[400];
	VFormat(text, sizeof(text), format, 3);
	LogMessage("BB %s %s", good ? "ok" : "FAIL", text);
}

#include "backbling/sent.sp"

/* ------------------------------ the stand-in API ----------------------------- */

any Native_IsPlayerLoaded(Handle plugin, int params)
{
	return g_bLoaded[GetNativeCell(1)];
}

any Native_GetString(Handle plugin, int params)
{
	int client = GetNativeCell(1);
	char path[96], text[64];
	GetNativeString(2, path, sizeof(path));
	if (g_sSlot[client][0] != '\0' && StrEqual(path, "loadout.slots.backbling.function"))
	{
		strcopy(text, sizeof(text), g_sSlot[client]);
	}
	else if (g_sSlot[client][0] != '\0' && StrEqual(path, "loadout.slots.backbling.name"))
	{
		FormatEx(text, sizeof(text), "Backbling: %s", g_sSlot[client]);
	}
	SetNativeString(3, text, GetNativeCell(4));
	return text[0] != '\0';
}

any Native_GetSetting(Handle plugin, int params)
{
	char key[32];
	GetNativeString(2, key, sizeof(key));
	bool old = StrEqual(key, "contentOff");
	if (!old && !StrEqual(key, "lowPerformance"))
	{
		return false;
	}
	SetNativeCellRef(3, old ? g_bOld[GetNativeCell(1)] : g_bLow[GetNativeCell(1)]);
	return true;
}

any Native_SetSetting(Handle plugin, int params)
{
	return 0;
}

/** Round End Music asks these two. titan-effects does not load without one of them (#7033). */
any Native_No(Handle plugin, int params)
{
	return false;
}

/** As titan-api tells it: the first time all of it, then the section that changed. */
void Tell(int client, const char[] section)
{
	if (!g_bLoaded[client])
	{
		g_bLoaded[client] = true;
		Call_StartForward(g_hOnLoaded);
		Call_PushCell(client);
		Call_PushCell(false);
		Call_Finish();
		return;
	}
	Call_StartForward(g_hOnSection);
	Call_PushCell(client);
	Call_PushString(section);
	Call_Finish();
}

/* --------------------------------- the bots -------------------------------- */

bool Here(int who)
{
	return g_iBot[who] > 0 && IsClientInGame(g_iBot[who]);
}

public void OnClientDisconnect(int client)
{
	g_bLoaded[client] = false;
	g_bLow[client] = false;
	g_bOld[client] = false;
	g_sSlot[client][0] = '\0';
	for (int who = 0; who < BOTS; who++)
	{
		if (g_iBot[who] == client)
		{
			g_iBot[who] = 0;
		}
	}
}

Action Command_Bots(int args)
{
	for (int who = 0; who < BOTS; who++)
	{
		if (!Here(who))
		{
			char name[32];
			FormatEx(name, sizeof(name), "Test %s", who < WEARERS ? g_sClasses[who + 1] : (who == FRIEND ? "Friend" : "Enemy"));
			g_iBot[who] = CreateFakeClient(name);
		}
	}
	CreateTimer(3.0, Timer_Join, _, TIMER_FLAG_NO_MAPCHANGE);
	return Plugin_Handled;
}

Action Timer_Join(Handle timer)
{
	Command_Join(0);
	return Plugin_Stop;
}

/** bb_join: everyone new, on their places. */
Action Command_Join(int args)
{
	if (!FindPlace())
	{
		LogMessage("BB no room for the bots");
		return Plugin_Handled;
	}
	for (int who = 0; who < BOTS; who++)
	{
		Join(who);
	}
	LogMessage("BB bots in");
	return Plugin_Handled;
}

void Join(int who)
{
	int bot = g_iBot[who];
	if (!Here(who))
	{
		return;
	}
	int team = who == ENEMY ? 3 : 2;
	if (GetClientTeam(bot) != team)
	{
		ChangeClientTeam(bot, team);
	}
	TF2_SetPlayerClass(bot, who < WEARERS ? view_as<TFClassType>(who + 1) : TFClass_Heavy);
	TF2_RespawnPlayer(bot);
	SetEntProp(bot, Prop_Data, "m_takedamage", 0);
	TeleportEntity(bot, g_vStand[who], view_as<float>({ 0.0, 0.0, 0.0 }), view_as<float>({ 0.0, 0.0, 0.0 }));
}

/** A spawn point with room on both sides: the wearers in the middle (friends do not push each other), the two others beside. */
bool FindPlace()
{
	int spawn = -1;
	while ((spawn = FindEntityByClassname(spawn, "info_player_teamspawn")) != -1)
	{
		float from[3];
		GetEntPropVector(spawn, Prop_Data, "m_vecAbsOrigin", from);
		from[2] += 8.0;
		bool room = true;
		for (int who = 0; who < BOTS && room; who++)
		{
			g_vStand[who] = from;
			g_vStand[who][1] += who == FRIEND ? STAND : (who == ENEMY ? -STAND : 0.0);
			float down[3];
			down = g_vStand[who];
			down[2] -= 40.0;
			TR_TraceHullFilter(from, g_vStand[who], view_as<float>({ -26.0, -26.0, 0.0 }), view_as<float>({ 26.0, 26.0, 84.0 }), MASK_PLAYERSOLID, Filter_World);
			room = !TR_DidHit();
			TR_TraceRayFilter(g_vStand[who], down, MASK_PLAYERSOLID, RayType_EndPoint, Filter_World);
			room = room && TR_DidHit();
		}
		if (room)
		{
			return true;
		}
	}
	return false;
}

bool Filter_World(int entity, int mask)
{
	return entity > MaxClients || entity == 0;
}

public Action OnPlayerRunCmd(int client, int &buttons, int &impulse, float vel[3], float angles[3], int &weapon)
{
	buttons = 0;
	impulse = 0;
	weapon = 0;
	for (int i = 0; i < 3; i++)
	{
		vel[i] = 0.0;
		angles[i] = 0.0;
	}
	return Plugin_Changed;
}

Action Message_Chat(UserMsg id, BfRead msg, const int[] players, int count, bool reliable, bool init)
{
	char text[256], all[256];
	while (msg.BytesLeft > 0)
	{
		text[0] = '\0';
		int got = msg.ReadString(text, sizeof(text));
		if (StrContains(text, "on your back") != -1)
		{
			strcopy(all, sizeof(all), text);
		}
		if (got <= 0 && text[0] == '\0' && msg.BytesLeft < 2)
		{
			break;
		}
	}
	if (all[0] != '\0' && count > 0)
	{
		ReplaceString(all, sizeof(all), "\x07", "#");
		ReplaceString(all, sizeof(all), "\x01", "");
		LogMessage("BB info chat to %N, %d bytes: %s", players[0], strlen(all), all);
	}
	return Plugin_Continue;
}

/* ------------------------------- the commands ------------------------------ */

int Who(int arg)
{
	char name[16];
	GetCmdArg(arg, name, sizeof(name));
	for (int who = 0; who < WEARERS; who++)
	{
		if (StrEqual(name, g_sClasses[who + 1], false))
		{
			return who;
		}
	}
	return StrEqual(name, "enemy") ? ENEMY : FRIEND;
}

/** bb_round <n>: everyone gets the item n places after their own; nine rounds are all 81 pairs. */
Action Command_Round(int args)
{
	int round = GetCmdArgInt(1);
	for (int who = 0; who < WEARERS; who++)
	{
		if (Here(who))
		{
			strcopy(g_sSlot[g_iBot[who]], sizeof(g_sSlot[]), g_sSlugs[(who + round) % WEARERS]);
			Tell(g_iBot[who], "loadout");
		}
	}
	return Plugin_Handled;
}

/** bb_slot <who> [item]: another item, or an empty slot. */
Action Command_Slot(int args)
{
	int bot = g_iBot[Who(1)];
	g_sSlot[bot][0] = '\0';
	if (args > 1)
	{
		GetCmdArg(2, g_sSlot[bot], sizeof(g_sSlot[]));
	}
	Tell(bot, "loadout");
	return Plugin_Handled;
}

/** bb_old <who> <0|1>: outdated Titan content, as titan-server/contentoff.sp sets it. */
Action Command_Old(int args)
{
	int bot = g_iBot[Who(1)];
	g_bOld[bot] = GetCmdArgInt(2) != 0;
	Tell(bot, "settings");
	return Plugin_Handled;
}

/** bb_low <who> <0|1>: Low Performance Mode. */
Action Command_Low(int args)
{
	int bot = g_iBot[Who(1)];
	g_bLow[bot] = GetCmdArgInt(2) != 0;
	Tell(bot, "settings");
	return Plugin_Handled;
}

/** bb_do <who> <what> */
Action Command_Do(int args)
{
	int who = Who(1), bot = g_iBot[who];
	char what[16];
	GetCmdArg(2, what, sizeof(what));
	if (StrEqual(what, "tp") || StrEqual(what, "fp"))
	{
		SetVariantInt(StrEqual(what, "tp") ? 1 : 0); // as titan-cosmetics/thirdperson.sp does for !tp
		AcceptEntityInput(bot, "SetForcedTauntCam");
	}
	else if (StrEqual(what, "taunt"))
	{
		FakeClientCommand(bot, "taunt");
	}
	else if (StrEqual(what, "cloak"))
	{
		TF2_AddCondition(bot, TFCond_Stealthed, TFCondDuration_Infinite);
	}
	else if (StrEqual(what, "uncloak"))
	{
		TF2_RemoveCondition(bot, TFCond_Stealthed);
	}
	else if (StrEqual(what, "disguise"))
	{
		TF2_DisguisePlayer(bot, TFTeam_Blue, TFClass_Heavy, g_iBot[ENEMY]);
	}
	else if (StrEqual(what, "undisguise"))
	{
		TF2_RemovePlayerDisguise(bot);
	}
	else if (StrEqual(what, "die"))
	{
		SetEntProp(bot, Prop_Data, "m_takedamage", 2);
		ForcePlayerSuicide(bot);
	}
	else if (StrEqual(what, "spawn"))
	{
		Join(who);
	}
	return Plugin_Handled;
}

/** bb_watch: count from here on. */
Action Command_Watch(int args)
{
	g_iLost = 0;
	for (int who = 0; who < BOTS; who++)
	{
		g_iSnaps[who] = 0;
		for (int wearer = 0; wearer < WEARERS; wearer++)
		{
			g_iSent[wearer][who] = 0;
		}
	}
	return Plugin_Handled;
}
