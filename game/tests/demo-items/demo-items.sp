// demo-items: our items on the bots of a demo (titantf/titan#3639), for a throwaway server of game/tests/demo-cost.sh.
// Never ships: not in game/plugins.txt, and the live harness installs only game/tests/*.sp (docs/game/LIVE-TESTS.md).
//
// `dc_items` shows one kind of item after the other, 30 seconds each, and says so to all players and SourceTV
// ("DC slot <name>"). What one player carries is made as the real plugins make it, without the API and without the room
// they keep free (400 edicts): each one always has the most. TF2's own models stand in for ours.
//
// Every bot with items stays alive and the point of a koth map stays closed, so all slots show the same fight and the
// same number of entities. Each second a line says what is really there; demo-items.py checks the lines.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <sdktools>
#include <titan/common/entity>
#include <titan/common/worldtext>
#include <titan/common/shimmer-letters>
#include <titan/common/particle>
#include <titan/overhead>
#include <titan/minihats>

#define SLOT_SECONDS 30.0
#define TITLE_STEP 0.2   // OVERHEAD_TICK, titan-hud/overhead.sp
#define GLOW_STEP 0.1    // titan-cosmetics/glow.sp
#define MOVE_TICKS 3     // pets_tf2/move.sp
#define EDICTS_FREE 100  // left for the game: a server without a free edict stops
#define ITEM_NAME "dc_item"

// The items of one player: which entity is which.
#define LETTERS 24     // TITAN_LETTERS_MAX
#define PARTICLES 7    // titan-plus/lost.sp: six points. The seventh is an attribute there and one system here
#define SPRITES 2      // the item trail and the Titan+ trail
#define PET_PROPS 3    // parts of a pet, and hats on it
#define AT_TRAILS 24
#define AT_PET 33
#define AT_PET_PART 34
#define AT_PET_HAT 37
#define AT_HAT_EFFECT 40
#define AT_PET_EFFECT 43
#define AT_PET_TITLE 44
#define AT_GLOW 45
#define ITEMS 46

enum
{
	Kind_Titles,
	Kind_Trails,
	Kind_Pets,
	Kind_Glow,
	KINDS
};

static const int g_iKindFrom[KINDS + 1] = { 0, AT_TRAILS, AT_PET, AT_GLOW, ITEMS };

static const char g_sSlots[][] = { "none", "titles", "trails", "pets", "glow", "all", "all", "glow", "pets", "trails", "titles", "none" };
static const int g_iShows[] = { 0, 1, 2, 4, 8, 15, 15, 8, 4, 2, 1, 0 }; // a bit for each kind

int g_iItem[MAXPLAYERS + 1][ITEMS];   // entity refs
int g_iWears[MAXPLAYERS + 1];         // the kinds they have, a bit for each
int g_iWearAt[MAXPLAYERS + 1];        // tick at which they get what the slot shows, 0 = they have it
float g_flWorn[MAXPLAYERS + 1];

int g_iSlot = -1; // -1 = not running
int g_iSecond;
int g_iChanges;   // since the last line: values that go to the clients
int g_iShort;     // entities left out as there was no room
bool g_bMvM;

#include "items.inc"

public Plugin myinfo =
{
	name = "Titan test: items in a demo",
	author = "Titan",
	description = "Puts titles, trails, pets and glow on bots, one kind after the other",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	for (int client = 0; client <= MAXPLAYERS; client++)
	{
		for (int i = 0; i < ITEMS; i++)
		{
			g_iItem[client][i] = INVALID_ENT_REFERENCE;
		}
	}
	RegServerCmd("dc_items", Command_Items);
	HookEvent("player_spawn", Event_Spawn);
	HookEvent("player_death", Event_Death);
}

public void OnMapStart()
{
	g_iSlot = -1;
	Items_Precache();
	CreateTimer(1.0, Timer_Second, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	CreateTimer(TITLE_STEP, Timer_Titles, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	CreateTimer(GLOW_STEP, Timer_Glow, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
}

public void OnClientDisconnect(int client)
{
	Drop(client);
}

/* ---------------------------------- Slots ---------------------------------- */

Action Command_Items(int args)
{
	if (g_iSlot == -1)
	{
		g_iShort = 0;
		CreateTimer(SLOT_SECONDS, Timer_Slot, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
		Slot_Start(0);
	}
	return Plugin_Handled;
}

public Action Timer_Slot(Handle timer)
{
	if (g_iSlot + 1 < sizeof(g_sSlots))
	{
		Slot_Start(g_iSlot + 1);
		return Plugin_Continue;
	}
	g_iSlot = -1;
	Slot_Say("end");
	for (int client = 1; client <= MaxClients; client++)
	{
		Drop(client);
	}
	return Plugin_Stop;
}

static void Slot_Start(int slot)
{
	g_iSlot = slot;
	g_iSecond = 0;
	g_iChanges = 0;
	Slot_Say(g_sSlots[slot]);
	int at = GetGameTickCount();
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Carries(client))
		{
			g_iWearAt[client] = ++at; // one player a tick, so that no single frame makes all of them
		}
	}
}

static void Slot_Say(const char[] name)
{
	PrintToChatAll("DC slot %s", name); // a client's console shows it, also in a demo
	PrintToServer("DC slot %s", name);
}

/** The players with items: everyone in a normal game, the ten defenders in MvM. */
static bool Carries(int client)
{
	if (!IsClientInGame(client) || IsClientSourceTV(client) || !IsPlayerAlive(client))
	{
		return false;
	}
	int team = GetClientTeam(client);
	return team == 2 || (team == 3 && !g_bMvM);
}

public Action Timer_Second(Handle timer)
{
	g_bMvM = FindEntityByClassname(-1, "tf_logic_mann_vs_machine") != -1;
	int area = -1;
	while (!g_bMvM && (area = FindEntityByClassname(area, "trigger_capture_area")) != -1)
	{
		AcceptEntityInput(area, "Disable");
	}
	if (g_iSlot == -1)
	{
		return Plugin_Continue;
	}
	g_iSecond++;
	int carriers, settled;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!Carries(client))
		{
			continue;
		}
		carriers++;
		SetEntProp(client, Prop_Data, "m_takedamage", 1); // DAMAGE_EVENTS_ONLY: hits, but no health lost
		if (g_iWearAt[client] == 0 && g_iWears[client] == g_iShows[g_iSlot] && GetGameTime() - g_flWorn[client] > 0.5)
		{
			settled++;
		}
	}
	PrintToServer("DC items part=%d slot=%s second=%d carriers=%d settled=%d entities=%d changes=%d edicts=%d short=%d",
		g_iSlot + 1, g_sSlots[g_iSlot], g_iSecond, carriers, settled, World_Count(), g_iChanges, GetEntityCount(), g_iShort);
	g_iChanges = 0;
	return Plugin_Continue;
}

/** Our entities that are in the world, whoever should have them. */
static int World_Count()
{
	static const char kinds[][] = { "point_worldtext", "info_particle_system", "env_spritetrail", "prop_dynamic*", "tf_glow" };
	char name[32];
	int count = 0;
	for (int i = 0; i < sizeof(kinds); i++)
	{
		int entity = -1;
		while ((entity = FindEntityByClassname(entity, kinds[i])) != -1)
		{
			GetEntPropString(entity, Prop_Data, "m_iName", name, sizeof(name));
			if (StrEqual(name, ITEM_NAME))
			{
				count++;
			}
		}
	}
	return count;
}

/* ------------------------------ On and off a player ----------------------------- */

public void Event_Spawn(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (client > 0 && g_iSlot != -1)
	{
		Drop(client);
		g_iWearAt[client] = GetGameTickCount() + 10;
	}
}

public void Event_Death(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (client > 0 && !(event.GetInt("death_flags") & 32)) // not a Spy who feigns it
	{
		Drop(client);
	}
}

static void Drop(int client)
{
	for (int kind = 0; kind < KINDS; kind++)
	{
		Take(client, kind);
	}
	g_iWears[client] = 0;
	g_iWearAt[client] = 0;
}

static void Take(int client, int kind)
{
	for (int i = g_iKindFrom[kind + 1] - 1; i >= g_iKindFrom[kind]; i--) // what is on a pet goes before the pet
	{
		int entity = EntRefToEntIndex(g_iItem[client][i]);
		g_iItem[client][i] = INVALID_ENT_REFERENCE;
		if (entity > MaxClients)
		{
			RemoveEntity(entity);
		}
	}
}

/** `client` has the kinds of `shows` from now on, and no other. */
static void Wear(int client, int shows)
{
	for (int kind = 0; kind < KINDS; kind++)
	{
		bool has = (g_iWears[client] & (1 << kind)) != 0, should = (shows & (1 << kind)) != 0;
		if (has == should)
		{
			continue;
		}
		if (has)
		{
			Take(client, kind);
			continue;
		}
		switch (kind)
		{
			case Kind_Titles: Titles_Give(client);
			case Kind_Trails: Trails_Give(client);
			case Kind_Pets: Pet_Give(client);
			case Kind_Glow: Glow_Give(client);
		}
	}
	g_iWears[client] = shows;
	g_flWorn[client] = GetGameTime();
}

public void OnGameFrame()
{
	if (g_iSlot == -1)
	{
		return;
	}
	int tick = GetGameTickCount();
	for (int client = 1; client <= MaxClients; client++)
	{
		if (g_iWearAt[client] != 0 && tick >= g_iWearAt[client] && Carries(client))
		{
			g_iWearAt[client] = 0;
			Wear(client, g_iShows[g_iSlot]);
		}
		if (g_iWears[client] & (1 << Kind_Pets))
		{
			Pet_Move(client, tick);
		}
	}
}
