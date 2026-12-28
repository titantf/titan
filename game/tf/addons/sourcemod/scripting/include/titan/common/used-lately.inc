// Which of a plugin's own models and sounds were used on this server lately (titantf/titan#1690). TF2 fetches the files of
// a first join one by one, so a plugin puts only those in the download list at map start. The first use of another one
// marks it, and the next map offers it to everyone. The names are kept without player data, "<unix time> <name>" per line.
#if defined _titan_common_used_lately_included
 #endinput
#endif
#define _titan_common_used_lately_included

/** The file forgets a name after this many hours. */
#define USED_LATELY_KEEP 336
/** Seconds until another use of the same name is written again. */
#define USED_LATELY_AGAIN 1800

static StringMap s_UsedLately;
static char s_sUsedLatelyFile[PLATFORM_MAX_PATH];

/** Reads the list of this plugin; `list` names its file. Call it before the others, once. */
stock void UsedLately_Load(const char[] list)
{
	s_UsedLately = new StringMap();
	BuildPath(Path_SM, s_sUsedLatelyFile, sizeof(s_sUsedLatelyFile), "data/titan-used-%s.txt", list);
	File file = OpenFile(s_sUsedLatelyFile, "r");
	char line[96], time[16];
	while (file != null && file.ReadLine(line, sizeof(line)))
	{
		TrimString(line);
		int next = BreakString(line, time, sizeof(time));
		int at = StringToInt(time);
		if (next != -1 && at > 0 && at <= GetTime())
		{
			s_UsedLately.SetValue(line[next], at);
		}
	}
	delete file;
}

/** It was used here in the last `hours` hours, at most USED_LATELY_KEEP. */
stock bool UsedLately(const char[] name, int hours)
{
	int at;
	return s_UsedLately != null && s_UsedLately.GetValue(name, at) && GetTime() - at < hours * 3600;
}

/** Somebody uses it, or wants to. */
stock void UsedLately_Mark(const char[] name)
{
	int at;
	int now = GetTime();
	if (s_UsedLately == null || (s_UsedLately.GetValue(name, at) && now - at < USED_LATELY_AGAIN))
	{
		return;
	}
	s_UsedLately.SetValue(name, now);
	UsedLately_Save();
}

/** Used at `at` on another server. True when that is new here; call UsedLately_Save after the last one. */
stock bool UsedLately_Learn(const char[] name, int at)
{
	int known;
	int now = GetTime();
	if (s_UsedLately == null || at > now || now - at >= USED_LATELY_KEEP * 3600
		|| (s_UsedLately.GetValue(name, known) && known >= at))
	{
		return false;
	}
	s_UsedLately.SetValue(name, at);
	return true;
}

/** Every name of the list, old ones too (UsedLately_At is 0 then). Delete it. */
stock StringMapSnapshot UsedLately_Names()
{
	if (s_UsedLately == null)
	{
		return null;
	}
	return s_UsedLately.Snapshot();
}

/** When it was used last, 0 when that is too long ago. */
stock int UsedLately_At(const char[] name)
{
	int at;
	return UsedLately(name, USED_LATELY_KEEP) && s_UsedLately.GetValue(name, at) ? at : 0;
}

stock void UsedLately_Save()
{
	File file = OpenFile(s_sUsedLatelyFile, "w");
	if (file == null)
	{
		LogError("cannot write %s", s_sUsedLatelyFile);
		return;
	}
	int at;
	char key[64];
	StringMapSnapshot names = s_UsedLately.Snapshot();
	for (int i = 0; i < names.Length; i++)
	{
		names.GetKey(i, key, sizeof(key));
		if (UsedLately(key, USED_LATELY_KEEP) && s_UsedLately.GetValue(key, at))
		{
			file.WriteLine("%d %s", at, key);
		}
	}
	delete names;
	delete file;
}
