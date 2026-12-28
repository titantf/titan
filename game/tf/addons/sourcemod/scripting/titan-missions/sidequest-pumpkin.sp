// titan-missions: the Pumpkin harvest race (#941 item 9). Stock TF2 pumpkin
// bombs (tf_pumpkin_bomb, the Halloween ones: any hit sets them off) appear
// at free nav spots (titan/spots.inc: never in a spawn room or on the map's
// objectives, away from players), half on each team's side. Destroying
// (harvesting) a pumpkin scores 1 for the team of the player who set it off,
// and every enemy its blast kills is 1 more (#1306; bots count for their
// team, only humans are paid). The last player to hit a pumpkin is kept
// (SDKHook_OnTakeDamage); when the pumpkin goes (OnEntityDestroyed) it is
// scored for them, unless we removed it. Blown pumpkins are topped up every
// SQ_PUMPKIN_REFILL seconds, 6 to 12 out at once (more with more players).
// When the clock (titan_sidequests_pumpkin_seconds, 120 s) runs out the team
// with more points wins; a tie or no score fails. The pumpkins left are
// removed at the end, on round end, on map change and on unload.
// Needs <titan/common/particle> (Titan_PrecacheParticle), included by titan-missions.sp.

#define SQ_PUMPKIN_CLASS "tf_pumpkin_bomb"
#define SQ_PUMPKIN_NAME "titan_sidequest_pumpkin"
#define SQ_PUMPKIN_MODEL "models/props_halloween/pumpkin_explode.mdl"
#define SQ_PUMPKIN_SOUND "Halloween.PumpkinExplode"
#define SQ_PUMPKIN_PARTICLE "pumpkin_explode"
#define SQ_PUMPKIN_REFILL 10.0
#define SQ_PUMPKIN_APART 200.0          // a new pumpkin stays this far from one still out
#define SQ_PUMPKIN_ENTITY_MARGIN 256    // free edicts kept for the map and the game

static int s_iSqPumpkins[SQ_PUMPKIN_MAX];
static int s_iSqPumpkinIndex[SQ_PUMPKIN_MAX];   // entity index of the slot's pumpkin, for OnEntityDestroyed
static int s_iSqPumpkinHitter[SQ_PUMPKIN_MAX];  // userid of the last player to hit it, 0 for none
static int s_iSqPumpkinHitTeam[SQ_PUMPKIN_MAX]; // their team at that hit
static int s_iSqPumpkinHarvested[4];            // pumpkins each team destroyed (index 2 RED, 3 BLU)
static int s_iSqPumpkinTarget;
static float s_flSqPumpkinNext;

/** The old map's entities are gone; the bomb's model, sound and blast are precached (no late precache mid-round). */
void SideQuestPumpkin_OnMapStart()
{
	for (int i = 0; i < SQ_PUMPKIN_MAX; i++)
	{
		SideQuestPumpkin_Forget(i);
	}
	s_iSqPumpkinHarvested[SQ_TEAM_RED] = 0;
	s_iSqPumpkinHarvested[SQ_TEAM_BLU] = 0;
	PrecacheModel(SQ_PUMPKIN_MODEL, true);
	PrecacheScriptSound(SQ_PUMPKIN_SOUND);
	Titan_PrecacheParticle(SQ_PUMPKIN_PARTICLE);
}

/** The slot holds no pumpkin and no hit. */
static void SideQuestPumpkin_Forget(int slot)
{
	s_iSqPumpkins[slot] = INVALID_ENT_REFERENCE;
	s_iSqPumpkinIndex[slot] = -1;
	s_iSqPumpkinHitter[slot] = 0;
	s_iSqPumpkinHitTeam[slot] = 0;
}

/** Pumpkins still out; `openSlot` gets an empty slot (-1 when full). */
static int SideQuestPumpkin_Count(int &openSlot)
{
	int count = 0;
	openSlot = -1;
	for (int i = 0; i < SQ_PUMPKIN_MAX; i++)
	{
		if (EntRefToEntIndex(s_iSqPumpkins[i]) != INVALID_ENT_REFERENCE)
		{
			count++;
		}
		else
		{
			SideQuestPumpkin_Forget(i);
			if (openSlot == -1)
			{
				openSlot = i;
			}
		}
	}
	return count;
}

/** True when `spot` is at least SQ_PUMPKIN_APART from every pumpkin still out. */
static bool SideQuestPumpkin_Clear(const float spot[3])
{
	float pos[3];
	for (int i = 0; i < SQ_PUMPKIN_MAX; i++)
	{
		int pumpkin = EntRefToEntIndex(s_iSqPumpkins[i]);
		if (pumpkin == INVALID_ENT_REFERENCE)
		{
			continue;
		}
		GetEntPropVector(pumpkin, Prop_Data, "m_vecAbsOrigin", pos);
		if (GetVectorDistance(pos, spot) < SQ_PUMPKIN_APART)
		{
			return false;
		}
	}
	return true;
}

/** For the bots (#1960): the pumpkin nearest to `from`, 0 when none is out. */
int SideQuestPumpkin_Nearest(const float from[3], float at[3])
{
	int best;
	float nearest, pos[3];
	for (int i = 0; i < SQ_PUMPKIN_MAX; i++)
	{
		int pumpkin = EntRefToEntIndex(s_iSqPumpkins[i]);
		if (pumpkin <= 0)
		{
			continue;
		}
		GetEntPropVector(pumpkin, Prop_Data, "m_vecAbsOrigin", pos);
		float distance = GetVectorDistance(from, pos);
		if (best == 0 || distance < nearest)
		{
			best = pumpkin;
			nearest = distance;
			at = pos;
		}
	}
	return best;
}

/** One stock pumpkin bomb standing on `spot`, kept in `slot`. */
static bool SideQuestPumpkin_Spawn(const float spot[3], int slot)
{
	int pumpkin = CreateEntityByName(SQ_PUMPKIN_CLASS);
	if (pumpkin == -1)
	{
		return false;
	}
	float angles[3];
	angles[1] = GetRandomFloat(0.0, 360.0);
	DispatchKeyValue(pumpkin, "targetname", SQ_PUMPKIN_NAME);
	TeleportEntity(pumpkin, spot, angles, NULL_VECTOR);
	if (!DispatchSpawn(pumpkin))
	{
		RemoveEntity(pumpkin);
		return false;
	}
	SideQuestPumpkin_Forget(slot);
	s_iSqPumpkins[slot] = EntIndexToEntRef(pumpkin);
	s_iSqPumpkinIndex[slot] = pumpkin;
	SDKHook(pumpkin, SDKHook_OnTakeDamage, SideQuestPumpkin_OnHit);
	return true;
}

/** The slot of our pumpkin `entity` (still out), else -1. */
static int SideQuestPumpkin_Slot(int entity)
{
	if (entity <= MaxClients)
	{
		return -1;
	}
	for (int i = 0; i < SQ_PUMPKIN_MAX; i++)
	{
		if (s_iSqPumpkins[i] != INVALID_ENT_REFERENCE && s_iSqPumpkinIndex[i] == entity)
		{
			return i;
		}
	}
	return -1;
}

/** A player hit one of our pumpkins (any hit sets it off): they are who destroyed it if it goes now. */
public Action SideQuestPumpkin_OnHit(int victim, int &attacker, int &inflictor, float &damage, int &damagetype)
{
	int slot = SideQuestPumpkin_Slot(victim);
	int team = SideQuestKills_Team(attacker);
	if (g_iSqKind == SQ_KIND_PUMPKIN && slot != -1 && team != 0 && damage > 0.0)
	{
		s_iSqPumpkinHitter[slot] = GetClientUserId(attacker);
		s_iSqPumpkinHitTeam[slot] = team;
	}
	return Plugin_Continue;
}

/** One of our pumpkins went: a player set it off (harvested), so it scores for their team. Ours removed by SideQuestPumpkin_Remove are already out of their slot. */
void SideQuestPumpkin_OnEntityDestroyed(int entity)
{
	if (g_iSqKind != SQ_KIND_PUMPKIN)
	{
		return;
	}
	int slot = SideQuestPumpkin_Slot(entity);
	if (slot == -1)
	{
		return;
	}
	int team = s_iSqPumpkinHitTeam[slot];
	int hitter = GetClientOfUserId(s_iSqPumpkinHitter[slot]);
	SideQuestPumpkin_Forget(slot);
	if (team != SQ_TEAM_RED && team != SQ_TEAM_BLU)
	{
		return; // gone with no player's hit (the map removed it): nobody harvested it
	}
	s_iSqPumpkinHarvested[team]++;
	g_flSqRaceScore[team] += SQ_PUMPKIN_HARVEST_POINTS;
	char score[64];
	SideQuestPumpkin_Score(score, sizeof(score));
	if (hitter > 0)
	{
		SideQuestKills_Credit(hitter);
		LogMessage("Team contract pumpkin: %L harvested a pumpkin for %s, %s", hitter, team == SQ_TEAM_RED ? "RED" : "BLU", score);
	}
	else
	{
		LogMessage("Team contract pumpkin: a pumpkin was harvested for %s, %s", team == SQ_TEAM_RED ? "RED" : "BLU", score);
	}
	RequestFrame(SideQuestPumpkin_Redraw); // the HUD shows the new score now, not at the next tick
}

/** The status line, drawn again at once after a harvest. */
public void SideQuestPumpkin_Redraw(any unused)
{
	if (g_iSqKind != SQ_KIND_PUMPKIN || g_iSqKillsWinner != 0)
	{
		return;
	}
	char status[128];
	SideQuestPumpkin_Status(status, sizeof(status));
	SideQuestHud_Tick(status);
}

/** Both teams' points and pumpkins destroyed: "RED 5 / BLU 1 points (4 / 1 pumpkins)". */
void SideQuestPumpkin_Score(char[] out, int maxlen)
{
	SideQuest_PumpkinScoreText(g_flSqRaceScore[SQ_TEAM_RED], g_flSqRaceScore[SQ_TEAM_BLU],
		s_iSqPumpkinHarvested[SQ_TEAM_RED], s_iSqPumpkinHarvested[SQ_TEAM_BLU], out, maxlen);
}

/** The HUD line: the score and the pumpkins still out. */
static void SideQuestPumpkin_Status(char[] status, int maxlen)
{
	int openSlot;
	int out = SideQuestPumpkin_Count(openSlot);
	char score[64];
	SideQuestPumpkin_Score(score, sizeof(score));
	FormatEx(status, maxlen, "%s, %d out", score, out);
}

/** Up to `want` spots on `side` (any side when it is TitanSpotSide_Any); returns how many were placed. */
static int SideQuestPumpkin_Place(int want, TitanSpotSide side)
{
	if (want <= 0)
	{
		return 0;
	}
	TitanSpotOptions opt;
	opt.Init();
	opt.count = want > SQ_PUMPKIN_MAX ? SQ_PUMPKIN_MAX : want;
	opt.minSpacing = 384.0;
	opt.playerClear = 256.0;
	opt.side = QL_SingleTeam() != -1 ? TitanSpotSide_Any : side;
	opt.remember = false;
	float spots[SQ_PUMPKIN_MAX][3];
	TitanSpotSource sources[SQ_PUMPKIN_MAX];
	int found = TitanSpots_Find(spots, sources, opt);
	int placed = 0;
	int openSlot;
	for (int i = 0; i < found; i++)
	{
		SideQuestPumpkin_Count(openSlot);
		if (openSlot == -1)
		{
			break;
		}
		if (SideQuestPumpkin_Clear(spots[i]) && SideQuestPumpkin_Spawn(spots[i], openSlot))
		{
			placed++;
		}
	}
	return placed;
}

/** Tops the pumpkins up to the target, half on each side, the rest anywhere; returns how many were placed. */
static int SideQuestPumpkin_Fill()
{
	if (!Titan_EntityRoom(SQ_PUMPKIN_ENTITY_MARGIN))
	{
		return 0;
	}
	int openSlot;
	int missing = s_iSqPumpkinTarget - SideQuestPumpkin_Count(openSlot);
	if (missing <= 0)
	{
		return 0;
	}
	int placed = SideQuestPumpkin_Place(missing / 2, TitanSpotSide_Red);
	placed += SideQuestPumpkin_Place(missing - missing / 2, TitanSpotSide_Blue);
	if (placed < missing)
	{
		placed += SideQuestPumpkin_Place(missing - placed, TitanSpotSide_Any);
	}
	return placed;
}

bool SideQuestPumpkin_Setup(char[] why, int maxlen)
{
	if (!Titan_EntityRoom(SQ_PUMPKIN_ENTITY_MARGIN))
	{
		strcopy(why, maxlen, "the map is near the entity limit");
		return false;
	}
	SideQuestPumpkin_Remove();
	s_iSqPumpkinHarvested[SQ_TEAM_RED] = 0;
	s_iSqPumpkinHarvested[SQ_TEAM_BLU] = 0;
	s_iSqPumpkinTarget = SideQuest_PumpkinTarget(SideQuest_CountPlaying());
	if (SideQuestPumpkin_Fill() == 0)
	{
		strcopy(why, maxlen, "no free spots for pumpkins on this map");
		return false;
	}
	s_flSqPumpkinNext = GetGameTime() + SQ_PUMPKIN_REFILL;
	strcopy(g_sSqGoal, SQ_GOAL_LEN, SQ_PUMPKIN_GOAL);
	return true;
}

int SideQuestPumpkin_Tick(bool timeUp, char[] status, int maxlen, char[] why, int whyLen)
{
	if (!timeUp && GetGameTime() >= s_flSqPumpkinNext)
	{
		s_flSqPumpkinNext = GetGameTime() + SQ_PUMPKIN_REFILL;
		SideQuestPumpkin_Fill();
	}
	SideQuestPumpkin_Status(status, maxlen);
	if (!timeUp)
	{
		return 0;
	}
	return SideQuestRace_Decide(SideQuest_RaceWinner(g_flSqRaceScore[SQ_TEAM_RED], g_flSqRaceScore[SQ_TEAM_BLU]), why, whyLen);
}

/** An enemy killed by a pumpkin blast is a bonus point for the team of the player TF2 credits (who set it off). */
void SideQuestPumpkin_OnDeath(int victim, int attacker, int customkill, int inflictor)
{
	if (!SideQuestKills_IsEnemyKill(victim, attacker))
	{
		return;
	}
	bool bomb = false;
	if (inflictor > MaxClients && IsValidEntity(inflictor))
	{
		char classname[32];
		GetEntityClassname(inflictor, classname, sizeof(classname));
		bomb = StrEqual(classname, SQ_PUMPKIN_CLASS);
	}
	if (!SideQuest_IsPumpkinKill(customkill, bomb))
	{
		return;
	}
	g_flSqRaceScore[SideQuestKills_Team(attacker)] += SQ_PUMPKIN_BLAST_POINTS;
	SideQuestKills_Credit(attacker);
}

/** A marker over each pumpkin still out (the first SQ_ANNOTATION_TARGETS). */
void SideQuestPumpkin_Markers()
{
	float pos[3];
	int marked = 0;
	for (int i = 0; i < SQ_PUMPKIN_MAX && marked < SQ_ANNOTATION_TARGETS; i++)
	{
		int pumpkin = EntRefToEntIndex(s_iSqPumpkins[i]);
		if (pumpkin == INVALID_ENT_REFERENCE)
		{
			continue;
		}
		GetEntPropVector(pumpkin, Prop_Data, "m_vecAbsOrigin", pos);
		SideQuestHud_Mark(SQ_ANNOTATION_ID + 10 + marked, 0, pos, "Pumpkin bomb");
		marked++;
	}
	for (int id = marked; id < SQ_ANNOTATION_TARGETS; id++)
	{
		SideQuestHud_Hide(SQ_ANNOTATION_ID + 10 + id); // a blown pumpkin's marker goes at once
	}
}

/** Every pumpkin still out goes (removed, not set off, so not harvested: its slot is cleared first). */
void SideQuestPumpkin_Remove()
{
	for (int i = 0; i < SQ_PUMPKIN_MAX; i++)
	{
		int pumpkin = EntRefToEntIndex(s_iSqPumpkins[i]);
		SideQuestPumpkin_Forget(i);
		if (pumpkin != INVALID_ENT_REFERENCE && pumpkin > MaxClients)
		{
			RemoveEntity(pumpkin);
		}
	}
	s_iSqPumpkinTarget = 0;
}
