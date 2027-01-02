// titan-autoplay: Slender Fortress (#1417). A survivor takes the nearest page,
// runs from a boss that is near or in sight, and leaves through the exit when it
// opens. Without a page it stays with a living survivor or walks around. A proxy
// (a caught player who plays for the boss) hunts survivors. Everyone else, such
// as players who wait for the next round, stands still.
// What is on the map comes from slender_map.sp.

#define SLENDER_SKIPS 4
#define SLENDER_STEP 280.0      // a short run without a route: Drive_Step walks straight at a goal within 300
#define SLENDER_SHORT 6.0        // seconds of short runs after a page spot it could not get to
#define SLENDER_SEES 1000.0      // runs from a boss in sight this near
#define SLENDER_FEELS 350.0      // and from any boss this near
#define SLENDER_GUARD 600.0      // a page with a boss this near waits
#define SLENDER_SCARED 4.0       // seconds it keeps running after that
#define SLENDER_SKIP_TIME 45.0   // a page it could not take is left alone this long

enum struct Survivor
{
	float scaredUntil;
	bool running;
	float runTo[3];
	float runUntil;     // picks another place to run to then
	float shortUntil;   // runs to no page spot before this time
	int page;           // entity reference of the page it goes for, 0 = none
	float swingAt;      // when it began to swing at that page, 0.0 = not yet
	float walkTo[3];
	float walkUntil;
	int skipNext;
}

static Survivor s_Run[MAXPLAYERS + 1];
static int s_iSkip[MAXPLAYERS + 1][SLENDER_SKIPS];
static float s_flSkip[MAXPLAYERS + 1][SLENDER_SKIPS];

void Slender_Reset(int client)
{
	s_Run[client].scaredUntil = 0.0;
	s_Run[client].running = false;
	s_Run[client].runUntil = 0.0;
	s_Run[client].shortUntil = 0.0;
	s_Run[client].page = 0;
	s_Run[client].swingAt = 0.0;
	s_Run[client].walkUntil = 0.0;
	s_Run[client].skipNext = 0;
	for (int i = 0; i < SLENDER_SKIPS; i++)
	{
		s_iSkip[client][i] = 0;
	}
}

/** A survivor who is still in the round. */
static bool Slender_Survives(int client)
{
	return TitanSlender_InRound(client) && !SF2_DidClientEscape(client) && !SF2_IsClientInGhostMode(client);
}

/** Does a boss scare this bot now? One look, with at most one trace (slender_bots.sp). */
bool Slender_Scares(int client, float now)
{
	if (!TitanSlender_RoundRuns(TitanSlender_Round()) || SF2_IsClientProxy(client) || !Slender_Survives(client))
	{
		return false;
	}
	float origin[3], boss[3];
	GetClientAbsOrigin(client, origin);
	Slender_ReadBosses(now);
	return Slender_IsScared(client, origin, boss, now);
}

/** The fright of a moment ago is not over. While it runs, Slender_Goal looks again. */
bool Slender_IsRunning(int client, float now)
{
	return now < s_Run[client].scaredUntil;
}

void Slender_KeepRunning(int client, float now)
{
	s_Run[client].scaredUntil = now + SLENDER_SCARED;
}

/** Whom to hit: a proxy hunts survivors, a survivor only fights proxies. Nobody fights the boss. */
bool Slender_IsTarget(int me, int entity)
{
	if (entity <= 0 || entity > MaxClients || entity == me || !IsClientInGame(entity) || !IsPlayerAlive(entity)
		|| !TitanSlender_IsRunning())
	{
		return false;
	}
	if (SF2_IsClientProxy(me))
	{
		return Slender_Survives(entity);
	}
	return SF2_IsClientProxy(entity) && Slender_Survives(me);
}

/** Goal_Pick of this mode. Looks more often: a boss is fast. */
void Slender_Goal(int client, const float origin[3])
{
	float now = GetGameTime();
	g_Goal[client].next = now + 0.3;
	TitanSlenderRound state = TitanSlender_Round();
	if (!TitanSlender_RoundRuns(state))
	{
		Slender_Stand(client);
		return;
	}
	if (SF2_IsClientProxy(client))
	{
		Hunt_Goal(client, origin, false, origin);
		return;
	}
	if (!Slender_Survives(client))
	{
		Slender_Stand(client);
		return;
	}
	Slender_ReadBosses(now);
	Slender_ReadSpots(now);

	float boss[3], door[3];
	bool scared = Slender_IsScared(client, origin, boss, now);
	if (state == TitanSlender_Escape && Goal_Allowed(client, Goal_Exit) && Slender_Exit(origin, door)
		&& (!scared || GetVectorDistance(origin, door) < GetVectorDistance(boss, door)))
	{
		s_Run[client].page = 0;
		s_Run[client].running = false;
		Goal_Set(client, Goal_Exit, door, 8.0);
		return;
	}
	if (scared)
	{
		Slender_Flee(client, origin, boss, now);
		return;
	}
	s_Run[client].running = false;
	if (Slender_Page(client, origin, now) || Slender_Follow(client, origin))
	{
		return;
	}
	Slender_Walk(client, origin, now);
}

static void Slender_Stand(int client)
{
	s_Run[client].page = 0;
	s_Run[client].running = false;
	g_Goal[client].kind = Goal_None;
}

/** Class_Act of this mode: the melee weapon, for pages and proxies. Never looks at the boss on purpose. */
void Slender_Act(int client, const float eye[3], Act act)
{
	act.weapon = GetPlayerWeaponSlot(client, TFWeaponSlot_Melee);
	act.cone = 25.0;
	if (g_Goal[client].kind == Goal_Flee || g_Goal[client].kind == Goal_Exit)
	{
		act.buttons |= IN_ATTACK3; // sprint
		return;
	}
	int enemy = EntRefToEntIndex(g_Sight[client].enemy);
	if (g_Sight[client].visible && enemy > 0)
	{
		Sense_Centre(enemy, act.at);
		act.look = true;
		act.near = 20.0;
		if (GetVectorDistance(eye, act.at) < 100.0)
		{
			act.fire = IN_ATTACK;
		}
		return;
	}
	int page = g_Goal[client].kind == Goal_Page && s_Run[client].page != 0 ? EntRefToEntIndex(s_Run[client].page) : -1;
	if (page <= MaxClients)
	{
		return;
	}
	float at[3];
	GetEntPropVector(page, Prop_Data, "m_vecAbsOrigin", at);
	float dist = GetVectorDistance(eye, at);
	if (dist < 130.0)
	{
		act.at = at;
		act.look = true;
	}
	if (dist >= 95.0)
	{
		return;
	}
	act.fire = IN_ATTACK;
	float now = GetGameTime();
	if (s_Run[client].swingAt == 0.0)
	{
		s_Run[client].swingAt = now;
	}
	else if (now - s_Run[client].swingAt > 4.0)
	{
		Slender_SkipPage(client, now); // out of reach, or somebody has to do something first
	}
}

/** A boss is very near, or near and in sight, or was a moment ago. */
static bool Slender_IsScared(int client, const float origin[3], float boss[3], float now)
{
	int which;
	float dist = Slender_BossDist(origin, which);
	if (which == -1)
	{
		s_Run[client].scaredUntil = 0.0;
		return false;
	}
	boss = g_vSlenderBoss[which];
	if (dist < SLENDER_SEES)
	{
		float eye[3];
		GetClientEyePosition(client, eye);
		int entity = EntRefToEntIndex(g_iSlenderBoss[which]);
		if (dist < SLENDER_FEELS || (entity > MaxClients && Sense_CanSee(eye, entity)))
		{
			s_Run[client].scaredUntil = now + SLENDER_SCARED;
		}
	}
	return now < s_Run[client].scaredUntil;
}

/**
 * Runs to a page spot the boss is further from than the player, or else a short way to where the boss is furthest.
 * It never waits for a second answer that there is no route: a bot stood in front of the boss for that (#6319).
 */
static void Slender_Flee(int client, const float origin[3], const float boss[3], float now)
{
	s_Run[client].page = 0;
	bool blocked = !Goal_Allowed(client, Goal_Flee);
	if (s_Run[client].running && g_Route[client].len == 0 && g_Route[client].fails > 0)
	{
		blocked = true;
		g_Route[client].fails = 0;
	}
	if (blocked)
	{
		s_Run[client].shortUntil = now + SLENDER_SHORT;
	}
	if (s_Run[client].running && !blocked && now < s_Run[client].runUntil
		&& GetVectorDistance(origin, s_Run[client].runTo) > 120.0
		&& GetVectorDistance(boss, s_Run[client].runTo) > GetVectorDistance(origin, s_Run[client].runTo))
	{
		Goal_Set(client, Goal_Flee, s_Run[client].runTo, 60.0);
		return;
	}
	float danger[3], to[3], best[3];
	MakeVectorFromPoints(origin, boss, danger);
	NormalizeVector(danger, danger);
	float bestScore = 0.0;
	for (int i = 0; i < g_iSlenderSpots && now >= s_Run[client].shortUntil; i++)
	{
		MakeVectorFromPoints(origin, g_vSlenderSpot[i], to);
		float mine = NormalizeVector(to, to);
		float its = GetVectorDistance(boss, g_vSlenderSpot[i]);
		if (mine < 300.0 || its < mine || GetVectorDotProduct(to, danger) > 0.5)
		{
			continue; // too near, or past the boss
		}
		float score = its - mine * 0.5;
		if (score > bestScore)
		{
			bestScore = score;
			best = g_vSlenderSpot[i];
		}
	}
	if (bestScore == 0.0)
	{
		Slender_Away(client, origin, boss, best);
		g_Goal[client].shun = Goal_None;
	}
	if (!s_Run[client].running)
	{
		s_Run[client].running = true;
		Nav_Forget(client); // the old route may lead past the boss
		g_Route[client].nextAsk = 0.0;
	}
	s_Run[client].runTo = best;
	s_Run[client].runUntil = now + 5.0;
	Goal_Set(client, Goal_Flee, best, 60.0);
}

/** The end of the straight run, in one of eight directions, that is furthest from the boss: no wall and no deep drop on it. */
static void Slender_Away(int client, const float origin[3], const float boss[3], float best[3])
{
	static const float mins[3] = { -20.0, -20.0, 20.0 };
	static const float maxs[3] = { 20.0, 20.0, 60.0 };
	float dir[3], end[3], from[3], most = -1.0;
	best = origin;
	for (int i = 0; i < 8; i++)
	{
		float turn = DegToRad(45.0 * float(i));
		dir[0] = Cosine(turn);
		dir[1] = Sine(turn);
		end = origin;
		end[0] += dir[0] * SLENDER_STEP;
		end[1] += dir[1] * SLENDER_STEP;
		TR_TraceHullFilter(origin, end, mins, maxs, MASK_PLAYERSOLID, Slender_NoPlayers);
		float free = TR_GetFraction() * SLENDER_STEP - 4.0;
		if (free < 40.0)
		{
			continue;
		}
		end[0] = origin[0] + dir[0] * free;
		end[1] = origin[1] + dir[1] * free;
		from = end;
		from[0] -= dir[0] * 64.0; // Hang_Edge looks 64 units ahead
		from[1] -= dir[1] * 64.0;
		float dist = GetVectorDistance(boss, end);
		if (dist > most && !Hang_Edge(client, from, dir) && !Hang_Edge(client, origin, dir))
		{
			most = dist;
			best = end;
		}
	}
}

static bool Slender_NoPlayers(int entity, int mask)
{
	return entity < 1 || entity > MaxClients;
}

/** The nearest page without a boss beside it; one that another bot goes for counts as further away. */
static bool Slender_Page(int client, const float origin[3], float now)
{
	if (!Goal_Allowed(client, Goal_Page))
	{
		Slender_SkipPage(client, now); // no way there
		g_Goal[client].shun = Goal_None;
	}
	Slender_ReadPages(now);
	int best = -1, which;
	float bestDist = 1000000.0;
	for (int i = 0; i < g_iSlenderPages; i++)
	{
		if (Slender_IsSkipped(client, g_iSlenderPage[i], now) || EntRefToEntIndex(g_iSlenderPage[i]) == INVALID_ENT_REFERENCE
			|| Slender_BossDist(g_vSlenderPage[i], which) < SLENDER_GUARD)
		{
			continue;
		}
		float dist = GetVectorDistance(origin, g_vSlenderPage[i]);
		for (int other = 1; other <= MaxClients; other++)
		{
			if (other != client && g_bPlaying[other] && s_Run[other].page == g_iSlenderPage[i])
			{
				dist += 800.0;
			}
		}
		if (dist < bestDist)
		{
			bestDist = dist;
			best = i;
		}
	}
	if (best == -1)
	{
		s_Run[client].page = 0;
		return false;
	}
	if (s_Run[client].page != g_iSlenderPage[best])
	{
		s_Run[client].page = g_iSlenderPage[best];
		s_Run[client].swingAt = 0.0;
	}
	float at[3];
	at = g_vSlenderPage[best];
	float dx = at[0] - origin[0], dy = at[1] - origin[1];
	if (dx * dx + dy * dy < 100.0 * 100.0 && FloatAbs(at[2] - origin[2]) < 110.0)
	{
		at[2] = origin[2]; // it hangs on a wall: stand below it
	}
	Goal_Set(client, Goal_Page, at, 34.0);
	return true;
}

static void Slender_SkipPage(int client, float now)
{
	if (s_Run[client].page == 0)
	{
		return;
	}
	int at = s_Run[client].skipNext;
	s_iSkip[client][at] = s_Run[client].page;
	s_flSkip[client][at] = now + SLENDER_SKIP_TIME;
	s_Run[client].skipNext = (at + 1) % SLENDER_SKIPS;
	s_Run[client].page = 0;
	s_Run[client].swingAt = 0.0;
	g_Goal[client].next = 0.0;
}

static bool Slender_IsSkipped(int client, int page, float now)
{
	for (int i = 0; i < SLENDER_SKIPS; i++)
	{
		if (s_iSkip[client][i] == page && now < s_flSkip[client][i])
		{
			return true;
		}
	}
	return false;
}

/** Stays with the nearest survivor who plays by hand. */
static bool Slender_Follow(int client, const float origin[3])
{
	if (!Goal_Allowed(client, Goal_Follow))
	{
		return false;
	}
	int best = 0;
	float bestDist = 1000000.0, at[3];
	for (int i = 1; i <= MaxClients; i++)
	{
		if (i == client || g_bPlaying[i] || !IsClientInGame(i) || !IsPlayerAlive(i) || !Slender_Survives(i))
		{
			continue;
		}
		GetClientAbsOrigin(i, at);
		float dist = GetVectorDistance(origin, at);
		if (dist < bestDist)
		{
			bestDist = dist;
			best = i;
		}
	}
	if (best == 0)
	{
		return false;
	}
	GetClientAbsOrigin(best, at);
	Goal_Set(client, Goal_Follow, at, 260.0);
	return true;
}

/** Nothing to do: from one page spot to another, away from the bosses. */
static void Slender_Walk(int client, const float origin[3], float now)
{
	bool blocked = !Goal_Allowed(client, Goal_Walk);
	if (blocked || now >= s_Run[client].walkUntil || GetVectorDistance(origin, s_Run[client].walkTo) < 120.0)
	{
		g_Goal[client].shun = Goal_None;
		int which, spot = g_iSlenderSpots > 0 ? GetURandomInt() % g_iSlenderSpots : -1;
		if (spot == -1 || Slender_BossDist(g_vSlenderSpot[spot], which) < SLENDER_GUARD)
		{
			g_Goal[client].kind = Goal_None; // tries another one at the next look
			return;
		}
		s_Run[client].walkTo = g_vSlenderSpot[spot];
		s_Run[client].walkUntil = now + 30.0;
	}
	Goal_Set(client, Goal_Walk, s_Run[client].walkTo, 60.0);
}
