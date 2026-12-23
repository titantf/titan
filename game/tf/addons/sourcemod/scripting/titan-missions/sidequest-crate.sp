// titan-missions: the crate drop race (#941 item 1, a supply drop as a side
// quest). A stock TF2 crate falls onto a free nav spot fair to both teams
// (titan/spots.inc through SideQuestZone_Find) with a gold outline and a
// ring around it. Each team keeps its own hold: it grows while the team
// stands in the zone alone, stays while contested or while the other team
// holds it, and slips back at half speed while the zone is empty (as in
// capture and hold). The first team to reach SQ_CRATE_HOLD (20 s) wins. The
// clock (titan_sidequests_crate_seconds, 120 s) running out first fails the
// race. The crate is non-solid so nobody gets stuck under it, and it is gone
// at the end, on round end, on map change and when the plugin unloads.

#define SQ_CRATE_MODEL "models/props_2fort/miningcrate001.mdl"
#define SQ_CRATE_FALLBACK "models/items/tf_gift.mdl" // stock, titan-supply uses it too
#define SQ_CRATE_NAME "titan_sidequest_crate"
#define SQ_CRATE_HOLD 20.0
#define SQ_CRATE_DROP 384.0     // units above the spot it falls from
#define SQ_CRATE_FALL_TICK 0.05
#define SQ_CRATE_SOUND "physics/wood/wood_crate_impact_hard3.wav"

static int s_iSqCrate = INVALID_ENT_REFERENCE;
static int s_iSqCrateGlow = INVALID_ENT_REFERENCE;
static float s_flSqCrateHeight; // above the spot while it falls
static float s_flSqCrateSpeed;  // units a fall tick
static char s_sSqCrateModel[PLATFORM_MAX_PATH];

/** The old map's entities are gone; the model is picked once a map (the stock crate, else the gift box). */
void SideQuestCrate_OnMapStart()
{
	s_iSqCrate = INVALID_ENT_REFERENCE;
	s_iSqCrateGlow = INVALID_ENT_REFERENCE;
	strcopy(s_sSqCrateModel, sizeof(s_sSqCrateModel), FileExists(SQ_CRATE_MODEL, true) ? SQ_CRATE_MODEL : SQ_CRATE_FALLBACK);
	PrecacheModel(s_sSqCrateModel, true);
	PrecacheSound(SQ_CRATE_SOUND, true);
}

static void SideQuestCrate_Kill(int ref)
{
	int entity = EntRefToEntIndex(ref);
	if (entity != INVALID_ENT_REFERENCE && entity > MaxClients)
	{
		RemoveEntity(entity);
	}
}

void SideQuestCrate_Remove()
{
	SideQuestCrate_Kill(s_iSqCrateGlow);
	SideQuestCrate_Kill(s_iSqCrate);
	s_iSqCrateGlow = INVALID_ENT_REFERENCE;
	s_iSqCrate = INVALID_ENT_REFERENCE;
}

/** A gold outline through walls (stock tf_glow, as titan-mvm's raid targets). */
static void SideQuestCrate_Glow()
{
	int glow = CreateEntityByName("tf_glow");
	if (glow == -1)
	{
		return;
	}
	DispatchKeyValue(glow, "target", SQ_CRATE_NAME);
	DispatchKeyValue(glow, "GlowColor", "255 215 0 255");
	DispatchSpawn(glow);
	AcceptEntityInput(glow, "Enable");
	s_iSqCrateGlow = EntIndexToEntRef(glow);
}

/** The crate, high over `spot`; SideQuestCrate_FallTimer brings it down. */
static bool SideQuestCrate_Spawn(const float spot[3])
{
	int crate = CreateEntityByName("prop_dynamic_override");
	if (crate == -1)
	{
		return false;
	}
	float at[3];
	at[0] = spot[0];
	at[1] = spot[1];
	at[2] = spot[2] + SQ_CRATE_DROP;
	DispatchKeyValue(crate, "targetname", SQ_CRATE_NAME);
	DispatchKeyValue(crate, "model", s_sSqCrateModel);
	DispatchKeyValue(crate, "solid", "0");
	TeleportEntity(crate, at, NULL_VECTOR, NULL_VECTOR);
	if (!DispatchSpawn(crate))
	{
		RemoveEntity(crate);
		return false;
	}
	s_iSqCrate = EntIndexToEntRef(crate);
	SideQuestCrate_Glow();
	s_flSqCrateHeight = SQ_CRATE_DROP;
	s_flSqCrateSpeed = 8.0;
	CreateTimer(SQ_CRATE_FALL_TICK, SideQuestCrate_FallTimer, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	return true;
}

/** The drop: faster every step, a thud on landing. */
public Action SideQuestCrate_FallTimer(Handle timer)
{
	int crate = EntRefToEntIndex(s_iSqCrate);
	if (crate == INVALID_ENT_REFERENCE || g_iSqKind != SQ_KIND_CRATE)
	{
		return Plugin_Stop;
	}
	s_flSqCrateSpeed += 12.0;
	s_flSqCrateHeight -= s_flSqCrateSpeed;
	if (s_flSqCrateHeight < 0.0)
	{
		s_flSqCrateHeight = 0.0;
	}
	float at[3];
	at[0] = g_flSqZone[0];
	at[1] = g_flSqZone[1];
	at[2] = g_flSqZone[2] + s_flSqCrateHeight;
	TeleportEntity(crate, at, NULL_VECTOR, NULL_VECTOR);
	if (s_flSqCrateHeight > 0.0)
	{
		return Plugin_Continue;
	}
	EmitAmbientSound(SQ_CRATE_SOUND, at);
	return Plugin_Stop;
}

bool SideQuestCrate_Setup(char[] why, int maxlen)
{
	float spot[3];
	if (!SideQuestZone_Find(spot, 0))
	{
		strcopy(why, maxlen, "no free spot on this map");
		return false;
	}
	SideQuestZone_Set(spot);
	if (!SideQuestCrate_Spawn(spot))
	{
		strcopy(why, maxlen, "the crate could not be made");
		return false;
	}
	g_flSqGoal = SQ_CRATE_HOLD;
	FormatEx(g_sSqGoal, SQ_GOAL_LEN, "Hold the crate's zone alone for %d seconds before the other team", RoundToFloor(SQ_CRATE_HOLD));
	return true;
}

int SideQuestCrate_Tick(bool timeUp, char[] status, int maxlen, char[] why, int whyLen)
{
	int red;
	int blu;
	SideQuestZone_CountTeams(red, blu);
	g_flSqRaceScore[SQ_TEAM_RED] = SideQuest_CaptureStep(g_flSqRaceScore[SQ_TEAM_RED], red, blu, SQ_TICK);
	g_flSqRaceScore[SQ_TEAM_BLU] = SideQuest_CaptureStep(g_flSqRaceScore[SQ_TEAM_BLU], blu, red, SQ_TICK);
	SideQuestZone_RingFor(SideQuest_RaceHolder(red, blu), red > 0 && blu > 0);
	SideQuestPoint_Tick(SideQuest_RaceHolder(red, blu), red > 0 && blu > 0);
	char extra[24];
	FormatEx(extra, sizeof(extra), ", first to %d s", RoundToFloor(SQ_CRATE_HOLD));
	SideQuestRace_Status(red, blu, extra, status, maxlen);
	int winner = SideQuest_RaceFirstTo(g_flSqRaceScore[SQ_TEAM_RED], g_flSqRaceScore[SQ_TEAM_BLU], SQ_CRATE_HOLD);
	if (winner != 0)
	{
		return SideQuestRace_Decide(winner, why, whyLen);
	}
	if (timeUp)
	{
		FormatEx(why, whyLen, "the clock ran out before a team held the crate for %d s", RoundToFloor(SQ_CRATE_HOLD));
		return -1;
	}
	return 0;
}
