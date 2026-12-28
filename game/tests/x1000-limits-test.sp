// The numbers of x1000 that are bigger than TF2's own, on a real TF2 server, for game/tests/x1000-limits.sh
// (titantf/titan#3433, #3434, #3435). Never on a live server. Two bots: a RED Spy and a BLU Scout.
//
//   limits_run     writes "LIM <what> <numbers>" lines in the plugin log, the last one is "LIM done"
#include <sourcemod>
#include <sdktools>
#include <sdkhooks>
#include <tf2_stocks>
#pragma semicolon 1
#pragma newdecls required

#define CARBINE 751
#define DIAMONDBACK 525
#define CRITS 50             // tf2x1000_crits_diamondback of the test: more than TF2's 35, and shot in under a minute
#define SHOOT_SECONDS 120.0
#define BIG_HIT 100000.0     // more than an event can carry, less than the health
#define HEALTH 200000

#define At(%1,%2) CreateTimer(%1, %2, _, TIMER_FLAG_NO_MAPCHANGE)

int g_iKept;      // the Spy's own revolver
bool g_bCarbine;  // the Sniper gets the Cleaner's Carbine as own weapon
bool g_bShoot;
float g_flUntil;
int g_iAmmo, g_iShots;

public Plugin myinfo = { name = "x1000 limits test", author = "Titan", description = "", version = "1", url = "https://titan.tf" };

public void OnPluginStart()
{
	HookEvent("post_inventory_application", Event_Inventory, EventHookMode_Pre);
	RegServerCmd("limits_run", Command_Run);
}

public void OnConfigsExecuted() { LogMessage("LIM ready"); }

int Bot(int team)
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client) && GetClientTeam(client) == team && TF2_GetPlayerClass(client) != TFClass_Unknown) return client;
	}
	return 0;
}

/** A new weapon, as TF2 makes one: filled for its item. */
int Give(int client, const char[] classname, int item, int slot)
{
	int weapon = CreateEntityByName(classname);
	SetEntProp(weapon, Prop_Send, "m_iItemDefinitionIndex", item);
	SetEntProp(weapon, Prop_Send, "m_iEntityQuality", 6);
	SetEntProp(weapon, Prop_Send, "m_iEntityLevel", 1);
	SetEntProp(weapon, Prop_Send, "m_bInitialized", 1);
	SetEntProp(weapon, Prop_Send, "m_bValidatedAttachedEntity", 1);
	DispatchSpawn(weapon);
	TF2_RemoveWeaponSlot(client, slot);
	EquipPlayerWeapon(client, weapon);
	return weapon;
}

/** Bots have stock weapons only, so this one goes in just before tf2x1000 looks. */
public Action Event_Inventory(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (g_bCarbine && client && client == Bot(2))
	{
		int weapon = Give(client, "tf_weapon_charged_smg", CARBINE, 1);
		LogMessage("LIM carbine-new clip=%d", Clip(weapon));
	}
	return Plugin_Continue;
}

/** Clip and reserve of the revolver. A gun can end its reload and shoot in one tick, so the clip alone misses that shot. */
int Ammo(int client)
{
	int weapon = GetPlayerWeaponSlot(client, 0);
	return Clip(weapon) + GetEntProp(client, Prop_Send, "m_iAmmo", _, GetEntProp(weapon, Prop_Send, "m_iPrimaryAmmoType"));
}

int Clip(int weapon) { return weapon == -1 ? -1 : GetEntProp(weapon, Prop_Data, "m_iClip1"); }

public Action Command_Run(int args)
{
	SetConVarInt(FindConVar("tf2x1000_crits_diamondback"), CRITS);
	TF2_RespawnPlayer(Bot(2));
	TF2_RespawnPlayer(Bot(3));
	At(1.0, Timer_Spawned);
	return Plugin_Handled;
}

// ---- the clip

public Action Timer_Spawned(Handle timer)
{
	int weapon = GetPlayerWeaponSlot(Bot(2), 0);
	g_iKept = EntIndexToEntRef(weapon);
	LogMessage("LIM spawn clip=%d", Clip(weapon));
	TF2_RegeneratePlayer(Bot(2)); // what a locker does
	At(1.0, Timer_Locker);
	return Plugin_Stop;
}

public Action Timer_Locker(Handle timer)
{
	int weapon = GetPlayerWeaponSlot(Bot(2), 0);
	LogMessage("LIM locker clip=%d kept=%d", Clip(weapon), EntIndexToEntRef(weapon) == g_iKept);
	SetEntityHealth(Bot(3), 1000); // a health that fits too
	HookEvent("player_hurt", Event_Hurt, EventHookMode_Pre); // now, to be after the hook of tf2x1000
	SDKHooks_TakeDamage(Bot(3), 0, 0, 10.0);
	SetEntityHealth(Bot(3), HEALTH);
	SDKHooks_TakeDamage(Bot(3), 0, 0, BIG_HIT);
	UnhookEvent("player_hurt", Event_Hurt, EventHookMode_Pre);
	Sapper();
	return Plugin_Stop;
}

// ---- the damage

public Action Event_Hurt(Event event, const char[] name, bool dontBroadcast)
{
	LogMessage("LIM hurt damage=%d health=%d hidden=%d", event.GetInt("damageamount"), event.GetInt("health"), event.BroadcastDisabled);
	return Plugin_Continue;
}

// ---- the crits

/** The Spy's sapper destroys a building. TF2 gives its own crit outside this event, so tf2x1000 gives CRITS - 1. */
void Sapper()
{
	int red = Bot(2);
	int weapon = Give(red, "tf_weapon_revolver", DIAMONDBACK, 0);
	SetEntProp(red, Prop_Send, "m_iAmmo", 200, _, GetEntProp(weapon, Prop_Send, "m_iPrimaryAmmoType"));
	Event event = CreateEvent("object_destroyed", true);
	event.SetInt("userid", GetClientUserId(Bot(3)));
	event.SetInt("attacker", GetClientUserId(red));
	event.SetString("weapon", "obj_attachment_sapper");
	event.SetInt("index", Bot(3));
	event.Fire(true);
	LogMessage("LIM crits-given count=%d", GetEntProp(red, Prop_Send, "m_iRevengeCrits"));
	g_iShots = 0;
	g_iAmmo = Ammo(red);
	g_flUntil = GetGameTime() + SHOOT_SECONDS;
	g_bShoot = true;
}

public void OnGameFrame()
{
	if (!g_bShoot) return;
	int red = Bot(2);
	int ammo = Ammo(red);
	if (ammo < g_iAmmo) g_iShots += g_iAmmo - ammo;
	g_iAmmo = ammo;
	int left = GetEntProp(red, Prop_Send, "m_iRevengeCrits");
	if (left > 0 && GetGameTime() < g_flUntil && IsPlayerAlive(red)) return;
	g_bShoot = false;
	LogMessage("LIM crits-shot shots=%d left=%d alive=%d", g_iShots, left, IsPlayerAlive(red));
	g_bCarbine = true;
	TF2_SetPlayerClass(red, TFClass_Sniper);
	TF2_RespawnPlayer(red);
	At(1.0, Timer_Carbine);
}

/** The bots do nothing but what the test wants. */
public Action OnPlayerRunCmd(int client, int &buttons, int &impulse, float vel[3], float angles[3], int &weapon)
{
	if (!IsFakeClient(client)) return Plugin_Continue;
	buttons = 0;
	impulse = 0;
	weapon = 0;
	vel[0] = vel[1] = vel[2] = 0.0;
	if (g_bShoot && client == Bot(2))
	{
		int primary = GetPlayerWeaponSlot(client, 0);
		if (GetEntPropEnt(client, Prop_Send, "m_hActiveWeapon") == primary) buttons = IN_ATTACK;
		else weapon = primary; // takes it in hand
	}
	return Plugin_Changed;
}

// ---- a weapon whose item has a clip stat of its own

public Action Timer_Carbine(Handle timer)
{
	g_bCarbine = false;
	LogMessage("LIM carbine clip=%d", Clip(GetPlayerWeaponSlot(Bot(2), 1)));
	LogMessage("LIM done");
	return Plugin_Stop;
}
