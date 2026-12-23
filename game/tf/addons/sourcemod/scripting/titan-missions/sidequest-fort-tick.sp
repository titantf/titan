// titan-missions: the Defend the Fort team contract while it runs (#1290): the
// damage hook (only the other team's damage counts, capped a hit and a second),
// the robots' siege on MvM, the tick, the markers, deaths near a fort and the
// boss bar. sidequest-fort.sp places the forts and holds their state.

/** The team whose fort `fort` is, 0 when it is none of ours. */
static int SideQuestFort_TeamOf(int fort)
{
	for (int team = SQ_TEAM_RED; team <= SQ_TEAM_BLU; team++)
	{
		if (g_iSqFortRef[team] != INVALID_ENT_REFERENCE && EntRefToEntIndex(g_iSqFortRef[team]) == fort)
		{
			return team;
		}
	}
	return 0;
}

/** The team of a player, a building or a projectile (0 for the world and for our own NPCs). */
static int SideQuestFort_SourceTeam(int entity)
{
	if (entity >= 1 && entity <= MaxClients)
	{
		return IsClientInGame(entity) && !g_bSqBot[entity] ? GetClientTeam(entity) : 0;
	}
	if (entity > MaxClients && IsValidEntity(entity) && HasEntProp(entity, Prop_Send, "m_iTeamNum"))
	{
		return GetEntProp(entity, Prop_Send, "m_iTeamNum");
	}
	return 0;
}

/** Takes `amount` off `team`'s fort; the tick sees it fall (never inside a damage hook). */
static void SideQuestFort_Hurt(int team, float amount)
{
	if (amount <= 0.0 || g_flSqFortHealth[team] <= 0.0)
	{
		return;
	}
	g_flSqFortHealth[team] -= amount;
	if (g_flSqFortHealth[team] < 0.0)
	{
		g_flSqFortHealth[team] = 0.0;
	}
	g_flSqFortHitAt[team] = GetGameTime();
}

/**
 * Engine damage never lands. The other team's damage (players, buildings,
 * projectiles, robots) comes off our health, capped a hit and a second; the
 * fort's own team and the world never hurt it, nor anything during setup.
 */
public Action SideQuestFort_OnHurt(int victim, int &attacker, int &inflictor, float &damage, int &damagetype)
{
	int team = SideQuestFort_TeamOf(victim);
	if (g_iSqKind != SQ_KIND_FORT || team == 0 || !g_bSqFortLive || g_flSqFortHealth[team] <= 0.0)
	{
		return Plugin_Handled;
	}
	int enemy = SideQuest_Enemy(team);
	int source = SideQuestFort_SourceTeam(attacker);
	if (source == 0)
	{
		source = SideQuestFort_SourceTeam(inflictor);
	}
	if (source != enemy)
	{
		return Plugin_Handled; // friendly fire, the world or our NPCs
	}
	float now = GetGameTime();
	if (now - g_flSqFortSecondAt[team] >= 1.0)
	{
		g_flSqFortSecondAt[team] = now;
		g_flSqFortSecondHurt[team] = 0.0;
	}
	float secondCap = g_cvSqFortSecondCap.FloatValue / 100.0;
	float room = secondCap > 0.0 ? float(g_iSqFortMost) * secondCap - g_flSqFortSecondHurt[team] : -1.0;
	if (secondCap > 0.0 && room < 0.0)
	{
		room = 0.0;
	}
	int take = SideQuest_FortHit(damage, g_iSqFortMost, g_cvSqFortHitCap.FloatValue / 100.0, room);
	g_flSqFortSecondHurt[team] += float(take);
	SideQuestFort_Hurt(team, float(take));
	if (take > 0 && g_bSqRace && attacker >= 1 && attacker <= MaxClients && IsClientInGame(attacker) && !g_bSqBot[attacker])
	{
		g_bSqContributor[attacker] = true; // paid only when the attacker's team wins the race
	}
	return Plugin_Handled;
}

public bool SideQuestFort_TraceSight(int entity, int mask)
{
	return entity == 0 || entity > MaxClients;
}

/** MvM: the robots near the fort wear it down over `seconds` (sidequest-fort-rules.sp). */
static void SideQuestFort_Siege(int team, float seconds)
{
	int fort = EntRefToEntIndex(g_iSqFortRef[team]);
	if (fort <= MaxClients)
	{
		return;
	}
	float reach = 0.0;
	float sight = 0.0;
	float at[3];
	float eye[3];
	float target[3];
	target[0] = g_flSqFortSpot[team][0];
	target[1] = g_flSqFortSpot[team][1];
	target[2] = g_flSqFortSpot[team][2] + SQ_FORT_EYE;
	int robots = SideQuest_Enemy(team);
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!IsClientInGame(client) || !IsFakeClient(client) || g_bSqBot[client] || !IsPlayerAlive(client) || GetClientTeam(client) != robots)
		{
			continue;
		}
		GetClientAbsOrigin(client, at);
		float distance = GetVectorDistance(at, g_flSqFortSpot[team]);
		if (distance > SQ_FORT_SIGHT)
		{
			continue;
		}
		float weight = SideQuest_FortWeight(GetEntProp(client, Prop_Send, "m_bIsMiniBoss") != 0);
		if (distance <= SQ_FORT_REACH)
		{
			reach += weight;
			continue;
		}
		GetClientEyePosition(client, eye);
		TR_TraceRayFilter(eye, target, MASK_SHOT, RayType_EndPoint, SideQuestFort_TraceSight);
		if (!TR_DidHit() || TR_GetEntityIndex() == fort)
		{
			sight += weight;
		}
	}
	int tanks = 0;
	int tank = -1;
	while ((tank = FindEntityByClassname(tank, "tank_boss")) != -1)
	{
		GetEntPropVector(tank, Prop_Send, "m_vecOrigin", at);
		if (GetVectorDistance(at, g_flSqFortSpot[team]) <= SQ_FORT_TANK_REACH)
		{
			tanks++;
		}
	}
	SideQuestFort_Hurt(team, SideQuest_FortSiege(reach, sight, tanks, g_flSqFortFactor, seconds));
}

/** More defenders joined: both forts get the larger health (never less). */
static void SideQuestFort_Grow()
{
	int defenders = SideQuestFort_Defenders();
	int most = SideQuest_FortHealth(defenders, g_flSqFortFactor);
	if (most <= g_iSqFortMost)
	{
		return;
	}
	for (int team = SQ_TEAM_RED; team <= SQ_TEAM_BLU; team++)
	{
		if (g_flSqFortHealth[team] > 0.0)
		{
			g_flSqFortHealth[team] += float(most - g_iSqFortMost);
		}
	}
	LogMessage("Team contract fort: %d defenders now, %d HP at most (was %d)", defenders, most, g_iSqFortMost);
	g_iSqFortMost = most;
	g_iSqFortDefenders = defenders;
}

/** Heavy damage (a tenth within 5 s) warns the fort's team in chat with a sound, at most every 15 s. */
static void SideQuestFort_Alert(int team)
{
	float now = GetGameTime();
	if (now - g_flSqFortAlertAt[team] >= SQ_FORT_ALERT_WINDOW)
	{
		g_flSqFortAlertAt[team] = now;
		g_flSqFortAlertMark[team] = g_flSqFortHealth[team];
		return;
	}
	int lost = RoundToFloor(g_flSqFortAlertMark[team] - g_flSqFortHealth[team]);
	if (now < g_flSqFortAlertNext[team] || !SideQuest_FortHeavy(lost, g_iSqFortMost, SQ_FORT_ALERT_SHARE))
	{
		return;
	}
	g_flSqFortAlertNext[team] = now + SQ_FORT_ALERT_GAP;
	int left = SideQuest_Percent(g_flSqFortHealth[team], float(g_iSqFortMost));
	for (int client = 1; client <= MaxClients; client++)
	{
		if (QL_IsHuman(client) && GetClientTeam(client) == team)
		{
			Titan_PrintPlain(client, "The fort is under heavy attack: %d percent left. Defend it!", left);
			EmitSoundToClient(client, SQ_FORT_ALERT_SOUND);
		}
	}
	LogMessage("Team contract fort: team %d's fort under heavy attack, %d percent left", team, left);
}

/** Defenders near their fort while it is under attack contribute. */
static void SideQuestFort_Guards(int team)
{
	if (GetGameTime() - g_flSqFortHitAt[team] > SQ_FORT_HIT_RECENT || g_flSqFortHitAt[team] == 0.0)
	{
		return;
	}
	float at[3];
	for (int client = 1; client <= MaxClients; client++)
	{
		if (SideQuest_IsLiving(client, team))
		{
			GetClientAbsOrigin(client, at);
			if (GetVectorDistance(at, g_flSqFortSpot[team]) <= SQ_FORT_NEAR)
			{
				g_bSqContributor[client] = true;
			}
		}
	}
}

/** It fell: an explosion where it stood and it goes. */
static void SideQuestFort_Fall(int team)
{
	float pos[3];
	pos[0] = g_flSqFortSpot[team][0];
	pos[1] = g_flSqFortSpot[team][1];
	pos[2] = g_flSqFortSpot[team][2] + SQ_FORT_EYE;
	EmitSoundToAll(SQ_FORT_FALL_SOUND, SOUND_FROM_WORLD, SNDCHAN_AUTO, SNDLEVEL_SCREAMING, SND_NOFLAGS, SNDVOL_NORMAL, SNDPITCH_NORMAL, -1, pos);
	if (Titan_CanSpawnEntity())
	{
		Titan_CreateParticleAt(SQ_FORT_FALL_FX, pos, 4.0);
	}
	g_iSqFortGlow[team] = SideQuestFort_Remove(g_iSqFortGlow[team]);
	g_iSqFortRef[team] = SideQuestFort_Remove(g_iSqFortRef[team]);
	LogMessage("Team contract fort: team %d's fort fell", team);
}

/** Every tick, in a race and alone: setup holds the clock, then the siege, the falls and the result. */
int SideQuestFort_Tick(bool timeUp, char[] status, int maxlen, char[] why, int whyLen)
{
	bool setup = SideQuestFort_InSetup();
	if (setup && !g_bSqFortLive && GetTime() - g_iSqStartedAt + g_iSqSeconds < SQ_FORT_LONGEST)
	{
		g_flSqEndsAt = GetGameTime() + float(g_iSqSeconds); // the clock starts when the fight does
		timeUp = false;
	}
	else if (!g_bSqFortLive && !setup)
	{
		g_bSqFortLive = true;
		LogMessage("Team contract fort: setup is over, the fort can be hurt now (%d HP)", g_iSqFortMost);
	}
	SideQuestFort_Grow();
	bool down[4];
	int owner = g_iSqTeam;
	for (int team = SQ_TEAM_RED; team <= SQ_TEAM_BLU; team++)
	{
		if (!g_bSqRace && team != owner)
		{
			continue;
		}
		if (g_flSqFortHealth[team] > 0.0 && EntRefToEntIndex(g_iSqFortRef[team]) <= MaxClients)
		{
			g_flSqFortHealth[team] = 0.0; // removed by the map or another plugin
			LogMessage("Team contract fort: team %d's fort was removed", team);
		}
		if (g_bSqFortLive && QL_IsMvM() && g_flSqFortHealth[team] > 0.0)
		{
			SideQuestFort_Siege(team, SQ_TICK);
		}
		if (g_flSqFortHealth[team] <= 0.0 && g_iSqFortRef[team] != INVALID_ENT_REFERENCE)
		{
			SideQuestFort_Fall(team);
		}
		down[team] = g_flSqFortHealth[team] <= 0.0;
		g_flSqRaceScore[team] = float(SideQuest_Percent(g_flSqFortHealth[team], float(g_iSqFortMost)));
		if (!down[team])
		{
			SideQuestFort_Alert(team);
			SideQuestFort_Guards(team);
		}
	}
	if (g_bSqRace)
	{
		SideQuestRace_Status(0, 0, " fort health", status, maxlen);
		if (!g_bSqFortLive)
		{
			StrCat(status, maxlen, " (setup: no damage yet)");
		}
		return SideQuestDuel_Result(SideQuest_DuelSurvive(down[SQ_TEAM_RED], down[SQ_TEAM_BLU], g_flSqRaceScore[SQ_TEAM_RED],
			g_flSqRaceScore[SQ_TEAM_BLU], timeUp), "no fort outlasted the other", why, whyLen);
	}
	int health = RoundToCeil(g_flSqFortHealth[owner]);
	g_flSqProgress = g_flSqRaceScore[owner];
	FormatEx(status, maxlen, "Fort %d％ (%d/%d HP)%s", RoundToFloor(g_flSqProgress), health, g_iSqFortMost, g_bSqFortLive ? "" : ", setup: no damage yet");
	int result = SideQuest_FortResult(health, timeUp, g_bSqFortLive);
	if (result < 0)
	{
		strcopy(why, whyLen, health <= 0 ? "the fort fell" : "the fight never began before the clock ran out");
	}
	else if (result > 0)
	{
		strcopy(why, whyLen, "the fort held");
	}
	return result;
}

/** Markers, every 2 s: each fort's health, for its own team only (#1275). */
void SideQuestFort_Markers()
{
	char text[48];
	char label[8];
	float none[3];
	for (int team = SQ_TEAM_RED; team <= SQ_TEAM_BLU; team++)
	{
		int fort = EntRefToEntIndex(g_iSqFortRef[team]);
		if (fort <= MaxClients || g_flSqFortHealth[team] <= 0.0 || (!g_bSqRace && team != g_iSqTeam))
		{
			continue;
		}
		int left = SideQuest_Percent(g_flSqFortHealth[team], float(g_iSqFortMost));
		if (g_bSqRace)
		{
			SideQuest_TeamLabel(team, label, sizeof(label)); // "RED ..." and "BLU ..." go to that team alone
			FormatEx(text, sizeof(text), "%s fort: %d％%s", label, left, g_bSqFortLive ? "" : " (setup)");
		}
		else
		{
			FormatEx(text, sizeof(text), "Defend the fort: %d％%s", left, g_bSqFortLive ? "" : " (setup)");
		}
		SideQuestHud_Mark(SQ_ANNOTATION_ID + SQ_FORT_MARK + (team == SQ_TEAM_BLU ? 1 : 0), fort, none, text);
	}
}

/**
 * A death near a fort: an enemy killed there makes the defenders' killer and
 * assister contributors; on MvM a Sentry Buster blowing up next to it takes a fifth.
 */
void SideQuestFort_OnDeath(int victim, int attacker, int assister)
{
	if (victim <= 0 || victim > MaxClients || !IsClientInGame(victim) || g_bSqBot[victim])
	{
		return;
	}
	float at[3];
	char model[PLATFORM_MAX_PATH];
	GetClientAbsOrigin(victim, at);
	GetClientModel(victim, model, sizeof(model));
	bool buster = QL_IsMvM() && IsFakeClient(victim) && StrContains(model, "sentry_buster", false) != -1;
	int dead = GetClientTeam(victim);
	for (int team = SQ_TEAM_RED; team <= SQ_TEAM_BLU; team++)
	{
		if (g_flSqFortHealth[team] <= 0.0 || dead != SideQuest_Enemy(team))
		{
			continue;
		}
		float distance = GetVectorDistance(at, g_flSqFortSpot[team]);
		if (buster)
		{
			if (!g_bSqFortLive)
			{
				continue;
			}
			int hit = SideQuest_FortBusterHit(distance, g_iSqFortMost);
			if (hit > 0)
			{
				SideQuestFort_Hurt(team, float(hit));
				LogMessage("Team contract fort: a Sentry Buster blew up %.0f units from team %d's fort (-%d HP)", distance, team, hit);
			}
			continue;
		}
		if (distance <= SQ_FORT_NEAR)
		{
			SideQuestDuel_Credit(team, victim, attacker, assister);
		}
	}
}

/** One team (MvM, one-team servers): the fort's health on the boss bar. A race shows its leader (sidequest-duel-tick.sp). */
bool SideQuestFort_BarHealth(int &health, int &most, char[] name, int maxlen)
{
	if (g_flSqFortHealth[g_iSqTeam] <= 0.0 || EntRefToEntIndex(g_iSqFortRef[g_iSqTeam]) <= MaxClients)
	{
		return false;
	}
	health = RoundToCeil(g_flSqFortHealth[g_iSqTeam]);
	most = g_iSqFortMost;
	strcopy(name, maxlen, "The fort");
	return true;
}
