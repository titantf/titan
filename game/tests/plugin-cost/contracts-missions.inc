
// ---------------------------------------------------------------------------
// Only in contracts-scenes of game/tests/plugin-cost.sh: contracts.sh puts this at the end of its copy of
// titan-missions/sidequest-bots.sp. Nothing here runs by itself, so the numbers of the plugin stay its own: contracts.sp
// sends pctm_look once a second while a scene has a contract, and what that takes has the name Command_TestLook.
//
//   pctm_look    keeps the Civilians alive and notes how far they and the cart have come
//   pctm_zero    counts from now
//   pctm_count   what the contracts did since then, for the log of the scene
// ---------------------------------------------------------------------------

#define TEST_JUMP 400.0 // more than this in a second is a new place, not a walk

int g_iTestKind = SQ_KIND_NONE;
int g_iTestSeconds[SQ_KIND_COUNT];
int g_iTestStanding, g_iTestHelpers, g_iTestLooks;
float g_flTestAt[SQ_MAX_NPCS + 1][3]; // the Civilians, and the cart as the last one
bool g_bTestAt[SQ_MAX_NPCS + 1];
float g_flTestWalked, g_flTestCart;

void Test_ContractsInit()
{
	RegServerCmd("pctm_look", Command_TestLook);
	RegServerCmd("pctm_zero", Command_TestZero);
	RegServerCmd("pctm_count", Command_TestContracts);
}

/** How far `what` came since the last look. */
float Test_Moved(int what, const float at[3])
{
	float moved = g_bTestAt[what] ? GetVectorDistance(at, g_flTestAt[what]) : 0.0;
	g_flTestAt[what] = at;
	g_bTestAt[what] = true;
	return moved < TEST_JUMP ? moved : 0.0;
}

Action Command_TestLook(int args)
{
	if (!SideQuest_IsActive() || g_iSqKind != g_iTestKind)
	{
		for (int what = 0; what <= SQ_MAX_NPCS; what++)
		{
			g_bTestAt[what] = false;
		}
	}
	g_iTestKind = SideQuest_IsActive() ? g_iSqKind : SQ_KIND_NONE;
	if (g_iTestKind == SQ_KIND_NONE)
	{
		return Plugin_Handled;
	}
	g_iTestSeconds[g_iTestKind]++;
	g_iTestLooks++;
	for (int client = 1; client <= MaxClients; client++)
	{
		g_iTestHelpers += s_SqBot[client].job > 0 ? 1 : 0;
	}
	float at[3];
	for (int slot = 0; slot < g_iSqNpcCount && slot < SQ_MAX_NPCS; slot++)
	{
		if (!SideQuestNpc_Standing(slot))
		{
			continue;
		}
		int bot = SideQuestNpc_Get(slot);
		SetEntityHealth(bot, g_iSqNpcMost[slot]);
		GetClientAbsOrigin(bot, at);
		g_flTestWalked += Test_Moved(slot, at);
		g_iTestStanding++;
	}
	if (g_iTestKind == SQ_KIND_CART)
	{
		SideQuestCart_Where(at);
		g_flTestCart += Test_Moved(SQ_MAX_NPCS, at);
	}
	return Plugin_Handled;
}

Action Command_TestZero(int args)
{
	for (int kind = 0; kind < SQ_KIND_COUNT; kind++)
	{
		g_iTestSeconds[kind] = 0;
	}
	g_iTestStanding = 0;
	g_iTestHelpers = 0;
	g_iTestLooks = 0;
	g_flTestWalked = 0.0;
	g_flTestCart = 0.0;
	return Plugin_Handled;
}

Action Command_TestContracts(int args)
{
	float looks = g_iTestLooks > 0 ? float(g_iTestLooks) : 1.0;
	PrintToServer("PCS adds contract: escort %d s, cart %d s, defend %d s; %.1f Civilians standing, walked %.0f units; the cart moved %.0f units; %.1f bots help",
		g_iTestSeconds[SQ_KIND_ESCORT], g_iTestSeconds[SQ_KIND_CART], g_iTestSeconds[SQ_KIND_DEFEND],
		float(g_iTestStanding) / looks, g_flTestWalked, g_flTestCart, float(g_iTestHelpers) / looks);
	PrintToServer("PCS adds paths of the last helpers: %d searches, %d without a way, %.2f ms each, the slowest %.2f ms",
		g_iBotWalkAsks, g_iBotWalkFails, g_iBotWalkAsks > 0 ? g_fBotWalkMs / float(g_iBotWalkAsks) : 0.0, g_fBotWalkWorst);
	return Plugin_Handled;
}
