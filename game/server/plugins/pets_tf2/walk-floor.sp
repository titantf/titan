// pets_tf2: the ground of the pets that walk (walk.sp, titantf/titan#1378): the floor under them, the steps they can
// walk up, where their owner stands, and a place next to them.

#define NPC_FAR             1024.0 // further than this: next to the owner again, as the flying pets
#define NPC_STEP            18.0   // the highest step it walks up, as players do
#define NPC_WIDE            10.0   // half as wide as its body: less, and it sees a way past a corner that it gets stuck on
#define NPC_TALL            30.0   // as high as its body
#define NPC_FREE            1.0    // this much room around its body where it is put
#define NPC_STEP_LONG       12.0   // one step of Npc_Walkable
#define NPC_SUNK            2.0    // this far in the floor: put on it
#define NPC_DROP            128.0  // the floor is looked for this far under a place next to the owner
#define NPC_DROP_FAR        4096.0 // and this far under an owner who has not stood anywhere yet
#define NPC_PLACES          8      // places around the owner that are tried for a pet

float g_Stood[MAXPLAYERS + 1][3];        // where the owner stood last
bool g_HasStood[MAXPLAYERS + 1];

/** Pets stand on and walk around what does not move by itself: the map, props and buildings, no players or bots. */
public bool Npc_Ground(int entity, int mask)
{
	if (entity == 0)
		return true;
	if (entity <= MaxClients)
		return false;
	char name[32];
	return GetEntityClassname(entity, name, sizeof name)
		&& (StrContains(name, "func_") == 0 || StrContains(name, "prop_") == 0) && StrContains(name, "respawnroom") == -1;
}

/** A box as wide as a pet's body goes from `from` to `to`; true when it hits something, then `hit` is where. */
static bool Npc_Sweep(const float from[3], const float to[3], float height, float hit[3], bool &inside, float &flat, float wide = NPC_WIDE)
{
	float mins[3], maxs[3];
	maxs[0] = maxs[1] = wide;
	mins[0] = mins[1] = -wide;
	maxs[2] = height;
	Handle trace = TR_TraceHullFilterEx(from, to, mins, maxs, MASK_NPCSOLID, Npc_Ground);
	TR_GetEndPosition(hit, trace);
	inside = TR_StartSolid(trace);
	bool any = inside || TR_DidHit(trace);
	float normal[3];
	TR_GetPlaneNormal(trace, normal);
	flat = normal[2];
	delete trace;
	return any;
}

/** The floor under `pos`, at most `deep` units down, that a pet can stand on. */
bool Npc_Floor(const float pos[3], float deep, float floor[3])
{
	float from[3], to[3], flat;
	bool inside;
	from = pos;
	from[2] += NPC_STEP;
	to = pos;
	to[2] -= deep;
	return Npc_Sweep(from, to, NPC_STEP, floor, inside, flat) && !inside && flat >= 0.7;
}

/**
 * There is room for a pet's body at `pos`. One that is put against a wall counts as in it: when it moves, the engine
 * takes it back to where it was free last, and for a new pet that is the middle of the map (titantf/titan#5491).
 */
static bool Npc_Fits(const float pos[3])
{
	float at[3], hit[3], flat;
	bool inside;
	at = pos;
	at[2] += NPC_STEP; // over the steps and the slope that it stands on
	Npc_Sweep(at, at, NPC_TALL - NPC_STEP, hit, inside, flat, NPC_WIDE + NPC_FREE);
	return !inside;
}

/** A pet can walk straight from `from` to `to`: every step on the way is one that players walk up or down too. */
bool Npc_Walkable(const float from[3], const float to[3])
{
	float at[3], next[3], hit[3], flat;
	bool inside;
	float x = to[0] - from[0], y = to[1] - from[1], length = Space_Length(x, y);
	int steps = RoundToCeil(length / NPC_STEP_LONG);
	at = from;
	for (int i = 0; i < steps; i++)
	{
		at[2] += NPC_STEP;
		next = at;
		next[0] += x / float(steps);
		next[1] += y / float(steps);
		if (Npc_Sweep(at, next, NPC_STEP, hit, inside, flat))
			return false;
		at = next;
		next[2] -= 2.0 * NPC_STEP;
		if (!Npc_Sweep(at, next, NPC_STEP, hit, inside, flat) || inside || flat < 0.7)
			return false;
		at = hit;
	}
	return FloatAbs(at[2] - to[2]) <= NPC_STEP;
}

/**
 * Where the owner's pet goes: where they stand. While they are in the air or swim it is where they last stood; once
 * they are too far from there, or have not stood anywhere yet, the floor under them. False: they do not stand now.
 */
bool Npc_Goal(int client, float goal[3])
{
	GetClientAbsOrigin(client, goal);
	bool stands = (GetEntityFlags(client) & FL_ONGROUND) != 0, known = stands;
	if (!stands)
	{
		float floor[3];
		known = true;
		if ((!g_HasStood[client] || Space_Length(goal[0] - g_Stood[client][0], goal[1] - g_Stood[client][1]) > NPC_FAR)
			&& Npc_Floor(goal, NPC_DROP_FAR, floor))
			goal = floor;
		else if (g_HasStood[client])
			goal = g_Stood[client];
		else
			known = false;
	}
	g_Stood[client] = goal;
	g_HasStood[client] = known;
	return stands;
}

/**
 * A place on the ground for the pet next to `goal`, where its owner stands: on the nav mesh, else on the floor, else
 * where they stand themselves. False when there is no floor at all. The first one from which it can walk back as far
 * as it is long comes before the others: one in a corner cannot get out of its owner when they walk into it (#5491).
 */
bool Npc_GroundNear(int client, int type, const float goal[3], float pos[3])
{
	float near[3], from[3], to[3], back[3], first[3];
	bool found = false;
	CNavArea area = TheNavMesh.GetNavArea(goal, 120.0);
	float least = Space_LeastFor(client, type);
	float rest = SPACE_NORMAL * Space_Grow(least), start = GetRandomFloat(0.0, 2.0 * FLOAT_PI);
	from = goal;
	from[2] += 48.0;
	for (int i = 0; i < 2 * NPC_PLACES; i++)
	{
		float way = start + 2.0 * FLOAT_PI * float(i) / float(NPC_PLACES);
		near = goal;
		near[0] += rest * Cosine(way);
		near[1] += rest * Sine(way);
		if (i < NPC_PLACES)
		{
			CNavArea there = TheNavMesh.GetNavArea(near, 120.0);
			if (there == NULL_AREA)
				there = area;
			if (there == NULL_AREA)
				continue;
			there.GetClosestPointOnArea(near, pos);
		}
		else if (!Npc_Floor(near, NPC_DROP, pos))
			continue;
		if (Space_Length(pos[0] - goal[0], pos[1] - goal[1]) < least || !Npc_Fits(pos))
			continue;
		to = pos;
		to[2] += 48.0;
		if (!Acts_Clear(from, to))
			continue;
		back = pos;
		back[0] += least * Cosine(way);
		back[1] += least * Sine(way);
		if (Npc_Walkable(pos, back))
			return true;
		if (!found)
			first = pos;
		found = true;
	}
	pos = first;
	return found || Npc_Floor(goal, NPC_DROP, pos);
}

/**
 * A NextBot moves 17 times a second, and stays in the stairs when they go up more than one step in that time. Then it
 * is put on the floor above it. `pos` is where it is, and where it is after this.
 */
void Npc_Unsink(INextBot bot, float pos[3])
{
	float from[3], hit[3], flat;
	bool inside;
	from = pos;
	from[2] += 2.0 * NPC_STEP;
	if (Npc_Sweep(from, pos, NPC_STEP, hit, inside, flat) && !inside && flat >= 0.7 && hit[2] - pos[2] > NPC_SUNK)
	{
		pos[2] = hit[2];
		bot.SetPosition(pos); // not TeleportEntity: players would see it jump
	}
}
