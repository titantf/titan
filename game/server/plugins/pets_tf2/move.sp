// pets_tf2: how a flying pet moves (titantf/titan#1606). Every third tick a pet works out where it should be and
// gets the velocity and spin that bring it there by its next turn, so the engine carries it in between and
// players see one smooth line instead of a jump each tick. It follows a spot beside its owner, on the side it is
// on, with a soft start and stop; it stands on the ground beside them, turns and leans by degrees, and stands
// still when they do. "motion" in pets.cfg adds movement for models that have none: hop, bob, roll, hover, drive, glide.
// All pets together write one line per map with how far they moved, as proof that it works on a server.

#define MOVE_TICKS      3       // a pet moves every third tick, players spread over the ticks
#define MOVE_FAR        1024.0  // further than this: next to the owner again
#define MOVE_SIDE       60.0    // the spot: this far beside the owner's way
#define MOVE_BEHIND     30.0    // and this far behind them
#define MOVE_AHEAD      0.15    // seconds of the owner's speed the spot is ahead, so the pet keeps up
#define MOVE_START      72.0    // a resting pet starts when the spot is this far away
#define MOVE_START_FAR  120.0   // or its owner is
#define MOVE_STOP       8.0     // and stops this close to the spot
#define MOVE_SMOOTH     0.35    // seconds the pet takes to catch up
#define MOVE_SPEED      450.0   // its top speed, more when the owner is faster
#define MOVE_DROP       128.0   // the floor beside the owner may be this far down, else the pet stays level
#define MOVE_FACE       50.0    // a resting pet turns to its owner when it looks this many degrees away
#define MOVE_OFF        8.0     // this far from where the engine should have carried it: put there
#define MOVE_LOG_UNITS  3000.0  // after this much movement: the one log line of the map

enum { MOTION_NONE, MOTION_HOP, MOTION_BOB, MOTION_ROLL, MOTION_HOVER, MOTION_DRIVE, MOTION_GLIDE, MOTION_COUNT };

char g_MotionName[MOTION_COUNT][] = { "none", "hop", "bob", "roll", "hover", "drive", "glide" };

enum struct PetMove
{
	float pos[3];    // where the pet is on its path, without the hop or bob on top
	float vel[3];
	float goal[3];   // where the engine has carried the entity by its next turn
	float dir;       // the owner's last direction, degrees
	float side;      // 1 right of the owner, -1 left
	float yaw;
	float lean;      // roll and pitch from turning and climbing, eased
	float nose;
	float phase;     // of the hop or bob
	float ground;    // the floor under the pet and when to look again
	float nextGround;
	bool moving;     // on its way to the spot, else resting
	bool turning;    // resting, turning to its owner
	bool still;      // the entity has no velocity or spin
}

PetMove g_Move[MAXPLAYERS + 1];
float g_MoveUnits;  // on this map, by all flying pets
int g_MovePuts;     // times a pet was put next to its owner (too far away)
int g_MoveOff;      // times the engine had not carried a pet to where it should be
bool g_MoveLogged;

/** pets.cfg "motion"; an unknown word is none. */
int Move_Motion(const char[] word)
{
	for (int i = 0; i < MOTION_COUNT; i++)
	{
		if (StrEqual(word, g_MotionName[i], false))
			return i;
	}
	return MOTION_NONE;
}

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

	SetEntityMoveType(pet, MOVETYPE_NOCLIP);
	// The engine's own SetMoveType also tells it to move the entity. A pose value of 0 is not the middle for a
	// networked pose, so every pose is set: straight ahead, and running where the model has a run pose.
	SetVariantString("self.SetMoveType(8, 0);for(local i=0;i<24;i++)self.SetPoseParameter(i,0.0);"
		... "local m=self.LookupPoseParameter(\"move_x\");if(m>=0)self.SetPoseParameter(m,1.0)");
	AcceptEntityInput(pet, "RunScriptCode");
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

	// The spot beside the owner's way. Only walking turns that way, so looking around leaves the pet alone.
	if (ownerSpeed > 40.0)
		move.dir = RadToDeg(ArcTangent2(ownerVel[1], ownerVel[0]));
	float ahead[2], right[2], spot[2];
	ahead[0] = Cosine(DegToRad(move.dir));
	ahead[1] = Sine(DegToRad(move.dir));
	right[0] = ahead[1];
	right[1] = -ahead[0];
	float beside = (move.pos[0] - owner[0]) * right[0] + (move.pos[1] - owner[1]) * right[1];
	if (beside * move.side < -30.0)
		move.side = -move.side;
	for (int i = 0; i < 2; i++)
		spot[i] = owner[i] + right[i] * move.side * MOVE_SIDE - ahead[i] * MOVE_BEHIND + ownerVel[i] * MOVE_AHEAD;

	bool put = GetVectorDistance(owner, move.pos) > MOVE_FAR;
	if (put)
	{
		move.pos[0] = spot[0];
		move.pos[1] = spot[1];
		move.vel[0] = 0.0;
		move.vel[1] = 0.0;
		move.vel[2] = 0.0;
		g_MovePuts++;
	}

	float gap = Flat(spot[0] - move.pos[0], spot[1] - move.pos[1]);
	if (!move.moving && (gap > MOVE_START || Flat(owner[0] - move.pos[0], owner[1] - move.pos[1]) > MOVE_START_FAR))
		move.moving = true;
	if (move.moving)
	{
		float top = ownerSpeed * 1.4 > MOVE_SPEED ? ownerSpeed * 1.4 : MOVE_SPEED;
		Follow2(move, spot, top, step);
		gap = Flat(spot[0] - move.pos[0], spot[1] - move.pos[1]);
		if (ownerSpeed < 20.0 && gap < MOVE_STOP && Flat(move.vel[0], move.vel[1]) < 12.0)
		{
			move.moving = false;
			move.vel[0] = 0.0;
			move.vel[1] = 0.0;
		}
	}
	float speed = Flat(move.vel[0], move.vel[1]);

	// Its height: on the floor beside the owner, with them in the air, or above them for one that flies. A flyer
	// with "height_rest" comes down while it rests.
	bool flies = g_Pet[type].height == HEIGHT_CUSTOM;
	bool lands = flies && g_Pet[type].heightRest >= 0.0 && !move.moving;
	float height = owner[2];
	if (flies && !lands)
		height += float(g_Pet[type].heightCustom);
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
	height += g_Pet[type].lift;
	if (put)
		move.pos[2] = height;
	else
		move.pos[2] = Follow1(move.pos[2], height, move.vel[2], flies ? 0.25 : 0.12, step);

	int motion = g_Pet[type].motion;
	Turn(move, owner, motion, speed, step);
	float lift, sway;
	Lean(move, motion, speed, air, step, lift, sway);

	// Where the entity must be at its next turn, and the velocity and spin that carry it there.
	float at[3], ang[3], want[3], wantAng[3], carry[3], spin[3];
	GetEntPropVector(pet, Prop_Data, "m_vecOrigin", at);
	GetEntPropVector(pet, Prop_Data, "m_angRotation", ang);
	bool off = GetVectorDistance(at, move.goal) > MOVE_OFF;
	want = move.pos;
	want[2] += lift;
	if (motion == MOTION_ROLL)
	{
		float radius = g_Pet[type].lift > 4.0 ? g_Pet[type].lift : 4.0;
		wantAng[0] = ang[0] + RadToDeg(speed * step / radius);
		wantAng[1] = move.yaw;
		wantAng[2] = 0.0;
	}
	else
	{
		// A model whose front is not its +x axis ("turn") is turned back, its pitch and roll with it.
		float turn = DegToRad(g_Pet[type].turn), roll = move.lean + sway;
		wantAng[0] = move.nose * Cosine(turn) - roll * Sine(turn);
		wantAng[1] = move.yaw - g_Pet[type].turn;
		wantAng[2] = move.nose * Sine(turn) + roll * Cosine(turn);
	}
	bool rests = true;
	for (int i = 0; i < 3; i++)
	{
		carry[i] = (want[i] - at[i]) / step;
		spin[i] = AngleBetween(wantAng[i], ang[i]) / step;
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
		if (FloatAbs(ang[0]) > 720.0) // a rolling pet: back to one turn
		{
			ang[0] = AngleBetween(ang[0], 0.0);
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
	bool falls = air && (g_Pet[type].jumpFall <= 0.0 || -ownerVel[2] >= g_Pet[type].jumpFall || g_State[client] == STATE_JUMPING);
	if (falls)
		state = STATE_JUMPING;
	else if (move.moving || (lands && FloatAbs(move.pos[2] - height) > 8.0))
		state = STATE_WALKING;
	SetPetState(client, pet, type, state);
	Anim_Think(client, pet, type, state, speed);
	MoveParticle(client, want, wantAng);
	LogMoves(speed * step);
}

static float Flat(float x, float y)
{
	return SquareRoot(x * x + y * y);
}

static float Clamp(float value, float limit)
{
	if (value > limit)
		return limit;
	return value < -limit ? -limit : value;
}

/** Degrees from angle `b` to angle `a`, the short way round. */
static float AngleBetween(float a, float b)
{
	float diff = a - b;
	return diff - 360.0 * float(RoundToFloor((diff + 180.0) / 360.0));
}

/** The share of the way left that is done in `step` seconds, `rate` a second. */
static float Ease(float rate, float step)
{
	return 1.0 - Exponential(-rate * step);
}

/** A critically damped spring to `spot`: a straight line with a soft start and stop, never past it. */
static void Follow2(PetMove move, const float spot[2], float top, float step)
{
	float omega = 2.0 / MOVE_SMOOTH;
	float x = omega * step;
	float decay = 1.0 / (1.0 + x + 0.48 * x * x + 0.235 * x * x * x);
	float change[2];
	change[0] = move.pos[0] - spot[0];
	change[1] = move.pos[1] - spot[1];
	float length = Flat(change[0], change[1]), most = top * MOVE_SMOOTH;
	float cut = length > most ? most / length : 1.0;
	for (int i = 0; i < 2; i++)
	{
		float full = change[i], near = full * cut;
		float temp = (move.vel[i] + omega * near) * step;
		move.vel[i] = (move.vel[i] - omega * temp) * decay;
		move.pos[i] = spot[i] + (full - near) + (near + temp) * decay;
	}
}

/** The same for one value (the height), `vel` is its speed. */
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

/** The way the pet faces: where it goes, or its owner once it rests and looks well away from them. */
static void Turn(PetMove move, const float owner[3], int motion, float speed, float step)
{
	float want = move.yaw;
	if (speed > 25.0)
	{
		want = RadToDeg(ArcTangent2(move.vel[1], move.vel[0]));
		move.turning = false;
	}
	else if (motion != MOTION_DRIVE && motion != MOTION_ROLL)
	{
		float face = RadToDeg(ArcTangent2(owner[1] - move.pos[1], owner[0] - move.pos[0]));
		float away = FloatAbs(AngleBetween(face, move.yaw));
		if (away > MOVE_FACE)
			move.turning = true;
		else if (away < 4.0)
			move.turning = false;
		if (move.turning)
			want = face;
	}
	float turn = AngleBetween(want, move.yaw) * Ease(motion == MOTION_DRIVE ? 5.0 : 8.0, step);
	turn = Clamp(turn, 540.0 * step);
	move.yaw = AngleBetween(move.yaw + turn, 0.0);

	// Leaning into the turn: a left turn (yaw goes up) puts the left side down, which is a negative roll.
	float most = 8.0;
	switch (motion)
	{
		case MOTION_HOVER, MOTION_GLIDE: most = 20.0;
		case MOTION_BOB: most = 12.0;
		case MOTION_DRIVE: most = 3.0;
	}
	float pace = speed < 150.0 ? speed / 150.0 : 1.0;
	move.lean += (Clamp(-turn / step * 0.1 * pace, most) - move.lean) * Ease(6.0, step);
	if (FloatAbs(move.lean) < 0.1)
		move.lean = 0.0;
}

/** The nose for the climb or speed, and the movement by code: `lift` units up and `sway` degrees of roll. */
static void Lean(PetMove move, int motion, float speed, bool air, float step, float &lift, float &sway)
{
	float nose = 0.0, pace = speed < 300.0 ? speed / 300.0 : 1.0;
	lift = 0.0;
	sway = 0.0;
	switch (motion)
	{
		case MOTION_HOP:
		{
			bool hops = speed > 25.0 && !air;
			if (hops || move.phase > 0.0)
			{
				float rate = speed / 110.0;
				rate = rate < 1.6 ? 1.6 : (rate > 3.0 ? 3.0 : rate);
				move.phase += rate * step;
				if (move.phase >= 1.0)
					move.phase = hops ? move.phase - 1.0 : 0.0; // the last hop ends on the ground
			}
			if (move.phase > 0.0)
			{
				lift = 10.0 * Sine(FLOAT_PI * move.phase);
				nose = -10.0 * Cosine(FLOAT_PI * move.phase); // up at the start, down at the end
			}
		}
		case MOTION_BOB, MOTION_HOVER:
		{
			bool bobs = motion == MOTION_BOB;
			move.phase += (bobs ? 0.45 : 0.3) * step;
			if (move.phase >= 2.0) // two bobs to one sway
				move.phase -= 2.0;
			lift = (bobs ? 4.0 : 3.0) * Sine(2.0 * FLOAT_PI * move.phase);
			sway = (bobs ? 4.0 : 1.5) * Sine(FLOAT_PI * move.phase);
			nose = (bobs ? 8.0 : 14.0) * pace;
		}
		case MOTION_DRIVE:
		{
			if (speed > 25.0)
				nose = Clamp(-RadToDeg(ArcTangent2(move.vel[2], speed < 100.0 ? 100.0 : speed)), 25.0);
		}
		case MOTION_GLIDE:
			nose = Clamp(-0.8 * RadToDeg(ArcTangent2(move.vel[2], speed < 120.0 ? 120.0 : speed)), 30.0);
	}
	move.nose += (nose - move.nose) * Ease(8.0, step);
	if (FloatAbs(move.nose) < 0.1)
		move.nose = 0.0;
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
