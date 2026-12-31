// pets_tf2: the way of a walking pet to its owner (walk.sp, titantf/titan#2023): one smooth way to its spot, slower
// and slower, and there it stays until its owner is clearly further away. A NextBot has no brake: it goes on at full
// speed for a quarter of a second after its last step. So every tick says how fast it may go (space-pure.sp), and
// that is also the most it still has. When its owner walks into it, it steps aside once.

#define PACE_SLOWS      2400.0 // units a second that it gets slower in a second, at most
#define PACE_TOP        450.0  // as fast as it goes for an owner of normal speed
#define PACE_TOP_FAST   600.0  // and for the fastest
#define PACE_LEVEL      72.0   // an owner less than this over or under it is on the same floor
#define PACE_LOOK_EVERY 0.25   // seconds between two looks if it can go straight
#define PACE_ROUND      1.0    // it got nowhere for this long: not straight but by its path
#define PACE_ASIDE_MOST 1.5    // seconds that it steps aside, at most
#define PACE_ASIDE_WAIT 0.5    // until it looks again, when there was no room
#define PACE_ASIDE_LOOK 0.1    // between two looks if there still is, on its way aside
#define PACE_TURN       35.0   // a pet that stands turns to its owner when it looks this far past them
#define PACE_TURNED     5.0    // until it is this close

static float g_NextLook[MAXPLAYERS + 1];
static float g_PathTo[MAXPLAYERS + 1][3]; // where its path ends: its owner may have gone on since
static bool g_Aside[MAXPLAYERS + 1];      // it steps aside now
static float g_AsideFrom[MAXPLAYERS + 1];
static float g_AsideTurn[MAXPLAYERS + 1]; // not the shortest way, as there is a wall: turned this far, degrees
static float g_AsideWait[MAXPLAYERS + 1];
static float g_AsideLook[MAXPLAYERS + 1];
static bool g_AsideEnded[MAXPLAYERS + 1]; // there was no more room, or no more time
static float g_AsideOwner[MAXPLAYERS + 1][3]; // and its owner was here
static bool g_Turns[MAXPLAYERS + 1];      // it stands and turns to its owner

/** How far it is from `goal`: along the floor, unless that is on another one. */
float Pace_Away(const float pos[3], const float goal[3])
{
	return FloatAbs(goal[2] - pos[2]) < PACE_LEVEL ? Space_Length(goal[0] - pos[0], goal[1] - pos[1]) : GetVectorDistance(pos, goal);
}

/**
 * It may go this fast now, to `goal`: it speeds up as a NextBot does, and slows down in time. What it still has of
 * another way ends too, or it would slide past its spot. `steer` false: its path says the way.
 */
void Pace_Set(CBaseNPC npc, NextBotGroundLocomotion loco, float want, const float pos[3], const float goal[3], bool steer)
{
	float vel[3], slower = PACE_SLOWS * GetTickInterval();
	loco.GetVelocity(vel);
	float speed = Space_Length(vel[0], vel[1]), most = speed - slower;
	if (most < want)
		most = want;
	if (most < 1.0)
		most = 1.0;
	npc.flRunSpeed = most;
	npc.flWalkSpeed = most < 200.0 ? most : 200.0; // in the bends of its path
	loco.Run();
	if (speed < 1.0 || !loco.IsOnGround() || loco.IsClimbingOrJumping())
		return;
	float x = goal[0] - pos[0], y = goal[1] - pos[1], length = Space_Length(x, y);
	if (steer && length > 1.0)
		Walk_Steer(vel, x / length, y / length, slower);
	speed = Space_Length(vel[0], vel[1]);
	if (speed > most)
	{
		vel[0] *= most / speed;
		vel[1] *= most / speed;
	}
	loco.SetVelocity(vel);
}

/** In the air a NextBot keeps its speed. On its way down it may go `want`, or it lands past its spot and turns back. */
static void Pace_Fall(NextBotGroundLocomotion loco, float want)
{
	float vel[3];
	loco.GetVelocity(vel);
	float speed = Space_Length(vel[0], vel[1]), most = speed - PACE_SLOWS * GetTickInterval();
	if (loco.IsOnGround() || loco.IsClimbingOrJumping() || vel[2] > 0.0 || speed <= want)
		return;
	if (most < want)
		most = want;
	vel[0] *= most / speed;
	vel[1] *= most / speed;
	loco.SetVelocity(vel);
}

/** Standing: its last steps end, and it turns to its owner when it looks well past them. */
void Pace_Stand(int client, CBaseNPC npc, NextBotGroundLocomotion loco, int pet, const float pos[3], const float owner[3])
{
	Pace_Set(npc, loco, 0.0, pos, owner, false);
	Pace_Fall(loco, 0.0);
	float ang[3];
	GetEntPropVector(pet, Prop_Data, "m_angRotation", ang);
	float off = FloatAbs(Motion_Between(RadToDeg(ArcTangent2(owner[1] - pos[1], owner[0] - pos[0])), ang[1]));
	if (off > PACE_TURN)
		g_Turns[client] = true;
	else if (off < PACE_TURNED)
		g_Turns[client] = false;
	if (g_Turns[client])
		loco.FaceTowards(owner);
}

/**
 * The first of the way out and two ways beside it that has room and does not lead to the owner. One that is `going`
 * stays on its way while that has room, and never turns back to another. Round an owner who `stands` it would never get
 * out, only along the next wall and back to them (#5491): there it goes straight out as soon as that has room.
 */
static bool Pace_AsideRoom(int client, const float pos[3], const float owner[3], const float aside[3], bool going, bool stands)
{
	static const float turns[] = { 0.0, 75.0, -75.0 };
	float from = Space_Length(pos[0] - owner[0], pos[1] - owner[1]), was = g_AsideTurn[client];
	for (int i = going && !stands ? -1 : 0; i < sizeof turns; i++)
	{
		float to[3], turn = i < 0 ? was : turns[i];
		if (going && FloatAbs(turn - was) > 90.0)
			continue;
		to = aside;
		Space_Turn(pos, to, DegToRad(turn));
		if (Space_Length(to[0] - owner[0], to[1] - owner[1]) > from && Npc_Walkable(pos, to))
		{
			g_AsideTurn[client] = turn;
			return true;
		}
	}
	return false;
}

/** Its owner stands in it, or is about to walk into it: out of their way in one go. False: it does not have to. */
bool Pace_Aside(int client, CBaseNPC npc, NextBotGroundLocomotion loco, const float pos[3], const float owner[3], const float ownerVel[3], float least)
{
	float aside[3], now = GetGameTime();
	bool going = g_Aside[client], stands = Space_Length(ownerVel[0], ownerVel[1]) <= WALK_LEAVES;
	g_Aside[client] = false;
	if (!going && stands && g_AsideEnded[client] && Space_Stays(Space_Length(pos[0] - owner[0], pos[1] - owner[1]), least,
		Space_Length(owner[0] - g_AsideOwner[client][0], owner[1] - g_AsideOwner[client][1])))
		return false;
	if (now < g_AsideWait[client] || FloatAbs(owner[2] - pos[2]) >= PACE_LEVEL
		|| !Space_Aside(pos, owner, ownerVel, least, going, client % 2 == 0 ? 1.0 : -1.0, aside))
		return false;
	if (!going)
		g_AsideFrom[client] = now;
	// Its way goes on as its owner does: without another look it runs round a corner or down a ledge, away from them.
	bool looks = !going || now >= g_AsideLook[client];
	if (looks)
		g_AsideLook[client] = now + PACE_ASIDE_LOOK;
	if (now - g_AsideFrom[client] > PACE_ASIDE_MOST || (looks && !Pace_AsideRoom(client, pos, owner, aside, going, stands)))
	{
		g_AsideEnded[client] = true;
		g_AsideOwner[client] = owner;
		g_AsideWait[client] = now + PACE_ASIDE_WAIT; // they walk through it
		return false;
	}
	g_Aside[client] = true;
	g_AsideEnded[client] = false;
	Space_Turn(pos, aside, DegToRad(g_AsideTurn[client]));
	float speed = 1.5 * Walk_Brake(Space_Length(aside[0] - pos[0], aside[1] - pos[1]));
	Pace_Set(npc, loco, speed < PACE_TOP ? speed : PACE_TOP, pos, aside, true);
	loco.FaceTowards(aside);
	loco.Approach(aside);
	return true;
}

/** What the rest of its path adds to the straight line, from where it is on that path now. */
static float Pace_Round(int client, PathFollower path, const float pos[3])
{
	path.MoveCursorToClosestPosition(pos);
	float away = GetVectorDistance(pos, g_PathTo[client]);
	return Walk_Round(path.GetLength() - path.GetCursorPosition() - away, away);
}

/**
 * The next bit of its way: straight to an owner nearby when nothing is in between, else by its path. `left` is what it
 * has to go by the straight line, `leaves` how fast its owner goes away from it, `known` false while they are in the air.
 */
void Pace_Go(int client, CBaseNPC npc, NextBotGroundLocomotion loco, const float pos[3], const float goal[3], float left, float leaves, float ownerSpeed, bool known)
{
	INextBot bot = npc.GetBot();
	PathFollower path = Npc_Path(client);
	float now = GetGameTime(), dist = GetVectorDistance(pos, goal);
	if (now >= g_NextLook[client] && g_PathBudget < NPC_PATHS_PER_TICK)
	{
		g_PathBudget++;
		g_NextLook[client] = now + PACE_LOOK_EVERY;
		bool near = dist < NPC_STRAIGHT;
		g_Straight[client] = near && now - g_StuckTime[client] < PACE_ROUND && Npc_Walkable(pos, goal);
		if (g_Straight[client])
		{
			g_PathFails[client] = 0;
			g_NextPath[client] = now;
		}
		else if (now >= g_NextPath[client] || (g_PathFails[client] == 0 && !path.IsValid()))
		{
			g_NextPath[client] = now + NPC_PATH_EVERY;
			bool found = path.ComputeToPos(bot, goal, NPC_PATH_MAX, false);
			g_PathTo[client] = goal;
			g_Straight[client] = !found && near && Npc_Walkable(pos, goal);
			if (found || g_Straight[client])
				g_PathFails[client] = 0;
			else if (known) // not while they are in the air: it has time until they land
				g_PathFails[client]++;
		}
	}
	float top = ownerSpeed * 1.15;
	top = top < PACE_TOP ? PACE_TOP : (top > PACE_TOP_FAST ? PACE_TOP_FAST : top);
	if (g_Straight[client])
	{
		float speed = Walk_Speed(left, leaves, top);
		Pace_Set(npc, loco, speed, pos, goal, true);
		loco.FaceTowards(goal);
		if (speed > 0.0) // else it only slows down: one more step takes it nearer, and then it has to go back
			loco.Approach(goal);
	}
	else if (path.IsValid())
	{
		float speed = Walk_Speed(left + Pace_Round(client, path, pos), leaves, top);
		Pace_Set(npc, loco, speed, pos, goal, false);
		if (speed > 0.0)
			Npc_Follow(client, bot, loco, path);
	}
	if (loco.IsOnGround())
		return;
	float vel[3]; // down from a ledge: it looks where it falls, not where its path goes
	loco.GetVelocity(vel);
	if (pos[2] > goal[2])
	{
		left += Space_Length(goal[0] - pos[0], goal[1] - pos[1]) - Pace_Away(pos, goal);
		Pace_Fall(loco, leaves + Walk_Fall(left, pos[2] - goal[2], -vel[2], NPC_GRAVITY, PACE_SLOWS));
	}
	if (Space_Length(vel[0], vel[1]) > 30.0)
	{
		vel[0] += pos[0];
		vel[1] += pos[1];
		vel[2] = pos[2];
		loco.FaceTowards(vel);
	}
}

/** Npc_Fresh: it looks for its way at once. */
void Pace_Fresh(int client)
{
	g_NextLook[client] = 0.0;
	g_Aside[client] = false;
	g_AsideEnded[client] = false;
	g_AsideWait[client] = 0.0;
	g_Turns[client] = false;
}
