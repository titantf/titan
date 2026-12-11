// titan-cosmetics: live test suite (test build only, `#if defined TITAN_LIVETEST`;
// docs/game/LIVE-TESTS.md). scripts/game/live adds one RED bot per class,
// then runs `sm_titantest_taunts`:
//   - the generated taunt table is consistent (sizes, unique ids, classes);
//   - every taunt of the !taunt menu really plays: for each class's bot, each
//     taunt its menu lists (its own and the all-class ones) is started with
//     Taunt_Execute, the code path the menu uses, and the bot must then be
//     taunting with that taunt's item definition index. Spy bots lose their
//     disguise and cloak first (TF2 refuses taunts while cloaked). A taunt
//     that does not start is tried again facing each of four directions,
//     because partner taunts (High Five and the like) need open space in
//     front. If it plays in none of them, the bot is moved to the spot where
//     another class's bot last played that taunt, and tries the four
//     directions there (up to LIVETEST_MOVES spots, as the bot standing on
//     a spot can be in the way); it fails only if it never plays.

#define LIVETEST_TICK 0.3
#define LIVETEST_MAX_WAIT 40
#define LIVETEST_TURNS 4
#define LIVETEST_MOVES 3

int g_iLiveBot[10];
int g_iLiveNext[10];
int g_iLiveWait[10];
int g_iLiveTurn[10];
int g_iLiveMoves[10];
int g_iLiveSpotWait[10];
// Where (origin, eye angles) each taunt last played, by taunt table index.
bool g_bLiveSpot[sizeof(g_iTauntIds)];
float g_fLiveSpotPos[sizeof(g_iTauntIds)][3];
float g_fLiveSpotAng[sizeof(g_iTauntIds)][3];

void LiveTest_Init()
{
	RegServerCmd("sm_titantest_taunts", Command_LiveTestTaunts, "Live test: every !taunt entry plays");
}

public Action Command_LiveTestTaunts(int args)
{
	TitanTest_Begin("taunts");
	int count = sizeof(g_iTauntIds);
	TitanTest_Equal(sizeof(g_iTauntClasses), count, "taunt table: one class per taunt");
	TitanTest_Equal(sizeof(g_sTauntNames), count, "taunt table: one name per taunt");
	int duplicates = 0, badClass = 0, emptyName = 0;
	for (int i = 0; i < count; i++)
	{
		for (int j = i + 1; j < count; j++)
		{
			if (g_iTauntIds[i] == g_iTauntIds[j])
			{
				duplicates++;
			}
		}
		if (g_iTauntClasses[i] < 0 || g_iTauntClasses[i] > 9)
		{
			badClass++;
		}
		if (g_sTauntNames[i][0] == '\0')
		{
			emptyName++;
		}
	}
	TitanTest_Equal(duplicates, 0, "taunt table: item ids are unique");
	TitanTest_Equal(badClass, 0, "taunt table: classes are 0 to 9");
	TitanTest_Equal(emptyName, 0, "taunt table: every taunt has a name");
	TitanTest_Check(g_hSDKPlayTauntSceneFromItem != null, "gamedata: CTFPlayer::PlayTauntSceneFromItem found");

	int bots = 0;
	for (int cls = 1; cls <= 9; cls++)
	{
		g_iLiveBot[cls] = 0;
		g_iLiveNext[cls] = 0;
		g_iLiveWait[cls] = 0;
		g_iLiveTurn[cls] = 0;
		g_iLiveMoves[cls] = 0;
		g_iLiveSpotWait[cls] = 0;
	}
	for (int i = 0; i < sizeof(g_iTauntIds); i++)
	{
		g_bLiveSpot[i] = false;
	}
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client) && IsFakeClient(client) && IsPlayerAlive(client))
		{
			int cls = view_as<int>(TF2_GetPlayerClass(client));
			if (cls >= 1 && cls <= 9 && g_iLiveBot[cls] == 0)
			{
				g_iLiveBot[cls] = GetClientUserId(client);
				bots++;
			}
		}
	}
	if (!TitanTest_Equal(bots, 9, "one live bot per class") || g_hSDKPlayTauntSceneFromItem == null)
	{
		TitanTest_End();
		return Plugin_Handled;
	}
	CreateTimer(LIVETEST_TICK, Timer_LiveTestTaunts, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	return Plugin_Handled;
}

/** Index of the next taunt the class's menu lists at or after `from`, or -1. */
static int LiveTest_NextTaunt(int cls, int from)
{
	for (int i = from; i < sizeof(g_iTauntIds); i++)
	{
		if (g_iTauntClasses[i] == 0 || g_iTauntClasses[i] == cls)
		{
			return i;
		}
	}
	return -1;
}

/** One step of one class's bot; returns false when the class is finished. */
static bool LiveTest_Step(int cls)
{
	int index = LiveTest_NextTaunt(cls, g_iLiveNext[cls]);
	if (index == -1)
	{
		return false;
	}
	int client = GetClientOfUserId(g_iLiveBot[cls]);
	if (client == 0 || !IsPlayerAlive(client))
	{
		TitanTest_Fail("the bot left or died", "class %d: %s plays", cls, g_sTauntNames[index]);
		g_iLiveNext[cls] = sizeof(g_iTauntIds);
		return false;
	}
	// Finish the previous taunt, and only start on the ground (taunts need it).
	if (TF2_IsPlayerInCondition(client, TFCond_Taunting))
	{
		TF2_RemoveCondition(client, TFCond_Taunting);
		return true;
	}
	if (!(GetEntityFlags(client) & FL_ONGROUND) && ++g_iLiveWait[cls] < LIVETEST_MAX_WAIT)
	{
		return true;
	}
	g_iLiveWait[cls] = 0;
	if (TF2_GetPlayerClass(client) == TFClass_Spy)
	{
		TF2_RemovePlayerDisguise(client);
		TF2_RemoveCondition(client, TFCond_Cloaked);
	}
	Taunt_Execute(client, g_iTauntIds[index]);
	bool taunting = TF2_IsPlayerInCondition(client, TFCond_Taunting);
	int playing = taunting ? GetEntProp(client, Prop_Send, "m_iTauntItemDefIndex") : -1;
	if (!taunting && ++g_iLiveTurn[cls] < LIVETEST_TURNS)
	{
		// Face the next direction and try this taunt again on the next tick.
		float angles[3];
		GetClientEyeAngles(client, angles);
		angles[0] = 0.0;
		angles[1] += 90.0;
		TeleportEntity(client, NULL_VECTOR, angles, NULL_VECTOR);
		return true;
	}
	if (!taunting && g_iLiveMoves[cls] < LIVETEST_MOVES)
	{
		if (!g_bLiveSpot[index] && ++g_iLiveSpotWait[cls] < LIVETEST_MAX_WAIT)
		{
			// Another class may still play this taunt: wait for its spot.
			g_iLiveTurn[cls] = LIVETEST_TURNS;
			return true;
		}
		if (g_bLiveSpot[index])
		{
			float still[3];
			TeleportEntity(client, g_fLiveSpotPos[index], g_fLiveSpotAng[index], still);
			g_iLiveMoves[cls]++;
			g_iLiveSpotWait[cls] = 0;
			g_iLiveTurn[cls] = 0;
			return true;
		}
	}
	g_iLiveTurn[cls] = 0;
	g_iLiveSpotWait[cls] = 0;
	g_iLiveMoves[cls] = 0;
	if (taunting && playing == g_iTauntIds[index])
	{
		GetClientAbsOrigin(client, g_fLiveSpotPos[index]);
		GetClientEyeAngles(client, g_fLiveSpotAng[index]);
		g_fLiveSpotAng[index][0] = 0.0;
		g_bLiveSpot[index] = true;
		TitanTest_Check(true, "%s (%d) plays for class %d", g_sTauntNames[index], g_iTauntIds[index], cls);
	}
	else
	{
		char reason[64];
		FormatEx(reason, sizeof(reason), taunting ? "taunting with %d" : "not taunting", playing);
		TitanTest_Fail(reason, "%s (%d) plays for class %d", g_sTauntNames[index], g_iTauntIds[index], cls);
	}
	g_iLiveNext[cls] = index + 1;
	return true;
}

public Action Timer_LiveTestTaunts(Handle timer)
{
	bool busy = false;
	for (int cls = 1; cls <= 9; cls++)
	{
		if (LiveTest_Step(cls))
		{
			busy = true;
		}
	}
	if (busy)
	{
		return Plugin_Continue;
	}
	TitanTest_End();
	return Plugin_Stop;
}
