// titan-plus: the trail gun (#376). A Titan+ player who right clicks with a
// melee weapon launches a random TF2 prop. `!propgun` turns it off and on for a
// player: the setting `trailGun` of their account (#668), with a copy in the
// cookie titan_trailgun that titan-cosmetics (server_choices.sp) keeps the same;
// sm_trailgun is taken by the admin menu of a third-party plugin.
//
// Right click keeps its job where it has one (TrailGun_RightClickIsFree): Spy,
// Demoman, the bats that launch a ball, the Heavy's fists, and an Engineer next
// to a building of their own. economy/titan-plus.mdx lists the same cases.
//
// The props are only to look at. They are debris (SF_PHYSPROP_DEBRIS), like the
// gibs and dropped ammo of the game: they collide with the map and nothing
// else, so they stop no player, rocket, door, cart or building and touch no
// trigger. They weigh 1 kg, so a hit hurts nobody, and they take no damage, so
// a barrel or a pumpkin never breaks.
//
// Load: one compare per command until a player presses right click. A prop goes
// after titan_plus_trailgun_seconds, at the end of the round, and when its owner
// leaves; there are never more than titan_plus_trailgun_server of them, and none
// near the edict limit (Titan_CanSpawnEntity).
//
// The props themselves and their precache are in trailgun_models.sp.

#define TRAILGUN_MAX 64                 // array size: the most titan_plus_trailgun_server can ask for
#define TRAILGUN_SPEED 900.0
#define TRAILGUN_LIFT 180.0             // units per second upwards, on top of the aim
#define TRAILGUN_REACH 48.0             // how far in front of the eyes a prop appears
#define TRAILGUN_HULL 14.0              // half the size of the free room it needs there
#define TRAILGUN_BUILDING_RANGE 200.0   // an Engineer picks a building up from 150 units
#define TRAILGUN_RETRY 0.25             // seconds between two tries that launch nothing
#define TRAILGUN_DEBRIS_GROUP 1         // COLLISION_GROUP_DEBRIS

/** props.h: no damage from physics hits (0x2), debris (0x4), no pickup with the use key (0x200). */
#define TRAILGUN_SPAWNFLAGS "518"

/** What a player chose. Unknown until the cookies are there. */
enum TrailGunChoice
{
	TrailGun_Unknown = 0,
	TrailGun_New,           // never launched one: the first launch says how to turn it off
	TrailGun_On,
	TrailGun_Off
}

static ConVar s_cvEnabled;
static ConVar s_cvCooldown;
static ConVar s_cvPlayerMax;
static ConVar s_cvServerMax;
static ConVar s_cvSeconds;
static ConVar s_cvModesOff;
static ConVar s_cvTournament;
static Cookie s_hTrailGunCookie;

/** The setting and the game mode allow it (TrailGun_Update). */
static bool s_bAllowed;

static bool s_bHeld[MAXPLAYERS + 1];
static float s_flNext[MAXPLAYERS + 1];
static TrailGunChoice s_Choice[MAXPLAYERS + 1];

/** The props in the world: entity reference and the client who launched it. */
static int s_iProp[TRAILGUN_MAX] = { INVALID_ENT_REFERENCE, ... };
static int s_iPropOwner[TRAILGUN_MAX];

void TrailGun_Init()
{
	RegConsoleCmd("sm_propgun", Command_PropGun, "Turn your Titan+ trail gun on or off: right click with a melee weapon launches a random prop");

	s_cvEnabled = CreateConVar("titan_plus_trailgun", "1", "Trail gun (#376): Titan+ players launch a random prop with right click and a melee weapon (0 off)", _, true, 0.0, true, 1.0);
	s_cvCooldown = CreateConVar("titan_plus_trailgun_cooldown", "3.0", "Seconds between two trail gun props of one player", _, true, 0.5, true, 60.0);
	s_cvPlayerMax = CreateConVar("titan_plus_trailgun_player", "3", "Most trail gun props of one player at once", _, true, 1.0, true, 10.0);
	s_cvServerMax = CreateConVar("titan_plus_trailgun_server", "24", "Most trail gun props on the server at once", _, true, 1.0, true, 64.0);
	s_cvSeconds = CreateConVar("titan_plus_trailgun_seconds", "8.0", "Seconds a trail gun prop stays", _, true, 1.0, true, 30.0);
	s_cvModesOff = CreateConVar("titan_plus_trailgun_modes_off", "mvm mann-vs-mann machine-attacks attack-on-teufort stop-that-tank freakfortress official-vsh boss-fight slender-fortress scp-fortress super-zombie-fortress zombie-mod the-hidden the-hunted prop-hunt jailbreak deathrun dodgeball mge jump bunny-hop combat-surf slide kart-racing team-racing bowling minigames tf2ware warioware glass-attack battle-royale fortress-royale smash-fortress mobster-vip tfgo mw2", "titan-modes ids (space separated) where the trail gun is off; Mann vs. Machine and mp_tournament 1 always turn it off");
	s_cvEnabled.AddChangeHook(TrailGun_OnSetting);
	s_cvModesOff.AddChangeHook(TrailGun_OnSetting);
	s_cvTournament = FindConVar("mp_tournament");

	HookEvent("teamplay_round_win", TrailGun_OnRound, EventHookMode_PostNoCopy);
	HookEvent("teamplay_round_stalemate", TrailGun_OnRound, EventHookMode_PostNoCopy);
	HookEvent("teamplay_round_start", TrailGun_OnRound, EventHookMode_PostNoCopy);

	if (GetFeatureStatus(FeatureType_Native, "Cookie.Cookie") == FeatureStatus_Available)
	{
		s_hTrailGunCookie = new Cookie("titan_trailgun", "Titan+ trail gun: on or off", CookieAccess_Private);
	}
}

/** The entities and the model table of the last map are gone. */
void TrailGun_OnMapStart()
{
	TrailGun_ForgetModels();
	for (int i = 0; i < TRAILGUN_MAX; i++)
	{
		s_iProp[i] = INVALID_ENT_REFERENCE;
	}
	for (int client = 1; client <= MaxClients; client++)
	{
		s_flNext[client] = 0.0;
	}
}

/** Works out if the trail gun runs here: after the configs ran, and when a setting or the mode changes. */
void TrailGun_Update()
{
	s_bAllowed = s_cvEnabled.BoolValue && !TrailGun_ModeIsOff();
	if (!s_bAllowed)
	{
		TrailGun_RemoveAll();
		return;
	}
	TrailGun_Precache();
}

void TrailGun_ResetClient(int client)
{
	for (int i = 0; i < TRAILGUN_MAX; i++)
	{
		if (s_iPropOwner[i] == client)
		{
			TrailGun_RemoveAt(i);
		}
	}
	s_bHeld[client] = false;
	s_flNext[client] = 0.0;
	s_Choice[client] = TrailGun_Unknown;
}

/** The cookie is there, or titan-cosmetics put the account's choice in it: the next look reads it again. */
public void OnClientCookiesCached(int client)
{
	s_Choice[client] = TrailGun_Unknown;
}

void TrailGun_RemoveAll()
{
	for (int i = 0; i < TRAILGUN_MAX; i++)
	{
		TrailGun_RemoveAt(i);
	}
}

/** Every command of every player (OnPlayerRunCmdPost): only a new press of right click goes on. */
void TrailGun_OnButtons(int client, int buttons)
{
	bool held = (buttons & IN_ATTACK2) != 0;
	if (held == s_bHeld[client])
	{
		return;
	}
	s_bHeld[client] = held;
	if (!held || !s_bAllowed || !g_bApi || !g_Plus[client].plus)
	{
		return;
	}
	float now = GetGameTime();
	if (now < s_flNext[client] || !TrailGun_CanUse(client))
	{
		return;
	}
	s_flNext[client] = now + (TrailGun_Launch(client) ? s_cvCooldown.FloatValue : TRAILGUN_RETRY);
}

public Action Command_PropGun(int client, int args)
{
	if (!Plus_Require(client))
	{
		return Plugin_Handled;
	}
	bool on = TrailGun_Choice(client) == TrailGun_Off;
	TrailGun_SetChoice(client, on ? TrailGun_On : TrailGun_Off);
	Titan_SaveSetting(client, "trailGun", on);
	if (!on)
	{
		Plus_Reply(client, "Your trail gun is off. Type !propgun to turn it on again.");
	}
	else if (!s_bAllowed || (s_cvTournament != null && s_cvTournament.BoolValue))
	{
		Plus_Reply(client, "Your trail gun is on, but it does not work in this game mode.");
	}
	else
	{
		Plus_Reply(client, "Your trail gun is on. Right click with your melee weapon to launch a prop. It does not work as Spy or Demoman.");
	}
	return Plugin_Handled;
}

public void TrailGun_OnSetting(ConVar convar, const char[] oldValue, const char[] newValue)
{
	TrailGun_Update();
}

public void TrailGun_OnRound(Event event, const char[] name, bool dontBroadcast)
{
	TrailGun_RemoveAll();
}

static bool TrailGun_ModeIsOff()
{
	if (GameRules_GetProp("m_bPlayingMannVsMachine") != 0)
	{
		return true;
	}
	if (!LibraryExists("titan-modes") || GetFeatureStatus(FeatureType_Native, "TitanMode_GetId") != FeatureStatus_Available)
	{
		return false;
	}
	char id[64];
	if (!TitanMode_GetId(id, sizeof(id)) || id[0] == '\0')
	{
		return false;
	}
	char list[768], padded[770], word[66];
	s_cvModesOff.GetString(list, sizeof(list));
	FormatEx(padded, sizeof(padded), " %s ", list);
	FormatEx(word, sizeof(word), " %s ", id);
	return StrContains(padded, word, false) != -1;
}

/** What !propgun would turn off (the row in !plus). */
bool TrailGun_IsOn(int client)
{
	return TrailGun_Choice(client) != TrailGun_Off;
}

static TrailGunChoice TrailGun_Choice(int client)
{
	if (s_Choice[client] != TrailGun_Unknown)
	{
		return s_Choice[client];
	}
	if (s_hTrailGunCookie == null)
	{
		s_Choice[client] = TrailGun_New;
		return TrailGun_New;
	}
	if (!AreClientCookiesCached(client))
	{
		return TrailGun_Unknown;
	}
	char value[8];
	s_hTrailGunCookie.Get(client, value, sizeof(value));
	if (StrEqual(value, "off"))
	{
		s_Choice[client] = TrailGun_Off;
	}
	else
	{
		s_Choice[client] = StrEqual(value, "on") ? TrailGun_On : TrailGun_New;
	}
	return s_Choice[client];
}

static void TrailGun_SetChoice(int client, TrailGunChoice choice)
{
	s_Choice[client] = choice;
	if (s_hTrailGunCookie != null && AreClientCookiesCached(client))
	{
		s_hTrailGunCookie.Set(client, choice == TrailGun_Off ? "off" : "on");
	}
}

/** The player may launch a prop now: their choice, their state, the round and the weapon in their hands. */
static bool TrailGun_CanUse(int client)
{
	if (!Plus_IsHuman(client) || !IsPlayerAlive(client))
	{
		return false;
	}
	TrailGunChoice choice = TrailGun_Choice(client);
	if (choice == TrailGun_Unknown || choice == TrailGun_Off)
	{
		return false;
	}
	if (s_cvTournament != null && s_cvTournament.BoolValue)
	{
		return false;
	}
	RoundState state = GameRules_GetRoundState();
	if (state == RoundState_Preround || state == RoundState_TeamWin || state == RoundState_Restart || state == RoundState_GameOver)
	{
		return false;
	}
	// A prop out of nowhere would give a hidden player away (#1446).
	if (Titan_IsHidden(client)
		|| TF2_IsPlayerInCondition(client, TFCond_Taunting)
		|| TF2_IsPlayerInCondition(client, TFCond_Dazed)
		|| TF2_IsPlayerInCondition(client, TFCond_HalloweenKart)
		|| TF2_IsPlayerInCondition(client, TFCond_HalloweenGhostMode))
	{
		return false;
	}
	int melee = GetPlayerWeaponSlot(client, TFWeaponSlot_Melee);
	return melee != -1 && melee == GetEntPropEnt(client, Prop_Send, "m_hActiveWeapon")
		&& TrailGun_RightClickIsFree(client, melee);
}

/**
 * Right click does nothing in TF2 with this melee weapon in the hands of this
 * player. CTFWeaponBaseMelee::SecondaryAttack only runs the skill of the class;
 * two bats and the fists have an attack of their own.
 */
static bool TrailGun_RightClickIsFree(int client, int melee)
{
	TFClassType class = TF2_GetPlayerClass(client);
	if (class == TFClass_Spy || class == TFClass_DemoMan)
	{
		return false; // cloak; the stickybombs or the shield charge
	}
	if (class == TFClass_Engineer && TrailGun_NearOwnBuilding(client))
	{
		return false; // picks it up
	}
	char classname[64];
	GetEntityClassname(melee, classname, sizeof(classname));
	return !StrEqual(classname, "tf_weapon_bat_wood")       // the Sandman's ball
		&& !StrEqual(classname, "tf_weapon_bat_giftwrap")   // the Wrap Assassin's bauble
		&& !StrEqual(classname, "tf_weapon_fists");         // the Heavy's other fist
}

static bool TrailGun_NearOwnBuilding(int client)
{
	static const char buildings[][] = { "obj_sentrygun", "obj_dispenser", "obj_teleporter" };
	float origin[3], position[3];
	GetClientAbsOrigin(client, origin);
	for (int i = 0; i < sizeof(buildings); i++)
	{
		int entity = -1;
		while ((entity = FindEntityByClassname(entity, buildings[i])) != -1)
		{
			if (GetEntPropEnt(entity, Prop_Send, "m_hBuilder") != client)
			{
				continue;
			}
			GetEntPropVector(entity, Prop_Send, "m_vecOrigin", position);
			if (GetVectorDistance(origin, position) <= TRAILGUN_BUILDING_RANGE)
			{
				return true;
			}
		}
	}
	return false;
}

/** A free place in the list, or -1 when the player or the server has enough props. */
static int TrailGun_FreeSlot(int client)
{
	int slot = -1, own = 0, total = 0;
	for (int i = 0; i < TRAILGUN_MAX; i++)
	{
		if (EntRefToEntIndex(s_iProp[i]) == INVALID_ENT_REFERENCE)
		{
			s_iProp[i] = INVALID_ENT_REFERENCE;
			if (slot == -1)
			{
				slot = i;
			}
			continue;
		}
		total++;
		if (s_iPropOwner[i] == client)
		{
			own++;
		}
	}
	return own < s_cvPlayerMax.IntValue && total < s_cvServerMax.IntValue ? slot : -1;
}

static void TrailGun_RemoveAt(int slot)
{
	int prop = EntRefToEntIndex(s_iProp[slot]);
	s_iProp[slot] = INVALID_ENT_REFERENCE;
	if (Titan_IsValidEnt(prop))
	{
		RemoveEntity(prop);
	}
}

static bool TrailGun_Launch(int client)
{
	int slot = TrailGun_FreeSlot(client);
	char model[PLATFORM_MAX_PATH];
	if (slot == -1 || !TrailGun_RandomModel(model, sizeof(model)))
	{
		return false;
	}
	float eyes[3], angles[3], ahead[3], origin[3], velocity[3];
	GetClientEyePosition(client, eyes);
	GetClientEyeAngles(client, angles);
	GetAngleVectors(angles, ahead, NULL_VECTOR, NULL_VECTOR);
	if (!TrailGun_FindRoom(eyes, ahead, origin) || !Titan_CanSpawnEntity())
	{
		return false;
	}
	int prop = CreateEntityByName("prop_physics_override");
	if (prop == -1)
	{
		return false;
	}
	GetEntPropVector(client, Prop_Data, "m_vecAbsVelocity", velocity);
	for (int i = 0; i < 3; i++)
	{
		velocity[i] += ahead[i] * TRAILGUN_SPEED;
		angles[i] = GetRandomFloat(-180.0, 180.0);
	}
	velocity[2] += TRAILGUN_LIFT;

	DispatchKeyValue(prop, "model", model);
	DispatchKeyValue(prop, "spawnflags", TRAILGUN_SPAWNFLAGS);
	DispatchKeyValue(prop, "overridescript", "mass,1");
	DispatchKeyValue(prop, "disableshadows", "1");
	TeleportEntity(prop, origin, angles, NULL_VECTOR);
	if (!DispatchSpawn(prop))
	{
		RemoveEntity(prop);
		return false;
	}
	SetEntProp(prop, Prop_Data, "m_takedamage", 0);
	SetEntPropEnt(prop, Prop_Send, "m_hOwnerEntity", client);
	TeleportEntity(prop, origin, angles, velocity);

	s_iProp[slot] = EntIndexToEntRef(prop);
	s_iPropOwner[slot] = client;
	Titan_KillEntityIn(prop, s_cvSeconds.FloatValue);
	if (s_Choice[client] == TrailGun_New)
	{
		TrailGun_SetChoice(client, TrailGun_On);
		Titan_PrintPlain(client, "That was your Titan+ trail gun: right click with a melee weapon. Type !propgun to turn it off.");
	}
	return true;
}

/** Where the prop appears: in front of the eyes, never inside a wall or behind one. */
static bool TrailGun_FindRoom(const float eyes[3], const float ahead[3], float origin[3])
{
	static const float mins[3] = { -TRAILGUN_HULL, -TRAILGUN_HULL, -TRAILGUN_HULL };
	static const float maxs[3] = { TRAILGUN_HULL, TRAILGUN_HULL, TRAILGUN_HULL };
	float end[3];
	for (int i = 0; i < 3; i++)
	{
		end[i] = eyes[i] + ahead[i] * TRAILGUN_REACH;
	}
	TR_TraceHullFilter(eyes, end, mins, maxs, MASK_SOLID, TrailGun_TraceFilter);
	if (TR_StartSolid())
	{
		return false;
	}
	TR_GetEndPosition(origin);
	return true;
}

/** The map and everything solid on it, without players and debris (dropped weapons, gibs, these props). */
public bool TrailGun_TraceFilter(int entity, int contentsMask)
{
	if (entity == 0)
	{
		return true;
	}
	return entity > MaxClients && HasEntProp(entity, Prop_Send, "m_CollisionGroup")
		&& GetEntProp(entity, Prop_Send, "m_CollisionGroup") != TRAILGUN_DEBRIS_GROUP;
}
