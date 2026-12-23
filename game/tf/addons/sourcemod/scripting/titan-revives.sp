// titan-revives: revive markers for every class (titantf/titan#901), ported
// from Renown's revives.
//
// A human who dies leaves a revive marker (TF2's entity_revive_marker, the one
// a Medic heals in Mann vs. Machine). A living teammate of any class who stands
// on it brings them back: titan_revive_seconds alone, faster with more
// teammates, like pushing a cart. TF2's own MvM markers work the same way, so
// in MvM a non-Medic can revive too.
//
// The heal goes through TF2's CTFReviveMarker::AddMarkerHealth
// (gamedata/titan.revivemarker.txt), so the revive screen, sound, teleport and
// event are Valve's. When a TF2 update breaks it, the plugin heals the marker
// itself and respawns the player there (logged once).
//
// Each helper gets a revive_player_complete event (titan-law counts it for
// contracts and challenges as revive_player) and base XP `xp:revive` through
// titan-economy, with a chat line that names the other player (#747).
//
// Where: titan_revive_enabled (0 off, 1 by mode, 2 every mode). By mode is a
// normal server (titan-modes detected no mode) or a mode of
// titan_revive_modes, never on an arena map or with a boss mode in
// sm_servertype (titan-revives/gate.sp). The Reanimator (titan-consumables)
// and a marker never revive twice: whichever finishes first brings the player
// back, the other finds a living player and stops (Timer_Reanimate and
// Tick_Markers both check IsPlayerAlive).
//
// Net load (#900): one marker and at most one beam per dead player, no temp
// entities, at most two HUD box messages a second per helper (box.sp) and one
// HUD line for the dead player each 0.25 s tick; markers stop when the server is
// short of edicts (Titan_EntityRoom).
//
// Modules (titan-revives/*.sp): gate (where), native (TF2's heal), markers
// (making, finding, beams), box and box_pure (the helper's HUD box, #1438), hud
// (the dead player's line, the prompt), tick (the revive itself), api (natives
// for other plugins, include/titan/revives.inc: the side quest's downed Medic,
// #1184).
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#undef REQUIRE_PLUGIN
#include <titan/chat>
#define REQUIRE_PLUGIN
#include <sdktools>
#include <sdkhooks>
#include <tf2>
#include <tf2_stocks>
#include <ripext>
#include <titan/api>
#include <titan/common/chat>
#include <titan/version>
#include <titan/common/entity>
#include <titan/common/utf8>
#undef REQUIRE_PLUGIN
#include <titan/economy>
#include <titan/modes>
#define REQUIRE_PLUGIN

/** Seconds between revive ticks. */
#define REVIVE_TICK 0.25
/** targetname of the markers this plugin makes (TF2's own MvM markers have none). */
#define REVIVE_MARKER_NAME "titan_revive_marker"
/** Base XP per revive for each helper, in milli-XP (contract `xp:revive`, base 15 XP). */
#define REVIVE_XP_MILLI 15000

/** Columns of g_Markers: one row per revive marker. */
enum
{
	Rec_Marker = 0,   // entity reference of the marker
	Rec_Owner,        // client index of the dead player
	Rec_Progress,     // float: fallback heal so far
	Rec_Beam,         // entity reference of the heal beam, or -1
	Rec_BeamHelper,   // client the beam starts at, or 0
	Rec_Expires,      // float: GetGameTime() when this plugin's marker goes (0.0 = never)
	Rec_Columns
};

ArrayList g_Markers;
ConVar g_cvEnabled;
ConVar g_cvModes;
ConVar g_cvSeconds;
ConVar g_cvRadius;
ConVar g_cvLifetime;
ConVar g_cvBots;
bool g_bActive;
bool g_bPrompted[MAXPLAYERS + 1];

#include "titan-revives/gate.sp"
#include "titan-revives/native.sp"
#include "titan-revives/markers.sp"
#include "titan-revives/box_pure.sp"
#include "titan-revives/hud.sp"
#include "titan-revives/box.sp"
#include "titan-revives/tick.sp"
#include "titan-revives/api.sp"

public Plugin myinfo =
{
	name = "Titan Revives",
	author = "Titan",
	description = "Revive markers for every class: stand on a fallen teammate to bring them back",
	version = TITAN_VERSION,
	url = "https://titan.tf"
};

public APLRes AskPluginLoad2(Handle myself, bool late, char[] error, int err_max)
{
	Api_Register();
	return APLRes_Success;
}

public void OnPluginStart()
{
	g_Markers = new ArrayList(Rec_Columns);
	g_cvEnabled = CreateConVar("titan_revive_enabled", "1", "Revive markers (#901): 0 off, 1 on a normal server and the modes of titan_revive_modes (never boss modes or arena), 2 on every mode", _, true, 0.0, true, 2.0);
	g_cvModes = CreateConVar("titan_revive_modes", "mvm machine-attacks mann-vs-mann stop-that-tank attack-on-teufort x1000 class-wars randomizer halloween winter uberupgrades player-destruction huntsman-hell", "titan-modes ids (space separated) where revive markers run with titan_revive_enabled 1; with no mode they always run");
	g_cvSeconds = CreateConVar("titan_revive_seconds", "4.0", "Seconds one teammate needs to revive a player at their marker (two teammates take half as long)", _, true, 0.5, true, 60.0);
	g_cvRadius = CreateConVar("titan_revive_radius", "96.0", "How close (units) a teammate stands to a revive marker to revive", _, true, 32.0, true, 512.0);
	g_cvLifetime = CreateConVar("titan_revive_marker_lifetime", "30", "Seconds a revive marker of this plugin stays (0 = until the player respawns); TF2's own MvM markers keep TF2's rules", _, true, 0.0);
	g_cvBots = CreateConVar("titan_revive_bots", "0", "Tests: bots also leave revive markers (1); humans always revive", _, true, 0.0, true, 1.0);
	g_cvEnabled.AddChangeHook(Revives_OnGateCvar);
	g_cvModes.AddChangeHook(Revives_OnGateCvar);

	HookEvent("player_death", Event_ReviveDeath);
	HookEvent("player_spawn", Event_ReviveSpawn);
	HookEvent("teamplay_round_start", Event_ReviveRoundStart, EventHookMode_PostNoCopy);

	// Late load: markers already in the world.
	int marker = -1;
	while ((marker = FindEntityByClassname(marker, "entity_revive_marker")) != -1)
	{
		Markers_Register(marker, -1, 0.0);
	}
}

public void OnPluginEnd()
{
	Markers_RemoveAllOwn();
}

public void OnMapStart()
{
	// TF2 precaches this one only on MvM maps: a revive elsewhere would be silent.
	PrecacheScriptSound("MVM.PlayerRevived");
	PrecacheSound(REVIVE_HEAL_SOUND, true);
	g_Markers.Clear();
	for (int client = 1; client <= MaxClients; client++)
	{
		g_bPrompted[client] = false;
		g_bHudOn[client] = false;
		Box_Reset(client);
	}
	CreateTimer(REVIVE_TICK, Timer_ReviveTick, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
}

public void OnConfigsExecuted()
{
	Native_Ensure();
	Gate_Update();
}

public void TitanMode_OnChanged(const char[] id, const char[] gamemode)
{
	Gate_Update();
}

public void Revives_OnGateCvar(ConVar convar, const char[] oldValue, const char[] newValue)
{
	Gate_Update();
}

public void OnClientDisconnect(int client)
{
	Markers_RemoveOwned(client);
	g_bPrompted[client] = false;
	g_bHudOn[client] = false;
	Box_Reset(client);
}

public void OnEntityCreated(int entity, const char[] classname)
{
	if (entity > MaxClients && StrEqual(classname, "entity_revive_marker", false))
	{
		SDKHook(entity, SDKHook_SpawnPost, OnReviveMarkerSpawnPost);
	}
}

public void OnReviveMarkerSpawnPost(int entity)
{
	if (IsValidEntity(entity))
	{
		Markers_Register(entity, -1, 0.0);
	}
}

public void OnEntityDestroyed(int entity)
{
	if (entity > MaxClients && g_Markers != null)
	{
		Markers_Forget(entity);
	}
}

public void Event_ReviveDeath(Event event, const char[] name, bool dontBroadcast)
{
	if (!g_bActive || (event.GetInt("death_flags") & TF_DEATHFLAG_DEADRINGER))
	{
		return;
	}
	int userid = event.GetInt("userid");
	// A self kill (the kill command, own rockets) leaves no marker: no revive XP on demand.
	if (userid == event.GetInt("attacker"))
	{
		return;
	}
	CreateTimer(0.2, Timer_EnsureReviveMarker, userid, TIMER_FLAG_NO_MAPCHANGE);
}

public void Event_ReviveSpawn(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (client > 0)
	{
		Markers_RemoveOwned(client);
		g_bPrompted[client] = false;
	}
}

public void Event_ReviveRoundStart(Event event, const char[] name, bool dontBroadcast)
{
	Markers_RemoveAllOwn();
	Gate_Update();
}

public Action Timer_EnsureReviveMarker(Handle timer, any userid)
{
	int client = GetClientOfUserId(userid);
	if (g_bActive && Revives_CanOwn(client) && !IsPlayerAlive(client) && Markers_FindForOwner(client) == -1)
	{
		Markers_Create(client);
	}
	return Plugin_Stop;
}

/** A player in RED or BLU who may leave a marker: a human, or a bot with titan_revive_bots 1. */
bool Revives_CanOwn(int client)
{
	return client > 0 && client <= MaxClients && IsClientInGame(client) && GetClientTeam(client) > 1
		&& (!IsFakeClient(client) || g_cvBots.BoolValue);
}

/** A human in game (revives, chat lines and XP are for humans). */
bool Revives_IsHuman(int client)
{
	return client > 0 && client <= MaxClients && IsClientInGame(client) && !IsFakeClient(client);
}
