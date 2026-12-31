// titan-autoplay: turns goal, route and class work into the keys of one tick.

#define DRIVE_TURN 9.0        // most degrees of turn per tick
#define DRIVE_SPEED 450.0
#define DRIVE_LEAP 200.0      // further than this in one tick is a teleporter or a new life, not a walk
#define DRIVE_SLOW 8          // measurements in a row without getting nearer to the next point
#define STUCK_RANGE 200.0     // a sidestep stays within this, so it does not count as free
#define STAY_SECONDS 15.0     // this long in one place, away from the goal, goes to the log
#define LID_REACH 130.0       // a button this near the eyes opens the trapdoor under the bot
#define STAY_RANGE 100.0      // units around the first spot that are still one place

enum struct Walk
{
	float aim[3];       // view angles the bot has now
	float checkAt;      // when progress is measured next
	float checkPos[3];
	int stuck;          // measurements without progress since stuckPos
	float stuckPos[3];  // where it hung first
	float lastPos[3];   // where it was a tick ago
	float stepPos[3];   // the point it walks to
	float stepBest;     // the nearest it came to that point
	int slow;           // measurements in a row without coming nearer
	float lostAt;       // when it last gave up a route for that
	float dodgeUntil;   // walks sideways until then
	float dodgeDir;
	float jumpUntil;
	float strafeAt;
	float strafeDir;
	float stayPos[3];   // the place it has not left since staySince
	float staySince;
	int stayTold;       // log lines about that stay
	float pressAt;      // no button before this time
	float chargeAt;     // does not run straight at an enemy before this time
}

Walk g_Walk[MAXPLAYERS + 1];

// Trial numbers.
int g_iStuckCount;
int g_iLostCount;
int g_iStayCount;
int g_iLidCount;  // buttons pressed
int g_iNoWay[16]; // asks without a route, by GoalKind

void Drive_Reset(int client)
{
	float angles[3];
	if (IsClientInGame(client))
	{
		GetClientEyeAngles(client, angles);
	}
	g_Walk[client].aim = angles;
	g_Walk[client].checkAt = GetGameTime() + 0.6;
	g_Walk[client].stuck = 0;
	g_Walk[client].slow = 0;
	g_Walk[client].stepBest = 99999.0;
	g_Walk[client].lostAt = 0.0;
	g_Walk[client].staySince = 0.0;
	g_Walk[client].pressAt = 0.0;
	g_Walk[client].chargeAt = 0.0;
	g_Walk[client].dodgeUntil = 0.0;
	g_Walk[client].jumpUntil = 0.0;
	g_Walk[client].strafeAt = 0.0;
	g_Walk[client].strafeDir = 1.0;
	Nav_Forget(client);
	g_Route[client].nextAsk = 0.0;
	g_Route[client].fails = 0;
	Sense_Reset(client);
	Goal_Reset(client);
	Class_Reset(client);
	Slender_Reset(client);
	Taunt_Reset(client);
}

/** Turns part of the way to `want`; returns how many degrees are left. */
static float Drive_Turn(int client, const float want[3])
{
	float left = 0.0;
	for (int k = 0; k < 2; k++)
	{
		float diff = AngleDiff(want[k], g_Walk[client].aim[k]);
		float step = diff * 0.3;
		if (step > DRIVE_TURN)
		{
			step = DRIVE_TURN;
		}
		else if (step < -DRIVE_TURN)
		{
			step = -DRIVE_TURN;
		}
		g_Walk[client].aim[k] = AngleDiff(g_Walk[client].aim[k] + step, 0.0);
		diff = FloatAbs(diff - step);
		left = diff > left ? diff : left;
	}
	if (g_Walk[client].aim[0] > 89.0)
	{
		g_Walk[client].aim[0] = 89.0;
	}
	else if (g_Walk[client].aim[0] < -89.0)
	{
		g_Walk[client].aim[0] = -89.0;
	}
	return left;
}

/** `a` minus `b` in degrees, -180 to 180. */
static float AngleDiff(float a, float b)
{
	float diff = a - b;
	while (diff > 180.0)
	{
		diff -= 360.0;
	}
	while (diff < -180.0)
	{
		diff += 360.0;
	}
	return diff;
}

/** Where to step now: along the route, or straight at the goal when it is near. */
static bool Drive_Step(int client, const float origin[3], float step[3], int &how)
{
	how = 0;
	if (g_Goal[client].kind == Goal_None)
	{
		return false;
	}
	float goal[3];
	goal = g_Goal[client].pos;
	float dist = GetVectorDistance(origin, goal);
	if (dist <= g_Goal[client].radius || (dist < g_Goal[client].radius + 40.0 && FloatAbs(goal[2] - origin[2]) < 40.0
		&& SquareRoot(Pow(goal[0] - origin[0], 2.0) + Pow(goal[1] - origin[1], 2.0)) <= g_Goal[client].radius))
	{
		return false;
	}
	bool moved = GetVectorDistance(g_Route[client].goal, goal) > (dist > 1500.0 ? 400.0 : 120.0);
	if (Nav_Weaker(client, origin))
	{
		Nav_Forget(client); // hurt on the way: not down that drop any more (#1417)
	}
	if ((g_Route[client].len == 0 || moved) && !Hang_Flies(client, origin))
	{
		int fails = g_iNavFails;
		Nav_Ask(client, origin, goal);
		g_iNoWay[view_as<int>(g_Goal[client].kind)] += Nav_Failed(fails, origin, goal);
	}
	if (Nav_Next(client, origin, step, how, g_Walk[client].stuck > 0))
	{
		return true;
	}
	// No route: near the goal walk straight at it.
	if (dist < 300.0)
	{
		step = goal;
		return true;
	}
	// Twice no way there: another goal, else it stands here until somebody is back.
	if (g_Route[client].fails >= 2)
	{
		g_Route[client].fails = 0;
		Goal_Shun(client);
	}
	return false;
}

/**
 * The way leads down through the closed trapdoor it stands on: presses the button beside it, as a player does with the
 * use key. At the tower of Orange Plaza that is the only way off the ledge to half of the map (#1417).
 */
static void Drive_Lid(int client, const float eye[3], float now)
{
	g_Walk[client].pressAt = now + 0.5;
	int button = -1;
	while ((button = FindEntityByClassname(button, "func_button")) != -1)
	{
		if ((GetEntProp(button, Prop_Data, "m_spawnflags") & 1024) == 0) // SF_BUTTON_USE_ACTIVATES
		{
			continue;
		}
		float at[3], mins[3], maxs[3];
		GetEntPropVector(button, Prop_Data, "m_vecAbsOrigin", at);
		GetEntPropVector(button, Prop_Send, "m_vecMins", mins);
		GetEntPropVector(button, Prop_Send, "m_vecMaxs", maxs);
		for (int k = 0; k < 3; k++)
		{
			at[k] += (mins[k] + maxs[k]) / 2.0;
		}
		if (GetVectorDistance(eye, at) > LID_REACH)
		{
			continue;
		}
		TR_TraceRayFilter(eye, at, MASK_SOLID, RayType_EndPoint, Drive_NoPlayers);
		if (TR_DidHit() && TR_GetEntityIndex() != button)
		{
			continue;
		}
		AcceptEntityInput(button, "Press", client, button);
		g_iLidCount++;
		g_Walk[client].pressAt = now + 5.0;
		return;
	}
}

static bool Drive_NoPlayers(int entity, int mask)
{
	return entity < 1 || entity > MaxClients;
}

/** Writes a line for each stay of STAY_SECONDS in one place away from the goal, and one more a minute: the bot hangs, or found nothing to do (#1417). */
static void Drive_Stay(int client, const float origin[3], float now)
{
	float goal[3];
	goal = g_Goal[client].pos;
	bool aimless = g_Goal[client].kind == Goal_None;
	float dist = aimless ? -1.0 : GetVectorDistance(origin, goal);
	// At the goal, behind the gates of a setup, frozen before a round, or dead since the last look: not a stay.
	if ((!aimless && dist <= g_Goal[client].radius + 40.0) || g_ModeOwn == ModeOwn_Dodgeball
		|| (GetEntityFlags(client) & FL_FROZEN) != 0 || GameRules_GetProp("m_bInSetup") != 0
		|| now > g_Walk[client].checkAt + 1.0 || g_Walk[client].staySince <= 0.0
		|| GetVectorDistance(origin, g_Walk[client].stayPos) > STAY_RANGE)
	{
		g_Walk[client].stayPos = origin;
		g_Walk[client].staySince = now;
		g_Walk[client].stayTold = 0;
		return;
	}
	if (now - g_Walk[client].staySince < STAY_SECONDS + 60.0 * float(g_Walk[client].stayTold))
	{
		return;
	}
	g_iStayCount += g_Walk[client].stayTold == 0 ? 1 : 0;
	g_Walk[client].stayTold++;
	char kind[16];
	Goal_Name(g_Goal[client].kind, kind, sizeof(kind));
	LogMessage("autoplay stays %L class=%d %.0fs at %.0f %.0f %.0f: goal=%s %.0f units away, route=%d/%d, last no way %d to %d (blocked %d), enemy=%d, taunting=%d, speed=%.0f", client, view_as<int>(TF2_GetPlayerClass(client)),
		now - g_Walk[client].staySince, origin[0], origin[1], origin[2], kind, dist, g_Route[client].at, g_Route[client].len,
		g_Route[client].noWay[0], g_Route[client].noWay[1], g_Route[client].noWay[2], g_Sight[client].visible,
		TF2_IsPlayerInCondition(client, TFCond_Taunting), GetEntPropFloat(client, Prop_Send, "m_flMaxspeed"));
}

/**
 * Moving, but no nearer to the next point: it paces below a point it fell from, or its sidesteps bring it back to the
 * same corner. Drive_Unstick sees that as walking. So a new route from here, and soon after that another goal.
 */
static void Drive_Progress(int client, const float origin[3], const float step[3], bool walking, float now)
{
	if (!walking)
	{
		g_Walk[client].stepBest = 99999.0;
		g_Walk[client].slow = 0;
		return;
	}
	float dist = GetVectorDistance(origin, step);
	if (GetVectorDistance(step, g_Walk[client].stepPos) > 60.0 || dist < g_Walk[client].stepBest - 20.0)
	{
		g_Walk[client].stepPos = step;
		g_Walk[client].stepBest = dist;
		g_Walk[client].slow = 0;
		return;
	}
	g_Walk[client].slow++;
	if (g_Walk[client].slow < DRIVE_SLOW)
	{
		return;
	}
	g_iLostCount++;
	g_Walk[client].stepBest = dist;
	g_Walk[client].slow = 0;
	// Its sidesteps along a barrier count as walking, so Drive_Unstick never leaves this link out (#1417).
	Hang_At(client, origin, true);
	Nav_Forget(client);
	g_Route[client].nextAsk = 0.0;
	if (g_Walk[client].lostAt > 0.0 && now - g_Walk[client].lostAt < 10.0)
	{
		Goal_Shun(client);
	}
	g_Walk[client].lostAt = now;
}

/** Standing still while it wants to walk: jump, then sidestep, then a new route, then a new goal. */
static void Drive_Unstick(int client, const float origin[3], const float step[3], bool walking)
{
	float now = GetGameTime();
	if (now < g_Walk[client].checkAt)
	{
		return;
	}
	Drive_Stay(client, origin, now);
	Drive_Progress(client, origin, step, walking, now);
	bool still = walking && GetVectorDistance(origin, g_Walk[client].checkPos) < 35.0;
	g_Walk[client].checkAt = now + 0.5;
	g_Walk[client].checkPos = origin;
	if (!still)
	{
		// A sidestep out of a corner and back into it is no way out: count on, or it never asks for a new route (#1417).
		if (!walking || GetVectorDistance(origin, g_Walk[client].stuckPos) > STUCK_RANGE)
		{
			g_Walk[client].stuck = 0;
		}
		return;
	}
	if (g_Walk[client].stuck == 0)
	{
		g_Walk[client].stuckPos = origin;
	}
	g_iStuckCount++;
	g_Walk[client].stuck++;
	g_Walk[client].jumpUntil = now + 0.1;
	if (g_Walk[client].stuck >= 2)
	{
		g_Walk[client].dodgeUntil = now + 0.4;
		g_Walk[client].dodgeDir = GetURandomFloat() < 0.5 ? -1.0 : 1.0;
	}
	if (g_Walk[client].stuck == (g_Goal[client].kind == Goal_Flee ? 2 : 4) || g_Walk[client].stuck == 7)
	{
		Hang_At(client, origin, false);
		Nav_Forget(client);
		g_Route[client].nextAsk = 0.0;
	}
	else if (g_Walk[client].stuck >= 10)
	{
		g_Walk[client].stuck = 0;
		Goal_Shun(client);
		Nav_Forget(client);
	}
}

/** One tick of play: overwrites the keys, the view and the movement of the command. */
void Drive_Tick(int client, int &buttons, int &impulse, float vel[3], float angles[3], int &weapon, int &subtype, int mouse[2])
{
	float now = GetGameTime();
	float origin[3], eye[3];
	GetClientAbsOrigin(client, origin);
	GetClientEyePosition(client, eye);
	if (GetVectorDistance(origin, g_Walk[client].lastPos) > DRIVE_LEAP)
	{
		// Teleported: the old route starts somewhere else and leads into a wall here.
		Nav_Forget(client);
		g_Route[client].nextAsk = 0.0;
		g_Walk[client].checkPos = origin;
		g_Walk[client].stuck = 0;
	}
	g_Walk[client].lastPos = origin;

	Act act;
	if (g_ModeOwn == ModeOwn_Dodgeball)
	{
		Dodgeball_Act(client, eye, act); // no goal and no enemy: it stands and turns
	}
	else
	{
		Sense_Look(client, eye, g_Walk[client].aim);
		Goal_Pick(client, origin);
		if (g_ModeOwn == ModeOwn_Slender)
		{
			Slender_Act(client, eye, act);
		}
		else
		{
			Class_Act(client, origin, eye, act);
		}
	}

	float step[3], dir[3];
	int how;
	bool walking = Drive_Step(client, origin, step, how);
	if (g_Route[client].lid && now >= g_Walk[client].pressAt)
	{
		Drive_Lid(client, eye, now);
	}
	bool fighting = g_Sight[client].visible && g_Goal[client].kind != Goal_Flee && g_Goal[client].kind != Goal_Exit;
	int enemy = EntRefToEntIndex(g_Sight[client].enemy);
	if (fighting && act.near > 0.0 && enemy > 0 && g_Goal[client].kind != Goal_Health && g_Goal[client].kind != Goal_Cart
		&& g_Goal[client].kind != Goal_Flag && g_Sight[client].dist > act.near && g_Sight[client].dist < 700.0 && Nav_MayCharge(now - g_Walk[client].staySince, g_Walk[client].chargeAt))
	{
		float at[3];
		GetEntPropVector(enemy, Prop_Data, "m_vecAbsOrigin", at);
		if (origin[2] - at[2] < Nav_SafeDrop(client)) // not down a cliff after it
		{
			step = at; // in sight, so straight at it
			walking = true;
			how = 0;
		}
	}
	if (walking)
	{
		MakeVectorFromPoints(origin, step, dir);
	}

	// View: the enemy or the job, else along the way.
	float want[3];
	if (act.look && act.useAngles)
	{
		want = act.angles;
	}
	else if (act.look)
	{
		float to[3];
		MakeVectorFromPoints(eye, act.at, to);
		GetVectorAngles(to, want);
	}
	else if (walking)
	{
		GetVectorAngles(dir, want);
		want[0] = how == NAV_HOW_LADDER_UP ? -40.0 : 0.0;
	}
	else
	{
		want = g_Walk[client].aim;
		want[0] = 0.0;
	}
	float left = Drive_Turn(client, want);

	int keys = act.buttons;
	if (act.fire != 0 && left <= act.cone)
	{
		keys |= act.fire;
	}

	// Movement in the world, then turned into forward and side for this view.
	float move[3];
	if (walking)
	{
		dir[2] = 0.0;
		NormalizeVector(dir, move);
	}
	float way[3];
	way = move;
	if (fighting && !(act.useAngles && act.look))
	{
		// Sidestep in a fight, slower to follow and harder to hit.
		if (now >= g_Walk[client].strafeAt)
		{
			g_Walk[client].strafeAt = now + 0.5 + GetURandomFloat() * 0.9;
			g_Walk[client].strafeDir = GetURandomFloat() < 0.5 ? -1.0 : 1.0;
		}
		float yaw = DegToRad(g_Walk[client].aim[1]);
		float share = walking ? 0.5 : 0.8;
		move[0] += Sine(yaw) * g_Walk[client].strafeDir * share;
		move[1] -= Cosine(yaw) * g_Walk[client].strafeDir * share;
	}
	if (now < g_Walk[client].dodgeUntil)
	{
		float x = move[0];
		move[0] = move[0] * 0.3 - move[1] * g_Walk[client].dodgeDir;
		move[1] = move[1] * 0.3 + x * g_Walk[client].dodgeDir;
	}
	NormalizeVector(move, move);
	if (GetVectorDistance(move, way) > 0.01 && Nav_Edge(client, origin, move))
	{
		move = way; // no sidestep off a narrow ramp: two hurt bots died beside one of Orange Transport (#1417)
		g_Walk[client].strafeAt = 0.0;
		g_iNavEdge++;
	}
	float yawNow = DegToRad(g_Walk[client].aim[1]);
	vel[0] = (move[0] * Cosine(yawNow) + move[1] * Sine(yawNow)) * DRIVE_SPEED;
	vel[1] = (move[0] * Sine(yawNow) - move[1] * Cosine(yawNow)) * DRIVE_SPEED;
	vel[2] = 0.0;
	if (vel[0] > 50.0)
	{
		keys |= IN_FORWARD;
	}
	else if (vel[0] < -50.0)
	{
		keys |= IN_BACK;
	}

	Drive_Unstick(client, origin, step, walking);
	bool ground = (GetEntityFlags(client) & FL_ONGROUND) != 0;
	if (walking && (how & 15) == NAV_HOW_JUMP && ground)
	{
		float dx = step[0] - origin[0], dy = step[1] - origin[1];
		if (dx * dx + dy * dy < 90.0 * 90.0 && step[2] - origin[2] > 18.0)
		{
			g_Walk[client].jumpUntil = now + 0.05;
		}
	}
	if (now < g_Walk[client].jumpUntil && ground)
	{
		keys |= IN_JUMP;
	}
	if ((how & NAV_HOW_CROUCH) != 0 || (!ground && now < g_Walk[client].jumpUntil + 0.5 && g_Walk[client].jumpUntil > 0.0))
	{
		keys |= IN_DUCK; // crouch areas, and the legs up in a jump
	}

	buttons = keys;
	impulse = 0;
	mouse[0] = 0;
	mouse[1] = 0;
	angles[0] = g_Walk[client].aim[0];
	angles[1] = g_Walk[client].aim[1];
	angles[2] = 0.0;
	weapon = act.weapon > MaxClients && act.weapon != GetEntPropEnt(client, Prop_Send, "m_hActiveWeapon") ? act.weapon : 0;
	subtype = Class_Subtype(weapon);
}
