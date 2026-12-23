// pets_tf2: pets that walk (titantf/titan#1378). With the CBaseNPC extension and a nav mesh, a ground pet is a
// NextBot ("titan_pet", a CEntityFactory entity derived from CBaseNPC) that finds a path to its owner on the nav
// mesh and walks, runs and jumps along it, playing the pet's idle, walk and jump sequences when its model has
// them. It flies as before (the prop_dynamic in pet.sp) when it cannot walk: no CBaseNPC, no nav mesh, the
// owner is off the mesh, there is no path or it is too long, or pets_nextbot is 0; it walks again once its owner
// is back on the mesh. Changing between the two is quiet: the new entity is made first, then the old one goes.
// Crash #1289: no nav native is called before OnConfigsExecuted has seen this map's mesh loaded (TheNavMesh
// resolved, IsLoaded, areas), and every NPC is looked up again each tick from the checked entity reference.
// Path computations are rationed: NPC_PATHS_PER_TICK for all pets together, each pet at most every NPC_PATH_EVERY.

#define NPC_CLASSNAME       "titan_pet"
#define NPC_NEAR            96.0   // this close: stand and look at the owner
#define NPC_RUN             300.0  // further than this: run, else walk
#define NPC_FAR             1024.0 // further than this: next to the owner again, as the flying pets
#define NPC_STUCK           2.0    // seconds stuck before it is put next to the owner
#define NPC_PATH_MAX        2048.0 // a longer path counts as none: fly
#define NPC_PATHS_PER_TICK  2      // path computations and walk tries for all pets in one tick
#define NPC_PATH_EVERY      0.75   // seconds between one pet's path computations
#define NPC_PATH_FAILS      3      // failed paths in a row before the pet flies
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
PathFollower g_Path[MAXPLAYERS + 1];
float g_NextPath[MAXPLAYERS + 1];
float g_NextSwap[MAXPLAYERS + 1];
int g_PathFails[MAXPLAYERS + 1];
bool g_WalkLogged;                       // this map's walk line is written
float g_WalkUnits;                       // walked by all pets on this map, until the line
float g_WalkFrom[MAXPLAYERS + 1][3];     // where the pet was on the tick before
int g_WalkPuts;                          // times a walking pet was put next to its owner (far or stuck)
int g_WalkFlies;                         // times a walking pet changed to flying

/** OnMapStart and OnMapEnd: no nav native until OnConfigsExecuted has checked this map's mesh (#1289). */
void Npc_MapReset()
{
	g_NavReady = false;
	g_WalkLogged = false;
	g_WalkUnits = 0.0;
	g_WalkPuts = 0;
	g_WalkFlies = 0;
}

/**
 * OnConfigsExecuted (after the engine loaded the map's nav mesh; also on a late load): checks CBaseNPC and the
 * mesh, makes the entity factory once, and logs the one load line.
 */
void Npc_MapReady()
{
	g_NavReady = false;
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

/** OnPluginEnd, after the pets are gone: frees the path followers. */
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

/** This pet type walks on this map now (it is not one that flies above its owner, pets.cfg height_type 2). */
bool Npc_CanWalk(int type)
{
	return g_NavReady && g_FactoryOk && g_cvNextbot.BoolValue && g_Pet[type].height != HEIGHT_CUSTOM;
}

/** A point on the nav area under the owner, near them; false when the owner is not over the nav mesh. */
bool Npc_GroundNear(int client, float pos[3])
{
	float owner[3], near[3];
	GetClientAbsOrigin(client, owner);
	CNavArea area = TheNavMesh.GetNavArea(owner, 120.0);
	if (area == NULL_AREA)
		return false;
	near = owner;
	OffsetLocation(near);
	area.GetClosestPointOnArea(near, pos);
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

/** Path traces that look for actors see only players. */
public bool PetPath_OnlyActors(int entity, int contentsMask, int desiredcollisiongroup)
{
	return entity > 0 && entity <= MaxClients;
}

/**
 * A walking pet on the nav mesh near the owner, its position in `pos`; -1 when it cannot walk here (then the
 * caller makes the flying one) or there is no room (#909).
 */
int Npc_SpawnNear(int client, int type, float pos[3])
{
	if (!Npc_CanWalk(type) || !Npc_GroundNear(client, pos))
		return -1;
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

	float mins[3] = { -10.0, -10.0, 0.0 }, maxs[3] = { 10.0, 10.0, 30.0 };
	npc.SetBodyMins(mins);
	npc.SetBodyMaxs(maxs);
	npc.flStepSize = 18.0;
	npc.flGravity = 800.0;
	npc.flAcceleration = 2000.0;
	npc.flJumpHeight = 72.0;
	npc.flDeathDropHeight = 400.0;
	npc.flWalkSpeed = 200.0;
	npc.flRunSpeed = 450.0;
	npc.flMaxYawRate = 720.0;

	// Cosmetic: not solid (players pass through it), no damage, on its owner's team and marked no-target.
	SetEntityCollisionGroup(pet, PET_COLLISION_DEBRIS_TRIGGER);
	SetEntProp(pet, Prop_Send, "m_usSolidFlags", GetEntProp(pet, Prop_Send, "m_usSolidFlags") | PET_FSOLID_NOT_SOLID);
	SetEntProp(pet, Prop_Data, "m_takedamage", 0);
	SetEntProp(pet, Prop_Send, "m_iTeamNum", GetClientTeam(client));
	SetEntityFlags(pet, GetEntityFlags(pet) | FL_NPC | FL_NOTARGET);

	CBaseAnimating anim = view_as<CBaseAnimating>(pet);
	g_Seq[client][STATE_NONE] = -1;
	g_Seq[client][STATE_IDLE] = g_Pet[type].animIdle[0] != '\0' ? anim.LookupSequence(g_Pet[type].animIdle) : -1;
	g_Seq[client][STATE_WALKING] = g_Pet[type].animWalk[0] != '\0' ? anim.LookupSequence(g_Pet[type].animWalk) : -1;
	g_Seq[client][STATE_JUMPING] = g_Pet[type].animJump[0] != '\0' ? anim.LookupSequence(g_Pet[type].animJump) : -1;

	Npc_Path(client).Invalidate(); // the last pet's path, maybe from the last map: never followed
	g_NextPath[client] = 0.0;
	g_PathFails[client] = 0;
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
	AcceptEntityInput(old, "Kill");
	g_PetRef[client] = EntIndexToEntRef(pet);
	if (!walk)
		g_WalkFlies++;
	g_Walk[client] = walk;
	g_State[client] = STATE_NONE;
	g_NextSwap[client] = GetGameTime() + NPC_SWAP_COOLDOWN;
	PetLook(client, type, pet);
	if (!walk)
		Move_Start(client, pet);
	return true;
}

/** From the flying pet's think: about once a second, walk again when the owner is over the nav mesh. */
bool Npc_TryWalk(int client, int pet, int type)
{
	float now = GetGameTime();
	if (!Npc_CanWalk(type) || now < g_NextSwap[client] || g_PathBudget >= NPC_PATHS_PER_TICK)
		return false;
	g_PathBudget++;
	g_NextSwap[client] = now + NPC_TRY_EVERY;
	return Npc_Swap(client, pet, type, true);
}

/** The walking pet's move for this tick (PetThink calls it in place of the flying move). */
void Npc_Think(int client, int pet, int type)
{
	CBaseNPC npc = INVALID_NPC;
	if (Npc_CanWalk(type))
		npc = TheNPCs.FindNPCByEntIndex(pet);
	if (npc == INVALID_NPC)
	{
		Npc_Swap(client, pet, type, false); // map ending, pets_nextbot 0, or no longer an NPC: fly
		return;
	}
	INextBot bot = npc.GetBot();
	NextBotGroundLocomotion loco = npc.GetLocomotion();
	PathFollower path = Npc_Path(client);

	float pos[3], ang[3], owner[3];
	GetEntPropVector(pet, Prop_Data, "m_vecOrigin", pos);
	GetClientAbsOrigin(client, owner);
	float dist = GetVectorDistance(pos, owner);

	if (dist > NPC_FAR || (loco.IsStuck() && loco.GetStuckDuration() > NPC_STUCK))
	{
		if (!Npc_GroundNear(client, pos))
		{
			Npc_Swap(client, pet, type, false); // far or stuck and the owner is off the mesh: fly to them
			return;
		}
		float still[3];
		TeleportEntity(pet, pos, NULL_VECTOR, still);
		loco.SetVelocity(still);
		loco.ClearStuckStatus("pets_tf2: next to the owner");
		path.Invalidate();
		g_WalkPuts++;
		g_NextPath[client] = 0.0;
		dist = GetVectorDistance(pos, owner);
	}

	if (dist <= NPC_NEAR)
		loco.FaceTowards(owner);
	else
	{
		float now = GetGameTime();
		if (now >= g_NextPath[client] && g_PathBudget < NPC_PATHS_PER_TICK)
		{
			g_PathBudget++;
			g_NextPath[client] = now + NPC_PATH_EVERY;
			if (path.ComputeToTarget(bot, client, NPC_PATH_MAX, false))
				g_PathFails[client] = 0;
			else if (++g_PathFails[client] >= NPC_PATH_FAILS)
			{
				Npc_Swap(client, pet, type, false); // no path to the owner, or a too long one: fly
				return;
			}
		}
		if (dist > NPC_RUN)
			loco.Run();
		else
			loco.Walk();
		if (path.IsValid())
			path.Update(bot);
	}

	if (!loco.IsOnGround() || loco.IsClimbingOrJumping())
		SetPetState(client, pet, type, STATE_JUMPING);
	else if (loco.GetGroundSpeed() > 10.0)
	{
		SetPetState(client, pet, type, STATE_WALKING);
		Npc_LogWalk(client, pos);
	}
	else
		SetPetState(client, pet, type, STATE_IDLE);
	g_WalkFrom[client] = pos;

	GetEntPropVector(pet, Prop_Data, "m_angRotation", ang);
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
	LogMessage("[pets] walking: %.0f units on the ground so far, walk animation %s, put next to the owner %d times, changed to flying %d times (once per map)",
		g_WalkUnits, g_Seq[client][STATE_WALKING] >= 0 ? "yes" : "no", g_WalkPuts, g_WalkFlies);
}

/** SetPetState for a walking pet: its sequence, when the model has one for `status`. */
void Npc_Sequence(int client, int pet, int status)
{
	int seq = g_Seq[client][status];
	if (seq < 0)
		return;
	view_as<CBaseAnimating>(pet).ResetSequence(seq);
	SetEntPropFloat(pet, Prop_Send, "m_flPlaybackRate", 1.0);
}

/** ForgetPet: the next pet starts flying unless Npc_SpawnNear makes it walk. */
void Npc_Forget(int client)
{
	g_Walk[client] = false;
	g_NextSwap[client] = 0.0;
	g_PathFails[client] = 0;
}
