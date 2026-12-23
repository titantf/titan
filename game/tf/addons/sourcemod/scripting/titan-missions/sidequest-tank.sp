// titan-missions: the rogue Tank side quest (#1182). MvM only, during a wave:
// a small Tank (stock boss_tank model and tracks) drives a short nav route to
// a marked supply cache. Won when destroyed before the cache; failed when it
// gets there or the clock runs out. It is a prop_dynamic_override we move, not
// a tank_boss: TF2 never counts it as a wave Tank, it has no bomb, cannot
// deploy or end the wave, drops no credits and gives no tank stats. Its health
// is ours (OnTakeDamage blocks the engine's damage and takes it off ours) and
// the boss bar shows it. Quest team players who damage it contribute, and
// those who kill a robot near it. Rules: sidequest-tank-rules.sp.

#define SQ_TANK_MODEL "models/bots/boss_bot/boss_tank.mdl"
#define SQ_TANK_TRACK_L "models/bots/boss_bot/tank_track_L.mdl"
#define SQ_TANK_TRACK_R "models/bots/boss_bot/tank_track_R.mdl"
#define SQ_TANK_CACHE_MODEL "models/items/ammopack_large.mdl"
#define SQ_TANK_BOOM_SOUND "MVM.TankExplodes"
#define SQ_TANK_BOOM_FX "ExplosionCore_buildings"
#define SQ_TANK_SCALE 0.6   // the small Tank
#define SQ_TANK_STEP 0.1    // seconds between two moves
#define SQ_TANK_DELAY 3.0   // it waits this long before it drives off
#define SQ_TANK_TURN 9.0    // most degrees it turns in a step
#define SQ_TANK_PUSH 420.0  // a player in its way is shoved aside this fast
#define SQ_TANK_NEAR 600.0  // a robot killed this close to it helps
#define SQ_TANK_MERGE 0x201 // EF_BONEMERGE | EF_PARENT_ANIMATES: the tracks follow the body

static int s_iSqTankRef = INVALID_ENT_REFERENCE;
static int s_iSqTankTracks[2] = { INVALID_ENT_REFERENCE, INVALID_ENT_REFERENCE };
static int s_iSqTankCache = INVALID_ENT_REFERENCE;
static Handle s_hSqTankTimer;          // the move timer; any other stops itself
static int s_iSqTankHealth;
static int s_iSqTankMost;
static float s_flSqTankPath[SQ_PATH_MAX][3];
static float s_flSqTankSeg[SQ_PATH_MAX]; // length of the segment from point i to i + 1
static int s_iSqTankSegs;
static float s_flSqTankDrive;          // units it drives (the route less SQ_TANK_STOP)
static float s_flSqTankDone;           // units driven
static float s_flSqTankSpeed;
static float s_flSqTankGoAt;           // engine time it drives off
static float s_flSqTankYaw;
static float s_flSqTankHalf;           // half its hit box's side
static float s_flSqTankTop;            // its hit box's roof above its origin
static bool s_bSqTankArrived;

void SideQuestTank_Init()
{
}

void SideQuestTank_OnMapStart()
{
	PrecacheModel(SQ_TANK_MODEL, true);
	PrecacheModel(SQ_TANK_TRACK_L, true);
	PrecacheModel(SQ_TANK_TRACK_R, true);
	PrecacheModel(SQ_TANK_CACHE_MODEL, true);
	PrecacheScriptSound(SQ_TANK_BOOM_SOUND);
	s_iSqTankRef = INVALID_ENT_REFERENCE;
	s_iSqTankTracks[0] = INVALID_ENT_REFERENCE;
	s_iSqTankTracks[1] = INVALID_ENT_REFERENCE;
	s_iSqTankCache = INVALID_ENT_REFERENCE;
	s_hSqTankTimer = null;
	s_iSqTankHealth = 0;
	s_iSqTankSegs = 0;
}

bool SideQuestTank_CanStart()
{
	return QL_IsMvM() && SideQuestMvM_WaveRunning() && Titan_CanSpawnEntity();
}

/** A nav route that fits (SideQuestTank_RouteFits), copied into our own path. */
static bool SideQuestTank_Route()
{
	float from[3];
	float to[3];
	for (int tries = 0; tries < 3; tries++)
	{
		if (!SideQuestZone_FindRoute(from, to, SQ_TANK_ROUTE_MIN) || !SideQuestEscort_BuildPath(from, to)
			|| !SideQuestTank_RouteFits(g_flSqPathLength))
		{
			continue;
		}
		for (int i = 0; i < g_iSqPathCount; i++)
		{
			s_flSqTankPath[i][0] = g_flSqPath[i][0];
			s_flSqTankPath[i][1] = g_flSqPath[i][1];
			s_flSqTankPath[i][2] = g_flSqPath[i][2];
			if (i > 0)
			{
				s_flSqTankSeg[i - 1] = GetVectorDistance(g_flSqPath[i - 1], g_flSqPath[i]);
			}
		}
		s_iSqTankSegs = g_iSqPathCount - 1;
		s_flSqTankDrive = SideQuestTank_DriveLength(g_flSqPathLength);
		SideQuestEscort_Reset();
		return true;
	}
	SideQuestEscort_Reset();
	return false;
}

/** Where it is after `done` units, and the way its segment runs (`dir`, not normalised). */
static void SideQuestTank_PointAt(float done, float pos[3], float dir[3])
{
	float along;
	int seg = SideQuestTank_Segment(s_flSqTankSeg, s_iSqTankSegs, done, along);
	for (int axis = 0; axis < 3; axis++)
	{
		dir[axis] = s_flSqTankPath[seg + 1][axis] - s_flSqTankPath[seg][axis];
		pos[axis] = s_flSqTankPath[seg][axis] + dir[axis] * along;
	}
}

/** A stock prop at `pos` (`solid`: a bounding box, else none); -1 when the server has no room. */
static int SideQuestTank_Prop(const char[] model, const float pos[3], const float ang[3], bool solid)
{
	if (!Titan_CanSpawnEntity())
	{
		return -1;
	}
	int prop = CreateEntityByName("prop_dynamic_override");
	if (prop <= MaxClients)
	{
		return -1;
	}
	DispatchKeyValue(prop, "model", model);
	DispatchKeyValue(prop, "solid", solid ? "2" : "0");
	DispatchKeyValue(prop, "disablereceiveshadows", "1");
	TeleportEntity(prop, pos, ang, NULL_VECTOR);
	if (!DispatchSpawn(prop))
	{
		RemoveEntity(prop);
		return -1;
	}
	return prop;
}

/** The tracks ride on the body (bone merged, so they take its scale too). */
static void SideQuestTank_AddTrack(int tank, int slot, const char[] model, const float pos[3], const float ang[3])
{
	int track = SideQuestTank_Prop(model, pos, ang, false);
	if (track == -1)
	{
		return;
	}
	SetVariantString("!activator");
	AcceptEntityInput(track, "SetParent", tank, track);
	SetEntProp(track, Prop_Send, "m_fEffects", GetEntProp(track, Prop_Send, "m_fEffects") | SQ_TANK_MERGE);
	s_iSqTankTracks[slot] = EntIndexToEntRef(track);
}

/** The Tank at the route's start, facing along it, with its box, its damage hook and its tracks. */
static bool SideQuestTank_Spawn()
{
	float pos[3];
	float dir[3];
	float ang[3];
	SideQuestTank_PointAt(0.0, pos, dir);
	GetVectorAngles(dir, ang);
	ang[0] = 0.0;
	ang[2] = 0.0;
	s_flSqTankYaw = ang[1];
	int tank = SideQuestTank_Prop(SQ_TANK_MODEL, pos, ang, true);
	if (tank == -1)
	{
		return false;
	}
	DispatchKeyValue(tank, "targetname", "titan_sq_tank");
	float mins[3];
	float maxs[3];
	float boxMins[3];
	float boxMaxs[3];
	GetEntPropVector(tank, Prop_Send, "m_vecMins", mins);
	GetEntPropVector(tank, Prop_Send, "m_vecMaxs", maxs);
	s_flSqTankHalf = SideQuestTank_Box(mins, maxs, SQ_TANK_SCALE, boxMins, boxMaxs);
	s_flSqTankTop = boxMaxs[2];
	SetEntPropFloat(tank, Prop_Send, "m_flModelScale", SQ_TANK_SCALE);
	SetEntProp(tank, Prop_Send, "m_nSolidType", 2); // a bounding box: it scales, bullets and rockets hit it
	SetEntPropVector(tank, Prop_Send, "m_vecMins", boxMins);
	SetEntPropVector(tank, Prop_Send, "m_vecMaxs", boxMaxs);
	SetEntProp(tank, Prop_Data, "m_takedamage", 2);
	SetEntityMoveType(tank, MOVETYPE_NOCLIP); // its velocity carries it smoothly between our moves
	SDKHook(tank, SDKHook_OnTakeDamage, SideQuestTank_OnHurt);
	TeleportEntity(tank, pos, ang, NULL_VECTOR);
	s_iSqTankRef = EntIndexToEntRef(tank);
	SideQuestTank_AddTrack(tank, 0, SQ_TANK_TRACK_L, pos, ang);
	SideQuestTank_AddTrack(tank, 1, SQ_TANK_TRACK_R, pos, ang);
	SideQuestTank_Shove(pos); // nobody starts stuck inside it
	return true;
}

bool SideQuestTank_Setup(char[] why, int maxlen)
{
	if (!SideQuestTank_CanStart())
	{
		strcopy(why, maxlen, "no wave is running, or the server has no room for more entities");
		return false;
	}
	if (!SideQuestTank_Route())
	{
		strcopy(why, maxlen, "no drivable route on this map's nav mesh");
		return false;
	}
	SideQuestZone_Set(s_flSqTankPath[s_iSqTankSegs]);
	s_iSqTankMost = SideQuestTank_Health(SideQuest_CountTeam(g_iSqTeam));
	s_iSqTankHealth = s_iSqTankMost;
	s_flSqTankDone = 0.0;
	s_bSqTankArrived = false;
	if (!SideQuestTank_Spawn())
	{
		strcopy(why, maxlen, "the Tank could not be made");
		return false;
	}
	float none[3];
	int cache = SideQuestTank_Prop(SQ_TANK_CACHE_MODEL, g_flSqZone, none, false);
	if (cache != -1)
	{
		SetEntPropFloat(cache, Prop_Send, "m_flModelScale", 2.0);
		s_iSqTankCache = EntIndexToEntRef(cache);
	}
	s_flSqTankSpeed = SideQuestTank_Speed(s_flSqTankDrive, SideQuest_KindSeconds(SQ_KIND_TANK));
	s_flSqTankGoAt = GetGameTime() + SQ_TANK_DELAY;
	g_flSqGoal = s_flSqTankDrive;
	g_flSqProgress = 0.0;
	strcopy(g_sSqGoal, SQ_GOAL_LEN, "Destroy the rogue Tank before it reaches the supply cache");
	s_hSqTankTimer = CreateTimer(SQ_TANK_STEP, SideQuestTank_StepTimer, _, TIMER_REPEAT);
	LogMessage("Team contract tank: %d HP, %.0f units to drive at %.0f u/s", s_iSqTankMost, s_flSqTankDrive, s_flSqTankSpeed);
	return true;
}

/** Engine damage never lands (the prop would break); a quest team player's takes it off our health. */
public Action SideQuestTank_OnHurt(int victim, int &attacker, int &inflictor, float &damage, int &damagetype)
{
	if (g_iSqKind == SQ_KIND_TANK && s_iSqTankHealth > 0 && victim == EntRefToEntIndex(s_iSqTankRef) && attacker >= 1
		&& attacker <= MaxClients && IsClientInGame(attacker) && !g_bSqBot[attacker] && GetClientTeam(attacker) == g_iSqTeam)
	{
		s_iSqTankHealth = SideQuestTank_Hit(s_iSqTankHealth, damage);
		g_bSqContributor[attacker] = true;
	}
	return Plugin_Handled;
}

/** Players (robots too) in its way are shoved aside, as a wave Tank does; riders on its roof stay. */
static void SideQuestTank_Shove(const float pos[3])
{
	float at[3];
	float push[3];
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!IsClientInGame(client) || !IsPlayerAlive(client))
		{
			continue;
		}
		GetClientAbsOrigin(client, at);
		float dx = at[0] - pos[0];
		float dy = at[1] - pos[1];
		if (!SideQuestTank_InWay(dx, dy, at[2] - pos[2], s_flSqTankHalf, s_flSqTankTop))
		{
			continue;
		}
		float flat = SquareRoot(dx * dx + dy * dy);
		if (flat < 1.0)
		{
			dx = Cosine(DegToRad(s_flSqTankYaw + 90.0));
			dy = Sine(DegToRad(s_flSqTankYaw + 90.0));
			flat = 1.0;
		}
		push[0] = dx / flat * SQ_TANK_PUSH;
		push[1] = dy / flat * SQ_TANK_PUSH;
		push[2] = 260.0;
		TeleportEntity(client, NULL_VECTOR, NULL_VECTOR, push);
	}
}

/** Removes an entity we made (by reference) and forgets it. */
static int SideQuestTank_Remove(int ref)
{
	int entity = EntRefToEntIndex(ref);
	if (entity > MaxClients)
	{
		RemoveEntity(entity);
	}
	return INVALID_ENT_REFERENCE;
}

/** Destroyed: TF2's explosion sound and a burst where it stood, and the Tank goes. */
static void SideQuestTank_Blow(int tank)
{
	float pos[3];
	GetEntPropVector(tank, Prop_Data, "m_vecAbsOrigin", pos);
	pos[2] += 40.0;
	EmitGameSoundToAll(SQ_TANK_BOOM_SOUND, SOUND_FROM_WORLD, SND_NOFLAGS, -1, pos);
	if (Titan_CanSpawnEntity())
	{
		int fx = CreateEntityByName("info_particle_system");
		if (fx > MaxClients)
		{
			TeleportEntity(fx, pos, NULL_VECTOR, NULL_VECTOR);
			DispatchKeyValue(fx, "effect_name", SQ_TANK_BOOM_FX);
			DispatchKeyValue(fx, "start_active", "1");
			DispatchSpawn(fx);
			ActivateEntity(fx);
			SetVariantString("OnUser1 !self:Kill::4:1");
			AcceptEntityInput(fx, "AddOutput");
			AcceptEntityInput(fx, "FireUser1");
		}
	}
	s_iSqTankTracks[0] = SideQuestTank_Remove(s_iSqTankTracks[0]);
	s_iSqTankTracks[1] = SideQuestTank_Remove(s_iSqTankTracks[1]);
	s_iSqTankRef = SideQuestTank_Remove(s_iSqTankRef);
	LogMessage("Team contract tank: destroyed %d%% of the way to the cache", SideQuest_Percent(s_flSqTankDone, s_flSqTankDrive));
}

/** Every SQ_TANK_STEP: it drives on along its route (after SQ_TANK_DELAY), or blows up once destroyed. */
public Action SideQuestTank_StepTimer(Handle timer)
{
	if (timer != s_hSqTankTimer || g_iSqKind != SQ_KIND_TANK)
	{
		if (timer == s_hSqTankTimer)
		{
			s_hSqTankTimer = null;
		}
		return Plugin_Stop;
	}
	int tank = EntRefToEntIndex(s_iSqTankRef);
	if (tank <= MaxClients)
	{
		return Plugin_Continue; // gone: the tick ends the quest
	}
	if (s_iSqTankHealth <= 0)
	{
		SideQuestTank_Blow(tank);
		return Plugin_Continue;
	}
	float zero[3];
	if (s_bSqTankArrived || GetGameTime() < s_flSqTankGoAt)
	{
		TeleportEntity(tank, NULL_VECTOR, NULL_VECTOR, zero);
		return Plugin_Continue;
	}
	s_flSqTankDone += s_flSqTankSpeed * SQ_TANK_STEP;
	if (s_flSqTankDone >= s_flSqTankDrive)
	{
		s_flSqTankDone = s_flSqTankDrive;
		s_bSqTankArrived = true;
	}
	float pos[3];
	float dir[3];
	float ang[3];
	SideQuestTank_PointAt(s_flSqTankDone, pos, dir);
	GetVectorAngles(dir, ang);
	float pitch = ang[0] > 180.0 ? ang[0] - 360.0 : ang[0];
	ang[0] = pitch > 20.0 ? 20.0 : (pitch < -20.0 ? -20.0 : pitch);
	s_flSqTankYaw = SideQuestTank_Turn(s_flSqTankYaw, ang[1], SQ_TANK_TURN);
	ang[1] = s_flSqTankYaw;
	ang[2] = 0.0;
	NormalizeVector(dir, dir);
	ScaleVector(dir, s_bSqTankArrived ? 0.0 : s_flSqTankSpeed);
	TeleportEntity(tank, pos, ang, dir);
	SideQuestTank_Shove(pos);
	return Plugin_Continue;
}

int SideQuestTank_Tick(bool timeUp, char[] status, int maxlen, char[] why, int whyLen)
{
	if (s_iSqTankHealth > 0 && EntRefToEntIndex(s_iSqTankRef) <= MaxClients)
	{
		strcopy(why, whyLen, "the rogue Tank was removed");
		return -1;
	}
	g_flSqProgress = s_flSqTankDone;
	SideQuestZone_Ring(s_flSqTankDrive - s_flSqTankDone <= SQ_ZONE_RADIUS * 2.0);
	if (s_iSqTankHealth > 0)
	{
		FormatEx(status, maxlen, "Rogue Tank %d/%d HP, %d%% of the way to the cache%s", s_iSqTankHealth, s_iSqTankMost,
			SideQuest_Percent(s_flSqTankDone, s_flSqTankDrive), GetGameTime() < s_flSqTankGoAt ? " (starting)" : "");
	}
	else
	{
		strcopy(status, maxlen, "Rogue Tank destroyed");
	}
	int result = SideQuestTank_Result(s_iSqTankHealth, s_bSqTankArrived, timeUp);
	if (result < 0)
	{
		strcopy(why, whyLen, s_bSqTankArrived ? "the rogue Tank reached the supply cache" : "the clock ran out");
	}
	return result;
}

void SideQuestTank_Markers()
{
	char text[48];
	float none[3];
	int tank = EntRefToEntIndex(s_iSqTankRef);
	if (tank > MaxClients && s_iSqTankHealth > 0)
	{
		FormatEx(text, sizeof(text), "Rogue Tank: %d HP", s_iSqTankHealth);
		SideQuestHud_Mark(SQ_ANNOTATION_ID + 10, tank, none, text);
	}
	FormatEx(text, sizeof(text), "Supply cache: Tank %d%% there", SideQuest_Percent(s_flSqTankDone, s_flSqTankDrive));
	SideQuestHud_Mark(SQ_ANNOTATION_ID + 3, 0, g_flSqZone, text);
}

/** A robot killed near the Tank (clearing its escort) makes the killer and the assister contributors. */
void SideQuestTank_OnDeath(int victim, int attacker, int assister)
{
	int tank = EntRefToEntIndex(s_iSqTankRef);
	if (tank <= MaxClients || GetClientTeam(victim) != SideQuest_Enemy(g_iSqTeam))
	{
		return;
	}
	float at[3];
	float pos[3];
	GetClientAbsOrigin(victim, at);
	GetEntPropVector(tank, Prop_Data, "m_vecAbsOrigin", pos);
	if (GetVectorDistance(at, pos) <= SQ_TANK_NEAR)
	{
		SideQuestKinds_Credit(victim, attacker, assister);
	}
}

bool SideQuestTank_BarHealth(int &health, int &most, char[] name, int maxlen)
{
	if (s_iSqTankHealth <= 0 || EntRefToEntIndex(s_iSqTankRef) <= MaxClients)
	{
		return false;
	}
	health = s_iSqTankHealth;
	most = s_iSqTankMost;
	strcopy(name, maxlen, "The rogue Tank");
	return true;
}

/** Any end (also of other kinds, and a failed setup): the Tank, its tracks and the cache go; the move timer stops itself. */
void SideQuestTank_End()
{
	s_hSqTankTimer = null;
	int tank = EntRefToEntIndex(s_iSqTankRef);
	if (tank > MaxClients && s_iSqTankMost > 0 && s_iSqTankHealth <= 0)
	{
		SideQuestTank_Blow(tank); // the tick saw it destroyed before the move timer did
	}
	s_iSqTankTracks[0] = SideQuestTank_Remove(s_iSqTankTracks[0]);
	s_iSqTankTracks[1] = SideQuestTank_Remove(s_iSqTankTracks[1]);
	s_iSqTankRef = SideQuestTank_Remove(s_iSqTankRef);
	s_iSqTankCache = SideQuestTank_Remove(s_iSqTankCache);
	s_iSqTankHealth = 0;
	s_iSqTankMost = 0;
	s_iSqTankSegs = 0;
	s_flSqTankDone = 0.0;
	s_bSqTankArrived = false;
}
