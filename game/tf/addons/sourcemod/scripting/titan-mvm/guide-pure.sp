// titan-mvm: the pure part of the Machine Attacks guide (#1603), no game state: which help a stuck
// team gets when, and whether an entity output is one a guide file names. Included before
// guide-file.sp by titan-mvm.sp and by tests/test-titan-mvm-guide.sp on its own. Needs <sourcemod>.

#define GUIDE_SIG 160   // longest "class:name#id.Output"
#define GUIDE_LIST 480  // longest list of them, split by |
#define GUIDE_ITEMS 8   // most outputs in one list

#define GUIDE_QUIET 0   // no help yet
#define GUIDE_CHAT 1    // a chat line
#define GUIDE_MARK 2    // the marker at the goal
#define GUIDE_MORE 3    // both, with more detail; every repeat after it is one higher

/** The help due after `stuck` seconds without progress. `factor` below 1 brings it sooner. */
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
	if (repeat < 1.0)
	{
		return GUIDE_MORE;
	}
	return GUIDE_MORE + RoundToFloor((stuck - more * factor) / repeat);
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
