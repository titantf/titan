// pets_tf2: how a walking pet follows its path (walk.sp, titantf/titan#1378): the path follower, stairs and ledges, and
// when it is stuck.

#define NPC_GRAVITY         800.0
#define NPC_STUCK           2.0    // seconds without getting anywhere before it is put next to the owner
#define NPC_STUCK_UNITS     48.0   // further than this in that time: it gets somewhere
#define NPC_LEDGE           56.0   // this close to a ledge that it cannot walk up: jump
#define NPC_STAIRS          128.0  // this close to a higher part of its path: see if it can walk up

PathFollower g_Path[MAXPLAYERS + 1];
float g_NextPath[MAXPLAYERS + 1];
int g_PathFails[MAXPLAYERS + 1];
int g_WalkJumps;                         // times a walking pet jumped on a ledge
bool g_Straight[MAXPLAYERS + 1];         // no path, but it can walk straight to them
bool g_Came[MAXPLAYERS + 1];             // it was as near as it wants on this way: it does not go back for a few units
float g_StuckFrom[MAXPLAYERS + 1][3];    // where it was when it last got somewhere
float g_StuckTime[MAXPLAYERS + 1];
ConVar g_cvAvoiding;                     // nb_allow_avoiding
int g_Climber;                           // whose pet follows its path now, for Npc_Climb
bool g_ClimbWalks;                       // Npc_Climb found that it can walk up, to g_ClimbTo
float g_ClimbTo[3];

/** It walks from here again: nothing known of the way it went before. */
void Npc_Fresh(int client, const float pos[3])
{
	Npc_Path(client).Invalidate(); // maybe of the pet before it, or from the last map: never followed
	g_NextPath[client] = 0.0;
	g_PathFails[client] = 0;
	g_Straight[client] = false;
	g_Came[client] = false;
	g_StuckFrom[client] = pos;
	g_StuckTime[client] = GetGameTime();
	Pace_Fresh(client);
}

/**
 * It has got nowhere for NPC_STUCK seconds, though it wants to: in a hole, against a wall, or hopping in one place.
 * Only the way along the ground counts, so a hop does not hide it.
 */
bool Npc_Stuck(int client, const float pos[3], ILocomotion loco)
{
	float now = GetGameTime();
	if (Space_Length(pos[0] - g_StuckFrom[client][0], pos[1] - g_StuckFrom[client][1]) > NPC_STUCK_UNITS)
	{
		g_StuckFrom[client] = pos;
		g_StuckTime[client] = now;
	}
	return now - g_StuckTime[client] > NPC_STUCK || (loco.IsStuck() && loco.GetStuckDuration() > 0.5);
}

/**
 * ClimbUpToLedge of a pet's NextBot, on every tick that its path goes up to `goal` on the next area. The one of the
 * extension jumps at once, 44 units high or more and from any distance, on every stair whose parts are more than one
 * step apart. A pet walks up what it can (Npc_Follow), and else jumps when it is there and as high as it needs.
 */
public bool Npc_Climb(CBaseNPC_Locomotion loco, const float goal[3], const float forwards[3], int entity)
{
	int client = g_Climber, pet = client == 0 ? -1 : PetEntity(client);
	if (pet == -1)
		return false;
	float pos[3], vel[3];
	GetEntPropVector(pet, Prop_Data, "m_vecOrigin", pos);
	float x = goal[0] - pos[0], y = goal[1] - pos[1], away = Space_Length(x, y), up = goal[2] - pos[2];
	if (away > NPC_STAIRS)
		return false;
	if (up <= NPC_STEP || Npc_Walkable(pos, goal))
	{
		g_ClimbWalks = true;
		g_ClimbTo = goal;
		for (int i = 0; i < 2 && away > 1.0; i++) // and on, over the edge
			g_ClimbTo[i] += (i == 0 ? x : y) / away * 24.0;
		return false;
	}
	if (away > NPC_LEDGE)
		return false;
	pos[2] += NPC_STEP; // off the ground, or it is kept there
	up = up - NPC_STEP + 8.0;
	vel[2] = SquareRoot(2.0 * NPC_GRAVITY * up);
	float time = vel[2] / NPC_GRAVITY + SquareRoot(16.0 / NPC_GRAVITY), speed = (away + 16.0) / time;
	if (away > 1.0)
	{
		vel[0] = x / away * speed;
		vel[1] = y / away * speed;
	}
	TeleportEntity(pet, pos, NULL_VECTOR, NULL_VECTOR);
	loco.SetVelocity(vel);
	g_WalkJumps++;
	return true;
}

/** The player's path follower, made on first use and kept (a pet that is replaced uses it again). */
PathFollower Npc_Path(int client)
{
	if (g_Path[client] == NULL_PET_PATH)
		g_Path[client] = PathFollower(_, PetPath_IgnoreActors, PetPath_OnlyActors);
	return g_Path[client];
}

/** Path traces see everything but players. */
public bool PetPath_IgnoreActors(int entity, int contentsMask, int desiredcollisiongroup)
{
	return entity == 0 || entity > MaxClients;
}

/** Path traces that look for actors: a pet waits for nobody, as everybody walks through it. */
public bool PetPath_OnlyActors(int entity, int contentsMask, int desiredcollisiongroup)
{
	return false;
}

/** The next bit of its path. Avoiding is off meanwhile, for this pet only: it turns pets sideways on stairs. */
void Npc_Follow(int client, INextBot bot, NextBotGroundLocomotion loco, PathFollower path)
{
	bool avoiding = g_cvAvoiding != null && g_cvAvoiding.BoolValue;
	if (avoiding)
		g_cvAvoiding.BoolValue = false;
	g_Climber = client;
	g_ClimbWalks = false;
	path.Update(bot);
	g_Climber = 0;
	if (g_ClimbWalks) // its path only goes to the foot of the stairs here, and waits for a jump
	{
		loco.FaceTowards(g_ClimbTo);
		loco.Approach(g_ClimbTo, 1000.0);
	}
	if (avoiding)
		g_cvAvoiding.BoolValue = true;
}
