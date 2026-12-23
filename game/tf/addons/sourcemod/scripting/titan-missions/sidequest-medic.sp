// titan-missions: revive the Medic (#1184, Renown's second batch, item 5).
// A friendly Medic (an NPC of sidequest-npc.sp, like the protect Engineers,
// TF2's own Medic model) goes down on the owner team's side and lies there
// with a revive marker of titan-revives (#901): any class of the owner team
// heals it by standing on it, and TF2 brings the Medic back when it fills.
// Then the team keeps the Medic alive for SQ_MEDIC_HOLD seconds.
//   won     the Medic stands when the hold clock runs out
//   failed  the clock (titan_sidequests_medic_seconds) runs out before the
//           revive, or the Medic falls after it
// While down, the Medic's desired class is none, so respawn waves skip it
// (TF2's ForceRespawn returns for an undefined class). It is set back to
// Medic once a teammate stands on the marker, which TF2's revive needs. A
// respawn wave after that counts as the revive: the Medic is put back on
// its spot. Needs titan-revives loaded and on for this map; MvM and PvP.
// PvP race (#1274): each team its own downed Medic on its side (slot 0 RED,
// slot 1 BLU, a lane each); the first team to revive its Medic wins.

#define SQ_MEDIC_SLOT 0
#define SQ_MEDIC_HOLD 45.0        // seconds to keep the revived Medic alive
#define SQ_MEDIC_MARKER_DELAY 1.0 // after the fall: TF2's own MvM marker comes first
#define SQ_MEDIC_ON_SPOT 200.0    // revived farther away than this: a respawn wave, back to the spot

// Each a lane: the Medic's NPC slot (lane 1 only in a race).
static bool s_bSqMedicUp[2];       // revived
static bool s_bSqMedicMayRise[2];  // desired class back to Medic
static int s_iSqMedicMarker[2] = { INVALID_ENT_REFERENCE, INVALID_ENT_REFERENCE };
static int s_iSqMedicFill[2];      // marker percent
static float s_flSqMedicDownAt[2]; // engine time of the fall
static float s_flSqMedicSpot[2][3];
static ConVar s_cvSqReviveRadius;  // titan_revive_radius of titan-revives

void SideQuestMedic_Init()
{
	g_cvSqKindSeconds[SQ_KIND_MEDIC] = CreateConVar("titan_sidequests_medic_seconds", "90", "Seconds to revive the Medic in the revive the Medic team contract; the 45 s hold after the revive comes on top (0: titan_sidequests_seconds).", _, true, 0.0, true, 1800.0);
}

/** titan-revives is loaded and its markers run on this map. */
static bool SideQuestMedic_RevivesOn()
{
	return GetFeatureStatus(FeatureType_Native, "TitanRevives_AddMarker") == FeatureStatus_Available
		&& GetFeatureStatus(FeatureType_Native, "TitanRevives_IsActive") == FeatureStatus_Available
		&& TitanRevives_IsActive();
}

/** Revive the Medic could start now: revive markers run here and a player slot is free. */
bool SideQuestMedic_CanStart()
{
	return SideQuestMedic_RevivesOn() && g_iSqNpcCount < SQ_MAX_NPCS && GetClientCount(false) + 1 < MaxClients;
}

/** `spot` raised by `up` units into `out`. */
static void SideQuestMedic_SpotAbove(const float spot[3], float up, float out[3])
{
	out[0] = spot[0];
	out[1] = spot[1];
	out[2] = spot[2] + up;
}

/** The Medic of `lane`, 0 when it left. */
static int SideQuestMedic_Get(int lane = SQ_MEDIC_SLOT)
{
	int medic = SideQuestNpc_Get(lane);
	return medic > 0 && IsClientInGame(medic) && GetClientTeam(medic) == SideQuestNpc_Team(lane) ? medic : 0;
}

/** May respawn waves and TF2's revive bring the Medic back (its desired class)? */
static void SideQuestMedic_AllowRespawn(int medic, bool allow)
{
	if (HasEntProp(medic, Prop_Send, "m_iDesiredPlayerClass"))
	{
		SetEntProp(medic, Prop_Send, "m_iDesiredPlayerClass", allow ? view_as<int>(TFClass_Medic) : 0);
	}
}

bool SideQuestMedic_Setup(char[] why, int maxlen)
{
	SideQuestMedic_End();
	if (!SideQuestMedic_RevivesOn())
	{
		strcopy(why, maxlen, "revive markers are off here (titan-revives, titan_revive_enabled)");
		return false;
	}
	int lanes = g_bSqRace ? 2 : 1;
	if (g_iSqNpcCount + lanes > SQ_MAX_NPCS || GetClientCount(false) + lanes >= MaxClients)
	{
		strcopy(why, maxlen, "the server is full");
		return false;
	}
	int owner = g_iSqTeam;
	for (int lane = 0; lane < lanes; lane++)
	{
		g_iSqTeam = g_bSqRace ? SQ_TEAM_RED + lane : owner;
		bool ready = SideQuestMedic_Fall(lane, why, maxlen);
		g_iSqTeam = owner;
		if (!ready)
		{
			return false;
		}
	}
	SideQuestZone_Set(s_flSqMedicSpot[SQ_MEDIC_SLOT]);
	s_cvSqReviveRadius = FindConVar("titan_revive_radius");
	g_flSqGoal = SQ_MEDIC_HOLD;
	g_flSqProgress = 0.0;
	if (g_bSqRace)
	{
		strcopy(g_sSqGoal, SQ_GOAL_LEN, "Race: each team has a downed Medic on its side; revive yours first");
		return true;
	}
	FormatEx(g_sSqGoal, SQ_GOAL_LEN, "Revive the downed Medic, then keep it alive for %d seconds", RoundToFloor(SQ_MEDIC_HOLD));
	return true;
}

/** The Medic of `lane` joins g_iSqTeam on a spot of its side and falls. False (and `why`) when it could not. */
static bool SideQuestMedic_Fall(int lane, char[] why, int maxlen)
{
	float spot[3];
	if (!SideQuestZone_Find(spot, 1))
	{
		strcopy(why, maxlen, "no free spot on this map");
		return false;
	}
	SideQuestMedic_SpotAbove(spot, 0.0, s_flSqMedicSpot[lane]);
	int humans = g_bSqRace ? (SideQuest_CountTeam(SQ_TEAM_RED) + SideQuest_CountTeam(SQ_TEAM_BLU) + 1) / 2 : SideQuest_CountTeam(g_iSqTeam);
	int health = 400 + 50 * humans;
	float at[3];
	SideQuestMedic_SpotAbove(spot, 8.0, at);
	char name[16];
	FormatEx(name, sizeof(name), "%s%s", g_bSqRace ? (g_iSqTeam == SQ_TEAM_RED ? "RED " : "BLU ") : "", "Medic");
	if (SideQuestNpc_Spawn(name, at, health > 1200 ? 1200 : health, false, TFClass_Medic) != lane)
	{
		strcopy(why, maxlen, "the Medic could not join");
		return false;
	}
	int medic = SideQuestMedic_Get(lane);
	if (medic == 0 || !IsPlayerAlive(medic))
	{
		strcopy(why, maxlen, "the Medic could not join");
		return false;
	}
	// Any spawn protection goes first (the NPC module may give one), then the fall.
	TF2_RemoveCondition(medic, TFCond_UberchargedCanteen);
	TF2_RemoveCondition(medic, TFCond_Ubercharged);
	SideQuestMedic_AllowRespawn(medic, false);
	ForcePlayerSuicide(medic);
	if (IsPlayerAlive(medic))
	{
		strcopy(why, maxlen, "the Medic could not go down");
		return false;
	}
	s_flSqMedicDownAt[lane] = GetGameTime();
	return true;
}

/** Humans of the Medic's team within the revive radius of the marker; each becomes a contributor. */
static int SideQuestMedic_Helpers(int lane, int marker)
{
	float at[3];
	GetEntPropVector(marker, Prop_Send, "m_vecOrigin", at);
	float radius = s_cvSqReviveRadius != null ? s_cvSqReviveRadius.FloatValue : 96.0;
	int near = 0;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!SideQuest_IsLiving(client, SideQuestNpc_Team(lane)))
		{
			continue;
		}
		float pos[3];
		GetClientAbsOrigin(client, pos);
		if (GetVectorDistance(pos, at) <= radius + 32.0)
		{
			g_bSqContributor[client] = true;
			near++;
		}
	}
	return near;
}

/** Down: the marker (asked for again when it went), its fill, and when the Medic may rise. */
static void SideQuestMedic_Down(int medic, int lane = SQ_MEDIC_SLOT)
{
	int marker = EntRefToEntIndex(s_iSqMedicMarker[lane]);
	if (marker == INVALID_ENT_REFERENCE)
	{
		s_iSqMedicMarker[lane] = INVALID_ENT_REFERENCE;
		s_iSqMedicFill[lane] = 0;
		if (GetGameTime() - s_flSqMedicDownAt[lane] < SQ_MEDIC_MARKER_DELAY || !SideQuestMedic_RevivesOn())
		{
			return;
		}
		float at[3];
		SideQuestMedic_SpotAbove(s_flSqMedicSpot[lane], 8.0, at);
		marker = TitanRevives_AddMarker(medic, at, 0);
		if (marker <= MaxClients || !IsValidEntity(marker))
		{
			return; // asked again next tick
		}
		s_iSqMedicMarker[lane] = EntIndexToEntRef(marker);
	}
	int health = GetEntProp(marker, Prop_Data, "m_iHealth");
	int most = GetEntProp(marker, Prop_Data, "m_iMaxHealth");
	s_iSqMedicFill[lane] = SideQuest_Percent(float(health), float(most));
	int near = SideQuestMedic_Helpers(lane, marker);
	if (!s_bSqMedicMayRise[lane] && SideQuest_MedicMayRise(health, near))
	{
		s_bSqMedicMayRise[lane] = true;
		SideQuestMedic_AllowRespawn(medic, true);
	}
}

/** Back up (TF2's revive or a respawn wave): on the spot, full health, the hold clock starts. */
static void SideQuestMedic_Up(int medic)
{
	s_bSqMedicUp[SQ_MEDIC_SLOT] = true;
	g_bSqNpcDown[SQ_MEDIC_SLOT] = false; // the planned fall; a death from now on stays a death
	s_iSqMedicFill[SQ_MEDIC_SLOT] = 100;
	s_iSqMedicMarker[SQ_MEDIC_SLOT] = INVALID_ENT_REFERENCE; // TF2 or titan-revives removes it
	float pos[3];
	GetClientAbsOrigin(medic, pos);
	if (GetVectorDistance(pos, s_flSqMedicSpot[SQ_MEDIC_SLOT]) > SQ_MEDIC_ON_SPOT)
	{
		float at[3];
		float zero[3];
		SideQuestMedic_SpotAbove(s_flSqMedicSpot[SQ_MEDIC_SLOT], 8.0, at);
		TeleportEntity(medic, at, NULL_VECTOR, zero);
	}
	SideQuestNpc_Refill(SQ_MEDIC_SLOT);
	if (HasEntProp(medic, Prop_Send, "m_bGlowEnabled"))
	{
		SetEntProp(medic, Prop_Send, "m_bGlowEnabled", 1);
	}
	g_flSqEndsAt = GetGameTime() + SQ_MEDIC_HOLD;
	g_flSqProgress = 0.0;
	char color[16];
	char label[8];
	SideQuest_TeamColor(g_iSqTeam, color, sizeof(color));
	SideQuest_TeamLabel(g_iSqTeam, label, sizeof(label));
	Titan_PrintPlainAll("%s%s TEAM CONTRACT\x01: the Medic is back up. Keep it alive for %d seconds.", color, label, RoundToFloor(SQ_MEDIC_HOLD));
	LogMessage("Team contract medic: the Medic is up, %d s hold", RoundToFloor(SQ_MEDIC_HOLD));
}

/** Race: each team's Medic; the first revived wins. */
static int SideQuestMedic_RaceTick(bool timeUp, char[] status, int maxlen, char[] why, int whyLen)
{
	bool up[4];
	int gone = 0;
	for (int lane = 0; lane < 2; lane++)
	{
		int team = SQ_TEAM_RED + lane;
		int medic = SideQuestMedic_Get(lane);
		if (medic == 0)
		{
			gone++;
			continue;
		}
		up[team] = IsPlayerAlive(medic);
		if (!up[team])
		{
			SideQuestMedic_Down(medic, lane);
		}
		g_flSqRaceScore[team] = up[team] ? 100.0 : float(s_iSqMedicFill[lane]);
	}
	SideQuestRace_Status(0, 0, " revived", status, maxlen);
	if (gone == 2)
	{
		return SideQuestDuel_Result(-1, "both Medics left", why, whyLen);
	}
	return SideQuestDuel_Result(SideQuest_DuelFirst(up[SQ_TEAM_RED], up[SQ_TEAM_BLU], g_flSqRaceScore[SQ_TEAM_RED], g_flSqRaceScore[SQ_TEAM_BLU], timeUp),
		"no Medic was revived in time", why, whyLen);
}

int SideQuestMedic_Tick(bool timeUp, char[] status, int maxlen, char[] why, int whyLen)
{
	if (g_bSqRace)
	{
		return SideQuestMedic_RaceTick(timeUp, status, maxlen, why, whyLen);
	}
	int medic = SideQuestMedic_Get();
	if (medic == 0)
	{
		strcopy(why, whyLen, "the Medic left");
		return -1;
	}
	// Once up, a death counts even when the server respawns the Medic at once.
	bool alive = s_bSqMedicUp[SQ_MEDIC_SLOT] ? SideQuestNpc_Standing(SQ_MEDIC_SLOT) : IsPlayerAlive(medic);
	if (!s_bSqMedicUp[SQ_MEDIC_SLOT] && alive)
	{
		SideQuestMedic_Up(medic);
		timeUp = false; // the hold clock starts now
	}
	if (!s_bSqMedicUp[SQ_MEDIC_SLOT])
	{
		SideQuestMedic_Down(medic);
		FormatEx(status, maxlen, "Revive %d%%", s_iSqMedicFill[SQ_MEDIC_SLOT]);
	}
	else if (alive)
	{
		char clock[16];
		SideQuest_FormatClock(SideQuest_Left(), clock, sizeof(clock));
		FormatEx(status, maxlen, "Keep the Medic alive %s", clock);
		SideQuestNpc_MarkNear(SQ_MEDIC_SLOT, SQ_NEAR);
		g_flSqProgress = SQ_MEDIC_HOLD - float(SideQuest_Left());
	}
	int result = SideQuest_MedicResult(s_bSqMedicUp[SQ_MEDIC_SLOT], alive, timeUp);
	if (result < 0)
	{
		strcopy(why, whyLen, s_bSqMedicUp[SQ_MEDIC_SLOT] ? "the Medic went down again" : "the Medic was not revived in time");
	}
	return result;
}

void SideQuestMedic_Markers()
{
	char text[48];
	float none[3];
	if (g_bSqRace)
	{
		for (int lane = 0; lane < 2; lane++)
		{
			int team = SQ_TEAM_RED + lane;
			if (SideQuestMedic_Get(lane) != 0)
			{
				FormatEx(text, sizeof(text), "%s's Medic: %d％", team == SQ_TEAM_RED ? "RED" : "BLU", RoundToFloor(g_flSqRaceScore[team]));
				SideQuestMedic_Mark(lane, SQ_ANNOTATION_ID + 3 + lane, text);
			}
		}
		return;
	}
	int medic = SideQuestMedic_Get();
	if (medic == 0)
	{
		return;
	}
	if (!s_bSqMedicUp[SQ_MEDIC_SLOT])
	{
		FormatEx(text, sizeof(text), "Revive the Medic: %d%%", s_iSqMedicFill[SQ_MEDIC_SLOT]);
		SideQuestMedic_Mark(SQ_MEDIC_SLOT, SQ_ANNOTATION_ID + 3, text);
		return;
	}
	SideQuestHud_Hide(SQ_ANNOTATION_ID + 3);
	if (IsPlayerAlive(medic))
	{
		FormatEx(text, sizeof(text), "Medic: %d HP", GetClientHealth(medic));
		SideQuestHud_Mark(SQ_ANNOTATION_ID + SQ_MEDIC_SLOT, medic, none, text);
	}
}

/** The revive marker of `lane` (or its spot while the marker is not there yet). */
static void SideQuestMedic_Mark(int lane, int id, const char[] text)
{
	float none[3];
	int marker = EntRefToEntIndex(s_iSqMedicMarker[lane]);
	if (marker != INVALID_ENT_REFERENCE)
	{
		SideQuestHud_Mark(id, marker, none, text);
	}
	else
	{
		SideQuestHud_Mark(id, 0, s_flSqMedicSpot[lane], text);
	}
}

/** The boss bar: the Medic's health once it is up; nothing while it is down. */
bool SideQuestMedic_BarHealth(int &health, int &most, char[] name, int maxlen)
{
	int medic = SideQuestMedic_Get();
	if (!s_bSqMedicUp[SQ_MEDIC_SLOT] || medic == 0 || !IsPlayerAlive(medic))
	{
		return false;
	}
	health = GetClientHealth(medic);
	most = SideQuestNpc_Most(SQ_MEDIC_SLOT);
	strcopy(name, maxlen, "The Medic");
	return true;
}

/**
 * The quest ended (or did not start): state back. The Medic is kicked with
 * the other NPCs (SideQuestNpc_RemoveAll); titan-revives drops its marker
 * when it leaves (OnClientDisconnect).
 */
void SideQuestMedic_End()
{
	for (int lane = 0; lane < 2; lane++)
	{
		s_bSqMedicUp[lane] = false;
		s_bSqMedicMayRise[lane] = false;
		s_iSqMedicMarker[lane] = INVALID_ENT_REFERENCE;
		s_iSqMedicFill[lane] = 0;
		s_flSqMedicDownAt[lane] = 0.0;
	}
}
