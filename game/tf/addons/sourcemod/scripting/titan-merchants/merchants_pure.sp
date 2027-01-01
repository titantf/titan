// titan-merchants: the rules that need no game, tested by
// tests/test-titan-merchants.sp.

#define MERCHANT_REACH 120.0       // units from his feet to yours
#define MERCHANT_REACH_UP 80.0     // and up or down: stairs, a crate
#define MERCHANT_AIM 0.85          // about 30 degrees to either side
#define MERCHANT_AIM_PITCH 60.0    // not at the sky or at your feet
#define MERCHANT_POKES 5           // in a row, for the easter egg
#define MERCHANT_POKE_SECONDS 15.0 // from one to the next
#define MERCHANT_SIGN_PARTS 3      // over his head: his name, his job, how to open his menu
#define MERCHANT_SIGN_FAR 2000.0   // the first two reach this far
#define MERCHANT_SIGN_NEAR 250.0   // and the third this far
#define MERCHANT_SIGN_CLOSE 64.0   // closer, and they would fill the screen
#define MERCHANT_KEEP 40.0         // units another player must be nearer to take his look away
#define MERCHANT_HEAD_MOST 40.0    // degrees his head turns from his feet; the model ends at 45
#define MERCHANT_HEAD_SPEED 240.0  // degrees a second
#define MERCHANT_FEET_SPEED 120.0

/**
 * May merchants stand here? Never in Mann vs. Machine. `mode` is the id of
 * titan-modes, "" for a map without a mode, which `list` calls "normal".
 */
bool Merchants_ModeOk(bool mvm, const char[] mode, const char[] list)
{
	if (mvm)
	{
		return false;
	}
	char all[512], one[72];
	FormatEx(all, sizeof(all), " %s ", list);
	FormatEx(one, sizeof(one), " %s ", mode[0] == '\0' ? "normal" : mode);
	return StrContains(all, one, false) != -1;
}

/** Does a player at `feet` with these eye angles stand near him and look at him? */
bool Merchants_Aims(const float feet[3], const float angles[3], const float him[3])
{
	float up = him[2] - feet[2];
	if (up > MERCHANT_REACH_UP || up < -MERCHANT_REACH_UP
		|| angles[0] > MERCHANT_AIM_PITCH || angles[0] < -MERCHANT_AIM_PITCH)
	{
		return false;
	}
	float way[3], flat[3], look[3];
	way[0] = him[0] - feet[0];
	way[1] = him[1] - feet[1];
	float far = NormalizeVector(way, way);
	if (far > MERCHANT_REACH)
	{
		return false;
	}
	if (far < 24.0)
	{
		return true; // inside him: he has no collision
	}
	flat[1] = angles[1];
	GetAngleVectors(flat, look, NULL_VECTOR, NULL_VECTOR);
	return GetVectorDotProduct(look, way) >= MERCHANT_AIM;
}

/**
 * One more poke, `since` seconds after the last one. True when it is the last
 * of a row: his easter egg turns on, or off again.
 */
bool Merchants_Poke(int &pokes, float since)
{
	if (since > MERCHANT_POKE_SECONDS)
	{
		pokes = 0;
	}
	if (++pokes < MERCHANT_POKES)
	{
		return false;
	}
	pokes = 0;
	return true;
}

/**
 * Which of `count` lines comes now, from 0. Never the one before (`last`, -1
 * for none) when there is another. `roll` is random, 0.0 up to 1.0.
 */
int Merchants_Choice(int count, int last, float roll)
{
	if (count <= 1)
	{
		return 0;
	}
	bool skip = last >= 0 && last < count;
	int pick = RoundToFloor(roll * float(skip ? count - 1 : count));
	return skip && pick >= last ? pick + 1 : pick;
}

/** May he be heard now? Then not again for `pause` seconds. `next` is the game time it may be again. */
bool Merchants_VoiceMay(float now, float &next, float pause)
{
	if (now < next)
	{
		return false;
	}
	next = now + pause;
	return true;
}

/** How many of the texts over his head somebody this far away gets, from the first one on. */
int Merchants_SignParts(float far)
{
	if (far < MERCHANT_SIGN_CLOSE || far > MERCHANT_SIGN_FAR)
	{
		return 0;
	}
	return far <= MERCHANT_SIGN_NEAR ? MERCHANT_SIGN_PARTS : MERCHANT_SIGN_PARTS - 1;
}

/**
 * The nearest of players 1 to `last`, 0 for nobody. `far` has their distance,
 * below 0 for one he does not look at. He stays with `current` until somebody
 * is clearly nearer, so two players beside each other do not make him shake
 * his head.
 */
int Merchants_Nearest(const float[] far, int last, int current)
{
	int best;
	float least;
	for (int i = 1; i <= last; i++)
	{
		if (far[i] < 0.0)
		{
			continue;
		}
		float away = i == current ? far[i] - MERCHANT_KEEP : far[i];
		if (best == 0 || away < least)
		{
			best = i;
			least = away;
		}
	}
	return best;
}

/** The short way from one yaw to another, -180 to 180. */
float Merchants_Way(float from, float to)
{
	float way = to - from;
	return way - 360.0 * float(RoundToFloor((way + 180.0) / 360.0));
}

/** From `now` to `goal`, `most` at a time. */
float Merchants_Toward(float now, float goal, float most)
{
	if (FloatAbs(goal - now) <= most)
	{
		return goal;
	}
	return goal > now ? now + most : now - most;
}

/**
 * One step of turning to `goal`. His head goes first; his feet follow when it
 * cannot turn that far, and then all the way. `home` is his own direction: his
 * feet always go back to that. True when something moved.
 */
bool Merchants_Turn(float &feet, float &head, bool &turning, float goal, bool home, float seconds)
{
	float oldFeet = feet, oldHead = head;
	float way = Merchants_Way(feet, goal);
	if (FloatAbs(way) > (home ? 0.5 : MERCHANT_HEAD_MOST))
	{
		turning = true;
	}
	if (turning)
	{
		float step = Merchants_Toward(0.0, way, MERCHANT_FEET_SPEED * seconds);
		feet = Merchants_Way(0.0, feet + step);
		way -= step;
		if (FloatAbs(way) < 0.5)
		{
			turning = false;
		}
	}
	float want = way;
	if (want > MERCHANT_HEAD_MOST)
	{
		want = MERCHANT_HEAD_MOST;
	}
	else if (want < -MERCHANT_HEAD_MOST)
	{
		want = -MERCHANT_HEAD_MOST;
	}
	head = Merchants_Toward(head, want, MERCHANT_HEAD_SPEED * seconds);
	return feet != oldFeet || head != oldHead;
}

/** body_yaw as the game sends it: 0 to 1 for -45 to 45 degrees, and to the right is more. */
float Merchants_HeadPose(float head)
{
	return (45.0 - head) / 90.0;
}

/** The stock weapon of a slot, "" when he has none there. */
void Merchants_Weapon(const char[] who, const char[] slot, char[] model, int maxlen)
{
	model[0] = '\0';
	if (StrEqual(who, "engineer"))
	{
		strcopy(model, maxlen, StrEqual(slot, "melee")
			? "models/weapons/c_models/c_wrench/c_wrench.mdl" : "models/weapons/c_models/c_shotgun/c_shotgun.mdl");
	}
	else if (StrEqual(who, "spy") && StrEqual(slot, "melee"))
	{
		strcopy(model, maxlen, "models/weapons/c_models/c_knife/c_knife.mdl");
	}
	else if (StrEqual(who, "sniper") && StrEqual(slot, "primary"))
	{
		strcopy(model, maxlen, "models/weapons/c_models/c_sniperrifle/c_sniperrifle.mdl");
	}
	else if (StrEqual(who, "sniper") && StrEqual(slot, "secondary"))
	{
		strcopy(model, maxlen, "models/weapons/c_models/urinejar.mdl");
	}
}
