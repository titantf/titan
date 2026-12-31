// pets_tf2: pets that walk (titantf/titan#1378). With the CBaseNPC extension and a nav mesh, a ground pet is a
// NextBot ("titan_pet", a CEntityFactory entity derived from CBaseNPC) that finds a path to its owner on the nav
// mesh and walks, runs and jumps along it, playing the pet's idle, walk and jump sequences when its model has
// them. It flies (the prop_dynamic in pet.sp) only when it can never walk here: no CBaseNPC, no nav mesh, a type
// that flies by nature or is too big for a path, or pets_nextbot is 0. The log says why a walking one changed.
// It goes to where its owner stands. While they are in the air (a rocket jump) that is where they last stood, so it
// stays on the ground. Too far, stuck or without a path it is put on the ground next to them, never flown there.
// On stairs it only walks: NextBots look 50 units ahead for things to avoid and take the higher steps for a wall, so
// that is off while a pet follows its path, and it jumps only on a ledge that it cannot walk up (Npc_Climb).
// A pet keeps a distance that fits its size and steps aside when its owner walks into it (space.sp, #1861). How fast
// it goes, where it stops and when it starts again is in walk-pace.sp (#2023).
// Crash #1289: no nav native is called before OnConfigsExecuted has seen this map's mesh loaded (TheNavMesh
// resolved, IsLoaded, areas), and every NPC is looked up again each tick from the checked entity reference.
// What players see of it as it goes, its legs, height, front and hops, is in walk-look.sp (#2011).
// Path computations are rationed: NPC_PATHS_PER_TICK for all pets together, each pet at most every NPC_PATH_EVERY.

#define NPC_CLASSNAME       "titan_pet"
#define NPC_JUMP            72.0
#define NPC_EAT_HOP         12.0   // the little hop of a pet that eats without an animation for it
#define NPC_EAT_FOR         2.0    // seconds of an eating animation
#define NPC_REACH_MOST      256.0  // a pet that reaches further does not fit on a path: it moves as a flying one
#define NPC_SAME            64.0   // put next to an owner who is this close to where they were then: not again
#define NPC_CLOSE           128.0  // but only when it is no further than this from where it would stand
#define NPC_PATH_MAX        2048.0 // a longer path counts as none
#define NPC_PATHS_PER_TICK  2      // path computations and walk tries for all pets in one tick
#define NPC_PATH_EVERY      0.75   // seconds between one pet's path computations
#define NPC_PATH_FAILS      3      // failed paths in a row before it is put next to the owner
#define NPC_STRAIGHT        384.0  // it walks straight to an owner this close when nothing is between, not by its path
#define NPC_TRY_EVERY       1.0    // seconds between a flying pet's tries to walk
#define NPC_SWAP_COOLDOWN   5.0    // seconds after changing between walking and flying
#define NPC_LOG_UNITS       2000.0 // after this much walking: one log line per map that pets walk
#define PET_COLLISION_DEBRIS_TRIGGER 2      // COLLISION_GROUP_DEBRIS_TRIGGER: players walk through it
#define PET_FSOLID_NOT_SOLID         0x0004 // FSOLID_NOT_SOLID

bool g_NpcLoaded;     // CBaseNPC runs and has every native in g_NpcNatives (checked each map)
bool g_NavReady;      // this map's nav mesh is loaded and has areas (from OnConfigsExecuted until OnMapEnd)
bool g_FactoryTried;  // the factory is made once; a native error there must not repeat every map
bool g_FactoryOk;
CEntityFactory g_Factory;
int g_PathBudget;
int g_Seq[MAXPLAYERS + 1][4]; // sequence per STATE_*, -1 when the model does not have it
float g_NextSwap[MAXPLAYERS + 1];
bool g_NpcStands[MAXPLAYERS + 1];        // near enough to its owner, until they are far enough away
bool g_WalkLogged;                       // this map's walk line is written
float g_WalkUnits;                       // walked by all pets on this map, until the line
float g_WalkFrom[MAXPLAYERS + 1][3];     // where the pet was on the tick before
int g_WalkPuts;                          // times a walking pet was put next to its owner (far or stuck)
float g_EatUntil[MAXPLAYERS + 1];        // its eating animation plays until then, unless it walks
int g_WalkFlies;                         // times a walking pet changed to flying
float g_PutFor[MAXPLAYERS + 1][3];       // where the owner was when it was last put next to them
bool g_HasPut[MAXPLAYERS + 1];
bool g_Waits[MAXPLAYERS + 1];            // it can come no closer to its owner until they move
bool g_NoRoomLogged[MAXPLAYERS + 1];

/** OnMapStart and OnMapEnd: no nav native until OnConfigsExecuted has checked this map's mesh (#1289). */
void Npc_MapReset()
{
	g_NavReady = false;
	g_WalkLogged = false;
	g_WalkUnits = 0.0;
	g_WalkPuts = 0;
	g_WalkFlies = 0;
	g_WalkJumps = 0;
}

/**
 * OnConfigsExecuted (after the engine loaded the map's nav mesh; also on a late load): checks CBaseNPC and the
 * mesh, makes the entity factory once, and logs the one load line.
 */
void Npc_MapReady()
{
	g_NavReady = false;
	g_cvAvoiding = FindConVar("nb_allow_avoiding");
	int status = GetExtensionFileStatus("cbasenpc.ext"); // 1 running, -2 not there, else an error
	g_NpcLoaded = status == 1 && Npc_NativesBound();

	char ext[16], nav[32];
	if (status == 1)
		strcopy(ext, sizeof ext, g_NpcLoaded ? "loaded" : "outdated");
	else
		strcopy(ext, sizeof ext, status == -2 ? "missing" : "error");
	strcopy(nav, sizeof nav, "n/a");

	if (g_NpcLoaded)
	{
		if (TheNavMesh.Address == Address_Null) // an unpatched build that did not find TheNavMesh (#1289)
			strcopy(nav, sizeof nav, "unresolved");
		else if (!TheNavMesh.IsLoaded())
			strcopy(nav, sizeof nav, "not loaded");
		else
		{
			int areas = TheNavMesh.GetNavAreaCount();
			g_NavReady = areas > 0;
			if (g_NavReady)
				FormatEx(nav, sizeof nav, "%d areas", areas);
			else
				strcopy(nav, sizeof nav, "none");
		}
		if (g_NavReady && !g_FactoryTried)
		{
			g_FactoryTried = true;
			g_Factory = new CEntityFactory(NPC_CLASSNAME);
			g_Factory.DeriveFromNPC();
			g_Factory.Install();
			g_FactoryOk = true;
		}
	}
	bool nextbot = g_NavReady && g_FactoryOk && g_cvNextbot.BoolValue;
	LogMessage("[pets] loaded v%s, mode %s (cbasenpc=%s, navmesh=%s)", TITAN_VERSION, nextbot ? "nextbot" : "fallback", ext, nav);
}

/** OnGameFrame: a new tick's ration of path computations. */
void Npc_Frame()
{
	g_PathBudget = 0;
}

/** This pet comes from the CBaseNPC factory (walking, or changed from walking to flying). */
bool Npc_Owns(int pet)
{
	char name[32];
	return GetEntityClassname(pet, name, sizeof name) && StrEqual(name, NPC_CLASSNAME);
}

/** OnPluginEnd: frees the path followers. The extension removes the pets of g_Factory after this. */
void Npc_PluginEnd()
{
	if (!g_NpcLoaded)
		return;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (g_Path[i] != NULL_PET_PATH)
		{
			g_Path[i].Destroy();
			g_Path[i] = NULL_PET_PATH;
		}
	}
}

/** This pet type walks on this map now: not one that flies above its owner (height_type 2), does things (acts.sp),
    has its feet elsewhere in its model or is too big for a path. */
bool Npc_CanWalk(int client, int type)
{
	return g_NavReady && g_FactoryOk && g_cvNextbot.BoolValue && g_Pet[type].height != HEIGHT_CUSTOM && !g_Pet[type].hasFeet
		&& !Acts_Flies(type) && Space_PetReach(type) * Pet_Size(client) <= NPC_REACH_MOST;
}

/** Why a pet of this type does not walk here now; what Npc_CanWalk checks, in words for the log. */
static void Npc_WhyNot(int client, int type, char[] why, int maxlength)
{
	if (!g_NavReady || !g_FactoryOk)
		strcopy(why, maxlength, "no nav mesh on this map now");
	else if (!g_cvNextbot.BoolValue)
		strcopy(why, maxlength, "pets_nextbot is 0");
	else if (g_Pet[type].height == HEIGHT_CUSTOM || g_Pet[type].hasFeet || Acts_Flies(type))
		strcopy(why, maxlength, "this pet flies by nature");
	else if (Space_PetReach(type) * Pet_Size(client) > NPC_REACH_MOST)
		strcopy(why, maxlength, "too big for a path");
	else
		strcopy(why, maxlength, "its walking entity is gone");
}

/**
 * A walking pet on the nav mesh near the owner, its position in `pos`; -1 when it cannot walk here (then the
 * caller makes the flying one) or there is no room (#909).
 */
int Npc_SpawnNear(int client, int type, float pos[3])
{
	if (!Npc_CanWalk(client, type))
		return -1;
	float goal[3];
	Npc_Goal(client, goal);
	if (!Npc_GroundNear(client, type, goal, pos))
	{
		if (!g_NoRoomLogged[client])
			LogMessage("[pets] %N's %s flies for now: no ground under its owner", client, g_Pet[type].name);
		g_NoRoomLogged[client] = true;
		return -1;
	}
	int pet = NewPet(type, NPC_CLASSNAME, pos);
	if (pet == -1)
		return -1;
	CBaseNPC npc = TheNPCs.FindNPCByEntIndex(pet);
	if (npc == INVALID_NPC)
	{
		RemoveEntity(pet);
		return -1;
	}
	ActivateEntity(pet);

	float mins[3] = { -NPC_WIDE, -NPC_WIDE, 0.0 }, maxs[3] = { NPC_WIDE, NPC_WIDE, NPC_TALL };
	npc.SetBodyMins(mins);
	npc.SetBodyMaxs(maxs);
	npc.flStepSize = NPC_STEP;
	npc.flGravity = NPC_GRAVITY;
	npc.flAcceleration = 2000.0;
	npc.flJumpHeight = NPC_JUMP;
	npc.flDeathDropHeight = 400.0;
	npc.flWalkSpeed = 200.0;
	npc.flRunSpeed = 450.0;
	npc.flMaxYawRate = 720.0;
	view_as<CBaseNPC_Locomotion>(npc.GetLocomotion()).SetCallback(LocomotionCallback_ClimbUpToLedge, Npc_Climb);

	// Cosmetic: not solid (players pass through it), no damage, on its owner's team and marked no-target.
	SetEntityCollisionGroup(pet, PET_COLLISION_DEBRIS_TRIGGER);
	SetEntProp(pet, Prop_Send, "m_usSolidFlags", GetEntProp(pet, Prop_Send, "m_usSolidFlags") | PET_FSOLID_NOT_SOLID);
	SetEntProp(pet, Prop_Data, "m_takedamage", 0);
	SetEntProp(pet, Prop_Send, "m_iTeamNum", Copy_Team(client));
	SetEntityFlags(pet, GetEntityFlags(pet) | FL_NPC | FL_NOTARGET);

	CBaseAnimating anim = view_as<CBaseAnimating>(pet);
	g_Seq[client][STATE_NONE] = -1;
	g_Seq[client][STATE_IDLE] = g_Pet[type].animIdle[0] != '\0' ? anim.LookupSequence(g_Pet[type].animIdle) : -1;
	g_Seq[client][STATE_WALKING] = g_Pet[type].animWalk[0] != '\0' ? anim.LookupSequence(g_Pet[type].animWalk) : -1;
	g_Seq[client][STATE_JUMPING] = g_Pet[type].animJump[0] != '\0' ? anim.LookupSequence(g_Pet[type].animJump) : -1;

	Npc_Fresh(client, pos);
	Look_Start(client, pet, pos);
	g_NpcStands[client] = false;
	g_NoRoomLogged[client] = false;
	return pet;
}

/**
 * Replaces the pet entity by a walking (`walk`) or flying one, quietly (no chat, sound or effect), keeping its
 * particle. False when the new one could not be made; the old one then stays.
 */
bool Npc_Swap(int client, int old, int type, bool walk)
{
	float pos[3];
	int pet;
	if (walk)
		pet = Npc_SpawnNear(client, type, pos);
	else
	{
		GetEntPropVector(old, Prop_Data, "m_vecOrigin", pos);
		pet = NewPet(type, "prop_dynamic_override", pos);
	}
	if (pet == -1)
		return false;
	Hats_Move(client, pet); // before the old one goes, and what is on it too
	AcceptEntityInput(old, "Kill");
	g_PetRef[client] = EntIndexToEntRef(pet);
	if (!walk)
	{
		char why[48];
		Npc_WhyNot(client, type, why, sizeof why);
		LogMessage("[pets] %N's %s changed from walking to flying: %s", client, g_Pet[type].name, why);
		g_WalkFlies++;
	}
	g_Walk[client] = walk;
	g_State[client] = STATE_NONE;
	g_NextSwap[client] = GetGameTime() + NPC_SWAP_COOLDOWN;
	PetLook(client, type, pet);
	if (!walk)
		Move_Start(client, pet);
	return true;
}

/** From the flying pet's think: about once a second, walk when it can. */
bool Npc_TryWalk(int client, int pet, int type)
{
	float now = GetGameTime();
	if (!Npc_CanWalk(client, type) || now < g_NextSwap[client] || g_PathBudget >= NPC_PATHS_PER_TICK)
		return false;
	g_PathBudget++;
	g_NextSwap[client] = now + NPC_TRY_EVERY;
	return Npc_Swap(client, pet, type, true);
}

/** The walking pet's move for this tick (PetThink calls it in place of the flying move). */
void Npc_Think(int client, int pet, int type)
{
	CBaseNPC npc = INVALID_NPC;
	if (Npc_CanWalk(client, type))
		npc = TheNPCs.FindNPCByEntIndex(pet);
	if (npc == INVALID_NPC)
	{
		Npc_Swap(client, pet, type, false); // map ending, pets_nextbot 0, or no longer an NPC: fly
		return;
	}
	NextBotGroundLocomotion loco = npc.GetLocomotion();

	Look_Drop(client, pet);
	float pos[3], ang[3], owner[3], goal[3], vel[3], ownerVel[3];
	GetEntPropVector(pet, Prop_Data, "m_vecOrigin", pos);
	if (loco.IsOnGround() && !loco.IsClimbingOrJumping() && (!g_NpcStands[client] || GetVectorDistance(pos, g_WalkFrom[client]) > 0.1))
		Npc_Unsink(npc.GetBot(), pos);
	GetClientAbsOrigin(client, owner);
	GetEntPropVector(client, Prop_Data, "m_vecAbsVelocity", ownerVel);
	loco.GetVelocity(vel);
	bool stands = Npc_Goal(client, goal);
	float dist = GetVectorDistance(pos, goal), away = Pace_Away(pos, goal), least = Space_LeastFor(client, type);
	float further = SPACE_NORMAL * (Space_Grow(least) - 1.0); // than a pet of normal size
	float rest = WALK_REST + further, start = WALK_START * Mood_Start(Pet_Mood(client)) + further;
	float leaves = stands ? Walk_Leaves(pos, goal, ownerVel) : 0.0;
	bool far = dist > NPC_FAR + further;
	if (far || GetVectorDistance(goal, g_PutFor[client]) >= NPC_SAME)
		g_Waits[client] = false;
	g_Came[client] = leaves < WALK_LEAVES && (g_Came[client] || away <= rest + WALK_THERE);
	bool wasThere = g_NpcStands[client], came = g_Came[client] && g_Straight[client] && away <= start;
	g_NpcStands[client] = Walk_Stands(wasThere, away, rest, start, leaves, Space_Length(vel[0], vel[1]), came) || g_Waits[client];
	if (wasThere && !g_NpcStands[client])
		Npc_Fresh(client, pos); // it stood: its time to get somewhere starts now

	if (far || (!g_NpcStands[client] && (g_PathFails[client] >= NPC_PATH_FAILS || Npc_Stuck(client, pos, loco))))
	{
		if (g_HasPut[client] && dist <= rest + NPC_CLOSE && GetVectorDistance(goal, g_PutFor[client]) < NPC_SAME)
		{
			g_Waits[client] = true;
			g_NpcStands[client] = true;
		}
		else if (Npc_GroundNear(client, type, goal, pos))
		{
			float still[3];
			TeleportEntity(pet, pos, NULL_VECTOR, still);
			loco.SetVelocity(still);
			loco.ClearStuckStatus("pets_tf2: next to the owner");
			Npc_Fresh(client, pos);
			g_PutFor[client] = goal;
			g_HasPut[client] = true;
			g_WalkPuts++;
			away = Pace_Away(pos, goal);
			g_NpcStands[client] = away <= start;
		}
		else
			Npc_Fresh(client, pos); // no ground there: it walks on and tries again
	}

	// By its path there may be a wall between them: it only makes room where they can meet.
	if ((g_NpcStands[client] || g_Straight[client]) && Pace_Aside(client, npc, loco, pos, owner, ownerVel, least))
	{
		g_NpcStands[client] = away <= start; // and there it stays
		g_StuckTime[client] = GetGameTime();
	}
	else if (g_NpcStands[client])
		Pace_Stand(client, npc, loco, pet, pos, owner);
	else
		Pace_Go(client, npc, loco, pos, goal, came ? 0.0 : away - rest - leaves * WALK_KEEPS, leaves, Space_Length(ownerVel[0], ownerVel[1]), stands);

	if (!loco.IsOnGround() || loco.IsClimbingOrJumping())
		SetPetState(client, pet, type, STATE_JUMPING);
	else if (loco.GetGroundSpeed() > 10.0)
	{
		SetPetState(client, pet, type, STATE_WALKING);
		Npc_LogWalk(client, pos);
	}
	else if (GetGameTime() >= g_EatUntil[client])
		SetPetState(client, pet, type, STATE_IDLE);
	g_WalkFrom[client] = pos;

	Look_Think(client, pet, type, loco.GetGroundSpeed(), pos, ang);
	MoveParticle(client, pos, ang);
}

/** One line per map once pets have walked NPC_LOG_UNITS on the ground: the proof in the log that they do (#1378). */
void Npc_LogWalk(int client, const float pos[3])
{
	if (g_WalkLogged)
		return;
	float step = GetVectorDistance(pos, g_WalkFrom[client]);
	if (step > 64.0) // it was put somewhere, not walking
		return;
	g_WalkUnits += step;
	if (g_WalkUnits < NPC_LOG_UNITS)
		return;
	g_WalkLogged = true;
	LogMessage("[pets] walking: %.0f units on the ground so far, walk animation %s, put next to the owner %d times, %d jumps on a ledge, changed to flying %d times (once per map)",
		g_WalkUnits, g_Seq[client][STATE_WALKING] >= 0 ? "yes" : "no", g_WalkPuts, g_WalkJumps, g_WalkFlies);
}

/** SetPetState for a walking pet: its sequence, when the model has one for `status`. */
void Npc_Sequence(int client, int pet, int status)
{
	int seq = g_Seq[client][status];
	if (seq < 0)
		return;
	view_as<CBaseAnimating>(pet).ResetSequence(seq);
	SetEntPropFloat(pet, Prop_Send, "m_flPlaybackRate", 1.0);
	Look_Plays(client);
}

/** ForgetPet: the next pet starts flying unless Npc_SpawnNear makes it walk. */
void Npc_Forget(int client)
{
	g_Walk[client] = false;
	g_NextSwap[client] = 0.0;
	g_PathFails[client] = 0;
	g_EatUntil[client] = 0.0;
	g_HasStood[client] = false;
	g_HasPut[client] = false;
	g_Waits[client] = false;
	g_NoRoomLogged[client] = false;
}

/** A walking pet got food: its eating animation where it stands, or one little hop. */
void Npc_Eat(int client, int pet, int type)
{
	CBaseAnimating anim = view_as<CBaseAnimating>(pet);
	int seq = g_Pet[type].animEat[0] != '\0' ? anim.LookupSequence(g_Pet[type].animEat) : -1;
	if (seq >= 0)
	{
		anim.ResetSequence(seq);
		SetEntPropFloat(pet, Prop_Send, "m_flPlaybackRate", 1.0);
		Look_Plays(client);
		g_State[client] = STATE_NONE;
		g_EatUntil[client] = GetGameTime() + NPC_EAT_FOR;
		return;
	}
	CBaseNPC npc = TheNPCs.FindNPCByEntIndex(pet);
	if (npc == INVALID_NPC || GetFeatureStatus(FeatureType_Native, "ILocomotion.Jump") != FeatureStatus_Available)
		return;
	NextBotGroundLocomotion loco = npc.GetLocomotion();
	if (!loco.IsOnGround() || loco.IsClimbingOrJumping())
		return;
	npc.flJumpHeight = NPC_EAT_HOP;
	loco.Jump();
	npc.flJumpHeight = NPC_JUMP;
}
