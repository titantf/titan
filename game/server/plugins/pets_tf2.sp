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
//     The seal files are put in the download table (FastDL serves them) of each map while a seal was out here in the
//     last 24 hours (#1690: a new player waits for every file of that table). A pet whose model the
//     server does not have at all is left out of the menu and not spawned. A pet that could not spawn because
//     the server was short of edicts is tried again every few seconds instead of waiting for the next life.
//   - #1378: with the CBaseNPC extension and a nav mesh, ground pets walk to their owner on the nav mesh as
//     NextBots (pets_tf2/walk.sp) and fly as before when they cannot. CBaseNPC is optional (pets_tf2/cbasenpc.sp):
//     without it, or on a map without a nav mesh, every pet flies. pets_nextbot 0 makes them all fly. One line
//     per map says which: "[pets] loaded v<version>, mode nextbot|fallback (cbasenpc=..., navmesh=...)".
//   - #2012: a pet is an item. !pets opens the player's own pets (pets_tf2/own-menu.sp): wear, feed, name and title,
//     or where eggs come from. Staff still pick a staff pet in the menu (#1444, access.sp and staff.sp).
//   - #1606: a flying pet follows a spot beside its owner on a smooth line (pets_tf2/move.sp), and every animation
//     name in pets.cfg is checked against the pet's model when it is read (pets_tf2/anim.sp). A wrong name is counted
//     in the log and replaced by one the model has: "[pets] animations: 136 pets checked, 0 with a wrong
//     animation name". It works with an older pets.cfg too, without the new settings.
//   - #1605: pets that do things (pets_tf2/acts.sp): parts on their bones, a model for a hurt owner, and "acts" in
//     pets.cfg. One line per map: "[pets] acts: 11 pets that do things, 13 parts, 0 of their models or words missing".
//   - #1861: every pet had the same place beside its owner, so big ones stood inside them. The distance goes by the
//     size of its model times its scale and by the owner's size (pets_tf2/space.sp). One line per check with the
//     biggest: "[pets] distance: 161 pets measured, 0 not, 60 rest further from their owner than 67 units: ...".
//   - #1841: a disguised Spy shows their enemies the pet of the player they copy, with a log line (pets_tf2/disguise.sp).
//   - #1865: players were not sent Spycrab and Sledder's Sidekick, whose origin is under the floor (LowOrigin in pet.sp).
//   - #1608: the pet that follows a player is the item in their Pet slot on titan.tf, with its own
//     colour, skin, size, effect, personality, name and hunger (pets_tf2/item.sp, item-pure.sp), food (food.sp) and
//     the cash perk (cash.sp). One line at every equip and hunger change: "[pets] pet item: ...".
//   - #1949: such a pet can have a title over it and one Unusual effect, its own or its title's (pets_tf2/title.sp,
//     title-menu.sp). A player who hides effects sees none, and nobody sees more than the nearest few.
//   - #1998: up to three hats, which are items too, on whichever pet is out (pets_tf2/hats.sp, include/titan/minihats.inc).
//     One line per change: "[pets] hats: <player>, 3 hats on <pet> (...), 1 with an effect".
//   - #2011: a pet that walks had none of what a flying one has: no run pose, so robots stood still as they went, no
//     hop, height or front of its own. Both have the same now (motion.sp, walk-look.sp). One line per map: "[pets]
//     walk: 161 of 161 pets move as they go, 72 by the walk of their model and 89 by code".
//   - #366: a pet that is an item can be shown as a player skin its owner may use (pets_tf2/looks.sp).
//   - #935: another plugin can lend a player a pet until the map ends (pets_tf2/loan.sp).
//   - #2017: a pet has a gender and an age: a baby is smaller, and on its birthday confetti falls over it (age.sp). The
//     list of !pets says how long it rests after a litter, how many it had, and when an egg is ready (own-menu.sp).
//   - #2965: in a Slender round whose survivors do not see each other they get no pet of each other (pets_tf2/alone.sp).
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
#include <titan/common/loading>
#include <titan/common/particle>
#include <titan/common/worldtext>
#include <titan/common/utf8>
#include <titan/common/used-lately>
#include <titan/menu>
#include <titan/rolemenu>
#undef REQUIRE_PLUGIN
#undef REQUIRE_EXTENSIONS
#include <titan/api> // optional: the player's Pet slot (#1608), pets (#2012) and real Titan+ status (#366)
#include <titan/events/presentation-gamemodes>
#include <titan/afk> // optional: no perk while the owner is AFK (#1608)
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
#define COLOR_WHITE   "\x07FFFFFF"
#define UNNAMED       "Unnamed Fella"
#define NAME_LEN      64
#define EXTRA_LEN     256
#define PET_EF_NODRAW 0x20 // the engine's EF_NODRAW
#define ACT_PARTS     7    // most entities a pet has besides itself (acts.sp)
#define MAX_HURTS     4    // most models for a hurt owner

enum { STATE_NONE, STATE_IDLE, STATE_WALKING, STATE_JUMPING };
enum { HEIGHT_NONE, HEIGHT_GROUND, HEIGHT_CUSTOM };
enum { ACT_POP = 1, ACT_ROAM = 2, ACT_SPIKES = 4, ACT_LOOK = 8, ACT_FLASH = 16, ACT_MINI = 32, ACT_BUILD = 64, ACT_KICK = 128 };
#define ACT_COUNT 8 // words in the order of g_ActWord (acts.sp)
enum { PART_ALWAYS, PART_MOVING, PART_RESTING }; // when a part is shown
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
	char animEat[NAME_LEN];   // when it eats, "" = a few little hops
	char animAct[NAME_LEN];   // while it does its act (acts.sp), "" = nothing
	char extra[EXTRA_LEN];    // moments while it rests, with spaces between them
	int extras;               // how many of them the model has (anim.sp)
	int motion;               // MOTION_* (motion.sp)
	float moveRate;           // the speed at which its moving animation plays at its own speed, 0 = always
	float heightRest;         // a flying pet rests this high above the ground, below 0 = it stays up
	float turn;               // the direction the model's front points to, degrees from its +x axis
	float lift;               // units up for a model whose origin is not at its feet
	float feet[3];            // where the feet are in a model whose origin is far from them
	float wheels[3];          // a vehicle's own wheels: their radius, its steer pose, the first of its four wheel poses
	bool hasFeet;             // "feet" is not 0 0 0
	int acts;                 // ACT_* bits
	int parts;                // other models on its bones
	int partShow[ACT_PARTS];  // PART_*
	float partRate[ACT_PARTS]; // the speed at which a part's animation plays at its own speed, 0 = always
	int hurts;                // models for a hurt owner
	int body;                 // m_nBody
	int sounds;
	int pitch;
	int height;
	int heightCustom;
	int skin;
	int skins;
	int flags;
	bool staff; // only for staff with its flag (access.sp)
	bool canBeColored;
	bool missing; // the server does not have the model: not offered, not spawned (#48)
	float modelScale;
	float hat[4];             // where hats stand (hats.sp): units of the model from its origin, and how wide; 0 = nowhere
	float hatTurn;            // which way they look there
	char hatOn[NAME_LEN];     // the attachment of a head that moves, "" = none
	float hatOnAt[3];         // and where they stand and look, measured from it
	float hatOnTurn[3];
	int sizeMin; // the smallest and biggest an item of it can be, percent of modelScale (item.sp)
	int sizeMax;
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

bool g_SealsOffered; // they are in the download table of this map, or the first owner knows that they are not
bool g_PetsChecked; // the animation names and sizes of the pets in use are known (Pets_CheckAll)

PetInfo g_Pet[MAX_PETS + 1];
int g_PetCount;
int g_ActsWrong; // models the server does not have and unknown words of the acts in pets.cfg
StringMap g_Text; // "sound <pet> <n>", n from 1; "skin" and "groups <pet> <skin number>"; the models of the acts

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
	TitanSlender_MarkOptional(); // only on a Slender server (#2965)
	Loan_Natives();
	return APLRes_Success;
}

public void OnPluginStart()
{
	RegConsoleCmd("sm_pet", Command_Menu, "Your pets: pick one, feed it (!pets feed) or give it a title (!pets title)");
	RegConsoleCmd("sm_pets", Command_Menu, "Your pets: pick one, feed it (!pets feed) or give it a title (!pets title)");
	RegConsoleCmd("sm_petname", Command_Name, "Name your pet: !petname <name>");
	RegConsoleCmd("sm_petsname", Command_Name, "Name your pet: !petname <name>");
	RegConsoleCmd("sm_petstatus", Command_Status, "Show how your pet is doing");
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

	UsedLately_Load("pets");
	g_Text = new StringMap();
	CreateTimer(GetRandomFloat(28.0, 45.0), Timer_Mood, _, TIMER_REPEAT);
	CreateTimer(3.0, Timer_Missing, _, TIMER_REPEAT);
	LoadConfig();
	Copy_Init();
	Cash_Init();
	Title_Init();
	Alone_Init();

	for (int i = 1; i <= MaxClients; i++)
	{
		if (IsClientInGame(i) && AreClientCookiesCached(i))
			OnClientCookiesCached(i);
	}
}

public void OnPluginEnd()
{
	for (int i = 1; i <= MaxClients; i++)
		KillPet(i, false, true);
	Npc_PluginEnd();
}

public void OnMapStart()
{
	// Entity references do not survive a map change: forget them, never kill by an old index (#123).
	for (int i = 1; i <= MaxClients; i++)
		ForgetPet(i);
	Room_MapStart();
	Loan_ClearAll();
	Npc_MapReset();
	Move_MapReset();
	if (g_cvReload.BoolValue)
		Config_MapStart();

	// Without these in the download table players have no seal model and see nothing (#48).
	int added = 0;
	g_SealsOffered = UsedLately("seal", 24);
	for (int i = 0; i < sizeof g_CustomFiles; i++)
	{
		if (g_SealsOffered && FileExists(g_CustomFiles[i], true))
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
	Acts_MapStart();
	MiniHat_Precache();
}

public void OnConfigsExecuted()
{
	Room_ConfigsExecuted();
	if (!g_PetsChecked) // before a pet can spawn; the answers stay good until pets.cfg is read again (#2496)
		Pets_CheckAll();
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
	Item_Reset(client);
	Food_Reset(client);
	Own_Reset(client);
	Look_Reset(client);
	Loan_Reset(client);
}

public void OnClientDisconnect(int client)
{
	Titan_DisguiseReset(client);
	KillPet(client, false);
	LowPerf_Forget(client);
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

/** The pet that is out beside the player, or would be: their own, or on a disguise the one of the player they copy. */
int PetType(int client)
{
	int copied = Copy_Type(client);
	if (copied != 0)
		return PetExists(copied) ? copied : 0;
	return OwnPet(client);
}

/**
 * The pet in the player's Pet slot (#1608), which may be shown as a player skin (#366); 0 when the server has no model
 * for it. With an empty slot the saved staff pet when the player may have it (#2012), else 0.
 * A pet on loan goes before both (#935).
 */
int OwnPet(int client)
{
	int loan = Loan_Type(client);
	if (loan > 0)
		return loan;
	if (Item_Filled(client))
		return Item_Shown(client);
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
	Item_Check(client);
	Access_Check(client);
	if (PetType(client) == 0)
		return;
	KillPet(client, false);
	SpawnPet(client);
}

/**
 * Pets go while edicts are low; a pet that could not spawn (no free edict, #909) is tried again instead of
 * waiting for the next life. A staff flag that came or went while playing is seen here too.
 */
public Action Timer_Missing(Handle timer)
{
	RemovePetsIfLow();
	for (int i = 1; i <= MaxClients; i++)
	{
		if (!IsClientInGame(i) || (g_Type[i] == 0 && Copy_Type(i) == 0 && !Item_Filled(i) && Loan_Type(i) == 0))
			continue;
		Access_Check(i);
		Age_Grow(i);
		if (IsPlayerAlive(i) && GetClientTeam(i) >= 2 && PetType(i) > 0 && PetEntity(i) == -1)
			SpawnPet(i, Room_WasTaken(i));
		else
		{
			Hats_Keep(i); // it could not have its hats, effect, title or parts before
			Title_Keep(i);
			Parts_Keep(i);
		}
	}
	return Plugin_Continue;
}

public void Event_Death(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (client > 0)
		KillPet(client, true);
	if (client > 0 && event.GetInt("death_flags") & TF_DEATHFLAG_DEADRINGER)
		Room_Away(client); // they live: it comes back unseen and must not greet them in the middle of a fight
	int attacker = GetClientOfUserId(event.GetInt("attacker"));
	if (attacker > 0 && attacker != client && IsClientInGame(attacker) && Anim_Kill(attacker))
		Acts_Kill(attacker);
}

// How Unusual effects are read and where they play is titan-hud's (#1449); from the include folder, as the tests of
// .github/workflows build this plugin in another place.
#include <../titan-hud/unusual_data.sp>
#include <../titan-hud/unusual-pure.sp>
#include "pets_tf2/space-pure.sp"
#include "pets_tf2/item-pure.sp"
#include "pets_tf2/access.sp"
#include "pets_tf2/item.sp"
#include "pets_tf2/age.sp"
#include "pets_tf2/loan.sp"
#include "pets_tf2/config.sp"
#include "pets_tf2/room.sp"
#include "pets_tf2/cbasenpc.sp"
#include "pets_tf2/walk-floor.sp"
#include "pets_tf2/walk-path.sp"
#include "pets_tf2/motion.sp"
#include "pets_tf2/walk.sp"
#include "pets_tf2/walk-pace.sp"
#include "pets_tf2/anim.sp"
#include "pets_tf2/move.sp"
#include "pets_tf2/walk-look.sp"
#include "pets_tf2/acts.sp"
#include "pets_tf2/space.sp"
#include "pets_tf2/alone.sp"
#include "pets_tf2/lowperf.sp"
#include "pets_tf2/hats.sp"
#include "pets_tf2/title.sp"
#include "pets_tf2/parts.sp"
#include "pets_tf2/stages.sp"
#include "pets_tf2/near.sp"
#include "pets_tf2/minime.sp"
#include "pets_tf2/pet.sp"
#include "pets_tf2/disguise.sp"
#include "pets_tf2/food.sp"
#include "pets_tf2/title-menu.sp"
#include "pets_tf2/looks.sp"
#include "pets_tf2/cash.sp"
#include "pets_tf2/staff.sp"
#include "pets_tf2/own-menu.sp"
#include "pets_tf2/menus.sp"
