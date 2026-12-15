// titan-hud: shared state, game-mode checks and small helpers.

#define LEVEL_TICK       0.5     // level HUD redraw (hold time 1.1 s, like the legacy PostThink)
#define TARGET_TICK      0.2     // target HUD redraw (hold time 3.1 s)
#define PANEL_TICK       1.0     // legacy Timer_RightPanel
#define LAST_XP_RESET    3.5     // legacy Timer_ResetLastXP
#define JUST_SPAWNED     5.0     // legacy Timer_ResetSpawn
#define SUPERCHARGE_TIME 1800.0  // 30 min on the server: "ϟ" and the supercharge colour

bool g_bApi;
bool g_bIdle;
bool g_bLiveXp;          // titan-economy pushes XP gains: profile score jumps are not shown again

GlobalForward g_hOnPanelRefresh;

Handle g_hLevelHud[MAXPLAYERS + 1];
Handle g_hTargetHud[MAXPLAYERS + 1];
Handle g_hLogoHud[MAXPLAYERS + 1];

bool g_bJustSpawned[MAXPLAYERS + 1];
float g_flSpawnedAt[MAXPLAYERS + 1];
int g_iTarget[MAXPLAYERS + 1];

/** Cached snapshot values (never read from titan-api on a HUD tick). */
enum struct HudCache
{
	bool loaded;
	int score;
	int level;
	int lastXp;          // XP gained from profile updates (only without titan-economy)
	int lastXpMilli;     // XP x 1000 pushed by titan-economy (TitanHud_AddLevelXp)
	bool plus;
	int hudR;
	int hudG;
	int hudB;
	bool hudColor;
	// settings
	int levelHud;
	int levelHudAnimation;
	bool levelHudPercent;
	bool targetHud;
	bool targetHudSpawn;
	int spectators;
	// display
	char status[128];
	char badge[96];
	char ranks[64];
}

HudCache g_Cache[MAXPLAYERS + 1];

void Hud_ResetClient(int client)
{
	HudCache empty;
	empty.levelHud = 1;
	empty.levelHudAnimation = 1;
	empty.targetHud = true;
	empty.targetHudSpawn = true;
	empty.spectators = 1;
	empty.level = 1;
	g_Cache[client] = empty;
	g_bJustSpawned[client] = false;
	g_flSpawnedAt[client] = 0.0;
	g_iTarget[client] = 0;
}

void Hud_CreateSync(int client)
{
	if (g_hLevelHud[client] == null)
	{
		g_hLevelHud[client] = CreateHudSynchronizer();
	}
	if (g_hTargetHud[client] == null)
	{
		g_hTargetHud[client] = CreateHudSynchronizer();
	}
	if (g_hLogoHud[client] == null)
	{
		g_hLogoHud[client] = CreateHudSynchronizer();
	}
}

bool Hud_IsHuman(int client)
{
	return client > 0 && client <= MaxClients && IsClientInGame(client) && !IsFakeClient(client);
}

/** Legacy Client_NotInScore: nothing is drawn while the scoreboard is open. */
bool Hud_NotInScore(int client)
{
	return (GetClientButtons(client) & IN_SCORE) == 0;
}

bool Hud_MapContains(const char[] needle)
{
	char map[PLATFORM_MAX_PATH];
	GetCurrentMap(map, sizeof(map));
	return StrContains(map, needle, false) != -1;
}

/** `sm_servertype` (created by titan-server; legacy g_sServerType). */
bool Hud_ServerTypeContains(const char[] needle)
{
	static ConVar cv = null;
	if (cv == null)
	{
		cv = FindConVar("sm_servertype");
	}
	if (cv == null)
	{
		return false;
	}
	char type[64];
	cv.GetString(type, sizeof(type));
	return StrContains(type, needle, false) != -1;
}

bool Hud_IsSF2()
{
	return Hud_ServerTypeContains("Slender Fortress");
}

/** Bot game modes (legacy g_bIsBotMode): MvM, tower defense, bowling. */
bool Hud_IsBotMode()
{
	return GameRules_GetProp("m_bPlayingMannVsMachine") != 0 || Hud_MapContains("mvm_")
		|| Hud_MapContains("td_") || Hud_MapContains("bowl_");
}

bool Hud_IsIdle(int client)
{
	return g_bIdle && IdleSys_IsClientIdle(client);
}

/** Legacy Client_TargetHud_FormatAFK. */
void Hud_FormatAfk(int client, char[] out, int maxlen)
{
	out[0] = '\0';
	if (!Hud_IsIdle(client))
	{
		return;
	}
	Hud_FormatIdle(IdleSys_GetIdleTime(client), out, maxlen);
}

/**
 * Legacy Client_TargetHud_Ranks: o moderator, p developer (custom2), q mapper
 * (custom3), r Titan+ (custom4), s hero (custom5); root shows "Developer".
 */
void Hud_FormatRanks(int client, char[] out, int maxlen)
{
	out[0] = '\0';
	if (CheckCommandAccess(client, "root_admin", ADMFLAG_ROOT, false))
	{
		strcopy(out, maxlen, "Developer");
		return;
	}
	if (CheckCommandAccess(client, "custom5_admin", ADMFLAG_CUSTOM5, false))
	{
		Hud_AppendRank(out, maxlen, "Hero");
	}
	if (CheckCommandAccess(client, "custom2_admin", ADMFLAG_CUSTOM2, false))
	{
		Hud_AppendRank(out, maxlen, "Developer");
	}
	if (CheckCommandAccess(client, "custom3_admin", ADMFLAG_CUSTOM3, false))
	{
		Hud_AppendRank(out, maxlen, "Mapper");
	}
	if (CheckCommandAccess(client, "custom4_admin", ADMFLAG_CUSTOM4, false) || g_Cache[client].plus)
	{
		Hud_AppendRank(out, maxlen, "Titan+");
	}
	if (out[0] == '\0')
	{
		strcopy(out, maxlen, "Titan");
	}
}
