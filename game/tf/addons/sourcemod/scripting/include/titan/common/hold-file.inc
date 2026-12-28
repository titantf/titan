// Punishments with an end that the website does not know (titantf/titan#3603): a passed vote kick, a mute by a vote. Every plugin update
// loads the plugins anew at the next map change, and a StringMap in memory is empty then. So the list is also a file,
// "<key> <cell> <cell> ..." per line, and one of the cells is the unix time at which the entry ends.
#if defined _titan_common_hold_file_included
 #endinput
#endif
#define _titan_common_hold_file_included

/** The most cells of one entry. */
#define HOLD_FILE_CELLS 4

/** One file per port: servers of one install share the data folder. */
static void HoldFile_Path(const char[] list, char[] path, int maxlen)
{
	ConVar port = FindConVar("hostport");
	BuildPath(Path_SM, path, maxlen, "data/titan-holds-%s-%d.txt", list, port != null ? port.IntValue : 0);
}

/**
 * Writes the entries that still run.
 *
 * @param holds   Key without spaces → array of `cells` cells.
 * @param list    Names the file.
 * @param cells   Cells per entry, at most HOLD_FILE_CELLS.
 * @param end     Which of them is the end (unix time).
 */
stock void HoldFile_Save(StringMap holds, const char[] list, int cells, int end)
{
	char path[PLATFORM_MAX_PATH], key[64], line[128];
	HoldFile_Path(list, path, sizeof(path));
	File file = OpenFile(path, "w");
	if (file == null)
	{
		LogError("cannot write %s", path);
		return;
	}
	int hold[HOLD_FILE_CELLS];
	StringMapSnapshot keys = holds.Snapshot();
	for (int i = 0; i < keys.Length; i++)
	{
		keys.GetKey(i, key, sizeof(key));
		if (!holds.GetArray(key, hold, cells) || hold[end] <= GetTime())
		{
			continue;
		}
		strcopy(line, sizeof(line), key);
		for (int cell = 0; cell < cells; cell++)
		{
			Format(line, sizeof(line), "%s %d", line, hold[cell]);
		}
		file.WriteLine("%s", line);
	}
	delete keys;
	delete file;
}

/** Puts the entries of the file that still run in `holds`; the same parameters as HoldFile_Save. */
stock void HoldFile_Load(StringMap holds, const char[] list, int cells, int end)
{
	char path[PLATFORM_MAX_PATH], line[128], parts[HOLD_FILE_CELLS + 1][64];
	HoldFile_Path(list, path, sizeof(path));
	File file = OpenFile(path, "r");
	int hold[HOLD_FILE_CELLS];
	while (file != null && file.ReadLine(line, sizeof(line)))
	{
		TrimString(line);
		if (ExplodeString(line, " ", parts, sizeof(parts), sizeof(parts[])) != cells + 1)
		{
			continue;
		}
		for (int cell = 0; cell < cells; cell++)
		{
			hold[cell] = StringToInt(parts[cell + 1]);
		}
		if (hold[end] > GetTime())
		{
			holds.SetArray(parts[0], hold, cells);
		}
	}
	delete file;
}
