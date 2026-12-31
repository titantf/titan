// pets_tf2: how a pet looks while it moves (titantf/titan#1606, #2011), the same for one that flies (move.sp) and
// one that walks (walk-look.sp): its walk and look poses, leaning into a turn, the nose for a climb, and the movement
// by code ("motion" in pets.cfg) for models that have no walk: hop, bob, roll, hover, drive, glide, waddle.

enum { MOTION_NONE, MOTION_HOP, MOTION_BOB, MOTION_ROLL, MOTION_HOVER, MOTION_DRIVE, MOTION_GLIDE, MOTION_WADDLE, MOTION_COUNT };

char g_MotionName[MOTION_COUNT][] = { "none", "hop", "bob", "roll", "hover", "drive", "glide", "waddle" };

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
	float phase;     // of the hop, the bob, the waddle or the wheels on the road
	float ground;    // the floor under the pet and when to look again
	float nextGround;
	float behind;    // a big pet in a narrow place: this far right behind its owner, 0 = beside them
	float nextRoom;  // when to look at the walls again, and when it may leave that place
	float roomFrom;
	float roomAt[2]; // where its owner was at the last look, and whether they stood then
	bool roomStood;
	bool moving;     // on its way to the spot, else resting
	bool turning;    // resting, turning to its owner
	bool still;      // the entity has no velocity or spin
}

PetMove g_Move[MAXPLAYERS + 1];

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

/**
 * The poses of the pet's model, for every new pet entity and after it got another model. A pose value of 0 is not the
 * middle for a networked pose, so every pose is set: straight ahead, and running where the model has a run pose.
 * Without it the legs of the mercenaries and robots stand still while they go (#2011). The robot Scout, Sniper and Spy
 * run by "move_yaw" and "move_scale" in place of "move_x": at a scale of 0 they hold one pose.
 */
void Motion_Poses(int pet)
{
	SetVariantString("for(local i=0;i<24;i++)self.SetPoseParameter(i,0.0);"
		... "foreach(n in [\"move_x\",\"move_scale\"]){local m=self.LookupPoseParameter(n);if(m>=0)self.SetPoseParameter(m,1.0)}");
	AcceptEntityInput(pet, "RunScriptCode");
	// A pose number the model does not have gets a random value from the engine, which then writes a console line
	// for it in every snapshot (#1580). A real one is always from 0 to 1.
	for (int i = 0; i < 24; i++)
	{
		float pose = GetEntPropFloat(pet, Prop_Send, "m_flPoseParameter", i);
		if (!(pose >= 0.0 && pose <= 1.0))
			SetEntPropFloat(pet, Prop_Send, "m_flPoseParameter", 0.0, i);
	}
}

float Motion_Clamp(float value, float limit)
{
	if (value > limit)
		return limit;
	return value < -limit ? -limit : value;
}

/** Degrees from angle `b` to angle `a`, the short way round. */
float Motion_Between(float a, float b)
{
	float diff = a - b;
	return diff - 360.0 * float(RoundToFloor((diff + 180.0) / 360.0));
}

/** The share of the way left that is done in `step` seconds, `rate` a second. */
float Motion_Ease(float rate, float step)
{
	return 1.0 - Exponential(-rate * step);
}

/** How much of its waddle a pet of this speed shows, 0 to 1. */
static float Motion_Steps(float speed)
{
	return speed < 150.0 ? speed / 150.0 : 1.0;
}

/** Leaning into a turn of `turning` degrees a second: to the left (yaw goes up) the left side is down, a negative roll. */
void Motion_Into(PetMove move, int motion, float turning, float speed, float step)
{
	float most = 8.0;
	switch (motion)
	{
		case MOTION_HOVER, MOTION_GLIDE: most = 20.0;
		case MOTION_BOB: most = 12.0;
		case MOTION_DRIVE: most = 3.0;
	}
	float pace = speed < 150.0 ? speed / 150.0 : 1.0;
	move.lean += (Motion_Clamp(-turning * 0.1 * pace, most) - move.lean) * Motion_Ease(6.0, step);
	if (FloatAbs(move.lean) < 0.1)
		move.lean = 0.0;
}

/** The nose for the climb, the speed or a look down, and the movement by code: `lift` units up and `sway` degrees of roll. */
void Motion_Lean(PetMove move, int motion, float speed, float tilt, bool air, float step, float &lift, float &sway)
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
				nose = Motion_Clamp(-RadToDeg(ArcTangent2(move.vel[2], speed < 100.0 ? 100.0 : speed)), 25.0);
			if (speed > 5.0) // the road under its wheels: most vehicles have no wheels that turn (#2011)
			{
				float shakes = speed < 200.0 ? speed / 200.0 : 1.0;
				move.phase += 3.7 * step;
				if (move.phase >= 2.0)
					move.phase -= 2.0;
				lift = 0.8 * shakes * Sine(2.0 * FLOAT_PI * move.phase);
				sway = 1.5 * shakes * Sine(FLOAT_PI * move.phase);
			}
		}
		case MOTION_WADDLE: // low on the ground, from one side to the other, a step on each; it ends as the pet stops
		{
			float rate = Motion_Clamp(speed / 90.0, 3.4); // short legs, quick steps
			move.phase += (rate < 1.2 ? 1.2 : rate) * step;
			if (move.phase >= 2.0) // two steps to one sway
				move.phase -= 2.0;
			float wave = Sine(FLOAT_PI * move.phase);
			lift = 1.5 * Motion_Steps(speed) * FloatAbs(wave);
			sway = 7.0 * Motion_Steps(speed) * wave;
		}
		case MOTION_GLIDE:
			nose = Motion_Clamp(-0.8 * RadToDeg(ArcTangent2(move.vel[2], speed < 120.0 ? 120.0 : speed)), 30.0);
	}
	nose += tilt * (1.0 - pace);
	move.nose += (nose - move.nose) * Motion_Ease(8.0, step);
	if (FloatAbs(move.nose) < 0.1)
		move.nose = 0.0;
}

/** The angles of the pet's entity. `rolled` is how far round one that rolls was; it goes on by this move. */
void Motion_Angles(int client, int type, PetMove move, float sway, float rolled, float speed, float step, float ang[3])
{
	if (g_Pet[type].motion == MOTION_ROLL)
	{
		float round = Pet_Lift(client, type), radius = round > 4.0 ? round : 4.0;
		ang[0] = rolled + RadToDeg(speed * step / radius);
		ang[1] = move.yaw;
		ang[2] = 0.0;
		return;
	}
	// A model whose front is not its +x axis ("turn") is turned back, its pitch and roll with it.
	float turn = DegToRad(g_Pet[type].turn), roll = move.lean + sway;
	ang[0] = move.nose * Cosine(turn) - roll * Sine(turn);
	ang[1] = move.yaw - g_Pet[type].turn;
	if (g_Pet[type].motion == MOTION_WADDLE) // its head and tail go to the sides between two steps
		ang[1] += 8.0 * Motion_Steps(speed) * Cosine(FLOAT_PI * move.phase);
	ang[2] = move.nose * Sine(turn) + roll * Cosine(turn);
}
