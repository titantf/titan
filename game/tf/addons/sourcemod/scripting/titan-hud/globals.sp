// titan-hud: shared state, game-mode checks and small helpers.

#include <titan/common/mapname>

#define LEVEL_TICK       0.5     // level HUD redraw (hold time 1.1 s, like the legacy PostThink)
#define TARGET_TICK      0.2     // target HUD redraw (hold time 3.1 s)
#define PANEL_TICK       1.0     // legacy Timer_RightPanel
#define LAST_XP_RESET    3.5     // legacy Timer_ResetLastXP
#define JUST_SPAWNED     5.0     // legacy Timer_ResetSpawn
#define SUPERCHARGE_TIME 1800.0  // 30 min of play: "ϟ" and the supercharge colour
#define LEVEL_HUD_PLACE  3       // levelHudX and levelHudY unless moved: 3% from the left and the top (#120)

bool g_bApi;
bool g_bIdle;
bool g_bLiveXp;          // titan-economy pushes XP gains: profile score jumps are not shown again

GlobalForward g_hOnPanelRefresh;

Handle g_hLevelHud[MAXPLAYERS + 1];
Handle g_hTargetHud[MAXPLAYERS + 1];
Handle g_hLogoHud[MAXPLAYERS + 1]; // only logo.sp draws with it

bool g_bJustSpawned[MAXPLAYERS + 1];
float g_flSpawnedAt[MAXPLAYERS + 1];
int g_iTarget[MAXPLAYERS + 1];

/** Cached snapshot values (never read from titan-api on a HUD tick). */
enum struct HudCache
{
	bool loaded;
	int score;
	int level;           // shown level (since the last rebirth)
	int spentXp;         // profile.rebirth.spentXp: score that no longer counts for `level`
	int season;          // season.level, 0 = none yet (TitanLevel_ReadSeason)
	int carried;         // profile.carriedSeconds: play before this connection (titan/supercharge.inc)
	int lastXp;          // XP gained from profile updates (only without titan-economy)
	int lastXpMilli;     // XP x 1000 pushed by titan-economy (TitanHud_AddLevelXp)
	bool plus;
	int hudR;
	int hudG;
	int hudB;
	int hudA;            // target HUD opacity: the AA of RRGGBBAA, 255 for RRGGBB
	bool hudColor;
	char hudStatus[24];  // the Titan+ pick shown instead of the worn title (#372), "" = the title
	// settings
	int levelHud;
	int levelHudAnimation;
	bool levelHudPercent;
	bool levelHudTitle;
	int levelHudX;       // left edge of the level HUD, percent of the screen width (#120)
	int levelHudY;       // top edge, percent of the screen height
	bool logo;           // "titan.tf" for 5 s after each spawn (#7081)
	bool hideEffects;    // "Particle Effects" off: no effects of Unusual titles (#1449)
	bool targetHud;
	bool targetHudSpawn;
	int spectators;
	int panelMode;       // side panel: PANEL_MODE_ROTATE or PANEL_MODE_ALL (#1413)
	int panelInterval;   // seconds per page of a panel that rotates
	bool panelAuto;      // sidePanel (#1419): false = Manual, also with an API that lacks the setting
	// display
	char status[128];
	char badge[96];
	char ranks[64];
	int titleClass;      // the class the title was read for (#6957), 0 = none yet
	int titleFrom;       // that class when it has a title of its own, 0 = the shared title
	// profile.adminBadge (#1164): admin XP rank name of staff ("" = none), level for staff viewers
	char adminRankName[24];
	int adminLevel;
}

HudCache g_Cache[MAXPLAYERS + 1];

void Hud_ResetClient(int client)
{
	HudCache empty;
	empty.levelHud = 1;
	empty.levelHudAnimation = 1;
	empty.levelHudTitle = true;
	empty.levelHudX = LEVEL_HUD_PLACE;
	empty.levelHudY = LEVEL_HUD_PLACE;
	empty.logo = true;
	empty.targetHud = true;
	empty.targetHudSpawn = true;
	empty.spectators = 1;
	empty.panelMode = PANEL_MODE_ALL;
	empty.panelInterval = 8;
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
		|| Hud_MapContains("td_") || Titan_MapStarts("bowl_");
}

/** Legacy Client_TargetHud_FormatAFK: AFK by `!afk` counts from the command. */
void Hud_FormatAfk(int client, char[] out, int maxlen)
{
	out[0] = '\0';
	if (!TitanAfk_Is(client))
	{
		return;
	}
	float manual = TitanAfk_ManualFor(client);
	if (manual >= 0.0)
	{
		Hud_FormatIdle(RoundToFloor(manual), out, maxlen);
	}
	else if (g_bIdle)
	{
		Hud_FormatIdle(IdleSys_GetIdleTime(client), out, maxlen);
	}
}

/**
 * The title after the level in the level HUD and the target HUD: the title the
 * player equipped in the loadout's Title slot (snapshot `profile.title.name`,
 * #945) or the one their class has of its own (#6957, Cache_Title), or nothing
 * when the slot is empty. No rank is added by itself any
 * more (the legacy Developer / Hero / Mapper / Titan+ / "Titan" words).
 */
void Hud_FormatRanks(int client, char[] out, int maxlen)
{
	char path[TITLE_PATH_LEN];
	Hud_TitlePath(g_Cache[client].titleFrom, "name", path, sizeof(path));
	out[0] = '\0';
	if (!TitanAPI_GetString(client, path, out, maxlen))
	{
		out[0] = '\0';
		return;
	}
	TitanAPI_SanitizeRemoteText(out, maxlen);
}
