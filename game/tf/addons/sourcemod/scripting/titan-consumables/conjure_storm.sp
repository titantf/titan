// titan-consumables: Chain Lightning (titantf/titan#270) and Meteor Shower (#279),
// called by conjure.sp. Both have a cooldown for the whole server.
//
//   Chain Lightning  hits the nearest enemy in sight and jumps on, a little weaker
//                    each time. Hidden and disguised players are never hit, so it
//                    gives no Spy away.
//   Meteor Shower    TF2's own spawner of the spell, on the ground the user aims
//                    at. TF2 fixes its numbers: 4 seconds, meteors within 200 units
//                    of the middle that hurt 200 units around them (about 100 each).

#define CHAINLIGHTNING_RANGE 900.0    // from the user to the first enemy
#define CHAINLIGHTNING_JUMP_RANGE 500.0
#define CHAINLIGHTNING_JUMPS 4        // enemies after the first
#define CHAINLIGHTNING_DAMAGE 150.0
#define CHAINLIGHTNING_FALLOFF 0.8    // of the damage per jump: 150, 120, 96, 77, 61
#define CHAINLIGHTNING_COOLDOWN 60    // seconds, for the whole server
#define CHAINLIGHTNING_LOG_NAME "chain_lightning"

#define METEORSHOWER_ENTITY "tf_spell_meteorshowerspawner"
#define METEORSHOWER_SOUND "misc/halloween/spell_meteor_cast.wav" // precached by Conjure_Precache
#define METEORSHOWER_REACH 2000.0
#define METEORSHOWER_DROP 1000.0      // aimed at a wall: the ground this far below it
#define METEORSHOWER_AREA 400.0
#define METEORSHOWER_SECONDS 4.0
#define METEORSHOWER_COOLDOWN 120     // seconds, for the whole server

static const int s_iConjureRingColor[2][4] = { { 255, 70, 40, 255 }, { 70, 130, 255, 255 } }; // RED, BLU

static int s_iConjureMeteorRef[MAXPLAYERS + 1] = { INVALID_ENT_REFERENCE, ... };
static float s_flConjureMeteorPos[MAXPLAYERS + 1][3];
static bool s_bConjureMeteorSpot[MAXPLAYERS + 1]; // s_flConjureMeteorPos holds the checked spot of a use
static int s_iConjureChainAt;  // GetTime() of the last Chain Lightning on this server, 0 = none
static int s_iConjureMeteorAt; // the same for Meteor Shower

void ConjureStorm_OnMapEnd()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		s_bConjureMeteorSpot[client] = false;
		s_iConjureMeteorRef[client] = INVALID_ENT_REFERENCE;
	}
	s_iConjureChainAt = 0;
	s_iConjureMeteorAt = 0;
}

int Conjure_CooldownLeft(int at, int seconds)
{
	int left = at == 0 ? 0 : at + seconds - GetTime();
	return left > 0 ? left : 0;
}

/* ----------------------------- Chain Lightning ----------------------------- */

bool ChainLightning_CheckUsable(int client)
{
	int left = Conjure_CooldownLeft(s_iConjureChainAt, CHAINLIGHTNING_COOLDOWN);
	if (left > 0)
	{
		Cons_PrintCooldown(client, "Chain Lightning", left);
		return false;
	}
	if (Conjure_FirstTarget(client) == 0)
	{
		Titan_PrintPlain(client, "\x07FF4040There is no enemy in sight close enough to strike. The item was not consumed.");
		return false;
	}
	return true;
}

bool ChainLightning_Apply(int client)
{
	int target = Conjure_CooldownLeft(s_iConjureChainAt, CHAINLIGHTNING_COOLDOWN) > 0 ? 0 : Conjure_FirstTarget(client);
	if (target == 0)
	{
		return false; // somebody else's went first, or the enemies are gone
	}
	s_iConjureChainAt = GetTime();
	int team = GetClientTeam(client), hits = 0;
	bool struck[MAXPLAYERS + 1];
	float damage = CHAINLIGHTNING_DAMAGE, from[3], to[3];
	Conjure_Middle(client, from);
	World_Lightning(target);
	while (target != 0)
	{
		Conjure_Middle(target, to); // before the hit: a killed player may be moved
		ChainLightning_Beam(from, to);
		struck[target] = true;
		hits++;
		World_Strike(target, client, damage, DMG_SHOCK, CHAINLIGHTNING_LOG_NAME);
		damage *= CHAINLIGHTNING_FALLOFF;
		from = to;
		target = hits <= CHAINLIGHTNING_JUMPS ? Conjure_NextTarget(from, CHAINLIGHTNING_JUMP_RANGE, team, struck) : 0;
	}
	char name[TITAN_CHAT_NAME_BYTES];
	TitanChat_StyledName(client, name, sizeof(name));
	Titan_PrintPlainAll("%s cast \x07008EC1Chain Lightning\x01: it struck %d %s!", name, hits, hits == 1 ? "enemy" : "enemies");
	LogMessage("Chain Lightning: %L struck %d enemies", client, hits);
	return true;
}

static void ChainLightning_Beam(const float from[3], const float to[3])
{
	TE_SetupBeamPoints(from, to, g_iBeamSprite, g_iHaloSprite, 0, 0, 0.6, 8.0, 8.0, 0, 8.0, { 150, 200, 255, 255 }, 20);
	TE_SendToAll();
}

/** The nearest enemy in sight of the user, or 0. */
static int Conjure_FirstTarget(int client)
{
	bool struck[MAXPLAYERS + 1];
	float eyes[3];
	GetClientEyePosition(client, eyes);
	TitanSpots_ReadMap();
	return Conjure_NextTarget(eyes, CHAINLIGHTNING_RANGE, GetClientTeam(client), struck);
}

/** The nearest enemy of `team` within `range` of `from` with nothing in between, not struck yet, or 0. */
static int Conjure_NextTarget(const float from[3], float range, int team, const bool struck[MAXPLAYERS + 1])
{
	int best = 0;
	float at[3];
	for (int i = 1; i <= MaxClients; i++)
	{
		if (struck[i] || !Conjure_CanStrike(i, team))
		{
			continue;
		}
		Conjure_Middle(i, at);
		float distance = GetVectorDistance(from, at);
		if (distance > range || TitanSpots_InTrigger(at, TITAN_SPOTS_ROOMS, 0.0))
		{
			continue;
		}
		TR_TraceRayFilter(from, at, MASK_SOLID, RayType_EndPoint, Cons_TraceIgnorePlayers);
		if (!TR_DidHit())
		{
			best = i;
			range = distance;
		}
	}
	return best;
}

/** A living enemy of `team` that shows itself and can be hurt: not the two of a Showdown (#3943). */
bool Conjure_CanStrike(int client, int team)
{
	if (!Cons_IsValid(client) || !IsPlayerAlive(client) || GetClientTeam(client) < 2 || GetClientTeam(client) == team)
	{
		return false;
	}
	return ShowGuard_Side(client) == -1 && !Titan_IsHidden(client) && !TF2_IsPlayerInCondition(client, TFCond_Ubercharged)
		&& !TF2_IsPlayerInCondition(client, TFCond_UberchargedHidden) && !TF2_IsPlayerInCondition(client, TFCond_UberchargedCanteen)
		&& !TF2_IsPlayerInCondition(client, TFCond_UberchargedOnTakeDamage) && !TF2_IsPlayerInCondition(client, TFCond_Bonked)
		&& !TF2_IsPlayerInCondition(client, TFCond_HalloweenGhostMode);
}

void Conjure_Middle(int client, float out[3])
{
	GetClientAbsOrigin(client, out);
	out[2] += 45.0;
}

/* ------------------------------ Meteor Shower ------------------------------ */

/** The ground the user aims at, or below the wall they aim at, outside the spawn rooms. */
bool Conjure_MeteorSpot(int client, float out[3])
{
	float eyes[3], angles[3], ahead[3], end[3];
	GetClientEyePosition(client, eyes);
	GetClientEyeAngles(client, angles);
	GetAngleVectors(angles, ahead, NULL_VECTOR, NULL_VECTOR);
	for (int axis = 0; axis < 3; axis++)
	{
		end[axis] = eyes[axis] + ahead[axis] * METEORSHOWER_REACH;
	}
	TR_TraceRayFilter(eyes, end, MASK_SOLID, RayType_EndPoint, Cons_TraceIgnorePlayers);
	if (!TR_DidHit() || TR_StartSolid() || (TR_GetSurfaceFlags() & (SURF_SKY | SURF_SKY2D)) != 0)
	{
		return false;
	}
	float start[3];
	TR_GetEndPosition(start);
	for (int axis = 0; axis < 3; axis++)
	{
		start[axis] -= ahead[axis] * 16.0;
	}
	end = start;
	end[2] -= METEORSHOWER_DROP;
	TR_TraceRayFilter(start, end, MASK_SOLID, RayType_EndPoint, Cons_TraceIgnorePlayers);
	if (!TR_DidHit() || TR_StartSolid())
	{
		return false;
	}
	TR_GetEndPosition(out);
	out[2] += 8.0;
	TitanSpots_ReadMap();
	return !TitanSpots_InTrigger(out, TITAN_SPOTS_ROOMS, 64.0);
}

bool MeteorShower_CheckUsable(int client)
{
	int left = Conjure_CooldownLeft(s_iConjureMeteorAt, METEORSHOWER_COOLDOWN);
	if (left > 0)
	{
		Cons_PrintCooldown(client, "Meteor Shower", left);
		return false;
	}
	s_bConjureMeteorSpot[client] = Conjure_MeteorSpot(client, s_flConjureMeteorPos[client]);
	if (!s_bConjureMeteorSpot[client])
	{
		Titan_PrintPlain(client, "\x07FF4040Aim at the ground closer to you, outside the spawn rooms. The item was not consumed.");
		return false;
	}
	return true;
}

bool MeteorShower_Apply(int client)
{
	if (Conjure_CooldownLeft(s_iConjureMeteorAt, METEORSHOWER_COOLDOWN) > 0 || !Cons_CanSpawnEntity())
	{
		return false;
	}
	if (!s_bConjureMeteorSpot[client] && !Conjure_MeteorSpot(client, s_flConjureMeteorPos[client]))
	{
		return false; // the plugin was reloaded since the use
	}
	s_bConjureMeteorSpot[client] = false;
	int spawner = CreateEntityByName(METEORSHOWER_ENTITY);
	if (spawner <= MaxClients)
	{
		return false;
	}
	int team = GetClientTeam(client);
	SetEntPropEnt(spawner, Prop_Send, "m_hOwnerEntity", client); // TF2 stops the shower when the owner leaves or changes team
	SetEntProp(spawner, Prop_Send, "m_iTeamNum", team);
	TeleportEntity(spawner, s_flConjureMeteorPos[client], NULL_VECTOR, NULL_VECTOR);
	if (!DispatchSpawn(spawner))
	{
		RemoveEntity(spawner);
		return false;
	}
	s_iConjureMeteorAt = GetTime();
	s_iConjureMeteorRef[client] = EntIndexToEntRef(spawner);
	Cons_CreateCircle(s_flConjureMeteorPos[client], METEORSHOWER_AREA, METEORSHOWER_SECONDS, 6.0,
		s_iConjureRingColor[team == view_as<int>(TFTeam_Blue) ? 1 : 0], false);
	EmitSoundToAll(METEORSHOWER_SOUND, client);
	EmitAmbientSound(METEORSHOWER_SOUND, s_flConjureMeteorPos[client], _, SNDLEVEL_GUNFIRE);
	char name[TITAN_CHAT_NAME_BYTES];
	TitanChat_StyledName(client, name, sizeof(name));
	Titan_PrintPlainAll("%s called down a \x07AC00E6Meteor Shower\x01: get out of the ring!", name);
	LogMessage("Meteor Shower: %L rained meteors for %.0f seconds", client, METEORSHOWER_SECONDS);
	return true;
}

/** The shower stops: death, disconnect, the end or start of a round and the unload. */
void MeteorShower_End(int client)
{
	s_bConjureMeteorSpot[client] = false;
	Field_Kill(s_iConjureMeteorRef[client]);
}
