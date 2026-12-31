// titan-server: a Spy bot that looks for a way asks once a frame where a sentry gun stands (titantf/titan#5172).
//
// When a Spy bot looks for a way, TF2 asks every enemy sentry gun at each area of the map which area it stands on
// (CTFBotPathCost), to keep the Spy away from it. TF2 keeps the answer, but not when there is none: for a sentry gun off
// the bots' map, such as on a roof or a ledge, it searches again with traces each time. With a victim that no way leads
// to, that is once for each area of the map: 0.14 s in one frame on mvm_5gorge_cp, and again half a second later.
//
// TF2 does not keep the answer either for a sentry gun that stands on a thing of the map and not on the map itself.
//
// A sentry gun stands still within a frame, so the second search gives what the first gave. For these sentry guns the
// repeats are left out. The hook is only on while there is such a sentry gun and a Spy bot.

#include <dhooks>
#include <tf2_stocks>

#define NAVGUNS_GAMEDATA "titan.navguns"
#define NAVGUNS_UPDATE "CBaseCombatCharacter::UpdateLastKnownArea"
#define NAVGUNS_LAST "CBaseCombatCharacter::GetLastKnownArea"
/** Seconds between two looks for such sentry guns. */
#define NAVGUNS_EVERY 0.5
/** With more of them than this, TF2 searches for the others as before. */
#define NAVGUNS_MOST 32
/** So many repeats in one frame are worth a line in the log. */
#define NAVGUNS_LOG 500

DynamicDetour g_hNavGuns;
Handle g_hNavGunsLast;
int g_iNavGuns[NAVGUNS_MOST];       // the sentry guns that TF2 searches for each time
int g_iNavGunsTick[NAVGUNS_MOST];   // the frame of the last search for each
int g_iNavGunsCount;
int g_iNavGunsRepeats;              // left out in the frame g_iNavGunsFrame
int g_iNavGunsFrame;
int g_iNavGunsWorst;                // the most in one frame, on this map
bool g_bNavGunsOn, g_bNavGunsLogged;

void NavGuns_Init()
{
	if (!NavGuns_Find())
	{
		LogMessage("Navigation: TF2's area of a building was not found (gamedata/%s.txt), a Spy bot can stop the server for a moment (#5172)", NAVGUNS_GAMEDATA);
		return;
	}
	CreateTimer(NAVGUNS_EVERY, Timer_NavGuns, _, TIMER_REPEAT);
}

bool NavGuns_Find()
{
	char path[PLATFORM_MAX_PATH];
	BuildPath(Path_SM, path, sizeof(path), "gamedata/%s.txt", NAVGUNS_GAMEDATA);
	if (!FileExists(path) || GetFeatureStatus(FeatureType_Native, "DynamicDetour.FromConf") != FeatureStatus_Available)
	{
		return false;
	}
	GameData conf = new GameData(NAVGUNS_GAMEDATA);
	if (conf == null)
	{
		return false;
	}
	StartPrepSDKCall(SDKCall_Entity);
	if (PrepSDKCall_SetFromConf(conf, SDKConf_Signature, NAVGUNS_LAST))
	{
		PrepSDKCall_SetReturnInfo(SDKType_PlainOldData, SDKPass_Plain);
		g_hNavGunsLast = EndPrepSDKCall();
	}
	if (g_hNavGunsLast != null)
	{
		g_hNavGuns = DynamicDetour.FromConf(conf, NAVGUNS_UPDATE);
	}
	delete conf;
	return g_hNavGuns != null;
}

void NavGuns_OnMapEnd()
{
	NavGuns_Switch(false);
	g_iNavGunsCount = 0;
	g_iNavGunsRepeats = 0;
	g_iNavGunsWorst = 0;
	g_bNavGunsLogged = false;
}

public Action Timer_NavGuns(Handle timer)
{
	g_iNavGunsCount = 0;
	if (NavGuns_IsSpyBot())
	{
		NavGuns_Look();
	}
	NavGuns_Switch(g_iNavGunsCount > 0);
	if (!g_bNavGunsLogged && g_iNavGunsWorst >= NAVGUNS_LOG)
	{
		g_bNavGunsLogged = true;
		LogMessage("Navigation: TF2 does not keep where a sentry gun stands, %d repeated searches for it left out in one frame (#5172)", g_iNavGunsWorst);
	}
	return Plugin_Continue;
}

bool NavGuns_IsSpyBot()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client) && IsFakeClient(client) && IsPlayerAlive(client) && TF2_GetPlayerClass(client) == TFClass_Spy)
		{
			return true;
		}
	}
	return false;
}

/**
 * Lists the sentry guns for which TF2 has no area, and those on a thing of the map such as a lift. One that nobody
 * asked about yet gets its area from the first search.
 */
void NavGuns_Look()
{
	g_iNavGunsCount = 0;
	int gun = -1;
	while (g_iNavGunsCount < NAVGUNS_MOST && (gun = FindEntityByClassname(gun, "obj_sentrygun")) != -1)
	{
		if (SDKCall(g_hNavGunsLast, gun) == 0 || GetEntPropEnt(gun, Prop_Data, "m_hGroundEntity") > 0)
		{
			g_iNavGunsTick[g_iNavGunsCount] = -1;
			g_iNavGuns[g_iNavGunsCount++] = gun;
		}
	}
}

void NavGuns_Switch(bool on)
{
	if (g_hNavGuns == null || on == g_bNavGunsOn)
	{
		return;
	}
	g_bNavGunsOn = on;
	if (on)
	{
		g_hNavGuns.Enable(Hook_Pre, Detour_NavGuns);
	}
	else
	{
		g_hNavGuns.Disable(Hook_Pre, Detour_NavGuns);
	}
}

public MRESReturn Detour_NavGuns(int entity)
{
	if (entity <= MaxClients)
	{
		return MRES_Ignored;
	}
	int tick = GetGameTickCount();
	for (int i = 0; i < g_iNavGunsCount; i++)
	{
		if (g_iNavGuns[i] != entity)
		{
			continue;
		}
		if (g_iNavGunsTick[i] != tick)
		{
			g_iNavGunsTick[i] = tick;
			return MRES_Ignored;
		}
		if (g_iNavGunsFrame != tick)
		{
			g_iNavGunsFrame = tick;
			g_iNavGunsRepeats = 0;
		}
		g_iNavGunsRepeats++;
		if (g_iNavGunsRepeats > g_iNavGunsWorst)
		{
			g_iNavGunsWorst = g_iNavGunsRepeats;
		}
		return MRES_Supercede;
	}
	return MRES_Ignored;
}
