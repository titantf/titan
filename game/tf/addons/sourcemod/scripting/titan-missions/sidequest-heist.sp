// titan-missions: the intel heist race (#941 item 7). A neutral briefcase
// (the stock intelligence model, a plain prop: no item_teamflag, so the
// map's own flags and capture zones are never touched) lies at a free nav
// spot fair to both teams. Each team has a drop-off at its spawn exit: the
// free nav spot on its side nearest its spawn (titan/spots.inc keeps it out
// of the spawn room itself). A RED or BLU player who walks over the case
// carries it on the back (the "flag" attachment, as TF2's intel) and glows
// for everyone; it is marked for all. Ubercharged, bonked or cloaked
// players cannot take it, and a carrier who becomes one drops it, as does a
// carrier who dies, leaves, changes team or teleports. A dropped case lies
// on the ground below and anyone may take it; after SQ_HEIST_RETURN seconds
// untouched (or where it cannot lie: a pit, a hurt trigger, a spawn room)
// it goes back to the middle. Bringing it to the own drop-off (or into an
// own spawn room) wins at once; any other spawn room makes the carrier drop
// it (no hiding where the other team cannot go). When the clock
// (titan_sidequests_heist_seconds, 120 s) runs out the team that carried it
// longer wins; a tie or no carry fails (sidequest-race.sp).

#define SQ_HEIST_NAME "titan_sidequest_case"
#define SQ_HEIST_RETURN 20.0
#define SQ_HEIST_GOAL_RADIUS 150.0
#define SQ_HEIST_MIN_APART 1024.0 // a drop-off at least this far from the middle
#define SQ_HEIST_NO_TAKE 1.0      // nobody takes it this long after a drop
#define SQ_HEIST_JUMP 600.0       // a carrier who moved this far in a fast tick teleported

static int s_iSqCase = INVALID_ENT_REFERENCE;
static int s_iSqCaseGlow = INVALID_ENT_REFERENCE;
static int s_iSqCarrier;           // client, 0 when nobody carries it
static int s_iSqCarrierTeam;
static bool s_bSqCarrierGlow;      // we turned the carrier's glow on
static float s_flSqCaseHome[3];
static float s_flSqCaseAt[3];      // where it lies while nobody carries it
static float s_flSqCaseLast[3];    // the carrier's last position
static float s_flSqCaseDropped;    // engine time it was dropped, 0 at home
static float s_flSqCaseFree;       // engine time it may be taken again
static float s_flSqHeistGoal[4][3]; // drop-offs (index 2 RED, 3 BLU)

void SideQuestHeist_OnMapStart()
{
	s_iSqCase = INVALID_ENT_REFERENCE;
	s_iSqCaseGlow = INVALID_ENT_REFERENCE;
	s_iSqCarrier = 0;
	s_bSqCarrierGlow = false;
}

/** The drop-off for `team`: the free spot on its side nearest its spawn. */
static bool SideQuestHeist_Goal(int team, float goal[3])
{
	float spots[8][3];
	int found = SideQuestPickups_Spots(spots, 8, team == SQ_TEAM_RED ? TitanSpotSide_Red : TitanSpotSide_Blue, 256.0);
	int spawn = team == SQ_TEAM_RED ? 0 : 1;
	if (found < 1 || !g_bTitanSpotsSpawn[spawn])
	{
		return false;
	}
	float dist[8];
	int count = 0;
	for (int i = 0; i < found; i++)
	{
		// A spot too near the middle scores as far away, so it is picked last.
		dist[i] = GetVectorDistance(spots[i], s_flSqCaseHome) < SQ_HEIST_MIN_APART ? 999999.0 : GetVectorDistance(spots[i], g_flTitanSpotsSpawn[spawn]);
		count++;
	}
	int best = SideQuest_ClosestTo(dist, count, 0.0);
	if (best == -1 || dist[best] >= 999999.0)
	{
		return false;
	}
	goal[0] = spots[best][0];
	goal[1] = spots[best][1];
	goal[2] = spots[best][2];
	return true;
}

bool SideQuestHeist_Setup(char[] why, int maxlen)
{
	SideQuestHeist_Remove();
	if (!SideQuestZone_Find(s_flSqCaseHome, 0))
	{
		strcopy(why, maxlen, "no free spot on this map");
		return false;
	}
	if (!SideQuestHeist_Goal(SQ_TEAM_RED, s_flSqHeistGoal[SQ_TEAM_RED]) || !SideQuestHeist_Goal(SQ_TEAM_BLU, s_flSqHeistGoal[SQ_TEAM_BLU]))
	{
		strcopy(why, maxlen, "no drop-off near a team's spawn on this map");
		return false;
	}
	SideQuestZone_Set(s_flSqCaseHome);
	int glow;
	int ref = SideQuestPickups_Prop(g_sSqCaseModel, SQ_HEIST_NAME, s_flSqCaseHome, 0.0, glow);
	if (ref == INVALID_ENT_REFERENCE)
	{
		strcopy(why, maxlen, "the briefcase could not be made");
		return false;
	}
	s_iSqCase = ref;
	s_iSqCaseGlow = glow;
	SideQuestPickups_Copy(s_flSqCaseAt, s_flSqCaseHome);
	s_flSqCaseDropped = 0.0;
	s_flSqCaseFree = 0.0;
	SideQuestPickups_StartFast();
	strcopy(g_sSqGoal, SQ_GOAL_LEN, "Steal the briefcase from the middle and bring it to your spawn exit");
	return true;
}

static bool SideQuestHeist_Blocked(int client)
{
	return TF2_IsPlayerInCondition(client, TFCond_Ubercharged) || TF2_IsPlayerInCondition(client, TFCond_UberchargedCanteen)
		|| TF2_IsPlayerInCondition(client, TFCond_Bonked) || TF2_IsPlayerInCondition(client, TFCond_Cloaked);
}

static void SideQuestHeist_CarrierGlow(int client, bool on)
{
	if (!IsClientInGame(client) || !HasEntProp(client, Prop_Send, "m_bGlowEnabled"))
	{
		return;
	}
	if (on && GetEntProp(client, Prop_Send, "m_bGlowEnabled") == 0)
	{
		SetEntProp(client, Prop_Send, "m_bGlowEnabled", 1);
		s_bSqCarrierGlow = true;
	}
	else if (!on && s_bSqCarrierGlow)
	{
		SetEntProp(client, Prop_Send, "m_bGlowEnabled", 0);
		s_bSqCarrierGlow = false;
	}
}

static void SideQuestHeist_Take(int client, int prop)
{
	s_iSqCarrier = client;
	s_iSqCarrierTeam = GetClientTeam(client);
	g_bSqContributor[client] = true;
	GetClientAbsOrigin(client, s_flSqCaseLast);
	if (TF2_IsPlayerInCondition(client, TFCond_Disguised))
	{
		TF2_RemovePlayerDisguise(client);
	}
	TeleportEntity(prop, s_flSqCaseLast, NULL_VECTOR, NULL_VECTOR);
	Titan_SetParent(client, prop, "flag");
	SideQuestHeist_CarrierGlow(client, true);
	EmitAmbientSound(SQ_CASE_SOUND, s_flSqCaseLast);
	char color[16];
	char label[8];
	SideQuest_TeamColor(s_iSqCarrierTeam, color, sizeof(color));
	SideQuest_TeamLabel(s_iSqCarrierTeam, label, sizeof(label));
	char name[TITAN_CHAT_NAME_BYTES];
	TitanChat_StyledName(client, name, sizeof(name));
	Titan_PrintPlainAll("%s%s\x01 has the briefcase (%s)! Stop the carrier.", color, label, name);
	SideQuestHeist_Markers();
}

/** The case goes back to the middle. */
static void SideQuestHeist_Home(int prop)
{
	SideQuestPickups_Copy(s_flSqCaseAt, s_flSqCaseHome);
	s_flSqCaseDropped = 0.0;
	TeleportEntity(prop, s_flSqCaseHome, NULL_VECTOR, NULL_VECTOR);
	Titan_PrintPlainAll("The briefcase went back to the middle.");
}

/**
 * The carrier lets go (death, leaving, uber, a teleporter): the case lies on
 * the ground below the last position, or goes home when there is none.
 */
static void SideQuestHeist_Drop(int prop, const char[] how)
{
	int carrier = s_iSqCarrier;
	SideQuestHeist_CarrierGlow(carrier, false);
	s_iSqCarrier = 0;
	s_flSqCaseFree = GetGameTime() + SQ_HEIST_NO_TAKE;
	AcceptEntityInput(prop, "ClearParent");
	float start[3];
	float end[3];
	SideQuestPickups_Copy(start, s_flSqCaseLast);
	start[2] += 16.0;
	SideQuestPickups_Copy(end, start);
	end[2] -= 2048.0;
	TR_TraceRay(start, end, MASK_PLAYERSOLID_BRUSHONLY, RayType_EndPoint);
	float ground[3];
	TR_GetEndPosition(ground);
	if (!TR_DidHit() || TitanSpots_InTrigger(ground, TITAN_SPOTS_HURTS, 0.0) || TitanSpots_InTrigger(ground, TITAN_SPOTS_ROOMS, 0.0))
	{
		SideQuestHeist_Home(prop);
		return;
	}
	SideQuestPickups_Copy(s_flSqCaseAt, ground);
	s_flSqCaseDropped = GetGameTime();
	TeleportEntity(prop, ground, NULL_VECTOR, NULL_VECTOR);
	char label[8];
	SideQuest_TeamLabel(s_iSqCarrierTeam, label, sizeof(label));
	Titan_PrintPlainAll("%s dropped the briefcase (%s).", label, how);
	SideQuestHeist_Markers();
}

/** Director's OnClientDisconnect: a leaving carrier drops it before the player entity goes. */
void SideQuestHeist_OnClientDisconnect(int client)
{
	if (client != s_iSqCarrier || client == 0)
	{
		return;
	}
	int prop = EntRefToEntIndex(s_iSqCase);
	if (g_iSqKind == SQ_KIND_HEIST && prop != INVALID_ENT_REFERENCE)
	{
		SideQuestHeist_Drop(prop, "left the game");
		return;
	}
	SideQuestHeist_CarrierGlow(client, false);
	s_iSqCarrier = 0;
}

/** Why the carrier must let go now, or "" while it carries on. */
static void SideQuestHeist_Loses(int client, char[] how, int maxlen)
{
	how[0] = '\0';
	if (!IsClientInGame(client) || !IsPlayerAlive(client))
	{
		strcopy(how, maxlen, "the carrier died");
	}
	else if (GetClientTeam(client) != s_iSqCarrierTeam)
	{
		strcopy(how, maxlen, "the carrier changed team");
	}
	else if (SideQuestHeist_Blocked(client))
	{
		strcopy(how, maxlen, "no carrying while invulnerable or cloaked");
	}
	else
	{
		float pos[3];
		GetClientAbsOrigin(client, pos);
		if (GetVectorDistance(pos, s_flSqCaseLast) > SQ_HEIST_JUMP)
		{
			strcopy(how, maxlen, "no teleporting with it");
			return;
		}
		SideQuestPickups_Copy(s_flSqCaseLast, pos);
		int room = SideQuestHeist_Room(pos);
		if (room > 0 && room != s_iSqCarrierTeam)
		{
			strcopy(how, maxlen, "no hiding in a spawn room");
		}
	}
}

/**
 * The team of the enabled spawn room `pos` is in (titan/spots.inc's list of
 * func_respawnroom, read by the setup's spot search), 0 when in none, 1 for
 * a room of no team.
 */
static int SideQuestHeist_Room(const float pos[3])
{
	float mins[3] = { -24.0, -24.0, 0.0 };
	float maxs[3] = { 24.0, 24.0, 82.0 };
	for (int i = 0; i < g_iTitanSpotsTriggerCount[TITAN_SPOTS_ROOMS]; i++)
	{
		int ent = g_iTitanSpotsTriggers[TITAN_SPOTS_ROOMS][i];
		if (!IsValidEntity(ent))
		{
			continue;
		}
		TR_ClipRayHullToEntity(pos, pos, mins, maxs, MASK_ALL, ent);
		if (TR_StartSolid() || TR_DidHit())
		{
			int team = GetEntProp(ent, Prop_Data, "m_iTeamNum");
			return team == SQ_TEAM_RED || team == SQ_TEAM_BLU ? team : 1;
		}
	}
	return 0;
}

/** Fast tick: follow the carrier, or let a player in reach take the case. */
void SideQuestHeist_Fast()
{
	int prop = EntRefToEntIndex(s_iSqCase);
	if (prop == INVALID_ENT_REFERENCE)
	{
		return;
	}
	if (s_iSqCarrier != 0)
	{
		char how[48];
		SideQuestHeist_Loses(s_iSqCarrier, how, sizeof(how));
		if (how[0] != '\0')
		{
			SideQuestHeist_Drop(prop, how);
		}
		return;
	}
	if (GetGameTime() < s_flSqCaseFree)
	{
		return;
	}
	float pos[3];
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!IsClientInGame(client) || g_bSqBot[client] || !IsPlayerAlive(client))
		{
			continue;
		}
		int team = GetClientTeam(client);
		if ((team != SQ_TEAM_RED && team != SQ_TEAM_BLU) || SideQuestHeist_Blocked(client))
		{
			continue;
		}
		GetClientAbsOrigin(client, pos);
		if (SideQuest_InReach(pos, s_flSqCaseAt, SQ_PICKUP_REACH, SQ_PICKUP_HEIGHT))
		{
			SideQuestHeist_Take(client, prop);
			return;
		}
	}
}

/** Teammates near the carrier help (they are paid if the team wins). */
static void SideQuestHeist_Helpers()
{
	float pos[3];
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client) && !g_bSqBot[client] && IsPlayerAlive(client) && GetClientTeam(client) == s_iSqCarrierTeam)
		{
			GetClientAbsOrigin(client, pos);
			if (GetVectorDistance(pos, s_flSqCaseLast) <= SQ_NEAR)
			{
				g_bSqContributor[client] = true;
			}
		}
	}
}

int SideQuestHeist_Tick(bool timeUp, char[] status, int maxlen, char[] why, int whyLen)
{
	int prop = EntRefToEntIndex(s_iSqCase);
	if (prop == INVALID_ENT_REFERENCE)
	{
		strcopy(why, whyLen, "the briefcase was lost");
		return -1;
	}
	SideQuestPickups_Ring(s_flSqHeistGoal[SQ_TEAM_RED], SQ_HEIST_GOAL_RADIUS, SQ_TEAM_RED, false);
	SideQuestPickups_Ring(s_flSqHeistGoal[SQ_TEAM_BLU], SQ_HEIST_GOAL_RADIUS, SQ_TEAM_BLU, false);
	char score[40];
	char label[8];
	SideQuestRace_Score(score, sizeof(score));
	if (s_iSqCarrier != 0)
	{
		g_flSqRaceScore[s_iSqCarrierTeam] += SQ_TICK;
		SideQuestHeist_Helpers();
		SideQuest_TeamLabel(s_iSqCarrierTeam, label, sizeof(label));
		FormatEx(status, maxlen, "%s, %s has the briefcase", score, label);
		if (SideQuest_InReach(s_flSqCaseLast, s_flSqHeistGoal[s_iSqCarrierTeam], SQ_HEIST_GOAL_RADIUS, SQ_ZONE_HEIGHT)
			|| SideQuestHeist_Room(s_flSqCaseLast) == s_iSqCarrierTeam)
		{
			return SideQuestRace_Decide(s_iSqCarrierTeam, why, whyLen);
		}
	}
	else
	{
		SideQuestPickups_Ring(s_flSqCaseAt, SQ_PICKUP_REACH * 2.0, 0, false);
		FormatEx(status, maxlen, "%s, the briefcase is %s", score, s_flSqCaseDropped > 0.0 ? "on the ground" : "in the middle");
		if (s_flSqCaseDropped > 0.0 && GetGameTime() - s_flSqCaseDropped >= SQ_HEIST_RETURN)
		{
			SideQuestHeist_Home(prop);
			SideQuestHeist_Markers();
		}
	}
	if (!timeUp)
	{
		return 0;
	}
	return SideQuestRace_Decide(SideQuest_RaceWinner(g_flSqRaceScore[SQ_TEAM_RED], g_flSqRaceScore[SQ_TEAM_BLU]), why, whyLen);
}

/** Where the case is: at the drop-off when a team brought it home (sidequest-point-sound.sp plays it). */
void SideQuestHeist_Where(float at[3])
{
	SideQuestDuel_Copy(at, s_flSqCaseLast);
}

/** The case (or its carrier) and both drop-offs, refreshed every 2 s and on every change. */
void SideQuestHeist_Markers()
{
	char text[48];
	char label[8];
	if (s_iSqCarrier != 0)
	{
		SideQuest_TeamLabel(s_iSqCarrierTeam, label, sizeof(label));
		FormatEx(text, sizeof(text), "%s carrier", label);
		SideQuestHud_Mark(SQ_ANNOTATION_ID + 3, s_iSqCarrier, s_flSqCaseLast, text);
	}
	else
	{
		SideQuestHud_Mark(SQ_ANNOTATION_ID + 3, 0, s_flSqCaseAt, "Briefcase");
	}
	SideQuestHud_Mark(SQ_ANNOTATION_ID + 1, 0, s_flSqHeistGoal[SQ_TEAM_RED], "RED drop-off");
	SideQuestHud_Mark(SQ_ANNOTATION_ID + 2, 0, s_flSqHeistGoal[SQ_TEAM_BLU], "BLU drop-off");
}

void SideQuestHeist_Remove()
{
	if (s_iSqCarrier != 0)
	{
		SideQuestHeist_CarrierGlow(s_iSqCarrier, false);
		s_iSqCarrier = 0;
	}
	SideQuestPickups_Kill(s_iSqCaseGlow);
	SideQuestPickups_Kill(s_iSqCase);
}
