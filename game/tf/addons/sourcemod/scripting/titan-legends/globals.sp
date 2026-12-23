// titan-legends: shared state (the polled legends, the legend robot on this
// server, the wave window), optional dependencies and small helpers.

#define LEGENDS_MAX           7
#define LEGENDS_ITEMS_MAX     4
#define LEGENDS_POLL_SECONDS  60.0
/** No spawning when the last good poll is older than this (API down). */
#define LEGENDS_STALE_SECONDS 600.0
/** A legend joins a wave this long after it started (the spawner warms up first). */
#define LEGENDS_WAVE_DELAY    20.0
/** A legend's size (#862); where that hull does not fit, or it stops moving, the MvM giant size. */
#define LEGENDS_MODEL_SCALE   1.9
#define LEGENDS_GIANT_SCALE   1.75
/** Seconds a big legend may stand within LEGENDS_STUCK_UNITS before it shrinks to the giant size. */
#define LEGENDS_STUCK_SECONDS 6
#define LEGENDS_STUCK_UNITS   24.0
#define LEGENDS_TANK_SOUND    "mvm/mvm_tank_start.wav"
#define LEGENDS_KILL_SOUND    "mvm/mvm_tank_explode.wav"
/** News ids remembered so a line prints once (the API answers at most 20). */
#define LEGENDS_NEWS_SEEN     32
/** Legend robots a server can hold at once (titan_legends_max_active caps it lower, #1080). */
#define MAX_LEGENDS_ACTIVE    8

/** One awake legend from `GET /legends`. Text is sanitized remote text. */
enum struct Legend
{
	char id[32];
	char name[96];
	char numeral[8];
	char power[16];
	int slot;
	int classType;
	bool blu;
	int robotHealth;
	int health;
	int maxHealth;
	/** Phase of the fight (`armour`, `weakPoint`, `lastStand`) and its label. */
	char phase[16];
	char phaseLabel[24];
	int weapons[LEGENDS_ITEMS_MAX];
	int weaponCount;
	int cosmetics[LEGENDS_ITEMS_MAX];
	/** Paint as 0xRRGGBB, -1 for none (#860). */
	int cosmeticPaint[LEGENDS_ITEMS_MAX];
	/** Style index, -1 for the default. */
	int cosmeticStyle[LEGENDS_ITEMS_MAX];
	/** Unusual effect id (TF2 particle), 0 for none. */
	int cosmeticUnusual[LEGENDS_ITEMS_MAX];
	int cosmeticCount;
}

bool g_bApi;
/** This map is a robot fight (Legends_IsRobotServer, set on configs executed). */
bool g_bRobotServer;
/** This map's story has its own boss (#1155, Legends_IsStoryMap): only an admin brings a legend. */
bool g_bStoryMap;
/** titan_legends_story_maps: the map prefixes of g_bStoryMap. */
ConVar g_cvStoryMaps;
bool g_bLaw;
bool g_bAttrib;
bool g_bEcon;
Handle g_hSDKEquipWearable;
Handle g_hHud;

/* News lines of the API already printed (or there before this plugin loaded). */
char g_sNewsSeen[LEGENDS_NEWS_SEEN][32];
int g_iNewsSeenNext;
bool g_bNewsPrimed;

/* The legends of the last good poll. */
Legend g_Legends[LEGENDS_MAX];
int g_iLegendCount;
/** GetEngineTime() of the last good poll, 0.0 before the first. */
float g_fPolledAt;
Handle g_hPollTimer;

/* The wave window: a legend may join while it is open, once per window. */
bool g_bWindowOpen;
float g_fWindowOpenedAt;
bool g_bSpawnedThisWindow;
/** GetEngineTime() when the last legend of this window left (killed, despawned, gone). */
float g_fBossGoneAt;
/** titan_legends_single_wave_interval: seconds between legends in a one-wave mission (#910). */
ConVar g_cvSingleWaveInterval;
bool g_bWaveLostSent;
/** Slot of the legend this server fought last (rotation), -1 at map start. */
int g_iLastSlot = -1;

/*
 * The legend robots on this server (#1080): several at once, each in a slot
 * of its own (0 .. MAX_LEGENDS_ACTIVE - 1). g_iBoss[slot] 0 = a free slot.
 * Spawn_Promote fills a slot, Spawn_Clear frees it; every module acts on the
 * slot of the legend that was hit or that acts (Legends_SlotOf).
 */
int g_iBoss[MAX_LEGENDS_ACTIVE];
int g_iBossUserId[MAX_LEGENDS_ACTIVE];
Legend g_Boss[MAX_LEGENDS_ACTIVE];
int g_iBossRobotHealth[MAX_LEGENDS_ACTIVE];
int g_iBossLastHealth[MAX_LEGENDS_ACTIVE];
/** Robot health (not pool points) no scored hit took when the killing hit landed, -1 before. */
int g_iBossFatalRemaining[MAX_LEGENDS_ACTIVE] = { -1, ... };
char g_sBossOriginalName[MAX_LEGENDS_ACTIVE][MAX_NAME_LENGTH];
/** Each player's pool points scored on the robot of the slot (the loot, the log); zeroed at its promote. */
int g_iBossDamage[MAX_LEGENDS_ACTIVE][MAXPLAYERS + 1];
/** ... and the damage they dealt it (the HUD's "Your damage"), more than the points on x1000 (#1464). */
int g_iBossDealt[MAX_LEGENDS_ACTIVE][MAXPLAYERS + 1];
/** The legend each player hit last (its slot, -1 none): their HUD's, and their play's (#871). */
int g_iHudSlot[MAXPLAYERS + 1] = { -1, ... };
int g_iBossNameTag[MAX_LEGENDS_ACTIVE] = { INVALID_ENT_REFERENCE, ... };
/** The side the legend fought on at its spawn: 3 BLU, 2 RED. */
int g_iBossTeam[MAX_LEGENDS_ACTIVE];
/** Where the legend came from (LEGENDS_ORIGIN_*, egg-pure.sp): what its fight reports. */
int g_iBossOrigin[MAX_LEGENDS_ACTIVE];
/** The legend is a neutral one (normal server, #862). */
bool g_bBossNeutral[MAX_LEGENDS_ACTIVE];
/** The power tick of the legend (powers.sp) and its count. */
Handle g_hBossTick[MAX_LEGENDS_ACTIVE];
int g_iBossTicks[MAX_LEGENDS_ACTIVE];
/** titan_legends_max_active: the most legends out at once on this server. */
ConVar g_cvMaxActive;

/** Slot of the legend robot `client`, -1 when it is not one. */
int Legends_SlotOf(int client)
{
	if (client < 1 || client > MaxClients)
	{
		return -1;
	}
	for (int slot = 0; slot < MAX_LEGENDS_ACTIVE; slot++)
	{
		if (g_iBoss[slot] == client)
		{
			return slot;
		}
	}
	return -1;
}

/** Slot of the legend robot with this userid, -1 when none. */
int Legends_SlotOfUserId(int userid)
{
	if (userid == 0)
	{
		return -1;
	}
	for (int slot = 0; slot < MAX_LEGENDS_ACTIVE; slot++)
	{
		if (g_iBoss[slot] != 0 && g_iBossUserId[slot] == userid)
		{
			return slot;
		}
	}
	return -1;
}

/** `client` is a legend robot now. */
bool Legends_IsLegend(int client)
{
	return Legends_SlotOf(client) != -1;
}

/** Legend robots out on this server now. */
int Legends_ActiveCount()
{
	int count = 0;
	for (int slot = 0; slot < MAX_LEGENDS_ACTIVE; slot++)
	{
		if (g_iBoss[slot] != 0)
		{
			count++;
		}
	}
	return count;
}

/** The first slot with a legend, -1 when none. */
int Legends_FirstSlot()
{
	for (int slot = 0; slot < MAX_LEGENDS_ACTIVE; slot++)
	{
		if (g_iBoss[slot] != 0)
		{
			return slot;
		}
	}
	return -1;
}

/** A free slot, -1 when all are taken. */
int Legends_FreeSlot()
{
	for (int slot = 0; slot < MAX_LEGENDS_ACTIVE; slot++)
	{
		if (g_iBoss[slot] == 0)
		{
			return slot;
		}
	}
	return -1;
}

/** titan_legends_max_active (1 .. MAX_LEGENDS_ACTIVE). */
int Legends_MaxActive()
{
	int most = g_cvMaxActive != null ? g_cvMaxActive.IntValue : 1;
	return most < 1 ? 1 : (most > MAX_LEGENDS_ACTIVE ? MAX_LEGENDS_ACTIVE : most);
}

/** A human player in game (not a bot, not SourceTV). */
bool Legends_IsHuman(int client)
{
	return client > 0 && client <= MaxClients && IsClientInGame(client) && !IsFakeClient(client);
}

int Legends_CountHumans()
{
	int count = 0;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Legends_IsHuman(client) && GetClientTeam(client) > 1)
		{
			count++;
		}
	}
	return count;
}

/** The robots' side now (Legends_RobotSide of the humans on RED and BLU). */
int Legends_RobotTeam()
{
	int red = 0, blu = 0;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!Legends_IsHuman(client))
		{
			continue;
		}
		int team = GetClientTeam(client);
		if (team == 2)
		{
			red++;
		}
		else if (team == 3)
		{
			blu++;
		}
	}
	return Legends_RobotSide(red, blu);
}

/**
 * A player the legend's own blasts hit: on a robot server the other side; on a
 * normal server (a neutral legend, #862) everyone in a team but itself and
 * another legend of its side of the moment (#1080).
 */
bool Legends_IsFoe(int legend, int other)
{
	if (other == legend || !IsClientInGame(other) || !IsPlayerAlive(other))
	{
		return false;
	}
	int team = GetClientTeam(other);
	if (team < 2)
	{
		return false;
	}
	if (team != GetClientTeam(legend))
	{
		return true;
	}
	return !g_bRobotServer && !Legends_IsLegend(other);
}

/** Robot servers: Machine Attacks (mvm_ maps) and Attack on Teufort (sm_servertype). */
bool Legends_IsRobotServer()
{
	char map[PLATFORM_MAX_PATH];
	GetCurrentMap(map, sizeof(map));
	if (StrContains(map, "mvm_", false) != -1)
	{
		return true;
	}
	static ConVar serverType = null;
	if (serverType == null)
	{
		serverType = FindConVar("sm_servertype");
	}
	if (serverType == null)
	{
		return false;
	}
	char type[64];
	serverType.GetString(type, sizeof(type));
	return StrContains(type, "Attack on Teufort", false) != -1;
}

/** This map's story has its own boss (titan_legends_story_maps, #1155): no wave, cadence or egg legend. */
bool Legends_IsStoryMap()
{
	char path[PLATFORM_MAX_PATH], map[PLATFORM_MAX_PATH], prefixes[256];
	GetCurrentMap(path, sizeof(path));
	GetMapDisplayName(path, map, sizeof(map)); // workshop maps: the name alone
	g_cvStoryMaps.GetString(prefixes, sizeof(prefixes));
	return Legends_StoryMap(map, prefixes);
}

bool Legends_IsMvM()
{
	return GameRules_GetProp("m_bPlayingMannVsMachine") != 0;
}

/** Waves of the MvM mission (tf_objective_resource), 0 when not MvM or unknown. */
int Legends_MaxWaves()
{
	if (!Legends_IsMvM())
	{
		return 0;
	}
	int resource = FindEntityByClassname(-1, "tf_objective_resource");
	if (resource == -1)
	{
		return 0;
	}
	return GetEntProp(resource, Prop_Send, "m_nMannVsMachineMaxWaveCount");
}

/** Law progress through titan-law when loaded (titan-seasonal/boss.sp). */
void Legends_Law(int client, const char[] code, int points)
{
	if (g_bLaw && points > 0 && Legends_IsHuman(client))
	{
		Law_Progress(client, 0, code, points);
	}
}

/** Chat colour of the legend's team (the roster's team). */
void Legends_TeamColor(const Legend legend, char[] color, int maxlen)
{
	strcopy(color, maxlen, legend.blu ? "99CCFF" : "FF4040");}

/** "Legend IV · Name" of a legend. */
void Legends_Title(const Legend legend, char[] title, int maxlen)
{
	Format(title, maxlen, "Legend %s · %s", legend.numeral, legend.name);
}

/** Gamedata of the legacy core (tf2.titan): EquipWearable (cosmetics, wearable weapons). */
void Legends_LoadGameData()
{
	GameData conf = new GameData("tf2.titan");
	if (conf == null)
	{
		LogError("titan-legends: gamedata tf2.titan not found; legends wear no cosmetics");
		return;
	}
	StartPrepSDKCall(SDKCall_Player);
	if (PrepSDKCall_SetFromConf(conf, SDKConf_Virtual, "CTFPlayer::EquipWearable"))
	{
		PrepSDKCall_AddParameter(SDKType_CBaseEntity, SDKPass_Pointer);
		g_hSDKEquipWearable = EndPrepSDKCall();
	}
	delete conf;
}

/** Precache what a legend fight uses (models of every class, sounds, particles). */
void Legends_Precache()
{
	char model[PLATFORM_MAX_PATH];
	for (int cls = 1; cls <= 9; cls++)
	{
		if (Legends_RobotModel(cls, model, sizeof(model)))
		{
			PrecacheModel(model);
		}
	}
	PrecacheSound(LEGENDS_TANK_SOUND);
	PrecacheSound(LEGENDS_KILL_SOUND);
	Titan_PrecacheParticle("ExplosionCore_MidAir");
}
