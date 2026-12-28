// titan-mvm: robot heads (#883, ported from Renown's heads.inc and heads_props.inc, AGPL-3.0). On
// mvm_ maps (not Machine Attacks or the other special maps) a robot a defender destroys may leave
// its head on the ground: 6% of robots, 40% of giants, a quarter of the Sentry Busters and every
// robot with a boss health bar; Overclocked, Australium and Cursed robots more often. The first
// defender to walk over it gets it as an item in their Titan inventory (`items.head.keep`, #863).
// The special robots of normal servers (charge-guest.sp, #1589) leave theirs the same way, for a
// player of either team.
//
// A head lies there for titan_mvm_heads_seconds. At most titan_mvm_heads_live are on the ground,
// a new one takes the place of the oldest, and one player keeps at most titan_mvm_heads_player
// of them per mission. Heads left at the end of a won wave go within 10 seconds, also after the last
// one, and at once when the wave is lost or the map ends. No head drops while titan-api is away.
//
// The rules are in heads-pure.sp. titan-mvm.sp calls Heads_Init, Heads_OnMapStart, Heads_OnMapEnd,
// Heads_OnPluginEnd and Heads_OnDisconnect.

#include "heads-pure.sp"

#define HEADS_MAX_LIVE 12
#define HEADS_TICK 0.25
#define HEADS_WAVE_END_SECONDS 10.0
#define HEADS_KEEP_GAP 10.5   // the API takes 6 heads a minute from one player
#define HEADS_SOUND_DROP "ui/item_robot_arm_drop.wav"
#define HEADS_SOUND_PICKUP "ui/item_robot_arm_pickup.wav"

static ConVar g_cvHeads;
static ConVar g_cvHeadsChance;
static ConVar g_cvHeadsLive;
static ConVar g_cvHeadsSeconds;
static ConVar g_cvHeadsPlayer;

static int g_iHeadRef[HEADS_MAX_LIVE] = { INVALID_ENT_REFERENCE, ... };
static float g_fHeadEnds[HEADS_MAX_LIVE];
static float g_fHeadBorn[HEADS_MAX_LIVE];
static int g_iHeadClass[HEADS_MAX_LIVE];
static int g_iHeadSize[HEADS_MAX_LIVE];
static int g_iHeadsLive;                       // slots in use
static float g_fHeadsNext[MAXPLAYERS + 1];     // the player may keep the next head then
static bool g_bHeadsFullTold[MAXPLAYERS + 1];  // told that they have all they can keep
static StringMap g_hHeadsKept;                 // account id -> heads kept this mission
static char g_sHeadsMission[PLATFORM_MAX_PATH]; // the mission they count for, "" after its win

void Heads_Init()
{
	g_cvHeads = CreateConVar("titan_mvm_heads", "1", "Robot heads (#883): destroyed robots on mvm_ maps may leave their head, a defender who walks over it gets it as a Titan item (0 off)", _, true, 0.0, true, 1.0);
	g_cvHeadsChance = CreateConVar("titan_mvm_heads_chance", "100", "Percent of the normal chance of a robot head (100: 6% of robots, 40% of giants, 25% of Sentry Busters, every boss)", _, true, 0.0, true, 1000.0);
	g_cvHeadsLive = CreateConVar("titan_mvm_heads_live", "6", "Most robot heads on the ground at once; a new one takes the place of the oldest", _, true, 1.0, true, 12.0); // HEADS_MAX_LIVE
	g_cvHeadsSeconds = CreateConVar("titan_mvm_heads_seconds", "60", "Seconds a robot head stays on the ground", _, true, 5.0, true, 300.0);
	g_cvHeadsPlayer = CreateConVar("titan_mvm_heads_player", "10", "Most robot heads one player keeps per mission", _, true, 1.0, true, 100.0);
	g_hHeadsKept = new StringMap();
	// Before charge.sp's own hook forgets the robot's charge tier.
	HookEvent("player_death", Event_HeadsDeath, EventHookMode_Pre);
	HookEventEx("mvm_sentrybuster_killed", Event_HeadsBuster);
	HookEvent("mvm_begin_wave", Event_HeadsWaveBegin, EventHookMode_PostNoCopy);
	HookEvent("mvm_wave_complete", Event_HeadsWaveWon, EventHookMode_PostNoCopy);
	HookEvent("mvm_wave_failed", Event_HeadsWaveLost, EventHookMode_PostNoCopy);
	HookEvent("mvm_mission_complete", Event_HeadsMissionWon, EventHookMode_PostNoCopy);
	CreateTimer(HEADS_TICK, Timer_Heads, _, TIMER_REPEAT);
}

void Heads_OnMapStart()
{
	Heads_Clear();
	Heads_ForgetKept();
	if (!Mvm_MapContains("mvm_") && !Visitor_MapMayHave())
	{
		return;
	}
	PrecacheSound(HEADS_SOUND_DROP);
	PrecacheSound(HEADS_SOUND_PICKUP);
	char model[PLATFORM_MAX_PATH];
	for (int class = 1; class <= 9; class++)
	{
		Heads_Model(class, HEADS_ROBOT, model, sizeof(model));
		PrecacheModel(model);
		Heads_Model(class, HEADS_GIANT, model, sizeof(model));
		PrecacheModel(model);
	}
	Heads_Model(1, HEADS_BUSTER, model, sizeof(model));
	PrecacheModel(model);
}

void Heads_OnMapEnd()
{
	Heads_Clear();
}

void Heads_OnPluginEnd()
{
	Heads_Clear();
}

void Heads_OnDisconnect(int client)
{
	if (client >= 1 && client <= MaxClients)
	{
		g_fHeadsNext[client] = 0.0;
		g_bHeadsFullTold[client] = false;
	}
}

/** Heads drop now: the switch, titan-api to save them, and a normal mvm_ map in a wave or a `guest` robot. */
static bool Heads_Active(bool guest)
{
	return g_cvHeads.BoolValue && g_bApi && (guest || (Extras_MapOk() && Extras_WaveRunning()));
}

/** A living defender, or on a normal server a living player of either team. */
static bool Heads_MayTake(int client)
{
	return Mvm_Playing() ? Extras_IsLiveDefender(client) : Visitor_IsPlayer(client) && IsPlayerAlive(client);
}

public Action Event_HeadsDeath(Event event, const char[] name, bool dontBroadcast)
{
	int robot = GetClientOfUserId(event.GetInt("userid"));
	int attacker = GetClientOfUserId(event.GetInt("attacker"));
	bool guest = g_bChargeGuest[robot];
	if (!(guest ? Visitor_IsPlayer(attacker) : Mods_IsRobot(robot) && Mods_IsDefender(attacker))
		|| (event.GetInt("death_flags") & TF_DEATHFLAG_DEADRINGER) != 0)
	{
		return Plugin_Continue;
	}
	// A shot Sentry Buster still blows up first: Event_HeadsBuster. Staff's robots drop nothing (#1639).
	if (Extras_IsBuster(robot) || Special_IsForced(robot))
	{
		return Plugin_Continue;
	}
	bool giant = g_iChargeTier[robot] == CHARGE_NONE ? Titan_IsGiant(robot) : g_bChargeGiant[robot]; // a charge draws any robot bigger
	Heads_Roll(robot, Heads_Size(false, Extras_IsBoss(robot), giant));
	return Plugin_Continue;
}

public void Event_HeadsBuster(Event event, const char[] name, bool dontBroadcast)
{
	int robot = event.GetInt("sentry_buster");
	if (Mods_IsRobot(robot))
	{
		Heads_Roll(robot, HEADS_BUSTER);
	}
}

static void Heads_Roll(int robot, int size)
{
	// The roll first: it is the cheap part.
	if (GetRandomInt(0, 999) >= Heads_Chance(size, g_iChargeTier[robot], g_cvHeadsChance.IntValue) || !Heads_Active(g_bChargeGuest[robot]))
	{
		return;
	}
	Heads_Spawn(robot, view_as<int>(TF2_GetPlayerClass(robot)), size);
}

static void Heads_Spawn(int robot, int class, int size)
{
	if (!Titan_CanSpawnEntity())
	{
		return;
	}
	int slot = Heads_FreeSlot();
	char model[PLATFORM_MAX_PATH];
	float scale = Heads_Model(class, size, model, sizeof(model));
	float origin[3];
	GetClientAbsOrigin(robot, origin);
	int head = Heads_CreateProp(model, scale, Heads_Skin(size), origin);
	if (head == -1)
	{
		return;
	}
	g_iHeadRef[slot] = EntIndexToEntRef(head);
	g_fHeadBorn[slot] = GetGameTime();
	g_fHeadEnds[slot] = g_fHeadBorn[slot] + g_cvHeadsSeconds.FloatValue;
	g_iHeadClass[slot] = class >= 1 && class <= 9 ? class : 3;
	g_iHeadSize[slot] = size;
	g_iHeadsLive++;
	EmitSoundToAll(HEADS_SOUND_DROP, head);
}

/** An empty slot; with titan_mvm_heads_live heads on the ground the oldest one goes. */
static int Heads_FreeSlot()
{
	int limit = g_cvHeadsLive.IntValue;
	while (g_iHeadsLive >= limit)
	{
		int oldest = -1;
		for (int slot = 0; slot < HEADS_MAX_LIVE; slot++)
		{
			if (g_iHeadRef[slot] != INVALID_ENT_REFERENCE && (oldest == -1 || g_fHeadBorn[slot] < g_fHeadBorn[oldest]))
			{
				oldest = slot;
			}
		}
		Heads_Remove(oldest);
	}
	for (int slot = 0; slot < HEADS_MAX_LIVE; slot++)
	{
		if (g_iHeadRef[slot] == INVALID_ENT_REFERENCE)
		{
			return slot;
		}
	}
	return 0; // never: fewer than HEADS_MAX_LIVE are in use
}

/**
 * A head tossed up from `origin`: debris that tumbles and lands, and nobody bumps into. A model
 * without a physics shape becomes a plain prop on the floor instead. -1 when neither worked.
 */
static int Heads_CreateProp(const char[] model, float scale, int skin, const float origin[3])
{
	float at[3], angles[3];
	at = origin;
	at[2] += 40.0;
	angles[1] = GetRandomFloat(0.0, 360.0);
	int head = Heads_DispatchProp("prop_physics_override", model, scale, skin);
	if (head != -1 && GetEntityMoveType(head) == MOVETYPE_VPHYSICS)
	{
		float velocity[3];
		velocity[0] = GetRandomFloat(-90.0, 90.0);
		velocity[1] = GetRandomFloat(-90.0, 90.0);
		velocity[2] = GetRandomFloat(200.0, 280.0);
		TeleportEntity(head, at, angles, velocity);
		return head;
	}
	if (head != -1)
	{
		RemoveEntity(head);
	}
	head = Heads_DispatchProp("prop_dynamic_override", model, scale, skin);
	if (head == -1)
	{
		return -1;
	}
	Extras_ToFloor(at, 8.0);
	TeleportEntity(head, at, angles, NULL_VECTOR);
	return head;
}

static int Heads_DispatchProp(const char[] classname, const char[] model, float scale, int skin)
{
	int head = CreateEntityByName(classname);
	if (!Titan_IsValidEnt(head))
	{
		return -1;
	}
	char value[16];
	DispatchKeyValue(head, "targetname", "titan_robot_head");
	DispatchKeyValue(head, "model", model);
	IntToString(skin, value, sizeof(value));
	DispatchKeyValue(head, "skin", value);
	FloatToString(scale, value, sizeof(value));
	DispatchKeyValue(head, "modelscale", value);
	if (StrEqual(classname, "prop_dynamic_override"))
	{
		DispatchKeyValue(head, "solid", "0");
	}
	else
	{
		DispatchKeyValue(head, "CollisionGroup", "1"); // debris
		DispatchKeyValue(head, "spawnflags", "4");
	}
	if (!DispatchSpawn(head) || !Titan_IsValidEnt(head))
	{
		if (IsValidEntity(head))
		{
			RemoveEntity(head);
		}
		return -1;
	}
	SetEntPropFloat(head, Prop_Send, "m_flModelScale", scale);
	return head;
}

public Action Timer_Heads(Handle timer)
{
	if (g_iHeadsLive == 0)
	{
		return Plugin_Continue;
	}
	float now = GetGameTime();
	for (int slot = 0; slot < HEADS_MAX_LIVE; slot++)
	{
		if (g_iHeadRef[slot] == INVALID_ENT_REFERENCE)
		{
			continue;
		}
		int head = EntRefToEntIndex(g_iHeadRef[slot]);
		float left = g_fHeadEnds[slot] - now;
		if (head == INVALID_ENT_REFERENCE || left <= 0.0)
		{
			Heads_Remove(slot);
			continue;
		}
		if (left < HEADS_FADE_SECONDS)
		{
			SetEntityRenderMode(head, RENDER_TRANSCOLOR);
			SetEntityRenderColor(head, 255, 255, 255, Heads_Alpha(left));
		}
		int taker = Heads_Taker(head, now);
		if (taker != 0 && Heads_Keep(taker, slot))
		{
			Heads_Remove(slot);
		}
	}
	return Plugin_Continue;
}

/** The defender who walks over the head and may keep it, 0 for none. */
static int Heads_Taker(int head, float now)
{
	float at[3], feet[3];
	GetEntPropVector(head, Prop_Data, "m_vecAbsOrigin", at);
	for (int client = 1; client <= MaxClients; client++)
	{
		if (now < g_fHeadsNext[client] || !Heads_MayTake(client) || TitanAutoplay_Is(client))
		{
			continue;
		}
		GetClientAbsOrigin(client, feet);
		if (!Heads_InReach(feet, at) || !g_bApi || !TitanAPI_IsPlayerLoaded(client))
		{
			continue;
		}
		if (Heads_Kept(GetSteamAccountID(client)) < g_cvHeadsPlayer.IntValue)
		{
			return client;
		}
		if (!g_bHeadsFullTold[client])
		{
			g_bHeadsFullTold[client] = true;
			Titan_PrintToChat(client, "You kept %d robot heads already. That is all you can carry, the rest is for the others.", g_cvHeadsPlayer.IntValue);
		}
	}
	return 0;
}

/** Saves the head of `slot` in the player's Titan inventory. False: titan-api did not take it, the head stays. */
static bool Heads_Keep(int client, int slot)
{
	int account = GetSteamAccountID(client);
	g_fHeadsNext[client] = GetGameTime() + HEADS_KEEP_GAP;
	char size[16];
	Heads_SizeId(g_iHeadSize[slot], size, sizeof(size));
	JSONObject payload = new JSONObject();
	payload.SetInt("classType", g_iHeadClass[slot]);
	payload.SetString("size", size);
	DataPack pack = new DataPack();
	pack.WriteCell(GetClientUserId(client));
	pack.WriteCell(account);
	bool sent = TitanAPI_EmitWithCallback(client, TITAN_EV_ITEMS_HEAD_KEEP, payload, TITAN_EV_ITEMS_HEAD_KEEP_FLAGS, Heads_OnKept, pack);
	delete payload;
	if (!sent)
	{
		delete pack;
		return false;
	}
	Heads_AddKept(account, 1);
	EmitSoundToClient(client, HEADS_SOUND_PICKUP);
	return true;
}

/** The site's answer: the head is in the player's inventory, or not and why. */
public void Heads_OnKept(TitanEventStatus status, const char[] eventId, const char[] code, JSONObject result, any data)
{
	DataPack pack = view_as<DataPack>(data);
	pack.Reset();
	int client = GetClientOfUserId(pack.ReadCell());
	int account = pack.ReadCell();
	delete pack;
	bool kept = status == TitanEvent_Applied || status == TitanEvent_Duplicate, later = StrEqual(code, TITAN_FOUND_LATER_CODE);
	char copy[32], title[96], quality[32];
	strcopy(title, sizeof(title), "Robot Head");
	if (result != null)
	{
		if (result.HasKey("inventoryId") && !result.IsNull("inventoryId"))
		{
			result.GetString("inventoryId", copy, sizeof(copy));
		}
		if (result.HasKey("name") && !result.IsNull("name"))
		{
			result.GetString("name", title, sizeof(title));
		}
		if (result.HasKey("quality") && !result.IsNull("quality"))
		{
			result.GetString("quality", quality, sizeof(quality));
		}
	}
	if (kept)
	{
		LogMessage("titan-mvm: robot head of [U:1:%d]: \"%s\" is in the Titan inventory (copy %s)", account, title, copy);
	}
	else
	{
		Heads_AddKept(account, later ? 0 : -1);
		LogMessage("titan-mvm: robot head of [U:1:%d] was %s, status %d code %s", account, later ? "held for later" : "not saved", status, code[0] != '\0' ? code : "-");
	}
	if (client == 0 || !IsClientInGame(client))
	{
		return;
	}
	if (kept)
	{
		char painted[TITAN_PAINTED_BYTES];
		TitanRarity_PaintNamed(quality, title, "\x05", painted, sizeof(painted));
		Titan_PrintPlain(client, "%s is in your Titan inventory now.", painted);
	}
	else
	{
		Titan_PrintPlain(client, later ? "The robot head comes into your Titan inventory a bit later, as this server has given out all it can for now." : "The robot head could not be saved in your Titan inventory.");
	}
}

// ---- heads kept this mission ----

static int Heads_Kept(int account)
{
	char key[16];
	IntToString(account, key, sizeof(key));
	int count = 0;
	g_hHeadsKept.GetValue(key, count);
	return count;
}

static void Heads_AddKept(int account, int change)
{
	char key[16];
	IntToString(account, key, sizeof(key));
	int count = Heads_Kept(account) + change;
	g_hHeadsKept.SetValue(key, count < 0 ? 0 : count);
}

static void Heads_ForgetKept()
{
	g_hHeadsKept.Clear();
	for (int client = 1; client <= MaxClients; client++)
	{
		g_bHeadsFullTold[client] = false;
		g_fHeadsNext[client] = 0.0;
	}
}

/** Another mission on this map has its own count; the same one keeps it, also when it starts over. */
public void Event_HeadsWaveBegin(Event event, const char[] name, bool dontBroadcast)
{
	char mission[PLATFORM_MAX_PATH];
	Mvm_Popfile(mission, sizeof(mission));
	if (Heads_NewMission(g_sHeadsMission, sizeof(g_sHeadsMission), mission))
	{
		Heads_ForgetKept();
	}
}

// ---- cleaning up ----

public void Event_HeadsWaveWon(Event event, const char[] name, bool dontBroadcast)
{
	float end = GetGameTime() + HEADS_WAVE_END_SECONDS;
	for (int slot = 0; slot < HEADS_MAX_LIVE; slot++)
	{
		if (g_iHeadRef[slot] != INVALID_ENT_REFERENCE && g_fHeadEnds[slot] > end)
		{
			g_fHeadEnds[slot] = end;
		}
	}
}

public void Event_HeadsWaveLost(Event event, const char[] name, bool dontBroadcast)
{
	Heads_Clear();
}

public void Event_HeadsMissionWon(Event event, const char[] name, bool dontBroadcast)
{
	Event_HeadsWaveWon(event, name, dontBroadcast); // the robot that ended it left its head just now
	g_sHeadsMission[0] = '\0';                      // the next wave counts from 0, also of the same mission
}

static void Heads_Remove(int slot)
{
	if (slot < 0 || g_iHeadRef[slot] == INVALID_ENT_REFERENCE)
	{
		return;
	}
	int head = EntRefToEntIndex(g_iHeadRef[slot]);
	if (Titan_IsValidEnt(head))
	{
		RemoveEntity(head);
	}
	g_iHeadRef[slot] = INVALID_ENT_REFERENCE;
	g_iHeadsLive--;
}

static void Heads_Clear()
{
	for (int slot = 0; slot < HEADS_MAX_LIVE; slot++)
	{
		Heads_Remove(slot);
	}
	g_iHeadsLive = 0;
}
