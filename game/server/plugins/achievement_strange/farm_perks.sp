// Farm perks of the Idle server (titantf/titan#1754): what each perk does, the time that runs down, and the line
// on the screen. `!farmshop` sells them (farm_shop.sp). Rate of fire and speed are attributes on the player
// (tf2attributes), taken off again when the perk ends. A perk works, and its time runs, only while the player is
// alive and playing: never for an AFK player, who stays a valid target.

#include "farm_pure.sp"

#define FARM_TICK        1.0
#define FARM_AMMO_TICK   0.1
#define FARM_SPEED       1.6   // times the class's own speed
#define FARM_LINE_X      0.03  // over the strange display (docs/game/HUD.md)
#define FARM_LINE_Y      0.16

/** titan-hire (titantf/titan#1758): is this player paid to stand as a target now? Asked only when it is loaded. */
native bool TitanHire_IsHiredTarget(int client);

enum struct FarmPlayer
{
	int user;     // whose this is
	bool loaded;  // the time left is known
	bool plus;
	bool chosen;  // switched something here: newer than what a read brings
	bool unsent;  // that choice still has to go to the website
	int mask;     // perks switched on
	int rate;
	int gems;
	int earned;   // seconds earned as a target today
	int applied;  // perks whose effect is on the player
	bool drawn;
	float spotAt; // last !farmspot
	int kills;    // kills of our own target in this visit
	int killsAll; // and since the account's first one
}

FarmPlayer g_Farm[MAXPLAYERS + 1];
int g_iFarmLeft[MAXPLAYERS + 1][FARM_POOLS];

static Handle s_hLine;
static Handle s_hTick;
static Handle s_hAmmo;
static bool s_bUsed;     // logged once a map: a perk worked
static bool s_bTarget;   // logged once a map: a target's time counted
static int s_iClipRef[MAXPLAYERS + 1][3]; // the weapons whose full clip is known
static int s_iClipMax[MAXPLAYERS + 1][3];
static int s_iAmmoMax[MAXPLAYERS + 1][4]; // most ammo seen since the last resupply, by ammo type

void FarmPerks_Natives()
{
	RegPluginLibrary("titan-idle-farm");
	CreateNative("TitanIdleFarm_OnSpot", Native_OnSpot);
	CreateNative("TitanIdleFarm_GoToSpot", Native_GoToSpot);
	MarkNativeAsOptional("TitanHire_IsHiredTarget");
}

void FarmPerks_Init()
{
	s_hLine = CreateHudSynchronizer();
	RegConsoleCmd("sm_farmspot", Command_FarmSpot, "Farm perk: takes you to the targets.");
	HookEvent("post_inventory_application", Event_FarmInventory);
	for (int i = 1; i <= MaxClients; i++)
	{
		if (IsClientInGame(i))
		{
			FarmPerks_Join(i);
		}
	}
}

/** The idle server's configs ran. */
void FarmPerks_Start()
{
	s_bUsed = false;
	s_bTarget = false;
	if (!FarmPerks_Ready())
	{
		LogMessage("Farm perks: off, tf2attributes is not loaded");
		return;
	}
	LogMessage("Farm perks: on, %d perks, %d gems a minute for one and %d for all", FarmPerk_Count, FARM_GEMS, FARM_GEMS_ALL);
	if (s_hTick == null)
	{
		s_hTick = CreateTimer(FARM_TICK, Timer_Farm, _, TIMER_REPEAT);
	}
	if (s_hAmmo == null)
	{
		s_hAmmo = CreateTimer(FARM_AMMO_TICK, Timer_FarmAmmo, _, TIMER_REPEAT);
	}
}

/** The plugin unloads: nobody keeps an effect. */
void FarmPerks_End()
{
	for (int i = 1; i <= MaxClients; i++)
	{
		if (IsClientInGame(i))
		{
			FarmPerks_Apply(i, 0);
		}
	}
}

bool FarmPerks_Ready()
{
	return IsOn() && GetFeatureStatus(FeatureType_Native, "TF2Attrib_SetByName") == FeatureStatus_Available
		&& TF2Attrib_IsReady();
}

/** Also at a map change: the time is read again, a choice that was not sent yet stays. */
void FarmPerks_Join(int client)
{
	int user = GetClientUserId(client);
	if (g_Farm[client].user != user)
	{
		FarmPlayer fresh;
		fresh.user = user;
		fresh.rate = FARM_RATE_FIRST;
		g_Farm[client] = fresh;
		for (int pool = 0; pool < FARM_POOLS; pool++)
		{
			g_iFarmLeft[client][pool] = 0;
		}
	}
	g_Farm[client].loaded = false;
	g_Farm[client].applied = 0;
	g_Farm[client].drawn = false;
	g_Farm[client].spotAt = 0.0;
	FarmPerks_ForgetAmmo(client);
	FarmShop_Join(client);
	SDKHook(client, SDKHook_OnTakeDamage, Farm_OnTakeDamage);
}

/** Alive and playing on the Idle server: not AFK, no bot plays for them, not frozen by !giveall. */
bool FarmPerks_MayUse(int client)
{
	return FarmPerks_Ready() && IsClientInGame(client) && !IsFakeClient(client) && IsPlayerAlive(client)
		&& TeamIndex(GetClientTeam(client)) >= 0 && !g_IsIdle[client] && !TitanAfk_Is(client)
		&& !TitanAutoplay_Is(client) && !IsUnlocking(client);
}

bool FarmPerks_IsHired(int client)
{
	return GetFeatureStatus(FeatureType_Native, "TitanHire_IsHiredTarget") == FeatureStatus_Available
		&& TitanHire_IsHiredTarget(client);
}

/** The perks that work for this player now. */
int FarmPerks_Active(int client)
{
	if (!g_Farm[client].loaded || !FarmPerks_MayUse(client))
	{
		return 0;
	}
	int active = Farm_Active(g_Farm[client].mask, g_Farm[client].plus, g_iFarmLeft[client]);
	return FarmPerks_IsHired(client) ? active & ~(1 << FarmPerk_God) : active;
}

/** After a choice, a purchase or a spawn: do not wait for the next second. */
void FarmPerks_Refresh(int client)
{
	if (IsClientInGame(client) && !IsFakeClient(client))
	{
		FarmPerks_Apply(client, FarmPerks_Active(client));
	}
}

public Action Timer_Farm(Handle timer)
{
	if (!FarmPerks_Ready())
	{
		s_hTick = null;
		FarmPerks_End();
		return Plugin_Stop;
	}
	for (int i = 1; i <= MaxClients; i++)
	{
		if (IsClientInGame(i) && !IsFakeClient(i))
		{
			FarmPerks_Second(i);
		}
	}
	return Plugin_Continue;
}

/** One second of a player: effects, the time used, the line, and the time of a target. */
static void FarmPerks_Second(int client)
{
	FarmShop_Second(client);
	int active = FarmPerks_Active(client);
	FarmPerks_Apply(client, active);
	if (active != 0 && !s_bUsed)
	{
		s_bUsed = true;
		LogMessage("Farm perks: first use (perks %d, rate %dx, %s)", active, g_Farm[client].rate,
			g_Farm[client].plus ? "Titan+" : "bought or earned time");
	}
	int running = Farm_Running(active, g_Farm[client].plus, g_iFarmLeft[client]);
	for (int pool = 0; pool < FARM_POOLS; pool++)
	{
		if (running & (1 << pool))
		{
			FarmPerks_Use(client, pool);
		}
	}
	FarmPerks_Line(client, active);
	if (g_IsIdle[client] && TitanAfk_Is(client) && FarmSpot_On(client) && !FarmPerks_IsHired(client))
	{
		FarmShop_Count(client, "target");
		if (!s_bTarget)
		{
			s_bTarget = true;
			LogMessage("Farm perks: an AFK player stands on the target spot, their time counts");
		}
	}
}

static void FarmPerks_Use(int client, int pool)
{
	FarmShop_Count(client, g_sFarmPoolIds[pool]);
	int left = --g_iFarmLeft[client][pool];
	if (left == FARM_WARN)
	{
		Titan_PrintToChat(client, "%s: 5 minutes left. Get more in !farmshop.", g_sFarmPoolNames[pool]);
	}
	else if (left == 0)
	{
		Titan_PrintToChat(client, "%s: your time is over. Get more in !farmshop.", g_sFarmPoolNames[pool]);
	}
}

static void FarmPerks_Line(int client, int active)
{
	char text[64];
	Farm_Line(active, g_Farm[client].plus, g_iFarmLeft[client], text, sizeof(text));
	if (text[0] != '\0')
	{
		g_Farm[client].drawn = true;
		SetHudTextParams(FARM_LINE_X, FARM_LINE_Y, FARM_TICK + 0.5, 224, 218, 102, 255, 0, 0.0, 0.0, 0.0);
		ShowSyncHudText(client, s_hLine, "%s", text);
	}
	else if (g_Farm[client].drawn)
	{
		g_Farm[client].drawn = false;
		ClearSyncHud(client, s_hLine);
	}
}

// ---------------------------------------------------------------------------
// Effects
// ---------------------------------------------------------------------------

/** Brings the player's effects in line with `active`; also puts back what a respawn or a resupply took away. */
static void FarmPerks_Apply(int client, int active)
{
	int before = g_Farm[client].applied;
	g_Farm[client].applied = active;
	if ((before | active) == 0)
	{
		return;
	}
	float delay = Farm_Effect(FarmPerk_Rate, before, active, 1.0 / float(g_Farm[client].rate));
	bool changed = Farm_SetAttribute(client, "fire rate bonus", delay);
	changed = Farm_SetAttribute(client, "Reload time decreased", delay) || changed;
	if (changed)
	{
		// The weapons keep the numbers they looked up before.
		for (int slot = 0; slot <= 5; slot++)
		{
			int weapon = GetPlayerWeaponSlot(client, slot);
			if (weapon > MaxClients)
			{
				TF2Attrib_ClearCache(weapon);
			}
		}
	}
	if (Farm_SetAttribute(client, "move speed bonus", Farm_Effect(FarmPerk_Speed, before, active, FARM_SPEED)) && IsPlayerAlive(client))
	{
		TF2_AddCondition(client, TFCond_SpeedBuffAlly, 0.001); // the game works out the speed again
	}
	if (active & (1 << FarmPerk_Crit))
	{
		if (!TF2_IsPlayerInCondition(client, TFCond_CritOnDamage))
		{
			TF2_AddCondition(client, TFCond_CritOnDamage, TFCondDuration_Infinite);
		}
	}
	else if (before & (1 << FarmPerk_Crit))
	{
		TF2_RemoveCondition(client, TFCond_CritOnDamage);
	}
}

/** Sets an attribute of the player, 1.0 takes it off, 0.0 leaves what another plugin gave. True when it changed. */
static bool Farm_SetAttribute(int client, char[] name, float value)
{
	if (value == 0.0 || GetFeatureStatus(FeatureType_Native, "TF2Attrib_GetByName") != FeatureStatus_Available)
	{
		return false;
	}
	Address found = TF2Attrib_GetByName(client, name);
	if (value == 1.0)
	{
		return found != Address_Null && TF2Attrib_RemoveByName(client, name);
	}
	if (found != Address_Null && FloatAbs(TF2Attrib_GetValue(found) - value) < 0.001)
	{
		return false;
	}
	return TF2Attrib_SetByName(client, name, value);
}

/** God mode. A trigger_hurt still kills: it is how maps deal with a player who fell out. */
public Action Farm_OnTakeDamage(int victim, int &attacker, int &inflictor, float &damage, int &damagetype)
{
	if (!(g_Farm[victim].applied & (1 << FarmPerk_God)) || !(FarmPerks_Active(victim) & (1 << FarmPerk_God)))
	{
		return Plugin_Continue;
	}
	char cls[32];
	if (inflictor > MaxClients && IsValidEntity(inflictor) && GetEntityClassname(inflictor, cls, sizeof(cls))
		&& StrEqual(cls, "trigger_hurt"))
	{
		return Plugin_Continue;
	}
	damage = 0.0;
	return Plugin_Handled;
}

public void Event_FarmInventory(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (client > 0)
	{
		FarmPerks_ForgetAmmo(client); // another class or weapon holds another amount
		FarmPerks_Refresh(client);
	}
}

static void FarmPerks_ForgetAmmo(int client)
{
	for (int slot = 0; slot < sizeof(s_iClipRef[]); slot++)
	{
		s_iClipRef[client][slot] = 0;
		s_iClipMax[client][slot] = 0;
	}
	for (int type = 0; type < sizeof(s_iAmmoMax[]); type++)
	{
		s_iAmmoMax[client][type] = 0;
	}
}

public Action Timer_FarmAmmo(Handle timer)
{
	if (!FarmPerks_Ready())
	{
		s_hAmmo = null;
		return Plugin_Stop;
	}
	for (int i = 1; i <= MaxClients; i++)
	{
		if ((g_Farm[i].applied & (1 << FarmPerk_Ammo)) && IsClientInGame(i) && IsPlayerAlive(i))
		{
			Farm_Refill(i);
		}
	}
	return Plugin_Continue;
}

/** Fills the weapon in hand to the most it held since the last resupply. Thrown things (jars, balls) stay as they are. */
static void Farm_Refill(int client)
{
	int weapon = GetEntPropEnt(client, Prop_Send, "m_hActiveWeapon");
	int slot = -1;
	for (int i = 0; i < sizeof(s_iClipRef[]) && slot == -1; i++)
	{
		if (weapon > MaxClients && GetPlayerWeaponSlot(client, i) == weapon)
		{
			slot = i;
		}
	}
	if (slot == -1)
	{
		return;
	}
	int type = GetEntProp(weapon, Prop_Send, "m_iPrimaryAmmoType");
	if (type >= 1 && type < sizeof(s_iAmmoMax[])) // 1 and 2 are the weapons' own, 3 is metal
	{
		int ammo = GetEntProp(client, Prop_Send, "m_iAmmo", _, type);
		if (ammo > s_iAmmoMax[client][type])
		{
			s_iAmmoMax[client][type] = ammo;
		}
		else if (ammo < s_iAmmoMax[client][type])
		{
			SetEntProp(client, Prop_Send, "m_iAmmo", s_iAmmoMax[client][type], _, type);
		}
	}
	int item = GetEntProp(weapon, Prop_Send, "m_iItemDefinitionIndex");
	if (item == 441 || item == 442 || item == 588) // Cow Mangler, Righteous Bison, Pomson: energy, no clip
	{
		SetEntPropFloat(weapon, Prop_Send, "m_flEnergy", 20.0);
		return;
	}
	int ref = EntIndexToEntRef(weapon);
	int clip = GetEntProp(weapon, Prop_Send, "m_iClip1");
	if (ref != s_iClipRef[client][slot])
	{
		s_iClipRef[client][slot] = ref;
		s_iClipMax[client][slot] = clip;
	}
	else if (clip > s_iClipMax[client][slot])
	{
		s_iClipMax[client][slot] = clip;
	}
	else if (clip >= 0 && clip < s_iClipMax[client][slot] && item != 730) // the Beggar's Bazooka loads to shoot
	{
		SetEntProp(weapon, Prop_Send, "m_iClip1", s_iClipMax[client][slot]);
	}
}
