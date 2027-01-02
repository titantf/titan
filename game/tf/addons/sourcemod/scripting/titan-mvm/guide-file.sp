// titan-mvm: the guide file of a Machine Attacks map (#1603), configs/mvm-challenges/guide_<map>.cfg
// (repo: game/custom/mvm/guide, README.md there says what each key means). A map without a file has
// no guide, and a step that misses its goal, place or end is left out: nothing is ever guessed.
// Also hooks the entity outputs the file names; they reach guide.sp as Guide_Signal.

#define GUIDE_FILE "configs/mvm-challenges/guide_%s.cfg"
#define GUIDE_TEXT 200  // longest line of a guide
#define GUIDE_PLACES 720 // longest list of places

enum struct GuideStep
{
	char id[48];
	char start[GUIDE_LIST]; // the step begins at one of these; empty: when the step before it is done
	char done[GUIDE_LIST];  // the step is done at one of these
	char use[GUIDE_LIST];   // the goal is being used
	int count;              // how many `done` outputs it takes
	int wave;               // the wave this step is part of, 0 for any
	float wait;             // the story scene after the start, in seconds
	bool boss;              // damage on giants is progress
	bool fight;             // the goal is to kill robots: each one is progress, however long it takes
	int level;              // units above or below `at` that are still the room of the boss, 0: everywhere
	bool robots;            // robots must be around: with none, the server is at fault, not the team
	int alive;              // the markers are on these robots while they live, one GUIDE_ALIVE_*
	bool marked;            // it has a `mark` for `at`
	bool once;              // each place of `spots` is done with after its `use` output
	float at[3];
	char spots[GUIDE_PLACES]; // the exact places, when there is more than one (GuideSpot)
}

ArrayList g_GuideSteps;           // GuideStep, null without a guide
char g_sGuideMap[64];
static KeyValues s_kvGuide;       // the texts
static ArrayList s_GuideHooked;   // "class.Output" pairs hooked for this map

void GuideFile_Load()
{
	GuideFile_Clear();
	char path[PLATFORM_MAX_PATH];
	GetCurrentMap(g_sGuideMap, sizeof(g_sGuideMap));
	BuildPath(Path_SM, path, sizeof(path), GUIDE_FILE, g_sGuideMap);
	if (!FileExists(path))
	{
		return;
	}
	s_kvGuide = new KeyValues("guide");
	if (!s_kvGuide.ImportFromFile(path))
	{
		LogError("titan-mvm: the guide of %s can't be read", g_sGuideMap);
		GuideFile_Clear();
		return;
	}
	g_GuideSteps = new ArrayList(sizeof(GuideStep));
	int left = 0, places = 0;
	if (s_kvGuide.GotoFirstSubKey())
	{
		do
		{
			GuideStep step;
			if (GuideFile_Step(step))
			{
				g_GuideSteps.PushArray(step);
				places += step.spots[0] != '\0' ? 1 : 0;
				GuideFile_Hook(step.start);
				GuideFile_Hook(step.done);
				GuideFile_Hook(step.use);
			}
			else
			{
				left++;
			}
		}
		while (s_kvGuide.GotoNextKey());
	}
	s_kvGuide.Rewind();
	LogMessage("titan-mvm: guide of %s: %d steps, %d left out, %d with several places", g_sGuideMap, g_GuideSteps.Length, left, places);
	if (g_GuideSteps.Length == 0)
	{
		GuideFile_Clear();
	}
}

void GuideFile_Clear()
{
	if (s_GuideHooked != null)
	{
		char pair[GUIDE_SIG], cls[64];
		for (int i = 0; i < s_GuideHooked.Length; i++)
		{
			s_GuideHooked.GetString(i, pair, sizeof(pair));
			int dot = FindCharInString(pair, '.');
			strcopy(cls, dot + 1 < sizeof(cls) ? dot + 1 : sizeof(cls), pair);
			UnhookEntityOutput(cls, pair[dot + 1], GuideFile_Output);
		}
	}
	delete s_GuideHooked;
	delete g_GuideSteps;
	delete s_kvGuide;
}

/** Read the step the file stands at. False when it can't be shown or can't end. */
static bool GuideFile_Step(GuideStep step)
{
	char text[GUIDE_TEXT], at[64], parts[3][16], alive[16], mark[8];
	s_kvGuide.GetSectionName(step.id, sizeof(step.id));
	s_kvGuide.GetString("start", step.start, sizeof(step.start));
	s_kvGuide.GetString("done", step.done, sizeof(step.done));
	s_kvGuide.GetString("use", step.use, sizeof(step.use));
	s_kvGuide.GetString("say", text, sizeof(text));
	s_kvGuide.GetString("at", at, sizeof(at));
	step.count = s_kvGuide.GetNum("count", 1);
	step.wave = s_kvGuide.GetNum("wave", 0);
	step.wait = s_kvGuide.GetFloat("wait", 0.0);
	step.boss = s_kvGuide.GetNum("boss", 0) != 0;
	step.fight = s_kvGuide.GetNum("fight", 0) != 0;
	step.level = s_kvGuide.GetNum("level", 0);
	step.robots = s_kvGuide.GetNum("robots", 1) != 0;
	step.once = s_kvGuide.GetNum("once", 0) != 0;
	s_kvGuide.GetString("alive", alive, sizeof(alive));
	step.alive = Guide_AliveKind(alive);
	s_kvGuide.GetString("mark", mark, sizeof(mark));
	step.marked = mark[0] != '\0';
	s_kvGuide.GetString("spots", step.spots, sizeof(step.spots));
	if (text[0] == '\0' || step.done[0] == '\0' || ExplodeString(at, " ", parts, sizeof(parts), sizeof(parts[])) != 3)
	{
		return false;
	}
	for (int i = 0; i < 3; i++)
	{
		step.at[i] = StringToFloat(parts[i]);
	}
	return true;
}

/** A text of a step (`say`, `more`, `before` or `mark`) in the player's language ("say.de"), else in English. */
bool GuideFile_Text(int client, const char[] id, const char[] key, char[] out, int maxlen)
{
	out[0] = '\0';
	if (s_kvGuide == null || !s_kvGuide.JumpToKey(id))
	{
		return false;
	}
	char code[16], own[48];
	GetLanguageInfo(GetClientLanguage(client), code, sizeof(code));
	FormatEx(own, sizeof(own), "%s.%s", key, code);
	s_kvGuide.GetString(own, out, maxlen);
	if (out[0] == '\0')
	{
		s_kvGuide.GetString(key, out, maxlen);
	}
	s_kvGuide.Rewind();
	return out[0] != '\0';
}

static void GuideFile_Hook(const char[] list)
{
	if (list[0] == '\0')
	{
		return;
	}
	char parts[GUIDE_ITEMS][GUIDE_SIG], cls[64], name[96], output[64], pair[GUIDE_SIG];
	int id;
	int count = ExplodeString(list, "|", parts, sizeof(parts), sizeof(parts[]));
	for (int i = 0; i < count; i++)
	{
		if (!Guide_Split(parts[i], cls, sizeof(cls), name, sizeof(name), id, output, sizeof(output)))
		{
			continue; // wave_start and the like
		}
		FormatEx(pair, sizeof(pair), "%s.%s", cls, output);
		if (s_GuideHooked == null)
		{
			s_GuideHooked = new ArrayList(ByteCountToCells(GUIDE_SIG));
		}
		if (s_GuideHooked.FindString(pair) == -1)
		{
			s_GuideHooked.PushString(pair);
			HookEntityOutput(cls, output, GuideFile_Output);
		}
	}
}

public void GuideFile_Output(const char[] output, int caller, int activator, float delay)
{
	if (g_GuideSteps == null || !IsValidEntity(caller) || !HasEntProp(caller, Prop_Data, "m_iHammerID"))
	{
		return;
	}
	char cls[64], name[96], sig[GUIDE_SIG];
	GetEntityClassname(caller, cls, sizeof(cls));
	GetEntPropString(caller, Prop_Data, "m_iName", name, sizeof(name));
	FormatEx(sig, sizeof(sig), "%s:%s#%d.%s", cls, name, GetEntProp(caller, Prop_Data, "m_iHammerID"), output);
	Guide_Signal(sig);
}
