// titan-mvm: a step of the Machine Attacks guide about robots (`alive`) is not over while one of them
// lives, whatever the map says (#7009). Episode 4 counts Cymanic's comebacks each time he leaves an
// area, so its "done" came after his second fall and the guide sent the team to a door in the middle
// of the fight. What ends the step, or begins a later one, is kept here until the last robot has been
// down for GUIDE_HOLD_QUIET seconds (a comeback joins about 2 s after), then it is given to the guide.

#define GUIDE_HOLD_QUIET 5.0
#define GUIDE_HOLD_MAX 16

static char s_sHeld[GUIDE_HOLD_MAX][GUIDE_SIG];
static int s_iHeld;
static bool s_bHoldPass;   // the first kept one goes through: its robots are down

/** The first step from `from` on that ends (`done`) or begins at `sig`, -1 for none.
 *  Only in the current step's wave: a tank or a wave start of this wave is not one of a later wave. */
int Guide_Find(int from, const char[] sig, bool done)
{
	GuideStep step;
	int wave = 0;
	for (int i = from; i < g_GuideSteps.Length; i++)
	{
		g_GuideSteps.GetArray(i, step);
		if (i == from)
		{
			wave = step.wave;
		}
		else if (!Guide_SameWave(wave, step.wave))
		{
			return -1;
		}
		if (Guide_InList(done ? step.done : step.start, sig))
		{
			return i;
		}
	}
	return -1;
}

/** Another step is next. */
void Guide_HoldClear()
{
	s_iHeld = 0;
	Guide_LiveForget();
}

/** True when `sig` would take the guide past step `index` while a robot of it lives: then it is kept for later.
 *  `count`: how many `done` outputs the step has with this one. */
bool Guide_Holds(const char[] sig, int index, int count)
{
	GuideStep step;
	if (s_bHoldPass || index >= g_GuideSteps.Length)
	{
		return false;
	}
	g_GuideSteps.GetArray(index, step);
	if (step.alive == GUIDE_ALIVE_NONE)
	{
		return false;
	}
	int done = Guide_Find(index, sig, true);
	if (done == index ? count < step.count : done == -1 && Guide_Find(index, sig, false) <= index)
	{
		return false; // it does not end this step
	}
	if (s_iHeld == 0)
	{
		int found[GUIDE_SPOTS];
		int alive = Guide_LiveFind(step, found, sizeof(found));
		if (!Guide_LiveStill(GUIDE_HOLD_QUIET))
		{
			return false;
		}
		Guide_LiveHold();
		LogMessage("titan-mvm: guide step held: map %s, step %s, %d alive at %s", g_sGuideMap, step.id, alive, sig);
	}
	if (s_iHeld < GUIDE_HOLD_MAX)
	{
		strcopy(s_sHeld[s_iHeld++], sizeof(s_sHeld[]), sig);
	}
	return true;
}

/** Every second: give the guide what was kept once the robots are down for good. */
void Guide_HoldRelease()
{
	if (s_iHeld == 0 || Guide_LiveStill(GUIDE_HOLD_QUIET))
	{
		return;
	}
	char kept[GUIDE_HOLD_MAX][GUIDE_SIG];
	int count = s_iHeld;
	for (int i = 0; i < count; i++)
	{
		strcopy(kept[i], sizeof(kept[]), s_sHeld[i]);
	}
	for (int i = 0; i < count; i++)
	{
		s_bHoldPass = i == 0;
		Guide_Signal(kept[i]); // the first ends the step, and that empties the list
		s_bHoldPass = false;
	}
}
