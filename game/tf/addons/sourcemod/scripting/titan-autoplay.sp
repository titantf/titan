// titan-autoplay — a server-side bot plays for AFK players (titantf/titan#1417).
//
// When a player goes AFK (titan-players: idlesystem or !afk) the server fills in their keys: it walks to the
// objective over the map's own nav mesh, fights what it sees and does the basics of the class. The first key,
// mouse move or chat line of the player gives control back in the same tick.
// Server side only. The player stays AFK for everything else: name tag, votes, Medics. While the bot
// plays nothing counts (titan-api drops it, see include/titan/autoplay.inc).
//
// Off by default. It plays when titan_autoplay_enabled and the setting of the running mode are on (modes.sp), the
// map has a nav mesh (Dodgeball needs none) and the player has not turned it off (account setting afkAutoplay).
// On by default is only that TF2's own bots run from the boss in Slender Fortress (slender_bots.sp).
//
// Modules (titan-autoplay/*.sp): modes (list of modes), nav (routes), sense (enemies, pickups), goal
// (objective), hunt (nearest enemy), hold (a point), class with weapons (what to hold, heal, build, disguise), slender and dodgeball
// (the bots of those two modes), slender_bots (TF2's own bots there), taunt (ends one), drive (keys of a tick),
// trial (measuring run with bots on an empty server).
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <sdktools>
#include <sdkhooks>
#include <tf2>
#include <tf2_stocks>
#include <profiler>
#include <titan/version>
#include <titan/common/chat>
#include <titan/common/entity>
#undef REQUIRE_PLUGIN
#include <titan/api>
#include <titan/chat>
#include <titan/modes>
#include <titan/afk>
#include <titan/autoplay>
#include <titan/slender>
#define REQUIRE_PLUGIN

/** After going AFK the player keeps control this long: keys of `!afk` are still going up. */
#define AUTOPLAY_WAIT 3.0
/** Mouse counts moved within a second that mean somebody is there. */
#define AUTOPLAY_MOUSE 12
/** The player's own switch (packages/contracts/src/player-settings.ts). */
#define AUTOPLAY_SETTING "afkAutoplay"
#define AUTOPLAY_KEYS (IN_FORWARD | IN_BACK | IN_MOVELEFT | IN_MOVERIGHT | IN_JUMP | IN_DUCK | IN_ATTACK | IN_ATTACK2 | IN_ATTACK3 | IN_RELOAD | IN_USE)

ConVar g_cvEnabled;

bool g_bPlaying[MAXPLAYERS + 1];
static float s_flAwayAt[MAXPLAYERS + 1];   // game time the player went AFK, 0 = here
static float s_flAfkAt[MAXPLAYERS + 1];    // the same, but mouse movement does not start it again
static float s_flStirAt[MAXPLAYERS + 1];   // last mouse movement while AFK, 0 = none
static float s_flPlaySince[MAXPLAYERS + 1];
static int s_iHeld[MAXPLAYERS + 1];        // real keys that were down when the bot took over
static int s_iMouse[MAXPLAYERS + 1];
static float s_flMouseAt[MAXPLAYERS + 1];
static GlobalForward s_hFwdStart;
static GlobalForward s_hFwdStop;
static Profiler s_hCost;

#include "titan-autoplay/modes.sp"
#include "titan-autoplay/nav_script.sp"
#include "titan-autoplay/nav.sp"
#include "titan-autoplay/sense.sp"
#include "titan-autoplay/goal.sp"
#include "titan-autoplay/hold.sp"
#include "titan-autoplay/hunt.sp"
#include "titan-autoplay/hang.sp"
#include "titan-autoplay/class.sp"
#include "titan-autoplay/slender_map.sp"
#include "titan-autoplay/slender.sp"
#include "titan-autoplay/slender_bots.sp"
#include "titan-autoplay/dodgeball.sp"
#include "titan-autoplay/taunt.sp"
#include "titan-autoplay/drive.sp"
#include "titan-autoplay/trial.sp"

public Plugin myinfo =
{
	name = "Titan Autoplay",
	author = "Titan",
	description = "A server-side bot plays for AFK players until they are back",
	version = TITAN_VERSION,
	url = "https://titan.tf"
};

public APLRes AskPluginLoad2(Handle myself, bool late, char[] error, int errMax)
{
	CreateNative("Titan_IsAutoplaying", Native_IsAutoplaying);
	CreateNative("Titan_WillAutoplay", Native_WillAutoplay);
	TitanSlender_MarkOptional();
	s_hFwdStart = new GlobalForward("Titan_OnAutoplayStart", ET_Ignore, Param_Cell);
	s_hFwdStop = new GlobalForward("Titan_OnAutoplayStop", ET_Ignore, Param_Cell);
	RegPluginLibrary("titan-autoplay");
	return APLRes_Success;
}

public any Native_IsAutoplaying(Handle plugin, int numParams)
{
	int client = GetNativeCell(1);
	return client > 0 && client <= MaxClients && g_bPlaying[client];
}

public any Native_WillAutoplay(Handle plugin, int numParams)
{
	int client = GetNativeCell(1);
	return client > 0 && client <= MaxClients && IsClientInGame(client) && !IsFakeClient(client)
		&& Autoplay_IsOn() && Autoplay_IsWanted(client);
}

public void OnPluginStart()
{
	g_cvEnabled = CreateConVar("titan_autoplay_enabled", "0",
		"A bot plays for AFK players (#1417): 0 off, 1 on", _, true, 0.0, true, 1.0);
	Modes_Init();
	SlenderBots_Init();
	s_hCost = new Profiler();
	Nav_Init();
	Trial_Init();
	HookEvent("player_spawn", Event_Spawn);
	CreateTimer(1.0, Timer_Watch, _, TIMER_REPEAT);
	for (int i = 1; i <= MaxClients; i++)
	{
		if (IsClientInGame(i))
		{
			OnClientPutInServer(i);
		}
	}
}

// The last sign of the player themselves: any mouse move, or a change of keys. Kept while they are here
// too, so the takeover line of the log says how long nobody touched anything. Engine time.
static float s_flTouchAt[MAXPLAYERS + 1];
static int s_iTouchKeys[MAXPLAYERS + 1];

public void OnPluginEnd()
{
	for (int i = 1; i <= MaxClients; i++)
	{
		Autoplay_Stop(i, "plugin ends");
	}
	SlenderBots_Report();
	Trial_Restore();
	Nav_Cleanup();
}

public void OnMapStart()
{
	Nav_OnMapStart();
	Goal_OnMapStart();
	Slender_OnMapStart();
	SlenderBots_OnMapStart();
	Trial_OnMapStart();
}

public void OnConfigsExecuted()
{
	Modes_Read();
	LogMessage("autoplay ready: enabled=%d mode=%s on=%d mvm=%d nav areas=%d (#1417)", g_cvEnabled.BoolValue, g_sMode, Modes_IsOn(), Goal_IsMvM(), Nav_Areas());
}

public void OnMapEnd()
{
	for (int i = 1; i <= MaxClients; i++)
	{
		Autoplay_Stop(i, "map ends");
	}
	SlenderBots_Report();
}

public void OnClientPutInServer(int client)
{
	g_bPlaying[client] = false;
	s_flAwayAt[client] = 0.0;
	s_flAfkAt[client] = 0.0;
	s_flStirAt[client] = 0.0;
	s_flTouchAt[client] = GetEngineTime();
	s_iTouchKeys[client] = 0;
}

public void OnClientDisconnect(int client)
{
	Autoplay_Stop(client, "left");
	s_flAwayAt[client] = 0.0;
}

public void TitanMode_OnChanged(const char[] id, const char[] gamemode)
{
	Modes_Read();
	// titan-modes knows the mode a moment after the map's configs.
	LogMessage("autoplay mode=%s on=%d", g_sMode, Modes_IsOn());
}

public void Titan_OnClientAfk(int client)
{
	s_flAwayAt[client] = GetGameTime();
	s_flAfkAt[client] = GetGameTime();
	s_flStirAt[client] = 0.0;
}

public void Titan_OnClientBack(int client)
{
	s_flAwayAt[client] = 0.0;
	Autoplay_Stop(client, "back");
}

/** A new life starts in the spawn room, so the route and the goal of the old one are nothing to go by (#4252). */
public void Event_Spawn(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (client > 0 && (g_bPlaying[client] || Trial_Drives(client)))
	{
		Drive_Reset(client);
	}
	else if (client > 0 && IsFakeClient(client))
	{
		SlenderBots_Reset(client);
	}
}

/** The player has not turned it off. While titan-api does not know the choice, nobody plays for them. */
static bool Autoplay_IsWanted(int client)
{
	int on;
	return GetFeatureStatus(FeatureType_Native, "TitanAPI_GetSetting") == FeatureStatus_Available
		&& TitanAPI_GetSetting(client, AUTOPLAY_SETTING, on) && on != 0;
}

/** Does the bot play in this mode on this map? */
static bool Autoplay_IsOn()
{
	return g_cvEnabled.BoolValue && Modes_IsOn() && Modes_CanPlay();
}

/**
 * Out of the Slender Fortress round by themselves: a bot could only stand still for them, and while a
 * bot plays nothing counts, so they would lose the win they already have (#1417). They wait as a
 * ghost, as without autoplay (#3469). Who got out while the bot played keeps the bot: that win is its own.
 */
static bool Autoplay_IsFinished(int client)
{
	return TitanSlender_IsRunning() && TitanSlender_Finished(TitanSlender_Round(), SF2_DidClientEscape(client));
}

/** Once a second: who starts, and who may not play on. */
public Action Timer_Watch(Handle timer)
{
	bool on = Autoplay_IsOn();
	for (int i = 1; i <= MaxClients; i++)
	{
		if (!IsClientInGame(i) || IsFakeClient(i))
		{
			continue;
		}
		bool wanted = on && Autoplay_IsWanted(i);
		bool may = wanted && GetClientTeam(i) > view_as<int>(TFTeam_Spectator) && TitanAfk_Is(i);
		if (g_bPlaying[i])
		{
			if (!may)
			{
				Autoplay_Stop(i, wanted ? "not AFK or no team" : (on ? "own setting is off" : "switched off"));
			}
		}
		else if (may)
		{
			if (s_flAwayAt[i] == 0.0 || s_flAwayAt[i] > GetGameTime())
			{
				s_flAwayAt[i] = GetGameTime();
			}
			else if (GetGameTime() - s_flAwayAt[i] >= AUTOPLAY_WAIT && IsPlayerAlive(i)
				&& !Autoplay_IsFinished(i))
			{
				Autoplay_Start(i);
			}
		}
	}
	return Plugin_Continue;
}

/** Seconds since a game time; -1 for never, or a time of the map before. Tells a player who sat there from one who just came back. */
static float Autoplay_Since(float at)
{
	return at <= 0.0 || at > GetGameTime() ? -1.0 : GetGameTime() - at;
}

static void Autoplay_Start(int client)
{
	Drive_Reset(client);
	g_bPlaying[client] = true;
	s_flPlaySince[client] = GetGameTime();
	s_iHeld[client] = GetClientButtons(client);
	s_iMouse[client] = 0;
	if (g_ModeOwn != ModeOwn_Slender) // that mode sets it itself, for ghosts and death scenes
	{
		SetEntProp(client, Prop_Data, "m_takedamage", 2, 1); // no AFK spawn protection in a fight
	}
	LogMessage("autoplay takeover %L class=%d mode=%s afk=%.0fs mouse=%.0fs ago idle=%.0fs", client, view_as<int>(TF2_GetPlayerClass(client)), g_sMode,
		Autoplay_Since(s_flAfkAt[client]), Autoplay_Since(s_flStirAt[client]), GetEngineTime() - s_flTouchAt[client]);
	Titan_PrintToChat(client, "You are AFK, so a bot plays for you. Move, shoot or switch weapon to take over. Turn this off in !settings, General.");
	Call_StartForward(s_hFwdStart);
	Call_PushCell(client);
	Call_Finish();
}

static void Autoplay_Stop(int client, const char[] why)
{
	if (!g_bPlaying[client])
	{
		return;
	}
	g_bPlaying[client] = false;
	LogMessage("autoplay hand-back %L after %.0fs: %s", client, GetGameTime() - s_flPlaySince[client], why);
	Call_StartForward(s_hFwdStop);
	Call_PushCell(client);
	Call_Finish();
}

/** The player did something: control back now, and no longer AFK. */
static void Autoplay_Back(int client, const char[] why)
{
	s_flAwayAt[client] = 0.0;
	Autoplay_Stop(client, why);
	Titan_PrintToChat(client, "Welcome back! You have control again.");
	TitanAfk_Touch(client);
}

public Action OnClientSayCommand(int client, const char[] command, const char[] sArgs)
{
	if (client > 0)
	{
		s_flTouchAt[client] = GetEngineTime();
	}
	// `!afk` itself is answered by titan-players.
	if (client > 0 && g_bPlaying[client] && StrContains(sArgs, "afk", false) != 1)
	{
		Autoplay_Back(client, "chat");
	}
	return Plugin_Continue;
}

/** Adds the mouse of this tick: has it moved enough within a second to mean somebody is there? */
static bool Autoplay_MouseMoved(int client, const int mouse[2])
{
	float now = GetGameTime();
	// A new map starts its clock again, so a stamp in the future is an old one.
	if (now - s_flMouseAt[client] > 1.0 || s_flMouseAt[client] > now)
	{
		s_flMouseAt[client] = now;
		s_iMouse[client] = 0;
	}
	s_iMouse[client] += (mouse[0] < 0 ? -mouse[0] : mouse[0]) + (mouse[1] < 0 ? -mouse[1] : mouse[1]);
	return s_iMouse[client] >= AUTOPLAY_MOUSE;
}

/** The keys as they came from the player, before any plugin touched them. */
public void OnPlayerRunCmdPre(int client, int buttons, int impulse, const float vel[3], const float angles[3],
	int weapon, int subtype, int cmdnum, int tickcount, int seed, const int mouse[2])
{
	if (IsFakeClient(client))
	{
		return;
	}
	if (buttons != s_iTouchKeys[client] || weapon != 0 || mouse[0] != 0 || mouse[1] != 0)
	{
		s_iTouchKeys[client] = buttons;
		s_flTouchAt[client] = GetEngineTime();
	}
	if (!g_bPlaying[client] && s_flAwayAt[client] == 0.0)
	{
		return;
	}
	if (!g_bPlaying[client])
	{
		if (mouse[0] != 0 || mouse[1] != 0)
		{
			s_flStirAt[client] = GetGameTime();
		}
		// idlesystem sees keys only: who still looks around is there, so the wait starts again.
		if (Autoplay_MouseMoved(client, mouse))
		{
			s_flAwayAt[client] = GetGameTime();
		}
		return;
	}
	s_iHeld[client] &= buttons;
	if ((buttons & AUTOPLAY_KEYS & ~s_iHeld[client]) != 0)
	{
		Autoplay_Back(client, "key");
		return;
	}
	if (weapon != 0)
	{
		Autoplay_Back(client, "weapon");
		return;
	}
	if (Autoplay_MouseMoved(client, mouse))
	{
		Autoplay_Back(client, "mouse");
	}
}

public Action OnPlayerRunCmd(int client, int &buttons, int &impulse, float vel[3], float angles[3],
	int &weapon, int &subtype, int &cmdnum, int &tickcount, int &seed, int mouse[2])
{
	bool plays = g_bPlaying[client] || Trial_Drives(client);
	if (!IsPlayerAlive(client) || (plays ? Taunt_Holds(client) : !SlenderBots_Drives(client)))
	{
		return Plugin_Continue;
	}
	s_hCost.Start();
	Drive_Tick(client, buttons, impulse, vel, angles, weapon, subtype, mouse);
	s_hCost.Stop();
	Trial_Cost(s_hCost.Time * 1000.0);
	SlenderBots_Cost(client, s_hCost.Time * 1000.0);
	return Plugin_Changed;
}

public void OnGameFrame()
{
	Trial_Frame();
}
