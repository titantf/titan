// pets_tf2: how a flying pet moves (titantf/titan#1606). Every third tick a pet works out where it should be and
// gets the velocity and spin that bring it there by its next turn, so the engine carries it in between and
// players see one smooth line instead of a jump each tick. It follows a spot beside its owner, on the side it is
// on, with a soft start and stop; it stands on the ground beside them, turns and leans by degrees (motion.sp), and
// stands still when they do. How far away it stays goes by its size (space.sp, #1861).
// All pets together write one line per map with how far they moved, as proof that it works on a server.

#define MOVE_TICKS      3       // a pet moves every third tick, players spread over the ticks
#define MOVE_SPEED      450.0   // its top speed, more when the owner is faster
#define MOVE_DROP       128.0   // the floor beside the owner may be this far down, else the pet stays level
#define MOVE_FACE       50.0    // a resting pet turns to its owner when it looks this many degrees away
#define MOVE_OFF        8.0     // this far from where the engine should have carried it: put there
#define MOVE_LOG_UNITS  3000.0  // after this much movement: the one log line of the map

float g_MoveUnits;  // on this map, by all flying pets
int g_MovePuts;     // times a pet was put next to its owner (too far away)
int g_MoveOff;      // times the engine had not carried a pet to where it should be
bool g_MoveLogged;

void Move_MapReset()
{
	g_MoveUnits = 0.0;
	g_MovePuts = 0;
	g_MoveOff = 0;
	g_MoveLogged = false;
}

/** This tick is the turn of this player's flying pet. */
bool Move_Turn(int client)
{
	return GetGameTickCount() % MOVE_TICKS == client % MOVE_TICKS;
}

/** A new flying pet entity: carried by its velocity from now on, its walk and look poses set. */
void Move_Start(int client, int pet)
{
	PetMove fresh;
	GetEntPropVector(pet, Prop_Data, "m_vecOrigin", fresh.pos);
	fresh.goal = fresh.pos;
	fresh.side = client % 2 == 0 ? 1.0 : -1.0;
	fresh.still = true;
	float eyes[3];
	GetClientEyeAngles(client, eyes);
	fresh.dir = eyes[1];
	fresh.yaw = eyes[1];
	g_Move[client] = fresh;
	Anim_Forget(client);

	// The engine's own SetMoveType (8 = noclip) also tells it to move the entity, but only when the type changes: never
	// write it first with SetEntityMoveType, or the pet is not carried and jumps.
	SetVariantString("self.SetMoveType(8, 0)");
	AcceptEntityInput(pet, "RunScriptCode");
	Motion_Poses(pet);
}

/** Stops the entity where it is (its owner is hidden, or may no longer have it). */
void Move_Halt(int client, int pet)
{
	if (g_Move[client].still)
		return;
	float none[3];
	TeleportEntity(pet, NULL_VECTOR, NULL_VECTOR, none);
	SetEntPropVector(pet, Prop_Data, "m_vecAngVelocity", none);
	GetEntPropVector(pet, Prop_Data, "m_vecOrigin", g_Move[client].goal);
	g_Move[client].pos[0] = g_Move[client].goal[0];
	g_Move[client].pos[1] = g_Move[client].goal[1];
	g_Move[client].vel = none;
	g_Move[client].still = true;
}

/** One move of a flying pet, every MOVE_TICKS ticks. */
void Move_Think(int client, int pet, int type)
{
	PetMove move;
	move = g_Move[client];
	float now = GetGameTime(), step = GetTickInterval() * float(MOVE_TICKS);
	float owner[3], ownerVel[3];
	GetClientAbsOrigin(client, owner);
	GetEntPropVector(client, Prop_Data, "m_vecAbsVelocity", ownerVel);
	float ownerSpeed = SquareRoot(ownerVel[0] * ownerVel[0] + ownerVel[1] * ownerVel[1]);
	bool swims = GetEntProp(client, Prop_Data, "m_nWaterLevel") >= 2;
	bool air = !swims && !(GetEntityFlags(client) & FL_ONGROUND);
	float stood[3], still[3];
	Npc_Goal(client, stood);
	if (air && g_Pet[type].height != HEIGHT_CUSTOM) // a ground pet stays where they last stood until they land (#1378)
	{
		air = false;
		owner = stood;
		ownerVel = still;
		ownerSpeed = 0.0;
	}

	// The spot beside the owner's way. Only walking turns that way, so looking around leaves the pet alone.
	if (ownerSpeed > 40.0)
		move.dir = RadToDeg(ArcTangent2(ownerVel[1], ownerVel[0]));
	float least = Space_LeastFor(client, type), grow = Space_Grow(least);
	float ahead[2], right[2], spot[2];
	ahead[0] = Cosine(DegToRad(move.dir));
	ahead[1] = Sine(DegToRad(move.dir));
	right[0] = ahead[1];
	right[1] = -ahead[0];
	float beside = (move.pos[0] - owner[0]) * right[0] + (move.pos[1] - owner[1]) * right[1];
	if (beside * move.side < -30.0 * grow)
		move.side = -move.side;
	bool keeps = move.roomStood && Flat(owner[0] - move.roomAt[0], owner[1] - move.roomAt[1]) < SPACE_ROOM_AT;
	if (grow <= 1.0)
		move.behind = 0.0;
	else if (Space_Look(ownerSpeed, now, move.nextRoom, keeps))
	{
		move.nextRoom = now + SPACE_ROOM_FOR;
		move.roomAt[0] = owner[0];
		move.roomAt[1] = owner[1];
		float behind = Space_Behind(owner, ahead, move.side, grow, least);
		if (behind > 0.0)
			move.roomFrom = now + SPACE_ROOM_BACK;
		if (behind > 0.0 || Space_Beside(ownerSpeed, now, move.roomFrom))
			move.behind = behind;
	}
	move.roomStood = ownerSpeed <= WALK_LEAVES;
	Space_Spot(owner, ownerVel, ahead, move.side, grow, move.behind, spot);
	int mood = Pet_Mood(client); // an item's personality (item-pure.sp); calm changes nothing
	if (move.behind <= 0.0)
	{
		float back = Mood_Back(mood, grow);
		spot[0] -= ahead[0] * back;
		spot[1] -= ahead[1] * back;
	}
	float rise;
	bool acts = Acts_Spot(client, type, owner, ownerVel, spot, rise); // it goes its own way (acts.sp)

	bool put = GetVectorDistance(owner, move.pos) > Space_Far(grow);
	if (put)
	{
		move.pos[0] = spot[0];
		move.pos[1] = spot[1];
		move.vel[0] = 0.0;
		move.vel[1] = 0.0;
		move.vel[2] = 0.0;
		g_MovePuts++;
	}

	bool loose = !put && Acts_Loose(client, type, move, owner, step); // a ball somebody kicked
	float gap = Flat(spot[0] - move.pos[0], spot[1] - move.pos[1]);
	if (loose || acts)
		move.moving = true;
	else if (!move.moving)
	{
		// Where its owner is at its next turn: too near then, it makes room now.
		float away = Flat(owner[0] + ownerVel[0] * step - move.pos[0], owner[1] + ownerVel[1] * step - move.pos[1]);
		float most = SPACE_NORMAL * grow, patience = Mood_Start(mood);
		move.moving = gap > Space_Start(grow) * patience || away > most + (Space_StartFar(grow) - most) * patience
			|| away < least - 1.0;
	}
	if (move.moving && !loose)
	{
		float top = ownerSpeed * 1.4 > MOVE_SPEED ? ownerSpeed * 1.4 : MOVE_SPEED;
		Space_Move(move.pos, move.vel, owner, ownerVel, spot, least, move.side, top, step);
		gap = Flat(spot[0] - move.pos[0], spot[1] - move.pos[1]);
		if (!acts && ownerSpeed < 20.0 && gap < Space_Stop(grow) && Flat(move.vel[0], move.vel[1]) < 12.0)
		{
			move.moving = false;
			move.vel[0] = 0.0;
			move.vel[1] = 0.0;
		}
	}
	float speed = Flat(move.vel[0], move.vel[1]);

	// Its height: on the floor beside the owner (where they last stood), or above them for one that flies. A flyer
	// with "height_rest" comes down while it rests.
	bool flies = g_Pet[type].height == HEIGHT_CUSTOM;
	bool lands = flies && g_Pet[type].heightRest >= 0.0 && !move.moving;
	float height = owner[2];
	if (flies && !lands)
		height += float(g_Pet[type].heightCustom) + rise;
	else if (loose)
		height = move.ground;
	else
	{
		if (!air && !swims)
		{
			if (move.moving || put || now >= move.nextGround)
			{
				move.ground = GroundBeside(client, owner, move.pos);
				move.nextGround = now + 0.3;
			}
			height = move.ground;
		}
		if (lands)
			height += g_Pet[type].heightRest;
	}
	height += Pet_Lift(client, type);
	if (put)
		move.pos[2] = height;
	else
		move.pos[2] = Follow1(move.pos[2], height, move.vel[2], flies ? 0.25 : 0.12, step);

	int motion = g_Pet[type].motion;
	float face = RadToDeg(ArcTangent2(owner[1] - move.pos[1], owner[0] - move.pos[0])), tilt = 0.0;
	float within = Acts_Face(client, type, move.pos, face, tilt) ? 8.0 : MOVE_FACE * Mood_Face(mood);
	Turn(move, face, within, motion, speed, step);
	float lift, sway;
	Motion_Lean(move, motion, speed, tilt, air, step, lift, sway);
	if (g_HopFrom[client] > 0.0)
		lift += Item_Hop(now - g_HopFrom[client]); // it eats

	// Where the entity must be at its next turn, and the velocity and spin that carry it there.
	float at[3], ang[3], want[3], wantAng[3], carry[3], spin[3];
	GetEntPropVector(pet, Prop_Data, "m_vecOrigin", at);
	GetEntPropVector(pet, Prop_Data, "m_angRotation", ang);
	bool off = GetVectorDistance(at, move.goal) > MOVE_OFF;
	want = move.pos;
	want[2] += lift;
	Motion_Angles(client, type, move, sway, ang[0], speed, step, wantAng);
	if (g_Pet[type].hasFeet)
		FeetTo(client, type, wantAng, want);
	bool rests = true;
	for (int i = 0; i < 3; i++)
	{
		carry[i] = (want[i] - at[i]) / step;
		spin[i] = Motion_Between(wantAng[i], ang[i]) / step;
		if (FloatAbs(carry[i]) > 0.5 || FloatAbs(spin[i]) > 0.5)
			rests = false;
	}
	if (put || off)
	{
		if (off && !put)
			g_MoveOff++;
		float none[3];
		TeleportEntity(pet, want, wantAng, none);
		SetEntPropVector(pet, Prop_Data, "m_vecAngVelocity", none);
		move.still = true;
		move.goal = want;
	}
	else if (rests)
	{
		if (!move.still)
		{
			float none[3];
			TeleportEntity(pet, NULL_VECTOR, NULL_VECTOR, none);
			SetEntPropVector(pet, Prop_Data, "m_vecAngVelocity", none);
			move.still = true;
		}
		move.goal = at;
	}
	else
	{
		// Back to one turn, for a pet that rolls or goes round and round: the engine refuses 360,000 degrees (#2460).
		if (FloatAbs(ang[0]) > 720.0 || FloatAbs(ang[1]) > 720.0)
		{
			ang[0] = Motion_Between(ang[0], 0.0);
			ang[1] = Motion_Between(ang[1], 0.0);
			TeleportEntity(pet, NULL_VECTOR, ang, carry);
		}
		else
			TeleportEntity(pet, NULL_VECTOR, NULL_VECTOR, carry);
		SetEntPropVector(pet, Prop_Data, "m_vecAngVelocity", spin);
		move.still = false;
		move.goal = want;
	}
	g_Move[client] = move;

	int state = STATE_IDLE;
	if (!loose && air)
		state = STATE_JUMPING;
	else if (move.moving || (lands && FloatAbs(move.pos[2] - height) > 8.0))
		state = STATE_WALKING;
	SetPetState(client, pet, type, state);
	Anim_Think(client, pet, type, state, speed);
	Acts_Think(client, pet, type, state, speed);
	if (g_Pet[type].wheels[0] > 0.0 || g_Pet[type].wheels[1] > 0.0)
		Wheels_Think(client, pet, type, speed, spin[1], step);
	MoveParticle(client, move.pos, wantAng);
	LogMoves(speed * step);
}

static float Flat(float x, float y)
{
	return SquareRoot(x * x + y * y);
}

/** Space_Follow for one value (the height), `vel` is its speed. */
static float Follow1(float value, float goal, float &vel, float smooth, float step)
{
	float omega = 2.0 / smooth;
	float x = omega * step;
	float decay = 1.0 / (1.0 + x + 0.48 * x * x + 0.235 * x * x * x);
	float change = value - goal;
	if (FloatAbs(change) < 0.1 && FloatAbs(vel) < 2.0)
	{
		vel = 0.0;
		return goal;
	}
	float temp = (vel + omega * change) * step;
	vel = (vel - omega * temp) * decay;
	return goal + (change + temp) * decay;
}

/** The height of the floor at `pos`; the owner's own when they stand on something that moves or it is too far down. */
static float GroundBeside(int client, const float owner[3], const float pos[3])
{
	if (GetEntPropEnt(client, Prop_Send, "m_hGroundEntity") > 0)
		return owner[2];
	float from[3], to[3], hit[3];
	from[0] = pos[0];
	from[1] = pos[1];
	from[2] = owner[2] + 48.0;
	to = from;
	to[2] = owner[2] - MOVE_DROP;
	Handle trace = TR_TraceRayFilterEx(from, to, MASK_SOLID_BRUSHONLY, RayType_EndPoint, OnlyWorld);
	bool found = TR_DidHit(trace) && !TR_StartSolid(trace);
	TR_GetEndPosition(hit, trace);
	delete trace;
	return found ? hit[2] : owner[2];
}

public bool OnlyWorld(int entity, int contentsMask)
{
	return entity == 0;
}

/** The way the pet faces: where it goes, or `face` (its owner) once it rests and looks more than `within` degrees away. */
static void Turn(PetMove move, float face, float within, int motion, float speed, float step)
{
	float want = move.yaw;
	if (speed > 25.0)
	{
		want = RadToDeg(ArcTangent2(move.vel[1], move.vel[0]));
		move.turning = false;
	}
	else if (motion != MOTION_DRIVE && motion != MOTION_ROLL)
	{
		float away = FloatAbs(Motion_Between(face, move.yaw));
		if (away > within)
			move.turning = true;
		else if (away < 4.0)
			move.turning = false;
		if (move.turning)
			want = face;
	}
	float turn = Motion_Between(want, move.yaw) * Motion_Ease(motion == MOTION_DRIVE ? 5.0 : 8.0, step);
	turn = Motion_Clamp(turn, 540.0 * step);
	move.yaw = Motion_Between(move.yaw + turn, 0.0);
	Motion_Into(move, motion, turn / step, speed, step);
}

/** One line per map once pets have moved MOVE_LOG_UNITS. */
static void LogMoves(float units)
{
	if (g_MoveLogged)
		return;
	g_MoveUnits += units;
	if (g_MoveUnits < MOVE_LOG_UNITS)
		return;
	g_MoveLogged = true;
	LogMessage("[pets] moving: %.0f units beside their owners so far, put next to the owner %d times, off their path %d times (once per map)",
		g_MoveUnits, g_MovePuts, g_MoveOff);
}
