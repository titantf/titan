// Test plugin of game/tests/ff2-climb.sh (titantf/titan#7056): weapons of a TF2 loadout from titan.tf have the stats the
// mode gives the player's own, in the real Freak Fortress 2 with tf2x10 and on Valve's own VS Saxton Hale map. Never on a live server.
//
// titan-tf2loadout is the real one, but for it a bot is a player, and the answer of the site comes from here
// (ff2-loadout/tf2loadout.inc). Each player first has the weapons TF2 gave them, then the same ones from a loadout: their
// stats, clips and ammo have to be equal. It logs "CL ok: <check>", "CL FAILED: <check>", "CL look: <fact>" and "CL done".
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <sdktools>
#include <tf2>
#include <tf2_stocks>
#include <tf2attributes>

#define TEAM_HALE 2      // Valve's script puts Hale on RED and everybody else on BLU
#define FF2_RUNS 1
#define ROUND_WAIT 240.0 // the map, the bots, the wait for players and the first round
#define SETTLE 1.5       // after a spawn or a locker: tf2x10 looks at clips after 0.1 s, and the map's rules go over the weapons every tick
#define STATS 20
#define RANGE 264        // melee range multiplier: Valve's map sets it again and again, by how near Hale is
#define MARKET_GARDENER 416
#define BOTS "3 soldier red;2 medic red;1 heavyweapons red;1 pyro blue;1 soldier blue;1 medic blue"

native int FF2_GetBossIndex(int client);
native int FF2_GetRoundState();

static const TFClassType CLASSES[] = { TFClass_Soldier, TFClass_Medic, TFClass_Heavy, TFClass_Pyro, TFClass_DemoMan, TFClass_Sniper };

enum struct Weapon
{
	int ref;
	int item;
	int count;
	int ids[STATS];
	float values[STATS];
	int clip;
	int ammo;
}

enum
{
	Step_Wait = 0, // for a round
	Step_Spawn,    // the player just came
	Step_Own,      // TF2 gave them their weapons
	Step_Loadout,  // and then the loadout
	Step_Garden,   // and then another one, with a Market Gardener
	Step_Done
}

int g_iStep;
float g_flSince;
int g_iClass;
int g_iWho; // userid
int g_iGiven[MAXPLAYERS + 1];
int g_iHealth;
bool g_bFF2;
Weapon g_Own[3];

public Plugin myinfo =
{
	name = "Titan test: loadout weapons against a boss",
	author = "Titan",
	description = "Weapons of a TF2 loadout have the stats of the mode",
	version = "1.0.0",
	url = "https://titan.tf"
};

public APLRes AskPluginLoad2(Handle myself, bool late, char[] error, int errMax)
{
	MarkNativeAsOptional("FF2_GetBossIndex");
	MarkNativeAsOptional("FF2_GetRoundState");
	CreateNative("TitanMode_GetId", Native_Mode); // titan-modes is not on this server
	return APLRes_Success;
}

any Native_Mode(Handle plugin, int numParams)
{
	SetNativeString(1, g_bFF2 ? "freakfortress" : "official-vsh", GetNativeCell(2));
	return true;
}

public void OnMapStart()
{
	CreateTimer(5.0, Timer_Start, _, TIMER_FLAG_NO_MAPCHANGE);
}

Action Timer_Start(Handle timer)
{
	g_bFF2 = GetFeatureStatus(FeatureType_Native, "FF2_GetRoundState") == FeatureStatus_Available;
	ServerCommand("tf2x10_includebots 1"); // as on our servers
	char bots[12][32];
	int count = ExplodeString(BOTS, ";", bots, sizeof(bots), sizeof(bots[]));
	for (int i = 0; i < count; i++)
	{
		ServerCommand("tf_bot_add %s noquota", bots[i]);
	}
	Go(Step_Wait);
	CreateTimer(0.1, Timer_Step, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	return Plugin_Stop;
}

public void TitanTf2Loadout_OnGiven(int client)
{
	g_iGiven[client]++;
}

public Action OnPlayerRunCmd(int client, int &buttons, int &impulse, float vel[3], float angles[3], int &weapon)
{
	buttons = 0;
	vel[0] = 0.0;
	vel[1] = 0.0;
	return Plugin_Changed;
}

void Go(int step)
{
	g_iStep = step;
	g_flSince = GetGameTime();
}

void Check(bool good, const char[] format, any ...)
{
	char text[220];
	VFormat(text, sizeof(text), format, 3);
	LogMessage("CL %s: %s, loadout: %s", good ? "ok" : "FAILED", g_bFF2 ? "Freak Fortress" : "official VSH", text);
}

void Finish()
{
	Go(Step_Done);
	LogMessage("CL done");
}

bool RoundRuns()
{
	return GameRules_GetRoundState() == RoundState_Stalemate && GameRules_GetProp("m_bInWaitingForPlayers", 1) == 0
		&& (!g_bFF2 || FF2_GetRoundState() == FF2_RUNS);
}

bool IsBoss(int client)
{
	return g_bFF2 ? FF2_GetBossIndex(client) >= 0 : GetClientTeam(client) == TEAM_HALE;
}

Function Loadout(const char[] name, Handle &plugin)
{
	plugin = FindPluginByFile("titan-tf2loadout.smx");
	return plugin == null || GetPluginStatus(plugin) != Plugin_Running ? INVALID_FUNCTION : GetFunctionByName(plugin, name);
}

void SetLoadout(int client, int primary, int secondary, int melee)
{
	Handle plugin;
	Function set = Loadout("Test_Loadout", plugin);
	Call_StartFunction(plugin, set);
	Call_PushCell(client);
	Call_PushCell(primary);
	Call_PushCell(secondary);
	Call_PushCell(melee);
	Call_Finish();
}

bool Fits(int client)
{
	Handle plugin;
	bool fits;
	Function ask = Loadout("Test_Fits", plugin);
	Call_StartFunction(plugin, ask);
	Call_PushCell(client);
	Call_Finish(fits);
	return fits;
}

Action Timer_Step(Handle timer)
{
	float waited = GetGameTime() - g_flSince;
	if (g_iStep == Step_Done)
	{
		return Plugin_Stop;
	}
	if (g_iStep == Step_Wait)
	{
		if (waited > ROUND_WAIT)
		{
			Check(false, "a round runs (TF2 %d, FF2 %d)", view_as<int>(GameRules_GetRoundState()), g_bFF2 ? FF2_GetRoundState() : -1);
			Finish();
		}
		else if (RoundRuns())
		{
			Handle plugin;
			if (Loadout("Test_Loadout", plugin) == INVALID_FUNCTION)
			{
				Check(false, "titan-tf2loadout runs");
				Finish();
				return Plugin_Stop;
			}
			Check(true, "titan-tf2loadout runs");
			for (int client = 1; client <= MaxClients; client++)
			{
				if (IsClientInGame(client) && IsPlayerAlive(client) && IsBoss(client))
				{
					Check(!Fits(client), "the boss gets no loadout");
				}
			}
			Next();
		}
		return Plugin_Continue;
	}
	int client = GetClientOfUserId(g_iWho);
	if (client == 0 || !IsPlayerAlive(client) || !RoundRuns())
	{
		Check(false, "class %d, step %d: the player lives and the round still runs", view_as<int>(CLASSES[g_iClass]), g_iStep);
		Finish();
		return Plugin_Stop;
	}
	if (waited >= SETTLE)
	{
		Step(client);
	}
	return Plugin_Continue;
}

/** The next class: a living player who is not the boss takes it. */
void Next()
{
	if (g_iWho != 0)
	{
		g_iClass++;
	}
	if (g_iClass >= sizeof(CLASSES))
	{
		Finish();
		return;
	}
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client) && IsPlayerAlive(client) && !IsBoss(client))
		{
			g_iWho = GetClientUserId(client);
			SetLoadout(client, -1, -1, -1);
			TF2_SetPlayerClass(client, CLASSES[g_iClass], _, true);
			TF2_RespawnPlayer(client);
			Go(Step_Spawn);
			return;
		}
	}
	Check(false, "there is a player");
	Finish();
}

void Step(int client)
{
	switch (g_iStep)
	{
		case Step_Spawn:
		{
			TF2_RegeneratePlayer(client);
			Go(Step_Own);
		}
		case Step_Own:
		{
			for (int slot = 0; slot < 3; slot++)
			{
				Read(client, slot, g_Own[slot]);
			}
			g_iHealth = GetEntProp(client, Prop_Data, "m_iMaxHealth");
			g_iGiven[client] = 0;
			SetLoadout(client, g_Own[0].item, g_Own[1].item, g_Own[2].item);
			TF2_RegeneratePlayer(client);
			Go(Step_Loadout);
		}
		case Step_Loadout:
		{
			Check(Fits(client) && g_iGiven[client] > 0, "class %d gets the weapons of the loadout", view_as<int>(CLASSES[g_iClass]));
			for (int slot = 0; slot < 3; slot++)
			{
				Compare(client, slot);
			}
			int health = GetEntProp(client, Prop_Data, "m_iMaxHealth");
			Check(health == g_iHealth, "class %d: the same max health (%d, own %d)", view_as<int>(CLASSES[g_iClass]), health, g_iHealth);
			if (CLASSES[g_iClass] == TFClass_Soldier)
			{
				SetLoadout(client, -1, -1, MARKET_GARDENER);
				TF2_RespawnPlayer(client); // from a spawn this time
				Go(Step_Garden);
				return;
			}
			Next();
		}
		case Step_Garden:
		{
			Garden(client);
			Next();
		}
	}
}

void Read(int client, int slot, Weapon weapon)
{
	int entity = GetPlayerWeaponSlot(client, slot);
	weapon.ref = entity == -1 ? -1 : EntIndexToEntRef(entity);
	weapon.item = -1;
	weapon.count = 0;
	if (entity == -1)
	{
		return;
	}
	weapon.item = GetEntProp(entity, Prop_Send, "m_iItemDefinitionIndex");
	weapon.clip = GetEntProp(entity, Prop_Send, "m_iClip1");
	int type = GetEntProp(entity, Prop_Send, "m_iPrimaryAmmoType");
	weapon.ammo = type < 0 ? -1 : GetEntProp(client, Prop_Send, "m_iAmmo", _, type);
	int ids[STATS];
	int count = TF2Attrib_ListDefIndices(entity, ids);
	for (int i = 0; i < count && i < STATS; i++)
	{
		Address stat = ids[i] == RANGE ? Address_Null : TF2Attrib_GetByDefIndex(entity, ids[i]);
		if (stat != Address_Null)
		{
			weapon.ids[weapon.count] = ids[i];
			weapon.values[weapon.count++] = TF2Attrib_GetValue(stat);
		}
	}
}

/** The weapon of the loadout has every stat of the player's own, and no other. */
void Compare(int client, int slot)
{
	Weapon own, now;
	own = g_Own[slot];
	Read(client, slot, now);
	if (own.item == -1)
	{
		return;
	}
	char classname[64], wrong[120];
	GetEntityClassname(EntRefToEntIndex(own.ref) == -1 ? GetPlayerWeaponSlot(client, slot) : EntRefToEntIndex(own.ref), classname, sizeof(classname));
	if (now.item != own.item || now.ref == own.ref)
	{
		Check(false, "%s %d: the player holds a new one of it (has %d)", classname, own.item, now.item);
		return;
	}
	for (int i = 0; i < own.count; i++)
	{
		Differs(own.ids[i], own.values[i], now, wrong, sizeof(wrong));
	}
	for (int i = 0; i < now.count; i++)
	{
		if (!Has(own, now.ids[i]))
		{
			Format(wrong, sizeof(wrong), "%s, %d is new: %.2f", wrong, now.ids[i], now.values[i]);
		}
	}
	Check(wrong[0] == '\0', "%s %d has the same %d stats as the player's own%s", classname, own.item, own.count, wrong);
	Check(now.clip == own.clip && now.ammo == own.ammo, "%s %d: clip %d and ammo %d, own %d and %d", classname, own.item, now.clip,
		now.ammo, own.clip, own.ammo);
}

bool Has(const Weapon weapon, int id)
{
	for (int i = 0; i < weapon.count; i++)
	{
		if (weapon.ids[i] == id)
		{
			return true;
		}
	}
	return false;
}

void Differs(int id, float value, const Weapon now, char[] wrong, int maxlen)
{
	for (int i = 0; i < now.count; i++)
	{
		if (now.ids[i] == id)
		{
			if (FloatAbs(now.values[i] - value) > 0.001)
			{
				Format(wrong, maxlen, "%s, %d is %.2f and not %.2f", wrong, id, now.values[i], value);
			}
			return;
		}
	}
	Format(wrong, maxlen, "%s, %d is missing (%.2f)", wrong, id, value);
}

/** A Market Gardener the player does not own has the mode's stats: those of the file of this server, or the rule of Valve's map. */
void Garden(int client)
{
	int melee = GetPlayerWeaponSlot(client, TFWeaponSlot_Melee);
	if (melee == -1 || GetEntProp(melee, Prop_Send, "m_iItemDefinitionIndex") != MARKET_GARDENER)
	{
		Check(false, "a Soldier spawns with the Market Gardener of the loadout");
		return;
	}
	Check(true, "a Soldier spawns with the Market Gardener of the loadout");
	if (!g_bFF2)
	{
		Stat(melee, "single wep deploy time decreased", 0.75);
		return;
	}
	char path[PLATFORM_MAX_PATH], name[64];
	BuildPath(Path_SM, path, sizeof(path), "configs/x10.vshff2.txt");
	KeyValues list = new KeyValues("vshff2");
	if (!list.ImportFromFile(path) || !list.JumpToKey("416") || !list.GotoFirstSubKey(false))
	{
		Check(false, "the list has the Market Gardener");
		delete list;
		return;
	}
	do
	{
		list.GetSectionName(name, sizeof(name));
		Stat(melee, name, list.GetFloat(NULL_STRING));
	}
	while (list.GotoNextKey(false));
	delete list;
}

void Stat(int weapon, char[] name, float want)
{
	Address stat = TF2Attrib_GetByName(weapon, name);
	float value = stat == Address_Null ? -1.0 : TF2Attrib_GetValue(stat);
	Check(FloatAbs(value - want) < 0.001, "the Market Gardener has %s %.2f (%.2f)", name, want, value);
}
