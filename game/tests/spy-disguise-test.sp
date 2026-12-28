// Test plugin for spy-disguise.sh (titantf/titan#1841): what a disguised Spy looks like to whom. Never on a live server.
//
// Bots stand still. The engine makes a snapshot for each of them (sv_stressbots), and after CheckTransmit this plugin
// reads which entities are in it. The parts of a look come from Test_Parts in the test copies of the plugins
// (game/tests/spy-disguise/*.inc). Each snapshot is judged:
//   - while the Spy is disguised, nothing of their own look is sent to anyone
//   - what is copied is sent to the enemy team only, and to nobody without a disguise
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <sdktools>
#include <sdkhooks>
#include <dhooks>
#include <tf2>
#include <tf2_stocks>
#include <tf2attributes>
#include <titan/skin-copy>
#include <titan/effect-end>

#define PARTS 40
#define BITS 64          // 2048 edicts
#define PLUGINS 6
#define STAND 110.0
#define EDGE 2           // ticks

enum { Kind_Own, Kind_Enemy, Kind_Friends };
enum { Who_Target, Who_Spy, Who_Enemy, Who_Friend, Who_Count };

enum struct Part
{
	int ref;
	int kind;
	int plugin;
	int part;
	bool ended;
}

char g_sWho[Who_Count][] = { "target", "spy", "enemy", "friend" };
char g_sNames[Who_Count][] = { "Test Target", "Test Spy", "Test Enemy", "Test Friend" };
char g_sPlugins[][] = { "titan-hud", "titan-effects", "titan-plus", "titan-consumables", "titan-cosmetics", "pets_tf2", "titan-tf2loadout" };
char g_sParts[PLUGINS][7][16] =
{
	{ "title", "title-effect", "emote-effect", "title-letter", "title-letter", "title-letter", "title-letter" },
	{ "trail", "emote", "", "", "", "", "" },
	{ "plus-trail", "lost-1", "lost-2", "lost-3", "lost-4", "lost-5", "lost-6" },
	{ "dust", "", "", "", "", "", "" },
	{ "respawn-effect", "skin", "statue", "", "", "", "" },
	{ "pet", "", "", "", "", "", "" }
};

int g_iBot[Who_Count];
float g_vStand[Who_Count][3];
ArrayList g_hParts;
StringMap g_hTold;
int g_iBits[Who_Count][BITS];
bool g_bSnap[Who_Count], g_bWas[Who_Count];   // a snapshot since the last frame; the Spy was disguised in it
int g_iSnaps[Who_Count];
int g_iSent[Who_Count][3][PLUGINS][7];        // snapshots with this part, since dsg_watch
int g_iBad;
bool g_bLast;                                 // disguised in the newest snapshot
int g_iSwitch, g_iSince[Who_Count];           // the tick of the last switch, and how long before each snapshot that was
int g_iEdges;                                 // parts that were let through for it
bool g_bNothing;                              // no part may be sent at all (cloaked)
int g_iChanged;                               // the tick the disguise came on or went off
DynamicHook g_hTransmit;
bool g_bEnemySide;                            // the target is on BLU, the Spy on RED

public Plugin myinfo = { name = "Spy disguise test", author = "titan.tf", description = "CI only", version = "1", url = "https://titan.tf" };

public void OnPluginStart()
{
	g_hParts = new ArrayList(sizeof(Part));
	g_hTold = new StringMap();
	RegServerCmd("dsg_bots", Command_Bots);
	RegServerCmd("dsg_look", Command_Look);
	RegServerCmd("dsg_spawn", Command_Spawn);
	RegServerCmd("dsg_disguise", Command_Disguise);
	RegServerCmd("dsg_end", Command_End);
	RegServerCmd("dsg_watch", Command_Watch);
	RegServerCmd("dsg_judge", Command_Judge);
	RegServerCmd("dsg_items", Command_Items);
	RegServerCmd("dsg_custom", Command_Custom);
	RegServerCmd("dsg_aim", Command_Aim);
	RegServerCmd("dsg_cloak", Command_Cloak);
	RegServerCmd("dsg_left", Command_Left);
	Dance_Commands();
	Viewer_Commands();
	ConVar stress = FindConVar("sv_stressbots");
	if (stress != null)
	{
		stress.Flags &= ~FCVAR_CHEAT;
		stress.IntValue = 1;
	}
	HookTransmit();
	LogMessage("DSG loaded, sv_stressbots %s", stress == null ? "is gone" : "on");
}

#include "spy-disguise/sent.sp"
#include "spy-disguise/items.sp"
#include "spy-disguise/dance.sp"
#include "spy-disguise/viewers.sp"

/* --------------------------------- the bots -------------------------------- */

bool Here(int who)
{
	return g_iBot[who] > 0 && IsClientInGame(g_iBot[who]);
}

public void OnClientDisconnect(int client)
{
	for (int who = 0; who < Who_Count; who++)
	{
		if (g_iBot[who] == client)
		{
			g_iBot[who] = 0;
			g_bSnap[who] = false; // taken before they left: nobody to read it for
		}
	}
}

Action Command_Bots(int args)
{
	for (int who = 0; who < Who_Count; who++)
	{
		if (!Here(who))
		{
			g_iBot[who] = CreateFakeClient(g_sNames[who]);
		}
	}
	CreateTimer(3.0, Timer_Join, _, TIMER_FLAG_NO_MAPCHANGE);
	return Plugin_Handled;
}

Action Timer_Join(Handle timer)
{
	if (!g_bEnemySide && !FindPlace())
	{
		LogMessage("DSG no room for the bots");
		return Plugin_Stop;
	}
	g_bEnemySide = true;
	for (int who = 0; who < Who_Count; who++)
	{
		Join(who);
	}
	LogMessage("DSG bots in");
	return Plugin_Stop;
}

void Join(int who)
{
	int bot = g_iBot[who];
	if (!Here(who))
	{
		return;
	}
	int team = who == Who_Target || who == Who_Enemy ? 3 : 2;
	if (GetClientTeam(bot) != team)
	{
		ChangeClientTeam(bot, team);
	}
	TF2_SetPlayerClass(bot, who == Who_Spy ? TFClass_Spy : (who == Who_Target ? TFClass_Soldier : TFClass_Heavy));
	TF2_RespawnPlayer(bot);
	SetEntProp(bot, Prop_Data, "m_takedamage", 0);
	TeleportEntity(bot, g_vStand[who], NULL_VECTOR, view_as<float>({ 0.0, 0.0, 0.0 }));
}

/** A spawn point with room on all sides: the Spy in the middle, the others around, nobody in the way of another. */
bool FindPlace()
{
	static const float around[Who_Count][2] = { { 1.0, 0.0 }, { 0.0, 0.0 }, { 0.0, 1.0 }, { 0.0, -1.0 } };
	int spawn = -1;
	while ((spawn = FindEntityByClassname(spawn, "info_player_teamspawn")) != -1)
	{
		float from[3];
		GetEntPropVector(spawn, Prop_Data, "m_vecAbsOrigin", from);
		from[2] += 8.0;
		bool room = true;
		for (int who = 0; who < Who_Count && room; who++)
		{
			g_vStand[who] = from;
			g_vStand[who][0] += around[who][0] * STAND;
			g_vStand[who][1] += around[who][1] * STAND;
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
	vel[0] = 0.0;
	vel[1] = 0.0;
	vel[2] = 0.0;
	if (!Here(Who_Spy) || !Here(Who_Target) || !IsPlayerAlive(client))
	{
		return Plugin_Changed;
	}
	int other = client == g_iBot[Who_Spy] ? g_iBot[Who_Target] : g_iBot[Who_Spy];
	float eyes[3], at[3], way[3];
	GetClientEyePosition(client, eyes);
	GetClientAbsOrigin(other, at);
	at[2] += 45.0;
	MakeVectorFromPoints(eyes, at, way);
	GetVectorAngles(way, angles);
	if (angles[0] > 180.0)
	{
		angles[0] -= 360.0;
	}
	TeleportEntity(client, NULL_VECTOR, angles, NULL_VECTOR);
	return Plugin_Changed;
}

/* ------------------------------- the commands ------------------------------ */

Handle PluginOf(int plugin)
{
	char file[64];
	FormatEx(file, sizeof(file), "%s.smx", g_sPlugins[plugin]);
	return FindPluginByFile(file);
}

Function Find(int plugin, const char[] name)
{
	Handle handle = PluginOf(plugin);
	return handle == null || GetPluginStatus(handle) != Plugin_Running ? INVALID_FUNCTION : GetFunctionByName(handle, name);
}

int Who(int arg)
{
	char name[16];
	GetCmdArg(arg, name, sizeof(name));
	for (int who = 0; who < Who_Count; who++)
	{
		if (StrEqual(name, g_sWho[who]))
		{
			return who;
		}
	}
	return Who_Spy;
}

/** dsg_look <who> <look> [loadout]: only the loadout (before a spawn), or all but that. */
Action Command_Look(int args)
{
	int who = Who(1), look = GetCmdArgInt(2);
	bool loadout = args > 2;
	for (int plugin = 0; plugin < sizeof(g_sPlugins) && Here(who); plugin++)
	{
		Function give = Find(plugin, "Test_Look");
		if ((plugin == PLUGINS) != loadout)
		{
			continue;
		}
		if (give == INVALID_FUNCTION)
		{
			Judge(false, "%s does not run", g_sPlugins[plugin]);
			continue;
		}
		Call_StartFunction(PluginOf(plugin), give);
		Call_PushCell(g_iBot[who]);
		Call_PushCell(plugin != 4 && look >= 4 ? 1 : look);
		Call_Finish();
	}
	LogMessage("DSG look %d on %s", look, g_sWho[who]);
	return Plugin_Handled;
}

Action Command_Spawn(int args)
{
	Join(Who(1));
	return Plugin_Handled;
}

/** dsg_disguise [class]: as the target, of their class or another one. */
Action Command_Disguise(int args)
{
	if (Here(Who_Spy) && Here(Who_Target))
	{
		TF2_DisguisePlayer(g_iBot[Who_Spy], TFTeam_Blue, args > 0 ? view_as<TFClassType>(GetCmdArgInt(1)) : TFClass_Soldier, g_iBot[Who_Target]);
	}
	return Plugin_Handled;
}

/** dsg_end <how>: the ways out of a disguise, or what happens to the target. */
Action Command_End(int args)
{
	char how[16];
	GetCmdArg(1, how, sizeof(how));
	int spy = g_iBot[Who_Spy];
	if (StrEqual(how, "off"))
	{
		TF2_RemovePlayerDisguise(spy);
	}
	else if (StrEqual(how, "death"))
	{
		ForcePlayerSuicide(spy);
	}
	else if (StrEqual(how, "class"))
	{
		TF2_SetPlayerClass(spy, TFClass_Scout);
		TF2_RespawnPlayer(spy);
	}
	else if (StrEqual(how, "team"))
	{
		ChangeClientTeam(spy, 3);
	}
	else if (StrEqual(how, "round"))
	{
		int win = CreateEntityByName("game_round_win");
		DispatchKeyValue(win, "force_map_reset", "1");
		DispatchSpawn(win);
		SetVariantInt(2);
		AcceptEntityInput(win, "SetTeam");
		AcceptEntityInput(win, "RoundWin");
	}
	else if (StrEqual(how, "target-death"))
	{
		ForcePlayerSuicide(g_iBot[Who_Target]);
	}
	else if (StrEqual(how, "target-leaves"))
	{
		KickClient(g_iBot[Who_Target], "test");
	}
	LogMessage("DSG end: %s", how);
	return Plugin_Handled;
}

Action Command_Cloak(int args)
{
	if (GetCmdArgInt(1) != 0)
	{
		TF2_AddCondition(g_iBot[Who_Spy], TFCond_Stealthed, TFCondDuration_Infinite);
	}
	else
	{
		TF2_RemoveCondition(g_iBot[Who_Spy], TFCond_Stealthed);
	}
	return Plugin_Handled;
}

/** What each viewer reads when they aim at the Spy: the enemy the target, a teammate the Spy themselves. */
Action Command_Aim(int args)
{
	for (int who = Who_Enemy; who <= Who_Friend; who++)
	{
		char title[64];
		int target = 0;
		Call_StartFunction(PluginOf(0), Find(0, "Test_Aim"));
		Call_PushCell(g_iBot[who]);
		Call_PushStringEx(title, sizeof(title), SM_PARAM_STRING_UTF8, SM_PARAM_COPYBACK);
		Call_PushCell(sizeof(title));
		Call_Finish(target);
		int sees = GetClientAimTarget(g_iBot[who], true);
		Judge(sees == g_iBot[Who_Spy] && target == g_iBot[who == Who_Enemy ? Who_Target : Who_Spy], "the %s aims at %s and reads %s, title \"%s\"", g_sWho[who],
			sees > 0 ? g_sNames[NameOf(sees)] : "nobody", target > 0 && target <= MaxClients ? g_sNames[NameOf(target)] : "nobody", title);
	}
	return Plugin_Handled;
}

int NameOf(int client)
{
	for (int who = 0; who < Who_Count; who++)
	{
		if (g_iBot[who] == client)
		{
			return who;
		}
	}
	return 0;
}
