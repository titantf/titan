// pets_tf2: player pets (!pets, !petname, !petstatus). SourcePets 1.185 by Oshizu & noodleboy347 in its
// titan build, ported to the new syntax from the recovered source (titantf/titan#123). Same commands,
// convars, cookies (sm_pets_*) and configs/pets.cfg as the old binary. Fixed here:
//   - #123: the pet and its mood particle were kept as entity indexes. After a round restart or a map change
//     the index could belong to another entity (a control point), which the plugin then killed or dragged
//     along with the pet. Both are entity references now, checked before every use.
//   - #909: a failed CreateEntityByName (-1 when no edict is free) went on to SetEntityModel. A pet now waits
//     while the server is short of edicts and stops on a failed create; userid 0 is skipped. Pets that are out
//     are removed quietly when the free edicts run low, and MvM keeps a larger margin so robots always spawn
//     (pets_tf2/room.sp). One log line per map at most.
//   - Pets without an idle sound ("sound_idle" "") played an empty sound ("EmitAmbientSound: sound not
//     precached"); pets.cfg was read again for every pet; the sound timer kept a client index.
//   - #48: the Seals (pets 1-8) use models/props_selbyen/seal*.mdl, which is not in TF2's own files (it comes
//     with pd_selbyen) and pets.cfg's Downloads was empty, so players never got it and could not see their seal.
//     The seal files are put in the download table on every map (FastDL serves them). A pet whose model the
//     server does not have at all is left out of the menu and not spawned. A pet that could not spawn because
//     the server was short of edicts is tried again every few seconds instead of waiting for the next life.
//   - #1378: with the CBaseNPC extension and a nav mesh, ground pets walk to their owner on the nav mesh as
//     NextBots (pets_tf2/walk.sp) and fly as before when they cannot. CBaseNPC is optional (pets_tf2/cbasenpc.sp):
//     without it, or on a map without a nav mesh, every pet flies. pets_nextbot 0 makes them all fly. One line
//     per map says which: "[pets] loaded v<version>, mode nextbot|fallback (cbasenpc=..., navmesh=...)".
//   - #1444: a pet is free, Titan+ or staff (pets_tf2/access.sp). The menu has a list for each, and a Titan+ pet
//     needs real Titan+ in the menu, at every spawn and while it is out. The saved pet is never cleared for it.
//   - #1606: a flying pet follows a spot beside its owner on a smooth line (pets_tf2/move.sp), and every animation
//     name in pets.cfg is checked against the pet's model on each map (pets_tf2/anim.sp). A wrong name is counted
//     in the log and replaced by one the model has: "[pets] animations: 136 pets checked, 0 with a wrong
//     animation name". It works with an older pets.cfg too, without the new settings.
// Built by setup.sh when TITAN_HUB_PLUGINS names pets_tf2; the plugins-stable release replaces the old binary.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <sdktools>
#include <sdkhooks>
#include <tf2>
#include <tf2_stocks>
#include <clientprefs>
#include <titan/version>
#include <titan/common/tag>
#include <titan/common/entity>
#undef REQUIRE_PLUGIN
#undef REQUIRE_EXTENSIONS
#include <titan/api> // optional: the player's real Titan+ status (#1444)
#define REQUIRE_PLUGIN
#define REQUIRE_EXTENSIONS

public Plugin myinfo =
{
	name        = "[TF2] SourcePets",
	author      = "Oshizu & noodleboy347, titan.tf",
	description = "Get off me you",
	version     = TITAN_VERSION,
	url         = "https://titan.tf"
};

#define SOUND_SPAWN   "ambient/machines/catapult_throw.wav"
#define MAX_PETS      256
#define MAX_SOUNDS    10
#define MAX_SKINS     50
#define COLOR_NPC     "\x07CF7336"
#define COLOR_GREY    "\x07C8CBC2"
#define COLOR_WHITE   "\x07FFFFFF"
#define COLOR_BLUE    "\x074BDEFF"
#define UNNAMED       "Unnamed Fella"
#define NAME_LEN      64
#define EXTRA_LEN     256

enum { STATE_NONE, STATE_IDLE, STATE_WALKING, STATE_JUMPING };
enum { HEIGHT_NONE, HEIGHT_GROUND, HEIGHT_CUSTOM };
enum { DYE_NONE, DYE_RED, DYE_GREEN, DYE_BLUE, DYE_PINK, DYE_ORANGE, DYE_CYAN, DYE_LIME, DYE_BLACK, DYE_TEAM,
	DYE_LTEAM, DYE_DTEAM, DYE_MAGIC, DYE_COUNT };

char g_DyeName[DYE_COUNT][] = { "No Dye", "Red", "Green", "Blue", "Pink", "Orange", "Cyan", "Lime",
	"Black", "Team Based", "L-Team", "D-Team", "Magic" };

enum struct PetInfo
{
	char name[NAME_LEN];
	char model[PLATFORM_MAX_PATH];
	char soundJump[PLATFORM_MAX_PATH];
	char animIdle[NAME_LEN];
	char animWalk[NAME_LEN];
	char animJump[NAME_LEN];
	char animKill[NAME_LEN];  // when the owner gets a kill, "" = nothing
	char extra[EXTRA_LEN];    // moments while it rests, with spaces between them
	int extras;               // how many of them the model has (anim.sp)
	int motion;               // MOTION_* (move.sp)
	float moveRate;           // the speed at which its moving animation plays at its own speed, 0 = always
	float heightRest;         // a flying pet rests this high above the ground, below 0 = it stays up
	float turn;               // the direction the model's front points to, degrees from its +x axis
	float lift;               // units up for a model whose origin is not at its feet
	float jumpFall;           // the falling speed that starts the jump animation, 0 = any time in the air
	int sounds;
	int pitch;
	int height;
	int heightCustom;
	int skin;
	int skins;
	int flags;
	int group; // free, Titan+ or staff (access.sp)
	bool canBeColored;
	bool hidden;
	bool missing; // the server does not have the model: not offered, not spawned (#48)
	float modelScale;
}

// Pet files that are not in TF2's own VPKs, so players must download them (#48). FastDL has them.
char g_CustomFiles[][] = {
	"models/props_selbyen/seal.mdl",
	"models/props_selbyen/seal.vvd",
	"models/props_selbyen/seal.dx90.vtx",
	"models/props_selbyen/seal_small.mdl",
	"models/props_selbyen/seal_small.vvd",
	"models/props_selbyen/seal_small.dx90.vtx",
	"materials/models/props_selbyen/seal.vmt",
	"materials/models/props_selbyen/seal.vtf",
	"materials/models/props_selbyen/seal_eyes.vmt",
	"materials/models/props_selbyen/seal_normal.vtf",
	"materials/models/props_selbyen/seal_skin1.vmt",
	"materials/models/props_selbyen/seal_skin1.vtf",
	"materials/models/props_selbyen/seal_skin2.vmt",
	"materials/models/props_selbyen/seal_skin2.vtf",
	"materials/models/props_selbyen/seal_whiskers.vmt",
	"materials/models/props_selbyen/seal_whiskers.vtf",
};

PetInfo g_Pet[MAX_PETS + 1];
int g_PetCount;
StringMap g_Text; // "sound <pet> <n>" and "skin <pet> <n>", n from 1

int g_PetRef[MAXPLAYERS + 1] = { INVALID_ENT_REFERENCE, ... };
int g_ParticleRef[MAXPLAYERS + 1] = { INVALID_ENT_REFERENCE, ... };
int g_Type[MAXPLAYERS + 1];
char g_Name[MAXPLAYERS + 1][32];
int g_Dye[MAXPLAYERS + 1];
int g_Happiness[MAXPLAYERS + 1];
int g_State[MAXPLAYERS + 1];
int g_Skin[MAXPLAYERS + 1];
bool g_Cooldown[MAXPLAYERS + 1];
bool g_Walk[MAXPLAYERS + 1]; // the pet entity is a walking NPC, not the flying prop
Handle g_SoundTimer[MAXPLAYERS + 1];

Cookie g_cType, g_cName, g_cColor, g_cHappiness, g_cSkin;
ConVar g_cvCooldown, g_cvMood, g_cvMoodEffects, g_cvReload, g_cvNextbot;

public APLRes AskPluginLoad2(Handle myself, bool late, char[] error, int err_max)
{
	Npc_MarkOptional(); // CBaseNPC is optional: without it every pet flies (#1378)
	return APLRes_Success;
}

public void OnPluginStart()
{
	RegConsoleCmd("sm_pet", Command_Menu);
	RegConsoleCmd("sm_pets", Command_Menu);
	RegConsoleCmd("sm_petname", Command_Name);
	RegConsoleCmd("sm_petsname", Command_Name);
	RegConsoleCmd("sm_petstatus", Command_Status);
	RegAdminCmd("sm_reloadpets", Command_Reload, ADMFLAG_CONFIG);

	HookEvent("player_spawn", Event_Spawn);
	HookEvent("player_death", Event_Death);

	g_cvCooldown = CreateConVar("pets_change_cooldown", "3", "- Cooldown between changing your pet. Anything below 1 will result in no cooldown");
	g_cvMood = CreateConVar("pets_mood_enabled", "1", "- Should pets have various mood's by default?");
	g_cvMoodEffects = CreateConVar("pets_mood_effects", "0", "- Should pets show specific kinds of particle effects when they got high/low mood?");
	g_cvReload = CreateConVar("pets_reload_mapchange", "1", "- Should plugin attempt to reload config on map change?");
	g_cvNextbot = CreateConVar("pets_nextbot", "1", "- Ground pets walk on the nav mesh when the CBaseNPC extension is loaded (0 = all pets fly)", _, true, 0.0, true, 1.0);

	g_cType = new Cookie("sm_pets_type", "", CookieAccess_Private);
	g_cName = new Cookie("sm_pets_name", "", CookieAccess_Private);
	g_cColor = new Cookie("sm_pets_color", "", CookieAccess_Private);
	g_cHappiness = new Cookie("sm_pets_happiness", "", CookieAccess_Private);
	g_cSkin = new Cookie("sm_pets_skin", "", CookieAccess_Private);

	g_Text = new StringMap();
	CreateTimer(GetRandomFloat(28.0, 45.0), Timer_Mood, _, TIMER_REPEAT);
	CreateTimer(3.0, Timer_Missing, _, TIMER_REPEAT);
	LoadConfig();

	for (int i = 1; i <= MaxClients; i++)
	{
		if (IsClientInGame(i) && AreClientCookiesCached(i))
			OnClientCookiesCached(i);
	}
}

public void OnPluginEnd()
{
	for (int i = 1; i <= MaxClients; i++)
		KillPet(i, false);
	Npc_PluginEnd();
}

public void OnMapStart()
{
	// Entity references do not survive a map change: forget them, never kill by an old index (#123).
	for (int i = 1; i <= MaxClients; i++)
		ForgetPet(i);
	Room_MapStart();
	Npc_MapReset();
	Move_MapReset();
	if (g_cvReload.BoolValue)
		LoadConfig();

	// Without these in the download table players have no seal model and see nothing (#48).
	int added = 0;
	for (int i = 0; i < sizeof g_CustomFiles; i++)
	{
		if (FileExists(g_CustomFiles[i], true))
		{
			AddFileToDownloadsTable(g_CustomFiles[i]);
			added++;
		}
	}
	LogMessage("pets_tf2 %s: %d of %d custom pet files in the download table", TITAN_VERSION, added, sizeof g_CustomFiles);

	PrecacheSound(SOUND_SPAWN);
	char key[32], path[PLATFORM_MAX_PATH];
	for (int i = 1; i <= g_PetCount; i++)
	{
		if (g_Pet[i].missing)
			continue;
		if (strlen(g_Pet[i].model) > 3)
			PrecacheModel(g_Pet[i].model);
		for (int n = 1; n <= g_Pet[i].sounds; n++)
		{
			FormatEx(key, sizeof key, "sound %d %d", i, n);
			if (g_Text.GetString(key, path, sizeof path) && strlen(path) > 3)
				PrecacheSound(path);
		}
		if (strlen(g_Pet[i].soundJump) > 3)
			PrecacheSound(g_Pet[i].soundJump);
	}
}

public void OnConfigsExecuted()
{
	Room_ConfigsExecuted();
	Anim_CheckAll(); // before a pet can spawn, also with a new pets.cfg
	Npc_MapReady(); // the nav mesh is loaded by now; logs the load line
}

public void OnMapEnd()
{
	Npc_MapReset();
}

public void OnClientAuthorized(int client, const char[] auth)
{
	g_Dye[client] = 0;
	g_Happiness[client] = 0;
	g_Type[client] = 0;
	g_Skin[client] = 0;
	g_Cooldown[client] = false;
}

public void OnClientConnected(int client)
{
	ForgetPet(client);
	Access_Reset(client);
}

public void OnClientDisconnect(int client)
{
	KillPet(client, false);
	delete g_SoundTimer[client];
}

public void OnClientCookiesCached(int client)
{
	char info[32];
	g_cColor.Get(client, info, sizeof info);
	g_Dye[client] = StringToInt(info);
	g_cHappiness.Get(client, info, sizeof info);
	g_Happiness[client] = StringToInt(info);
	g_cType.Get(client, info, sizeof info);
	g_Type[client] = StringToInt(info);
	g_cSkin.Get(client, info, sizeof info);
	g_Skin[client] = StringToInt(info);
	g_cName.Get(client, g_Name[client], sizeof g_Name[]);
}

/** Whether pets.cfg has pet `type` and the server has its model. */
bool PetExists(int type)
{
	return type > 0 && type <= g_PetCount && !g_Pet[type].missing;
}

/** The saved pet of the player when it exists and the player may have it, else 0. */
int PetType(int client)
{
	int type = g_Type[client];
	return PetExists(type) && PetAllowed(client, type) ? type : 0;
}

/** The player's pet entity, or -1. */
int PetEntity(int client)
{
	return g_PetRef[client] == INVALID_ENT_REFERENCE ? -1 : EntRefToEntIndex(g_PetRef[client]);
}

public void OnGameFrame()
{
	Npc_Frame();
	for (int i = 1; i <= MaxClients; i++)
	{
		if (g_PetRef[i] == INVALID_ENT_REFERENCE || !IsClientInGame(i))
			continue;
		if (!IsPlayerAlive(i) || GetClientTeam(i) < 2)
			KillPet(i, true);
		else if (g_Walk[i] || Move_Turn(i))
			PetThink(i);
	}
}

public void Event_Spawn(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (client < 1 || !IsClientInGame(client))
		return;
	Access_Check(client);
	if (PetType(client) == 0)
	{
		Access_Tell(client);
		return;
	}
	KillPet(client, false);
	SpawnPet(client);
}

/**
 * Pets go while edicts are low; a pet that could not spawn (no free edict, #909) is tried again instead of
 * waiting for the next life. Titan+ that ended or came while playing is seen here too (#1444).
 */
public Action Timer_Missing(Handle timer)
{
	RemovePetsIfLow();
	for (int i = 1; i <= MaxClients; i++)
	{
		if (!IsClientInGame(i) || g_Type[i] == 0)
			continue;
		Access_Check(i);
		if (IsPlayerAlive(i) && GetClientTeam(i) >= 2 && PetType(i) > 0 && PetEntity(i) == -1)
			SpawnPet(i);
	}
	return Plugin_Continue;
}

public void Event_Death(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (client > 0)
		KillPet(client, true);
	int attacker = GetClientOfUserId(event.GetInt("attacker"));
	if (attacker > 0 && attacker != client && IsClientInGame(attacker))
		Anim_Kill(attacker);
}

#include "pets_tf2/access.sp"
#include "pets_tf2/config.sp"
#include "pets_tf2/room.sp"
#include "pets_tf2/cbasenpc.sp"
#include "pets_tf2/walk.sp"
#include "pets_tf2/anim.sp"
#include "pets_tf2/move.sp"
#include "pets_tf2/pet.sp"
#include "pets_tf2/menus.sp"
