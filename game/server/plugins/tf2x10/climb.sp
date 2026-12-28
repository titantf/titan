// Snipers climb walls with their melee weapon in Freak Fortress (titantf/titan#3475), as on the old titan servers.
//
// The numbers are those of the old Freak Fortress plugin: a hit on a wall close by throws the Sniper up and costs some
// health. FF2 Rewrite has a climb only in its own weapon list, which stays out because x10 is the weapon balance here
// (#1122). Valve's own VS Saxton Hale maps bring their climb with them, for every class, and do not load this plugin.
//
// tf2x10.sp includes this file and calls Climb_MapStart, Climb_Running and Climb_OnSwing.

#define CLIMB_DAMAGE 15
#define CLIMB_DELAY  1.56  // seconds from one climb to the next swing
#define CLIMB_SPEED  600.0 // up, about 225 units high
#define CLIMB_REACH  100.0 // from the eyes to the wall
#define CLIMB_SOUND  "player/taunt_clip_spin.wav"

static bool g_bClimbTold; // the load line is in the log
static bool g_bClimbSeen; // and that somebody climbed on this map

void Climb_MapStart()
{
	g_bClimbTold = false;
	g_bClimbSeen = false;
	PrecacheSound(CLIMB_SOUND);
}

/** Freak Fortress says that it plays on this map. */
void Climb_Running()
{
	if (!g_bClimbTold)
	{
		g_bClimbTold = true;
		LogMessage("Wall climb: Snipers climb with their melee weapon, %d health each time, %.2f seconds apart (titantf/titan#3475)",
			CLIMB_DAMAGE, CLIMB_DELAY);
	}
}

/** A player who is not a boss swings a weapon. Only the Sniper's melee weapons are clubs. */
void Climb_OnSwing(int client, int weapon, const char[] classname)
{
	if (!StrEqual(classname, "tf_weapon_club") || GetClientHealth(client) <= CLIMB_DAMAGE || !Climb_AtWall(client))
	{
		return;
	}

	float speed[3];
	GetEntPropVector(client, Prop_Data, "m_vecVelocity", speed);
	speed[2] = CLIMB_SPEED;
	TeleportEntity(client, NULL_VECTOR, NULL_VECTOR, speed);
	SDKHooks_TakeDamage(client, client, client, float(CLIMB_DAMAGE), DMG_CLUB | DMG_PREVENT_PHYSICS_FORCE);
	EmitSoundToClient(client, CLIMB_SOUND);
	RequestFrame(Climb_Delay, EntIndexToEntRef(weapon)); // the game sets the time of the next swing after this one

	if (!g_bClimbSeen)
	{
		g_bClimbSeen = true;
		LogMessage("Wall climb: the first climb on this map");
	}
}

/** Whether an upright part of the map is in front of the player: no floor, player, building or door. */
static bool Climb_AtWall(int client)
{
	float eye[3], look[3], hit[3], normal[3];
	GetClientEyePosition(client, eye);
	GetClientEyeAngles(client, look);
	Handle trace = TR_TraceRayFilterEx(eye, look, MASK_PLAYERSOLID, RayType_Infinite, Climb_NotSelf, client);
	bool wall = TR_DidHit(trace) && TR_GetEntityIndex(trace) == 0;
	TR_GetEndPosition(hit, trace);
	TR_GetPlaneNormal(trace, normal);
	delete trace;
	// At most 30 degrees from upright.
	return wall && FloatAbs(normal[2]) < 0.5 && GetVectorDistance(eye, hit) < CLIMB_REACH;
}

static bool Climb_NotSelf(int entity, int mask, any client)
{
	return entity != client;
}

static void Climb_Delay(any ref)
{
	int weapon = EntRefToEntIndex(ref);
	if (weapon == INVALID_ENT_REFERENCE)
	{
		return;
	}
	float next = GetGameTime() + CLIMB_DELAY;
	if (GetEntPropFloat(weapon, Prop_Send, "m_flNextPrimaryAttack") < next)
	{
		SetEntPropFloat(weapon, Prop_Send, "m_flNextPrimaryAttack", next);
	}
	if (GetEntPropFloat(weapon, Prop_Send, "m_flNextSecondaryAttack") < next)
	{
		SetEntPropFloat(weapon, Prop_Send, "m_flNextSecondaryAttack", next);
	}
}
