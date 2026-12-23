// titan-missions: destroy the nest (#1181, Renown's second batch, item 2).
// MvM only for now, while a wave runs. A robot Engineer (a fake client on the
// robots' team in TF2's own robot Engineer model) stands at a hidden nav spot
// with a teleporter exit and a sentry: TF2's own buildings, placed by the
// plugin like a map's own buildings (no builder), so they stay when the
// Engineer falls. The teleporter is marked for everyone.
//   won     the teleporter is destroyed before the clock runs out
//   failed  the clock (titan_sidequests_nest_seconds) runs out: a giant comes
//           out of the teleporter (a living wave robot of a class TF2 has a
//           giant of becomes that giant, on the nest)
// Hidden: of a few spots from include/titan/spots.inc far from the defenders,
// the first no living defender can see, else the one farthest from them.
// The Engineer, the buildings and the particle go when the quest ends (won,
// failed, round end, map end, unload). The giant: sidequest-nest-giant.sp.
// Kept out of TF2's wave count: the Engineer is no populator robot, so the
// wave ends without it; it is g_bSqBot (the side quest's robot counts and last
// robot markers skip it); a lethal hit kicks it instead of killing it, so TF2
// takes nothing off the wave bar (a dead robot counts down its class icon);
// and the quest ends with the wave, so nothing of the nest stays between waves.

#define SQ_NEST_SPOTS 6
#define SQ_NEST_PLAYER_CLEAR 900.0 // spots at least this far from a living defender (robots do not count)
#define SQ_NEST_ENGINEER "models/bots/engineer/bot_engineer.mdl"
#define SQ_NEST_PARTICLE "teleporter_mvm_bot_persist"
#define SQ_NEST_FALL_PARTICLE "ExplosionCore_MidAir" // where the kicked Engineer stood
#define SQ_NEST_SOUND "MVM.Robot_Teleporter_Deliver"
#define SQ_NEST_GIANT_SCALE 1.75

static int s_iSqNestEngineer;      // userid of the robot Engineer
static int s_iSqNestTeleporter = INVALID_ENT_REFERENCE;
static int s_iSqNestSentry = INVALID_ENT_REFERENCE;
static int s_iSqNestParticle = INVALID_ENT_REFERENCE;
static int s_iSqNestMost;          // the teleporter's max health once it is built
static bool s_bSqNestSettled;      // the teleporter is built and its health set
static float s_flSqNestSpot[3];

void SideQuestNest_Init()
{
	g_cvSqKindSeconds[SQ_KIND_NEST] = CreateConVar("titan_sidequests_nest_seconds", "90", "Seconds to destroy the nest's teleporter before a giant comes out (0: titan_sidequests_seconds).", _, true, 0.0, true, 1800.0);
	HookEvent("object_destroyed", SideQuestNest_OnObjectDestroyed);
}

/** An MvM wave is running (not between waves, not in setup). */
static bool SideQuestNest_WaveRunning()
{
	return Titan_IsMvM() && SideQuestMvM_WaveRunning();
}

/** Destroy the nest could start now: MvM, a wave running, a free slot, room for the buildings. */
bool SideQuestNest_CanStart()
{
	return SideQuestNest_WaveRunning() && GetClientCount(false) + 1 < MaxClients && Titan_EntityRoom();
}

/** Traces see through players: only the map and its entities block a view or a hull. */
public bool SideQuestNest_NotPlayers(int entity, int contentsMask, any data)
{
	return entity == 0 || entity > MaxClients;
}

/** Can a living defender see `spot`? `nearest` gets the distance to the nearest one. */
static bool SideQuestNest_Seen(const float spot[3], float &nearest)
{
	bool seen = false;
	nearest = 999999.0;
	float target[3];
	target[0] = spot[0];
	target[1] = spot[1];
	target[2] = spot[2] + 40.0;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!SideQuest_IsLiving(client, g_iSqTeam) || IsFakeClient(client))
		{
			continue;
		}
		float eye[3];
		GetClientEyePosition(client, eye);
		float distance = GetVectorDistance(eye, target);
		nearest = distance < nearest ? distance : nearest;
		TR_TraceRayFilter(eye, target, MASK_VISIBLE, RayType_EndPoint, SideQuestNest_NotPlayers);
		if (TR_GetFraction() >= 1.0)
		{
			seen = true;
		}
	}
	return seen;
}

/** A hidden spot far from the defenders; false when the map has none. */
static bool SideQuestNest_FindSpot(float out[3])
{
	TitanSpotOptions opt;
	opt.Init();
	opt.count = SQ_NEST_SPOTS;
	opt.playerClear = SQ_NEST_PLAYER_CLEAR;
	opt.side = TitanSpotSide_Any;
	float spots[SQ_NEST_SPOTS][3];
	TitanSpotSource sources[SQ_NEST_SPOTS];
	int count = TitanSpots_Find(spots, sources, opt);
	if (count < 1)
	{
		opt.playerClear = SQ_NEST_PLAYER_CLEAR / 2.0;
		count = TitanSpots_Find(spots, sources, opt);
	}
	if (count < 1)
	{
		return false;
	}
	bool seen[SQ_NEST_SPOTS];
	float nearest[SQ_NEST_SPOTS];
	for (int i = 0; i < count; i++)
	{
		seen[i] = SideQuestNest_Seen(spots[i], nearest[i]);
	}
	int pick = SideQuest_NestHidden(seen, nearest, count);
	out[0] = spots[pick][0];
	out[1] = spots[pick][1];
	out[2] = spots[pick][2];
	return true;
}

/** A clear place for a building or the Engineer next to the teleporter, `step` units out. */
static bool SideQuestNest_Beside(float step, float out[3])
{
	float dirs[4][2] = { { 1.0, 0.0 }, { 0.0, 1.0 }, { -1.0, 0.0 }, { 0.0, -1.0 } };
	float mins[3] = { -24.0, -24.0, 0.0 };
	float maxs[3] = { 24.0, 24.0, 72.0 };
	float from[3];
	from[0] = s_flSqNestSpot[0];
	from[1] = s_flSqNestSpot[1];
	from[2] = s_flSqNestSpot[2] + 16.0;
	for (int i = 0; i < 4; i++)
	{
		float to[3];
		to[0] = from[0] + dirs[i][0] * step;
		to[1] = from[1] + dirs[i][1] * step;
		to[2] = from[2];
		TR_TraceHullFilter(from, to, mins, maxs, MASK_PLAYERSOLID, SideQuestNest_NotPlayers);
		if (TR_DidHit())
		{
			continue;
		}
		float below[3];
		below[0] = to[0];
		below[1] = to[1];
		below[2] = to[2] - 64.0;
		TR_TraceRayFilter(to, below, MASK_PLAYERSOLID, RayType_EndPoint, SideQuestNest_NotPlayers);
		if (!TR_DidHit())
		{
			continue; // a drop, no ground
		}
		TR_GetEndPosition(out);
		return true;
	}
	return false;
}

/** One of TF2's buildings on `team` at `at`, built like a map's own; -1 when it could not be made. */
static int SideQuestNest_Object(const char[] classname, const float at[3], int team)
{
	int entity = CreateEntityByName(classname);
	if (entity == -1)
	{
		return -1;
	}
	char value[8];
	IntToString(team, value, sizeof(value));
	float angles[3];
	angles[1] = GetRandomFloat(0.0, 360.0);
	DispatchKeyValueVector(entity, "origin", at);
	DispatchKeyValueVector(entity, "angles", angles);
	DispatchKeyValue(entity, "TeamNum", value);
	if (StrEqual(classname, "obj_teleporter"))
	{
		DispatchKeyValue(entity, "teleporterType", "2"); // an exit
		if (HasEntProp(entity, Prop_Send, "m_iObjectMode"))
		{
			SetEntProp(entity, Prop_Send, "m_iObjectMode", 1);
		}
	}
	else
	{
		DispatchKeyValue(entity, "defaultupgrade", "1"); // a level 2 sentry
	}
	if (!DispatchSpawn(entity))
	{
		AcceptEntityInput(entity, "Kill");
		return -1;
	}
	SetVariantInt(team);
	AcceptEntityInput(entity, "SetTeam");
	SetEntProp(entity, Prop_Send, "m_nSkin", team - 2);
	return entity;
}

/** The teleporter, the sentry beside it and the robots' teleporter glow; false without a teleporter. */
static bool SideQuestNest_Build(int team)
{
	int teleporter = SideQuestNest_Object("obj_teleporter", s_flSqNestSpot, team);
	if (teleporter == -1)
	{
		return false;
	}
	s_iSqNestTeleporter = EntIndexToEntRef(teleporter);
	float at[3];
	if (SideQuestNest_Beside(96.0, at))
	{
		int sentry = SideQuestNest_Object("obj_sentrygun", at, team);
		s_iSqNestSentry = sentry == -1 ? INVALID_ENT_REFERENCE : EntIndexToEntRef(sentry);
	}
	int particle = CreateEntityByName("info_particle_system");
	if (particle != -1)
	{
		DispatchKeyValue(particle, "effect_name", SQ_NEST_PARTICLE);
		DispatchKeyValueVector(particle, "origin", s_flSqNestSpot);
		DispatchSpawn(particle);
		ActivateEntity(particle);
		AcceptEntityInput(particle, "Start");
		s_iSqNestParticle = EntIndexToEntRef(particle); // killed with the nest
	}
	return true;
}

/** The robot Engineer by the nest. The nest stands without it (it is only the builder in looks). */
static void SideQuestNest_SpawnEngineer(int team)
{
	float at[3];
	if (!SideQuestNest_Beside(64.0, at))
	{
		return;
	}
	int bot = CreateFakeClient("Engineer Bot");
	if (bot <= 0 || bot > MaxClients)
	{
		return;
	}
	g_bSqBot[bot] = true;
	s_iSqNestEngineer = GetClientUserId(bot);
	ChangeClientTeam(bot, team);
	TF2_SetPlayerClass(bot, TFClass_Engineer, false, true);
	TF2_RespawnPlayer(bot);
	if (!IsPlayerAlive(bot))
	{
		return;
	}
	PrecacheModel(SQ_NEST_ENGINEER, true);
	SetVariantString(SQ_NEST_ENGINEER);
	AcceptEntityInput(bot, "SetCustomModel");
	SetEntProp(bot, Prop_Send, "m_bUseClassAnimations", 1);
	// It never comes back once it falls (TF2's ForceRespawn skips an undefined class).
	if (HasEntProp(bot, Prop_Send, "m_iDesiredPlayerClass"))
	{
		SetEntProp(bot, Prop_Send, "m_iDesiredPlayerClass", 0);
	}
	SDKHook(bot, SDKHook_OnTakeDamageAlive, SideQuestNest_OnEngineerHurt);
	float zero[3];
	at[2] += 8.0;
	TeleportEntity(bot, at, NULL_VECTOR, zero);
}

/** A lethal hit on the robot Engineer: it leaves (kicked) instead of dying, so the wave bar keeps its count. */
public Action SideQuestNest_OnEngineerHurt(int victim, int &attacker, int &inflictor, float &damage, int &damagetype)
{
	if (damage < float(GetClientHealth(victim)))
	{
		return Plugin_Continue;
	}
	if (attacker > 0 && attacker <= MaxClients && QL_IsHuman(attacker) && GetClientTeam(attacker) == g_iSqTeam)
	{
		g_bSqContributor[attacker] = true;
	}
	float at[3];
	GetClientAbsOrigin(victim, at);
	Titan_CreateParticleAt(SQ_NEST_FALL_PARTICLE, at, 3.0);
	s_iSqNestEngineer = 0;
	KickClient(victim, "The robot Engineer fell");
	return Plugin_Handled;
}

bool SideQuestNest_Setup(char[] why, int maxlen)
{
	SideQuestNest_End();
	if (!Titan_IsMvM())
	{
		strcopy(why, maxlen, "MvM only for now: the nest needs the robot team");
		return false;
	}
	if (!SideQuestNest_WaveRunning())
	{
		strcopy(why, maxlen, "it starts only while a wave runs");
		return false;
	}
	if (GetClientCount(false) + 1 >= MaxClients || !Titan_EntityRoom())
	{
		strcopy(why, maxlen, "the server is full or short of entities");
		return false;
	}
	if (!SideQuestNest_FindSpot(s_flSqNestSpot))
	{
		strcopy(why, maxlen, "no hidden spot on this map");
		return false;
	}
	SideQuestZone_Set(s_flSqNestSpot);
	int enemy = SideQuest_Enemy(g_iSqTeam);
	if (!SideQuestNest_Build(enemy))
	{
		SideQuestNest_End();
		strcopy(why, maxlen, "the teleporter could not be built");
		return false;
	}
	SideQuestNest_SpawnEngineer(enemy);
	PrecacheScriptSound(SQ_NEST_SOUND);
	Titan_PrecacheParticle(SQ_NEST_PARTICLE);
	Titan_PrecacheParticle(SQ_NEST_FALL_PARTICLE);
	s_iSqNestMost = SideQuest_ScaledCount(500, 125, SideQuest_CountTeam(g_iSqTeam), 1500);
	g_flSqGoal = 1.0;
	strcopy(g_sSqGoal, SQ_GOAL_LEN, "Find the robot Engineer's nest and destroy its teleporter before a giant comes out");
	return true;
}

/** Once TF2 has built the teleporter: its scaled health (building ramps it up first). */
static void SideQuestNest_Settle(int teleporter)
{
	if (s_bSqNestSettled || (HasEntProp(teleporter, Prop_Send, "m_bBuilding") && GetEntProp(teleporter, Prop_Send, "m_bBuilding") != 0))
	{
		return;
	}
	s_bSqNestSettled = true;
	SetVariantInt(s_iSqNestMost);
	AcceptEntityInput(teleporter, "SetHealth");
	SetEntProp(teleporter, Prop_Send, "m_iMaxHealth", s_iSqNestMost);
	SetEntProp(teleporter, Prop_Send, "m_iHealth", s_iSqNestMost);
}

/** The teleporter while it stands, else -1. */
static int SideQuestNest_Teleporter()
{
	int teleporter = EntRefToEntIndex(s_iSqNestTeleporter);
	if (teleporter == INVALID_ENT_REFERENCE || GetEntProp(teleporter, Prop_Send, "m_iHealth") <= 0)
	{
		return -1;
	}
	return teleporter;
}

/** Defenders near the nest help. */
static void SideQuestNest_MarkNear()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!SideQuest_IsLiving(client, g_iSqTeam))
		{
			continue;
		}
		float pos[3];
		GetClientAbsOrigin(client, pos);
		if (GetVectorDistance(pos, s_flSqNestSpot) <= SQ_NEAR)
		{
			g_bSqContributor[client] = true;
		}
	}
}

int SideQuestNest_Tick(bool timeUp, char[] status, int maxlen, char[] why, int whyLen)
{
	int teleporter = SideQuestNest_Teleporter();
	bool standing = teleporter != -1;
	if (standing)
	{
		SideQuestNest_Settle(teleporter);
		SideQuestNest_MarkNear();
		bool sentry = EntRefToEntIndex(s_iSqNestSentry) != INVALID_ENT_REFERENCE;
		FormatEx(status, maxlen, "Teleporter %d HP%s", GetEntProp(teleporter, Prop_Send, "m_iHealth"), sentry ? ", sentry up" : "");
	}
	else
	{
		g_flSqProgress = 1.0;
	}
	if (standing && !SideQuestNest_WaveRunning())
	{
		strcopy(why, whyLen, "the wave ended with the nest standing");
		return -1; // no giant: the wave is over
	}
	int result = SideQuest_NestResult(standing, timeUp);
	if (result < 0)
	{
		bool giant = SideQuestNest_Giant(teleporter, s_flSqNestSpot);
		if (giant)
		{
			s_iSqNestTeleporter = INVALID_ENT_REFERENCE; // the giant took its place
		}
		strcopy(why, whyLen, giant ? "a giant came out of the nest" : "the nest's teleporter still stood");
	}
	return result;
}

void SideQuestNest_Markers()
{
	int teleporter = SideQuestNest_Teleporter();
	if (teleporter == -1)
	{
		return;
	}
	char text[48];
	float none[3];
	FormatEx(text, sizeof(text), "Destroy the teleporter: %d HP", GetEntProp(teleporter, Prop_Send, "m_iHealth"));
	SideQuestHud_Mark(SQ_ANNOTATION_ID + 3, teleporter, none, text);
}

/** object_destroyed: who brought the nest's teleporter down helped. */
public void SideQuestNest_OnObjectDestroyed(Event event, const char[] name, bool dontBroadcast)
{
	if (g_iSqKind != SQ_KIND_NEST || event.GetInt("index") != EntRefToEntIndex(s_iSqNestTeleporter))
	{
		return;
	}
	int attacker = GetClientOfUserId(event.GetInt("attacker"));
	int assister = GetClientOfUserId(event.GetInt("assister"));
	if (attacker > 0 && QL_IsHuman(attacker) && GetClientTeam(attacker) == g_iSqTeam)
	{
		g_bSqContributor[attacker] = true;
	}
	if (assister > 0 && QL_IsHuman(assister) && GetClientTeam(assister) == g_iSqTeam)
	{
		g_bSqContributor[assister] = true;
	}
}

static void SideQuestNest_Kill(int &reference)
{
	int entity = EntRefToEntIndex(reference);
	if (entity != INVALID_ENT_REFERENCE)
	{
		AcceptEntityInput(entity, "Kill");
	}
	reference = INVALID_ENT_REFERENCE;
}

/** The quest ended (or did not start), the map ends or the plugin unloads: the nest goes. */
void SideQuestNest_End()
{
	SideQuestNest_Kill(s_iSqNestParticle);
	SideQuestNest_Kill(s_iSqNestSentry);
	SideQuestNest_Kill(s_iSqNestTeleporter);
	int bot = s_iSqNestEngineer != 0 ? GetClientOfUserId(s_iSqNestEngineer) : 0;
	if (bot > 0 && IsClientInGame(bot) && IsFakeClient(bot))
	{
		KickClient(bot, "Team contract over");
	}
	s_iSqNestEngineer = 0;
	s_iSqNestMost = 0;
	s_bSqNestSettled = false;
}
