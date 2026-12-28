// titan-missions: the Defend the Fort team contract (#1290). It replaces the
// separate MvM Defend the Fort run (#1142, retired from titan-mvm). It starts
// at the start of setup (a round's setup, or on MvM the time between waves)
// with a marker over the fort, a stock TF2 power core. During setup the fort
// takes no damage and the clock holds; the fight starts when setup ends.
//   PvP (#1274)  a race: each team defends its own fort on its side of the map
//                and attacks the other; the fort that falls first loses, else
//                the one with more health left when the clock runs out wins.
//   MvM, or one team  co-op for RED: the fort stands by the bomb hatch, on the
//                side the robots come from (a nav search, as in the run). The
//                robots wear it down (sidequest-fort-rules.sp: robots in reach
//                hit it, robots that see it shoot it, wave Tanks ram it, a
//                Sentry Buster blowing up next to it takes a fifth). Won when
//                the wave is won or the clock runs out with it standing; the
//                hatch stays open.
// Friendly damage never counts: only the other team's players, buildings and
// projectiles (the robots on MvM) hurt a fort. The engine's damage never lands;
// we keep the health. One hit takes at most titan_sidequests_fort_hit_cap
// percent of it and one second at most titan_sidequests_fort_damage_cap percent
// (the #1091 approach). Its health follows the defenders and the server's damage
// (SideQuest_FortHealth, SideQuest_FortFactor: x1000 and the robots' damage
// multiplier) and only grows when more defenders join. The attacker gets TF2's
// damage number and hit sound, or a short reason when a hit does nothing
// (sidequest-fort-hits.sp, #1742). In a race each team has a marker on both
// forts: the one to defend and the one to attack. Defenders near their fort
// while it is hit, and those who kill an enemy near it, contribute; in a race
// those who hit the other fort do too. Log lines: placed, live,
// every tenth lost, fallen, and what each fort lost to players. This file places
// the forts and holds their state; sidequest-fort-tick.sp runs them.

#define SQ_FORT_MODEL "models/props_doomsday/power_core_type1b.mdl"
#define SQ_FORT_FALL_FX "ExplosionCore_buildings"
#define SQ_FORT_FALL_SOUND "mvm/mvm_tank_explode.wav"
#define SQ_FORT_ALERT_SOUND "ui/system_message_alert.wav"
#define SQ_FORT_SETUP_DELAY 2.0  // seconds after the round began or the wave was won, and between two looks for the setup
#define SQ_FORT_SETUP_LOOKS 15   // looks for the setup on MvM
#define SQ_FORT_NEAR 600.0       // a defender this close helps; a kill this close counts
#define SQ_FORT_EYE 40.0         // robots aim this high above its foot
#define SQ_FORT_HIT_RECENT 3.0   // it counts as under attack this long after a hit
#define SQ_FORT_ALERT_WINDOW 5.0 // heavy damage: SQ_FORT_ALERT_SHARE lost within this
#define SQ_FORT_ALERT_SHARE 0.1
#define SQ_FORT_ALERT_GAP 15.0
#define SQ_FORT_LONGEST 1780     // the API pays runs up to 1800 s: setup never holds the clock past this
#define SQ_FORT_MARK 4           // marker ids SQ_ANNOTATION_ID + 4 (RED) and + 5 (BLU) to defend, + 6 and + 7 to attack

static const char s_sSqFortScript[] =
	"function TitanSqFort_Spot(hx, hy, hz, near, far, rise, rx, ry, rz) {\n"
... "	local h = Vector(hx, hy, hz), r = Vector(rx, ry, rz), t = {}, best = null, score = 0\n"
... "	NavMesh.GetNavAreasInRadius(h, far, t)\n"
... "	foreach (k, area in t) {\n"
... "		if (area.HasAttributeTF(6) || area.GetSizeX() < 48 || area.GetSizeY() < 48)\n"
... "			continue\n"
... "		local p = area.GetCenter(), d = p - h\n"
... "		if (d.Length2D() < near || d.Length2D() > far || d.z > rise || d.z < -rise)\n"
... "			continue\n"
... "		local s = (p - r).Length()\n"
... "		if (best == null || s < score) {\n"
... "			best = p\n"
... "			score = s\n"
... "		}\n"
... "	}\n"
... "	self.KeyValueFromString(\"targetname\", best == null ? \"tf\" : format(\"tf;%.0f %.0f %.0f\", best.x, best.y, best.z))\n"
... "}\n";

ConVar g_cvSqFortDamage;
ConVar g_cvSqFortHitCap;
ConVar g_cvSqFortSecondCap;
static bool s_bSqFortModel;
static int s_iSqFortLooks;    // looks for the setup left, 0: not looking
int g_iSqFortRef[4] = { INVALID_ENT_REFERENCE, ... };
int g_iSqFortGlow[4] = { INVALID_ENT_REFERENCE, ... };
static int s_iSqFortScript = INVALID_ENT_REFERENCE;
float g_flSqFortHealth[4];
float g_flSqFortSpot[4][3];
float g_flSqFortSecondAt[4];  // start of the one-second damage window
float g_flSqFortSecondHurt[4]; // damage taken in it
float g_flSqFortHitAt[4];
float g_flSqFortAlertAt[4];
float g_flSqFortAlertMark[4];
float g_flSqFortAlertNext[4];
int g_iSqFortMost;
int g_iSqFortDefenders;
float g_flSqFortFactor;
bool g_bSqFortLive;

void SideQuestFort_Init()
{
	g_cvSqFortDamage = CreateConVar("titan_sidequests_fort_damage", "0", "Damage factor of the Defend the Fort contract's health (0: 11 on x1000 servers, times the robots' damage multiplier on MvM; 1 stock).", _, true, 0.0, true, 1000.0);
	g_cvSqFortHitCap = CreateConVar("titan_sidequests_fort_hit_cap", "2", "Most percent of the fort's max health one hit may take (0 off, #1091).", _, true, 0.0, true, 100.0);
	g_cvSqFortSecondCap = CreateConVar("titan_sidequests_fort_damage_cap", "5", "Most percent of the fort's max health it may lose in one second (0 off).", _, true, 0.0, true, 100.0);
	HookEvent("teamplay_round_start", SideQuestFort_OnSetup, EventHookMode_PostNoCopy);
	HookEvent("mvm_wave_complete", SideQuestFort_OnWaveComplete, EventHookMode_PostNoCopy);
	HookEvent("mvm_wave_failed", SideQuestFort_OnWaveFailed, EventHookMode_PostNoCopy);
	HookEvent("mvm_mission_complete", SideQuestFort_OnMissionComplete, EventHookMode_PostNoCopy);
}

void SideQuestFort_OnMapStart()
{
	s_bSqFortModel = FileExists(SQ_FORT_MODEL, true);
	if (s_bSqFortModel)
	{
		PrecacheModel(SQ_FORT_MODEL, true);
	}
	else
	{
		LogMessage("Team contract fort: no %s on this server, the fort contract does not run", SQ_FORT_MODEL);
	}
	PrecacheSound(SQ_FORT_FALL_SOUND, true);
	PrecacheSound(SQ_FORT_ALERT_SOUND, true);
	SideQuestFortHits_OnMapStart();
	Titan_PrecacheParticle(SQ_FORT_FALL_FX);
	for (int team = 0; team < 4; team++)
	{
		g_iSqFortRef[team] = INVALID_ENT_REFERENCE;
		g_iSqFortGlow[team] = INVALID_ENT_REFERENCE;
		g_flSqFortHealth[team] = 0.0;
	}
	s_iSqFortScript = INVALID_ENT_REFERENCE;
	g_iSqFortMost = 0;
	s_iSqFortLooks = 0;
}

/** Setup: a round's setup (or its pre-round freeze), or on MvM the time between waves. */
bool SideQuestFort_InSetup()
{
	if (QL_IsMvM())
	{
		int resource = SideQuestMvM_Resource();
		return resource != -1 && GetEntProp(resource, Prop_Send, "m_bMannVsMachineBetweenWaves") != 0;
	}
	return GameRules_GetProp("m_bInSetup") != 0 || GameRules_GetRoundState() == RoundState_Preround;
}

/**
 * The fort starts only at setup (staff may force it later), with its model and room for it. On MvM that is the
 * ready-up: the prop of SideQuestFort_InSetup is also set after the last wave, when no wave comes any more.
 */
bool SideQuestFort_CanStart()
{
	bool mvm = QL_IsMvM();
	return s_bSqFortModel && Titan_CanSpawnEntity()
		&& !SideQuest_WaitsForPlayers(GameRules_GetProp("m_bInWaitingForPlayers") != 0, mvm)
		&& (!mvm || GameRules_GetRoundState() == RoundState_BetweenRounds) && SideQuestFort_InSetup();
}

public void SideQuestFort_OnSetup(Event event, const char[] name, bool dontBroadcast)
{
	SideQuestFort_LookForSetup();
}

/** One chance at a fort as soon as the setup is on. */
static void SideQuestFort_LookForSetup()
{
	bool looking = s_iSqFortLooks > 0;
	s_iSqFortLooks = SQ_FORT_SETUP_LOOKS;
	if (!looking)
	{
		CreateTimer(SQ_FORT_SETUP_DELAY, SideQuestFort_SetupTimer, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	}
}

public Action SideQuestFort_SetupTimer(Handle timer)
{
	if (s_iSqFortLooks <= 0)
	{
		return Plugin_Stop; // the mission was won
	}
	s_iSqFortLooks--;
	int check = SideQuest_FortSetupCheck(SideQuestFort_CanStart(), QL_IsMvM(), s_iSqFortLooks);
	if (check == 0)
	{
		return Plugin_Continue;
	}
	s_iSqFortLooks = 0;
	if (check > 0)
	{
		SideQuest_ReactSetup(); // sidequest-director.sp
	}
	return Plugin_Stop;
}

/** The mission is won (sent after the last wave's mvm_wave_complete): no setup follows, so no fort. */
public void SideQuestFort_OnMissionComplete(Event event, const char[] name, bool dontBroadcast)
{
	s_iSqFortLooks = 0;
}

/** MvM: a fort that stood through the wave is won; the next wave's setup may bring a new one. */
public void SideQuestFort_OnWaveComplete(Event event, const char[] name, bool dontBroadcast)
{
	if (g_iSqKind == SQ_KIND_FORT && g_bSqFortLive && !g_bSqRace)
	{
		bool standing = g_flSqFortHealth[g_iSqTeam] > 0.0;
		SideQuest_Finish(standing ? 1 : -1, standing ? "the fort stood through the wave" : "the fort fell", false);
	}
	SideQuestFort_LookForSetup();
}

public void SideQuestFort_OnWaveFailed(Event event, const char[] name, bool dontBroadcast)
{
	if (g_iSqKind == SQ_KIND_FORT)
	{
		SideQuest_Finish(-1, "the wave was lost", false);
	}
}

static bool SideQuestFort_X1000()
{
	ConVar x1000 = FindConVar("tf2x1000_enabled");
	return x1000 != null && x1000.IntValue == 1;
}

static float SideQuestFort_RobotScale()
{
	ConVar scale = FindConVar("tf_populator_damage_multiplier");
	return scale != null ? scale.FloatValue : 1.0;
}

/** Defenders the health counts: the fort team's humans, in a race the larger team (both forts alike). */
int SideQuestFort_Defenders()
{
	if (!g_bSqRace)
	{
		return SideQuest_CountTeam(g_iSqTeam);
	}
	int red = SideQuest_CountTeam(SQ_TEAM_RED);
	int blu = SideQuest_CountTeam(SQ_TEAM_BLU);
	return red > blu ? red : blu;
}

/** The bomb hatch: the middle of its floor and its half size; false when the map has none. */
static bool SideQuestFort_Hatch(float centre[3], float &half)
{
	int zone = -1;
	int found = -1;
	while ((zone = FindEntityByClassname(zone, "func_capturezone")) != -1)
	{
		if (found == -1 || GetEntProp(zone, Prop_Send, "m_iTeamNum") == SideQuest_RobotTeam())
		{
			found = zone;
		}
	}
	if (found == -1)
	{
		return false;
	}
	float origin[3];
	float mins[3];
	float maxs[3];
	GetEntPropVector(found, Prop_Send, "m_vecOrigin", origin);
	GetEntPropVector(found, Prop_Send, "m_vecMins", mins);
	GetEntPropVector(found, Prop_Send, "m_vecMaxs", maxs);
	centre[0] = origin[0] + (mins[0] + maxs[0]) * 0.5;
	centre[1] = origin[1] + (mins[1] + maxs[1]) * 0.5;
	centre[2] = origin[2] + mins[2] + 16.0;
	float x = (maxs[0] - mins[0]) * 0.5;
	float y = (maxs[1] - mins[1]) * 0.5;
	half = x > y ? x : y;
	return true;
}

/** Where the robots come from: their spawn named "spawnbot", else the middle of their team's spawn points. */
static bool SideQuestFort_RobotSpawn(float out[3])
{
	float sum[3];
	float at[3];
	int count = 0;
	int spawn = -1;
	char name[32];
	while ((spawn = FindEntityByClassname(spawn, "info_player_teamspawn")) != -1)
	{
		GetEntPropVector(spawn, Prop_Data, "m_vecAbsOrigin", at);
		GetEntPropString(spawn, Prop_Data, "m_iName", name, sizeof(name));
		if (StrEqual(name, "spawnbot", false))
		{
			out = at;
			return true;
		}
		if (GetEntProp(spawn, Prop_Send, "m_iTeamNum") == SideQuest_RobotTeam())
		{
			AddVectors(sum, at, sum);
			count++;
		}
	}
	if (count == 0)
	{
		return false;
	}
	ScaleVector(sum, 1.0 / float(count));
	out = sum;
	return true;
}

static int SideQuestFort_Script()
{
	int ent = EntRefToEntIndex(s_iSqFortScript);
	if (ent > MaxClients)
	{
		return ent;
	}
	ent = CreateEntityByName("logic_script");
	if (ent <= MaxClients)
	{
		return -1;
	}
	DispatchSpawn(ent);
	SetVariantString(s_sSqFortScript);
	AcceptEntityInput(ent, "RunScriptCode");
	s_iSqFortScript = EntIndexToEntRef(ent);
	return ent;
}

/** MvM: the nav area just past the bomb hatch's edge nearest the robots' spawn (the run's spot, #1142); it faces the hatch. */
static bool SideQuestFort_HatchSpot(float spot[3], float &yaw)
{
	float hatch[3];
	float robots[3];
	float half;
	if (!SideQuestFort_Hatch(hatch, half))
	{
		return false;
	}
	if (!SideQuestFort_RobotSpawn(robots))
	{
		robots = hatch;
	}
	int ent = SideQuestFort_Script();
	if (ent == -1)
	{
		return false;
	}
	float near = SideQuest_FortNear(half);
	char cmd[256];
	char reply[64];
	char xyz[3][12];
	FormatEx(cmd, sizeof(cmd), "TitanSqFort_Spot(%.1f, %.1f, %.1f, %.1f, %.1f, %.1f, %.1f, %.1f, %.1f)", hatch[0], hatch[1], hatch[2], near,
		near + SQ_FORT_HATCH_RING, SQ_FORT_HATCH_RISE, robots[0], robots[1], robots[2]);
	DispatchKeyValue(ent, "targetname", "");
	SetVariantString(cmd);
	AcceptEntityInput(ent, "RunScriptCode"); // runs now, in this frame
	GetEntPropString(ent, Prop_Data, "m_iName", reply, sizeof(reply));
	if (strncmp(reply, "tf;", 3) != 0 || ExplodeString(reply[3], " ", xyz, sizeof(xyz), sizeof(xyz[])) != 3)
	{
		return false;
	}
	for (int axis = 0; axis < 3; axis++)
	{
		spot[axis] = StringToFloat(xyz[axis]);
	}
	yaw = RadToDeg(ArcTangent2(hatch[1] - spot[1], hatch[0] - spot[0]));
	return true;
}

/** g_iSqTeam's fort spot: by the hatch on MvM, else on its own side, out of the enemy's reach and sight when one is free (#1091). */
static bool SideQuestFort_Spot(float spot[3], float &yaw)
{
	yaw = GetRandomFloat(0.0, 360.0);
	if (QL_IsMvM() && SideQuestFort_HatchSpot(spot, yaw))
	{
		return true;
	}
	return SideQuestZone_FindSafe(spot, 1) || SideQuestZone_Find(spot, 1);
}

/** The fort of `team` at `spot`, with its outline and its damage hook; false when it could not be made. */
static bool SideQuestFort_Spawn(int team, const float spot[3], float yaw)
{
	if (!Titan_CanSpawnEntity())
	{
		return false;
	}
	int fort = CreateEntityByName("prop_dynamic_override");
	if (fort <= MaxClients)
	{
		return false;
	}
	char name[32];
	FormatEx(name, sizeof(name), "titan_sq_fort_%d", team);
	DispatchKeyValue(fort, "targetname", name);
	DispatchKeyValue(fort, "model", SQ_FORT_MODEL);
	DispatchKeyValue(fort, "solid", "6");
	DispatchKeyValue(fort, "disablereceiveshadows", "1");
	float ang[3];
	ang[1] = yaw;
	TeleportEntity(fort, spot, ang, NULL_VECTOR);
	if (!DispatchSpawn(fort))
	{
		RemoveEntity(fort);
		return false;
	}
	SideQuestFortHits_Hook(fort);
	g_iSqFortRef[team] = EntIndexToEntRef(fort);
	g_flSqFortSpot[team][0] = spot[0];
	g_flSqFortSpot[team][1] = spot[1];
	g_flSqFortSpot[team][2] = spot[2];
	int glow = Titan_CanSpawnEntity() ? CreateEntityByName("tf_glow") : -1;
	if (glow > MaxClients)
	{
		DispatchKeyValue(glow, "target", name);
		DispatchKeyValue(glow, "GlowColor", team == SQ_TEAM_BLU ? "90 160 255 255" : "255 90 90 255");
		DispatchSpawn(glow);
		AcceptEntityInput(glow, "Enable");
		g_iSqFortGlow[team] = EntIndexToEntRef(glow);
	}
	return true;
}

/** The forts: one for g_iSqTeam, or in a race one a team on its own side. */
bool SideQuestFort_Setup(char[] why, int maxlen)
{
	if (!s_bSqFortModel)
	{
		FormatEx(why, maxlen, "no %s on this server", SQ_FORT_MODEL);
		return false;
	}
	g_flSqFortFactor = SideQuest_FortFactor(g_cvSqFortDamage.FloatValue, SideQuestFort_X1000(), QL_IsMvM(), SideQuestFort_RobotScale());
	g_iSqFortDefenders = SideQuestFort_Defenders();
	g_iSqFortMost = SideQuest_FortHealth(g_iSqFortDefenders, g_flSqFortFactor);
	g_bSqFortLive = !SideQuestFort_InSetup();
	int owner = g_iSqTeam;
	int first = g_bSqRace ? SQ_TEAM_RED : owner;
	int last = g_bSqRace ? SQ_TEAM_BLU : owner;
	float spot[3];
	float yaw;
	for (int team = first; team <= last; team++)
	{
		g_iSqTeam = team;
		bool found = SideQuestFort_Spot(spot, yaw);
		g_iSqTeam = owner;
		if (!found)
		{
			strcopy(why, maxlen, "no spot for the fort on this map");
			return false;
		}
		if (!SideQuestFort_Spawn(team, spot, yaw))
		{
			strcopy(why, maxlen, "the fort could not be made");
			return false;
		}
		g_flSqFortHealth[team] = float(g_iSqFortMost);
		g_flSqFortSecondAt[team] = 0.0;
		g_flSqFortSecondHurt[team] = 0.0;
		g_flSqFortHitAt[team] = 0.0;
		g_flSqFortAlertAt[team] = 0.0;
		g_flSqFortAlertNext[team] = 0.0;
		g_flSqRaceScore[team] = 100.0;
		SideQuestFortHits_Reset(team);
		LogMessage("Team contract fort: team %d's fort placed at %.0f %.0f %.0f, %d HP (%d defenders, damage factor %.2f)%s", team, spot[0], spot[1],
			spot[2], g_iSqFortMost, g_iSqFortDefenders, g_flSqFortFactor, g_bSqFortLive ? "" : ", in setup");
	}
	if (g_bSqRace)
	{
		g_iSqTeam = SQ_TEAM_RED;
	}
	SideQuestZone_Set(g_flSqFortSpot[g_iSqTeam]);
	g_flSqGoal = 100.0;
	g_flSqProgress = 100.0;
	if (g_bSqRace)
	{
		strcopy(g_sSqGoal, SQ_GOAL_LEN, "Race: keep your fort standing and bring the other team's down");
	}
	else if (QL_IsMvM())
	{
		strcopy(g_sSqGoal, SQ_GOAL_LEN, "Keep the fort by the bomb hatch standing until the clock or the wave ends");
	}
	else
	{
		strcopy(g_sSqGoal, SQ_GOAL_LEN, "Keep your fort standing until the clock runs out");
	}
	return true;
}

/** Removes an entity we made (by reference) and forgets it. */
int SideQuestFort_Remove(int ref)
{
	int entity = EntRefToEntIndex(ref);
	if (entity > MaxClients)
	{
		RemoveEntity(entity);
	}
	return INVALID_ENT_REFERENCE;
}

/** Any end (also of other kinds, and a failed setup): the forts, their outlines and the script go. */
void SideQuestFort_End()
{
	for (int team = 0; team < 4; team++)
	{
		SideQuestFortHits_Report(team);
		g_iSqFortGlow[team] = SideQuestFort_Remove(g_iSqFortGlow[team]);
		g_iSqFortRef[team] = SideQuestFort_Remove(g_iSqFortRef[team]);
		g_flSqFortHealth[team] = 0.0;
	}
	s_iSqFortScript = SideQuestFort_Remove(s_iSqFortScript);
	g_iSqFortMost = 0;
	g_bSqFortLive = false;
}
