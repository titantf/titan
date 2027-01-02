// titan-mvm: the pure part of the Machine Attacks guide (#1603), no game state: which help a stuck
// team gets when, what a line of a guide file means, and what lies on a walking way. Included before
// guide-file.sp by titan-mvm.sp and by tests/test-titan-mvm-guide.sp on its own. Needs <sourcemod>.

#define GUIDE_SIG 160   // longest "class:name#id.Output"
#define GUIDE_LIST 480  // longest list of them, split by |
#define GUIDE_ITEMS 10  // most outputs in one list

#define GUIDE_QUIET 0   // no help yet
#define GUIDE_CHAT 1    // a chat line
#define GUIDE_MARK 2    // the marker at the goal
#define GUIDE_ROUTE 3   // the way there: how far, and the next door, stairs or ladder
#define GUIDE_TRAIL 4   // a trail with arrows on the ground
#define GUIDE_ACTION 5  // all of it, and exactly what to do; every repeat after it is one higher

#define GUIDE_SPOTS 15  // most places in one step: 14 of the file, and a robot
#define GUIDE_LABEL 40

#define GUIDE_ALIVE_NONE 0   // `alive` of a step: the robots its markers are on (guide-live.sp)
#define GUIDE_ALIVE_GIANTS 1
#define GUIDE_ALIVE_BOSS 2
#define GUIDE_ALIVE_TANKS 3

#define GUIDE_HOW_LADDER_UP 4 // NavTraverseType: how a way enters an area
#define GUIDE_HOW_LADDER_DOWN 5
#define GUIDE_CLIMB 72.0      // units up or down within GUIDE_CLIMB_RUN: stairs or a ramp
#define GUIDE_CLIMB_RUN 320.0

/** What comes next on a way. */
enum GuideTurn
{
	GuideTurn_None = 0,
	GuideTurn_Door,
	GuideTurn_Up,
	GuideTurn_Down,
	GuideTurn_Ladder
}

/** One place of a step: `#id x y z label`, `#id>after x y z label`, or `#id~ x y z label`. */
enum struct GuideSpot
{
	int id;     // the entity's hammer id: the place is open while it exists and is not disabled
	int after;  // it opens when the entity with this hammer id is gone or disabled, 0 for at once
	bool moves; // ~: the marker stays on the entity while it moves
	float at[3];
	char label[GUIDE_LABEL]; // on the marker, empty for the step's `mark`
}

/** The help due after `stuck` seconds without progress. `factor` below 1 brings it sooner.
 *  The trail and the exact action follow `more` as far apart as `more` follows `mark`. */
stock int Guide_Stage(float stuck, float factor, float chat, float mark, float more, float repeat)
{
	if (stuck < chat * factor)
	{
		return GUIDE_QUIET;
	}
	if (stuck < mark * factor)
	{
		return GUIDE_CHAT;
	}
	if (stuck < more * factor)
	{
		return GUIDE_MARK;
	}
	float gap = more > mark + 5.0 ? more - mark : 5.0;
	if (stuck < (more + gap) * factor)
	{
		return GUIDE_ROUTE;
	}
	float last = (more + 2.0 * gap) * factor;
	if (stuck < last)
	{
		return GUIDE_TRAIL;
	}
	return repeat < 1.0 ? GUIDE_ACTION : GUIDE_ACTION + RoundToFloor((stuck - last) / repeat);
}

/** The help after `had`, for a team that asks or stays stuck after it asked: at least the marker. */
stock int Guide_NextAsk(int had)
{
	if (had < GUIDE_MARK)
	{
		return GUIDE_MARK;
	}
	return had < GUIDE_ACTION ? had + 1 : GUIDE_ACTION;
}

/** Robots killed count as progress only this long: some maps send robots until the goal is reached. */
stock bool Guide_FightCounts(float sinceGoal, float limit)
{
	return sinceGoal < limit;
}

/** Someone is clearly closer to the goal than anyone was in this step. */
stock bool Guide_Closer(float best, float now, float step)
{
	return best < 0.0 || now <= best - step;
}

/** Two steps are part of the same wave. 0 is a step of any wave. */
stock bool Guide_SameWave(int a, int b)
{
	return a == b || a == 0 || b == 0;
}

/** Split "class:name#id.Output". False when a part is missing (the name or the id may be). */
stock bool Guide_Split(const char[] sig, char[] cls, int clsLen, char[] name, int nameLen, int &id, char[] output, int outputLen)
{
	int colon = FindCharInString(sig, ':');
	int dot = FindCharInString(sig, '.', true);
	if (colon <= 0 || dot <= colon + 1 || sig[dot + 1] == '\0')
	{
		return false;
	}
	strcopy(cls, colon + 1 < clsLen ? colon + 1 : clsLen, sig);
	strcopy(output, outputLen, sig[dot + 1]);
	char middle[GUIDE_SIG];
	int length = dot - colon;
	strcopy(middle, length < sizeof(middle) ? length : sizeof(middle), sig[colon + 1]);
	int hash = FindCharInString(middle, '#', true);
	id = hash == -1 ? 0 : StringToInt(middle[hash + 1]);
	if (hash != -1)
	{
		middle[hash] = '\0';
	}
	strcopy(name, nameLen, middle);
	return id > 0 || name[0] != '\0';
}

/** `fired` is the output `wanted` names: by its hammer id, or by its name when it gives no id. */
stock bool Guide_Same(const char[] wanted, const char[] fired)
{
	char cls[2][64], name[2][96], output[2][64];
	int id[2];
	if (!Guide_Split(wanted, cls[0], sizeof(cls[]), name[0], sizeof(name[]), id[0], output[0], sizeof(output[]))
		|| !Guide_Split(fired, cls[1], sizeof(cls[]), name[1], sizeof(name[]), id[1], output[1], sizeof(output[])))
	{
		return StrEqual(wanted, fired); // wave_start, wave_complete, tank_destroyed
	}
	if (!StrEqual(cls[0], cls[1], false) || !StrEqual(output[0], output[1], false))
	{
		return false;
	}
	return id[0] > 0 ? id[0] == id[1] : StrEqual(name[0], name[1], false);
}

/** `fired` is one of the outputs of `list` (split by |). */
stock bool Guide_InList(const char[] list, const char[] fired)
{
	if (list[0] == '\0')
	{
		return false;
	}
	char parts[GUIDE_ITEMS][GUIDE_SIG];
	int count = ExplodeString(list, "|", parts, sizeof(parts), sizeof(parts[]));
	for (int i = 0; i < count; i++)
	{
		if (Guide_Same(parts[i], fired))
		{
			return true;
		}
	}
	return false;
}

/** An output of a step with several places counts once: a wrong try that starts over is not
 *  progress. A thing losing health is one every time. */
stock bool Guide_CountsAgain(const char[] sig)
{
	return StrContains(sig, ".OnHealthChanged", false) != -1;
}

/** Read one place of a step (see GuideSpot). */
stock bool Guide_SpotParse(const char[] text, GuideSpot spot)
{
	int at = 0;
	while (text[at] == ' ')
	{
		at++;
	}
	if (text[at] != '#')
	{
		return false;
	}
	at++;
	int used = StringToIntEx(text[at], spot.id);
	at += used;
	spot.after = 0;
	if (used > 0 && text[at] == '>')
	{
		at++;
		used = StringToIntEx(text[at], spot.after);
		at += used;
	}
	if (used < 1 || spot.id < 1 || spot.after < 0)
	{
		return false;
	}
	spot.moves = text[at] == '~';
	at += spot.moves ? 1 : 0;
	for (int i = 0; i < 3; i++)
	{
		used = text[at] == ' ' ? StringToFloatEx(text[at], spot.at[i]) : 0;
		if (used < 1)
		{
			return false;
		}
		at += used;
	}
	while (text[at] == ' ')
	{
		at++;
	}
	strcopy(spot.label, sizeof(spot.label), text[at]);
	return true;
}

/** The places to mark, one bit each. `there`: its entity is there and works. `used`: done with, in
 *  a step where each place counts once. A place that another one opened comes before the others. */
stock int Guide_SpotsOpen(const int[] id, const int[] after, const bool[] there, const bool[] used, int count)
{
	int first = 0, later = 0;
	for (int i = 0; i < count; i++)
	{
		if (!there[i] || used[i])
		{
			continue;
		}
		if (after[i] == 0)
		{
			first |= 1 << i;
			continue;
		}
		for (int k = 0; k < count; k++)
		{
			if (id[k] == after[i] && !there[k])
			{
				later |= 1 << i;
			}
		}
	}
	return later != 0 ? later : first;
}

/** The robots `text` names, one GUIDE_ALIVE_*. */
stock int Guide_AliveKind(const char[] text)
{
	static const char kinds[][] = { "", "giants", "boss", "tanks" };
	for (int i = 1; i < sizeof(kinds); i++)
	{
		if (StrEqual(text, kinds[i]))
		{
			return i;
		}
	}
	return GUIDE_ALIVE_NONE;
}

/** A robot seen alive at `lived` (0 for never) lives, or can still come back: that is less than `quiet` seconds ago. */
stock bool Guide_StillLives(float now, float lived, float quiet)
{
	return lived > 0.0 && now - lived < quiet;
}

/** Where a robot's own name begins: TF2 can put "(1)" before the name of a second one. */
stock int Guide_NameStart(const char[] name)
{
	return name[0] == '(' && IsCharNumeric(name[1]) && name[2] == ')' ? 3 : 0;
}

/** Keep each living robot in its own place of `slots` from `first` on (0 is an empty one), so its marker stays its own:
 *  who is not in `found` any more leaves, who is new takes the first empty place. True when that changed anything. */
stock bool Guide_LiveSlots(int[] slots, int size, const int[] found, int count, int first = 0)
{
	bool changed = false;
	bool[] had = new bool[count + 1];
	for (int i = first; i < size; i++)
	{
		bool here = false;
		for (int k = 0; k < count && slots[i] != 0; k++)
		{
			if (slots[i] == found[k])
			{
				here = true;
				had[k] = true;
			}
		}
		if (!here && slots[i] != 0)
		{
			slots[i] = 0;
			changed = true;
		}
	}
	for (int k = 0, i = first; k < count; k++)
	{
		if (had[k])
		{
			continue;
		}
		while (i < size && slots[i] != 0)
		{
			i++;
		}
		if (i == size)
		{
			break;
		}
		slots[i] = found[k];
		changed = true;
	}
	return changed;
}

/** How far `p` is from the line between `a` and `b`, seen from above. */
stock float Guide_LineDistance(const float a[3], const float b[3], const float p[3])
{
	float dx = b[0] - a[0], dy = b[1] - a[1];
	float length = dx * dx + dy * dy;
	float t = length < 1.0 ? 0.0 : ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / length;
	t = t < 0.0 ? 0.0 : (t > 1.0 ? 1.0 : t);
	float x = a[0] + t * dx - p[0], y = a[1] + t * dy - p[1];
	return SquareRoot(x * x + y * y);
}

/** Whether the way goes up, down or by a ladder right after point `at`; `end` is where that is done.
 *  `how[i]` is how the way enters point i. */
stock GuideTurn Guide_Climb(const float way[][3], const int[] how, int count, int at, int &end)
{
	float run = 0.0;
	end = at;
	for (int i = at + 1; i < count && run <= GUIDE_CLIMB_RUN; i++)
	{
		if (how[i] == GUIDE_HOW_LADDER_UP || how[i] == GUIDE_HOW_LADDER_DOWN)
		{
			end = i;
			return i == at + 1 ? GuideTurn_Ladder : GuideTurn_None;
		}
		float dx = way[i][0] - way[i - 1][0], dy = way[i][1] - way[i - 1][1];
		run += SquareRoot(dx * dx + dy * dy);
		float rise = way[i][2] - way[at][2];
		if (rise >= GUIDE_CLIMB || rise <= -GUIDE_CLIMB)
		{
			end = i;
			return rise > 0.0 ? GuideTurn_Up : GuideTurn_Down;
		}
	}
	return GuideTurn_None;
}
