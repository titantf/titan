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
// titan-economy, with a chat line that names the other player (#747). So does a
// Medic whose beam heals the marker, from any distance.
//
// Where: titan_revive_enabled (0 off, 1 by mode, 2 every mode). By mode is a
// normal server (titan-modes detected no mode) or a mode of
// titan_revive_modes, never on an arena map or with a boss mode in
// sm_servertype (titan-revives/gate.sp). The Reanimator (titan-consumables)
// and a marker never revive twice: whichever finishes first brings the player
// back, the other finds a living player and stops (Timer_Reanimate and
// Tick_Markers both check IsPlayerAlive).
//
// The respawn waits while a teammate revives the player, for a Medic too, and
// goes on titan_revive_hold_grace after the reviver left. It never waits longer
// than titan_revive_hold_limit in one death, and the player can press reload to
// respawn at once (#1680, titan-revives/hold.sp).
//
// Net load (#900): one marker and at most one beam per dead player, no temp
// entities, at most two HUD box messages a second per helper (box.sp) and one
// HUD line for the dead player each 0.25 s tick; markers stop when the server is
// short of edicts (Titan_EntityRoom).
//
// Modules (titan-revives/*.sp): gate (where), native (TF2's heal), markers
// (making, finding, beams), box and box_pure (the helper's HUD box, #1438), hud
// (the dead player's line, the prompt), hold and hold_pure (the respawn waits for
// a revive, #1680), round_pure (when a round takes revives), tick (the revive itself), api (natives for other plugins,
// include/titan/revives.inc: the side quest's downed Medic, #1184).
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
#include <titan/common/tf2>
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
ConVar g_cvHoldGrace;
ConVar g_cvHoldLimit;
bool g_bActive;
bool g_bPrompted[MAXPLAYERS + 1];
float g_fTeamChange[MAXPLAYERS + 1]; // GetGameTime() when the player last changed team
bool g_bSelfKill[MAXPLAYERS + 1];    // their last death was their own doing: reviving them pays nothing (#6411)

#include "titan-revives/gate.sp"
#include "titan-revives/native.sp"
#include "titan-revives/markers.sp"
#include "titan-revives/box_pure.sp"
#include "titan-revives/hud.sp"
#include "titan-revives/box.sp"
#include "titan-revives/hold_pure.sp"
#include "titan-revives/hold.sp"
#include "titan-revives/round_pure.sp"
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
	g_cvModes = CreateConVar("titan_revive_modes", "mvm machine-attacks mann-vs-mann stop-that-tank attack-on-teufort x1000 class-wars randomizer halloween winter player-destruction huntsman-hell", "titan-modes ids (space separated) where revive markers run with titan_revive_enabled 1; with no mode they always run");
	g_cvSeconds = CreateConVar("titan_revive_seconds", "4.0", "Seconds one teammate needs to revive a player at their marker (two teammates take half as long)", _, true, 0.5, true, 60.0);
	g_cvRadius = CreateConVar("titan_revive_radius", "96.0", "How close (units) a teammate stands to a revive marker to revive", _, true, 32.0, true, 512.0);
	g_cvLifetime = CreateConVar("titan_revive_marker_lifetime", "30", "Seconds a revive marker of this plugin stays (0 = until the player respawns); TF2's own MvM markers keep TF2's rules", _, true, 0.0);
	g_cvBots = CreateConVar("titan_revive_bots", "0", "Tests: bots also leave revive markers (1); humans always revive", _, true, 0.0, true, 1.0);
	g_cvHoldGrace = CreateConVar("titan_revive_hold_grace", "2.0", "Seconds a player's respawn still waits after their reviver left or died (#1680); TF2's own markers wait 2", _, true, 0.0, true, 10.0);
	g_cvHoldLimit = CreateConVar("titan_revive_hold_limit", "20.0", "Longest time (seconds) revives keep a player from respawning in one death (#1680); then they respawn", _, true, 5.0, true, 120.0);
	g_cvEnabled.AddChangeHook(Revives_OnGateCvar);
	g_cvModes.AddChangeHook(Revives_OnGateCvar);

	HookEvent("player_death", Event_ReviveDeath);
	HookEvent("player_spawn", Event_ReviveSpawn);
	HookEvent("teamplay_round_start", Event_ReviveRoundStart, EventHookMode_PostNoCopy);
	HookEvent("teamplay_round_win", Event_ReviveRoundOver, EventHookMode_PostNoCopy);
	HookEvent("teamplay_round_stalemate", Event_ReviveRoundOver, EventHookMode_PostNoCopy);
	HookEvent("mvm_wave_failed", Event_ReviveRoundOver, EventHookMode_PostNoCopy);
	HookEvent("mvm_wave_complete", Event_ReviveWaveComplete, EventHookMode_PostNoCopy);
	HookEvent("player_team", Event_ReviveTeam);
	for (int client = 1; client <= MaxClients; client++)
	{
		Hold_Clear(client);
	}

	// Late load: markers already in the world.
	int marker = -1;
	while ((marker = FindEntityByClassname(marker, "entity_revive_marker")) != -1)
	{
		Markers_Register(marker, -1, 0.0);
	}
}

public void OnPluginEnd()
{
	Hold_CancelAll();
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
		g_fTeamChange[client] = 0.0;
		g_bHudOn[client] = false;
		Box_Reset(client);
		Hold_Clear(client);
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
	Hold_Clear(client);
	Markers_RemoveOwned(client);
	Beam_StopFrom(client);
	g_bPrompted[client] = false;
	g_fTeamChange[client] = 0.0;
	g_bSelfKill[client] = false;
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
	if (event.GetInt("death_flags") & TF_DEATHFLAG_DEADRINGER)
	{
		return;
	}
	int userid = event.GetInt("userid");
	bool self = userid == event.GetInt("attacker");
	g_bSelfKill[GetClientOfUserId(userid)] = self;
	if (!g_bActive || !Revives_RoundOpen())
	{
		return;
	}
	// A self kill (the kill command, own rockets) leaves no marker of this plugin: no revive XP on demand.
	// In MvM TF2 makes its own for every death. The one of the kill command goes.
	if (self)
	{
		if (event.GetInt("customkill") == TF_CUSTOM_SUICIDE)
		{
			CreateTimer(0.1, Timer_RemoveSelfKillMarker, userid, TIMER_FLAG_NO_MAPCHANGE);
		}
		return;
	}
	CreateTimer(0.2, Timer_EnsureReviveMarker, userid, TIMER_FLAG_NO_MAPCHANGE);
}

public void Event_ReviveSpawn(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (client > 0)
	{
		Hold_OnSpawn(client);
		Tick_MedicRevive(client);
		Markers_RemoveOwned(client);
		g_bPrompted[client] = false;
	}
}

public void Event_ReviveRoundStart(Event event, const char[] name, bool dontBroadcast)
{
	Hold_CancelAll();
	Markers_RemoveAllOwn();
	Gate_Update();
}

/** Round over or wave lost: TF2 respawns everyone when it starts again. */
public void Event_ReviveRoundOver(Event event, const char[] name, bool dontBroadcast)
{
	Hold_CancelAll();
}

/** The wave is won: whoever would be up without a revive is up now. */
public void Event_ReviveWaveComplete(Event event, const char[] name, bool dontBroadcast)
{
	Hold_EndAll();
}

/**
 * Another team: TF2 removes the marker, and the prompt goes with it. A class change needs nothing here: past
 * their respawn time TF2 respawns the player at once (player_spawn), before it
 * the revive brings them back as the new class.
 */
public void Event_ReviveTeam(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (client > 0)
	{
		g_fTeamChange[client] = GetGameTime();
		Prompt_Stop(client);
		Hold_Cancel(client);
	}
}

/** TF2's marker of a player who used the kill command (#6411). */
public Action Timer_RemoveSelfKillMarker(Handle timer, any userid)
{
	int client = GetClientOfUserId(userid);
	if (client < 1 || !IsClientInGame(client) || IsPlayerAlive(client))
	{
		return Plugin_Stop;
	}
	int marker = -1;
	while ((marker = FindEntityByClassname(marker, "entity_revive_marker")) != -1)
	{
		if (Markers_Owner(marker) == client && !Markers_IsOwn(marker))
		{
			AcceptEntityInput(marker, "Kill");
		}
	}
	return Plugin_Stop;
}

public Action Timer_EnsureReviveMarker(Handle timer, any userid)
{
	int client = GetClientOfUserId(userid);
	if (g_bActive && Revives_RoundOpen() && Revives_CanOwn(client) && !IsPlayerAlive(client) && !Revives_ChangedTeam(client) && Markers_FindForOwner(client) == -1)
	{
		Markers_Create(client);
	}
	return Plugin_Stop;
}

/** Does the round take revives now: not once it is won, and not in Sudden Death? */
bool Revives_RoundOpen()
{
	RoundState state = GameRules_GetRoundState();
	// The arena entity is only looked for in the one state that needs it.
	bool arena = state == RoundState_Stalemate && FindEntityByClassname(-1, "tf_logic_arena") != -1;
	return Round_TakesRevives(state, Titan_IsMvM(), arena);
}

/** The round takes no revives: this plugin's markers and their prompts go. */
void Revives_CloseRound()
{
	if (g_Markers.Length == 0)
	{
		return;
	}
	Markers_RemoveAllOwn();
	for (int client = 1; client <= MaxClients; client++)
	{
		Prompt_Stop(client);
	}
}

/**
 * They changed team a moment ago. TF2 kills who does that alive, after the change, and names whoever hurt them last as
 * the attacker: a marker would stand among their old team for their new one.
 */
static bool Revives_ChangedTeam(int client)
{
	return g_fTeamChange[client] > 0.0 && GetGameTime() - g_fTeamChange[client] < 1.0;
}

/** A player in RED or BLU who may leave a marker: a human, or a bot with titan_revive_bots 1. */
bool Revives_CanOwn(int client)
{
	return client > 0 && client <= MaxClients && IsClientInGame(client) && GetClientTeam(client) > 1
		&& (!IsFakeClient(client) || g_cvBots.BoolValue);
}

/** A human in game (revives, chat lines and XP are for humans). The server test builds with TITAN_BOTS_REVIVE: bots too. */
bool Revives_IsHuman(int client)
{
#if defined TITAN_BOTS_REVIVE
	return client > 0 && client <= MaxClients && IsClientInGame(client);
#else
	return client > 0 && client <= MaxClients && IsClientInGame(client) && !IsFakeClient(client);
#endif
}
