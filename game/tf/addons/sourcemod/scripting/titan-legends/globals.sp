// titan-legends: shared state (the polled legends, the legend robot on this
// server, the wave window), optional dependencies and small helpers.

#define LEGENDS_MAX           7
#define LEGENDS_ITEMS_MAX     4
#define LEGENDS_POLL_SECONDS  60.0
/** No spawning when the last good poll is older than this (API down). */
#define LEGENDS_STALE_SECONDS 600.0
/** A legend joins a wave this long after it started (the spawner warms up first). */
#define LEGENDS_WAVE_DELAY    20.0
#define LEGENDS_MODEL_SCALE   1.75
#define LEGENDS_TANK_SOUND    "mvm/mvm_tank_start.wav"
#define LEGENDS_KILL_SOUND    "mvm/mvm_tank_explode.wav"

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
	int weapons[LEGENDS_ITEMS_MAX];
	int weaponCount;
	int cosmetics[LEGENDS_ITEMS_MAX];
	int cosmeticCount;
}

bool g_bApi;
/** This map is a robot fight (Legends_IsRobotServer, set on configs executed). */
bool g_bRobotServer;
bool g_bLaw;
bool g_bAttrib;
bool g_bEcon;
Handle g_hSDKEquipWearable;
Handle g_hHud;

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
bool g_bWaveLostSent;
/** Slot of the legend this server fought last (rotation), -1 at map start. */
int g_iLastSlot = -1;

/* The legend robot on this server (0 = none). */
int g_iBoss;
int g_iBossUserId;
Legend g_Boss;
int g_iBossRobotHealth;
int g_iBossLastHealth;
/** Robot health no scored hit took when the killing hit landed, -1 before. */
int g_iBossFatalRemaining = -1;
char g_sBossOriginalName[MAX_NAME_LENGTH];
int g_iBossNameTag = INVALID_ENT_REFERENCE;
Handle g_hBossTick;
int g_iBossTicks;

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

bool Legends_IsMvM()
{
	return GameRules_GetProp("m_bPlayingMannVsMachine") != 0;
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
