// titan-mvm: the custom files of the current map's missions (titantf/titan#890). A mission names
// robot models, materials, HUD icons (ClassIcon), sounds and particles that TF2 does not ship, and
// TF2 neither precaches them nor puts them in the download list, so a player without them saw
// missing textures. On every MvM map start this reads each popfile of the map (and those they
// #base) and finds the files that are custom on this server: loose in tf/ or in a folder of
// tf/custom (stock files and files packed in the map are left alone). Those files, and what they
// need (a model's .vvd/.vtx/.phy and materials, a material's textures), are looked up, and the
// models, sounds and particles are precached. The files of the mission this map starts with and of
// those players switch to here go in the download list (mission-files-offer.sp, #1690). The same search counts what
// a mission would add to that list (MissionFiles_Weigh), so a map can start with one that brings little.
// Of a mission with more than OFFER_MOST files the robot pictures stay out of the list: one brings 284 of them in
// 288 files, 2 MB in all, and a new player waited three minutes for it.

#include "mission-files-offer.sp"
#include "mission-files-popfile.sp"
#include "mission-files-stock.sp"

// Entries of a precache or download table left free for the game and the other plugins.
#define MISSION_FILES_HEADROOM 256

static const char g_sMissionFilesTypes[][] = { ".mdl", ".vmt", ".vtf", ".wav", ".mp3", ".pcf" };

StringMap g_hMissionFilesSeen;
ArrayList g_hMissionFilesQueue;
ArrayList g_hMissionFilesFolders;
int g_iMissionFilesDownloads;
/** The files found now go in the download list; the others are counted in g_iMissionFilesLater. */
bool g_bMissionFilesOffer;
int g_iMissionFilesLater;
/** Only counts the files that a mission would put in the download list: nothing is offered or precached. */
bool g_bMissionFilesCount;
/** An offered mission brings more than OFFER_MOST files: its robot pictures are not offered. */
bool g_bMissionFilesBare;
int g_iMissionFilesModels;
int g_iMissionFilesSounds;
int g_iMissionFilesMissing;
int g_iMissionFilesFull;
char g_sMissionFilesMissing[PLATFORM_MAX_PATH];
char g_sMissionFilesFull[PLATFORM_MAX_PATH + 32];

void MissionFiles_OnMapStart()
{
	ArrayList popfiles = Mvm_Playing() ? Mission_CurrentPopfiles() : null;
	if (popfiles == null || popfiles.Length == 0)
	{
		return;
	}
	MissionOffer_OnMapStart(popfiles);
	char name[PLATFORM_MAX_PATH];
	g_bMissionFilesBare = false;
	for (int i = 0; i < popfiles.Length; i++)
	{
		popfiles.GetString(i, name, sizeof(name));
		if (MissionOffer_Wants(name) && MissionFiles_Weigh(name) > OFFER_MOST)
		{
			g_bMissionFilesBare = true;
		}
	}
	MissionFiles_Reset();
	ArrayList rest = new ArrayList(ByteCountToCells(PLATFORM_MAX_PATH));
	g_bMissionFilesOffer = true;
	for (int i = 0; i < popfiles.Length; i++)
	{
		popfiles.GetString(i, name, sizeof(name));
		if (MissionOffer_Wants(name))
		{
			MissionFiles_QueueMission(name);
		}
		else
		{
			rest.PushString(name);
		}
	}
	// The offered missions first: a file that another mission names too is in the list then.
	int next = MissionFiles_Work(0);
	g_bMissionFilesOffer = false;
	for (int i = 0; i < rest.Length; i++)
	{
		rest.GetString(i, name, sizeof(name));
		MissionFiles_QueueMission(name);
	}
	MissionFiles_Work(next);
	LogMessage("titan-mvm: %d custom files of %d of %d missions in the download list, %d of the others not, %d models and %d sounds precached",
		g_iMissionFilesDownloads, popfiles.Length - rest.Length, popfiles.Length, g_iMissionFilesLater, g_iMissionFilesModels, g_iMissionFilesSounds);
	delete rest;
	if (g_iMissionFilesMissing > 0)
	{
		LogMessage("titan-mvm: %d files the missions name are not on the server, for example %s",
			g_iMissionFilesMissing, g_sMissionFilesMissing);
	}
	if (g_iMissionFilesFull > 0)
	{
		LogError("%d mission files were left out: a table is full, for example %s", g_iMissionFilesFull, g_sMissionFilesFull);
	}
	delete g_hMissionFilesSeen;
	delete g_hMissionFilesQueue;
}

/** Players switched to this mission: its files go in the download list too. */
void MissionFiles_AddMission(const char[] popfile)
{
	g_bMissionFilesBare = MissionFiles_Weigh(popfile) > OFFER_MOST;
	MissionFiles_Reset();
	g_bMissionFilesOffer = true;
	MissionFiles_QueueMission(popfile);
	MissionFiles_Work(0);
	delete g_hMissionFilesSeen;
	delete g_hMissionFilesQueue;
}

/** How many files of its own a mission would put in the download list. Remembered: the search reads every one. */
int MissionFiles_Weigh(const char[] popfile)
{
	static StringMap weights;
	if (weights == null)
	{
		weights = new StringMap();
	}
	char key[PLATFORM_MAX_PATH];
	strcopy(key, sizeof(key), popfile);
	Mission_Lower(key);
	int files;
	if (weights.GetValue(key, files))
	{
		return files;
	}
	MissionFiles_Reset();
	g_bMissionFilesCount = true;
	MissionFiles_QueueMission(popfile);
	MissionFiles_Work(0);
	g_bMissionFilesCount = false;
	files = g_iMissionFilesDownloads;
	weights.SetValue(key, files);
	delete g_hMissionFilesSeen;
	delete g_hMissionFilesQueue;
	return files;
}

void MissionFiles_QueueMission(const char[] popfile)
{
	char path[PLATFORM_MAX_PATH];
	FormatEx(path, sizeof(path), "%s%s.pop", POPULATION_PATH, popfile);
	MissionFiles_Queue(path, false);
}

/** Looks at the queue from this place on; reading a file queues the files it names. Returns where the queue ends. */
int MissionFiles_Work(int from)
{
	char entry[PLATFORM_MAX_PATH + 1];
	int i = from;
	for (; i < g_hMissionFilesQueue.Length; i++)
	{
		g_hMissionFilesQueue.GetString(i, entry, sizeof(entry));
		MissionFiles_Process(entry);
	}
	return i;
}

void MissionFiles_Reset()
{
	delete g_hMissionFilesSeen;
	g_hMissionFilesSeen = new StringMap();
	delete g_hMissionFilesQueue;
	g_hMissionFilesQueue = new ArrayList(ByteCountToCells(PLATFORM_MAX_PATH + 1));
	delete g_hMissionFilesFolders;
	g_hMissionFilesFolders = new ArrayList(ByteCountToCells(PLATFORM_MAX_PATH));
	g_iMissionFilesDownloads = 0;
	g_iMissionFilesLater = 0;
	g_iMissionFilesModels = 0;
	g_iMissionFilesSounds = 0;
	g_iMissionFilesMissing = 0;
	g_iMissionFilesFull = 0;
	g_sMissionFilesMissing[0] = '\0';
	DirectoryListing dir = OpenDirectory("custom");
	if (dir == null)
	{
		return;
	}
	char name[PLATFORM_MAX_PATH];
	FileType type;
	while (dir.GetNext(name, sizeof(name), type))
	{
		if (type == FileType_Directory && name[0] != '.')
		{
			g_hMissionFilesFolders.PushString(name);
		}
	}
	delete dir;
}

/** Queues a file (a path from tf/) once; a quiet one, such as a model's .phy, may be absent. */
void MissionFiles_Queue(const char[] path, bool quiet)
{
	char key[PLATFORM_MAX_PATH];
	strcopy(key, sizeof(key), path);
	Mission_Lower(key);
	bool seen;
	if (g_hMissionFilesSeen.GetValue(key, seen))
	{
		return;
	}
	g_hMissionFilesSeen.SetValue(key, true);
	char entry[PLATFORM_MAX_PATH + 1];
	FormatEx(entry, sizeof(entry), "%s%s", quiet ? "?" : "", path);
	g_hMissionFilesQueue.PushString(entry);
}

void MissionFiles_Process(const char[] entry)
{
	bool quiet = entry[0] == '?';
	char path[PLATFORM_MAX_PATH];
	strcopy(path, sizeof(path), entry[quiet ? 1 : 0]);
	if (MissionFiles_EndsWith(path, ".pop"))
	{
		MissionFiles_ReadPopfile(path);
		return;
	}
	if (MissionFiles_IsStockPicture(path))
	{
		return;
	}
	char disk[PLATFORM_MAX_PATH], name[PLATFORM_MAX_PATH];
	int found = MissionFiles_Find(path, disk, name);
	if (found == -1 && !quiet)
	{
		MissionFiles_Missing(path);
	}
	if (found != 1)
	{
		return;
	}
	MissionFiles_Download(name);
	if (MissionFiles_EndsWith(name, ".mdl"))
	{
		MissionFiles_Model(name, disk);
	}
	else if (MissionFiles_EndsWith(name, ".vmt"))
	{
		MissionFiles_ReadMaterial(disk);
	}
	else if (MissionFiles_EndsWith(name, ".wav") || MissionFiles_EndsWith(name, ".mp3"))
	{
		MissionFiles_Sound(name);
	}
	else if (MissionFiles_EndsWith(name, ".pcf") && !g_bMissionFilesCount)
	{
		PrecacheGeneric(name, true);
	}
}

/**
 * 1 when the file is custom on this server: `disk` is where it lies under tf/ and `name` the
 * name to send (as spelt, or in lower case). 0 for a stock file or one packed in the map, -1
 * for a file the game cannot find.
 */
int MissionFiles_Find(const char[] path, char disk[PLATFORM_MAX_PATH], char name[PLATFORM_MAX_PATH])
{
	char folder[PLATFORM_MAX_PATH];
	strcopy(name, sizeof(name), path);
	for (int pass = 0; pass < 2; pass++)
	{
		if (pass == 1)
		{
			Mission_Lower(name);
			if (StrEqual(name, path))
			{
				break;
			}
		}
		if (FileExists(name))
		{
			strcopy(disk, sizeof(disk), name);
			return 1;
		}
		for (int i = 0; i < g_hMissionFilesFolders.Length; i++)
		{
			g_hMissionFilesFolders.GetString(i, folder, sizeof(folder));
			FormatEx(disk, sizeof(disk), "custom/%s/%s", folder, name);
			if (FileExists(disk))
			{
				return 1;
			}
		}
	}
	return FileExists(path, true) ? 0 : -1;
}

void MissionFiles_Missing(const char[] path)
{
	if (g_iMissionFilesMissing++ == 0)
	{
		strcopy(g_sMissionFilesMissing, sizeof(g_sMissionFilesMissing), path);
	}
}

/** Every file name in a line, also inside outputs ("!activator,$SetModel,models/x.mdl"). */
void MissionFiles_ScanLine(const char[] line)
{
	char raw[PLATFORM_MAX_PATH], quoted[PLATFORM_MAX_PATH];
	bool inQuotes = false;
	for (int i = 0; line[i] != '\0'; i++)
	{
		if (line[i] == '"')
		{
			inQuotes = !inQuotes;
		}
		if (line[i] != '.' || !MissionFiles_IsType(line[i]) || MissionFiles_PathChar(line[i + 4]))
		{
			continue;
		}
		int start = i;
		while (start > 0 && MissionFiles_PathChar(line[start - 1]))
		{
			start--;
		}
		int len = i + 4 - start + 1;
		if (len <= sizeof(raw))
		{
			strcopy(raw, len, line[start]);
			if (!inQuotes || !MissionFiles_Quoted(line, start, i + 4, quoted) || !MissionFiles_AddRaw(quoted, true))
			{
				MissionFiles_AddRaw(raw);
			}
		}
	}
}

bool MissionFiles_IsType(const char[] text)
{
	for (int i = 0; i < sizeof(g_sMissionFilesTypes); i++)
	{
		if (strncmp(text, g_sMissionFilesTypes[i], 4, false) == 0)
		{
			return true;
		}
	}
	return false;
}

bool MissionFiles_PathChar(int c)
{
	return IsCharAlpha(c) || IsCharNumeric(c) || c == '_' || c == '-' || c == '.' || c == '/' || c == '\\';
}

/** A character file names have only inside quotes: "models/my robot (red).mdl". */
bool MissionFiles_QuotedChar(int c)
{
	return MissionFiles_PathChar(c) || (c != '\0' && FindCharInString(" ()[]&'+!", c) != -1);
}

/** The longer name of a file name in quotes, back over spaces and brackets; false when there is none. */
bool MissionFiles_Quoted(const char[] line, int start, int end, char[] quoted, int size = PLATFORM_MAX_PATH)
{
	int from = start;
	while (from > 0 && MissionFiles_QuotedChar(line[from - 1]))
	{
		from--;
	}
	// A leading mark is not part of the name: ")mvm/alarm.wav" plays mvm/alarm.wav.
	while (from < start && !MissionFiles_PathChar(line[from]))
	{
		from++;
	}
	if (from == start || end - from + 1 > size)
	{
		return false;
	}
	strcopy(quoted, end - from + 1, line[from]);
	return true;
}

/**
 * Queues a file as a mission names it; models, materials, sounds and particles have their folder.
 * With `mustExist`, only when the game can find it; false when it was not queued.
 */
bool MissionFiles_AddRaw(const char[] raw, bool mustExist = false)
{
	char name[PLATFORM_MAX_PATH], path[PLATFORM_MAX_PATH];
	strcopy(name, sizeof(name), raw);
	ReplaceString(name, sizeof(name), "\\", "/");
	int start = 0;
	while (name[start] == '/')
	{
		start++;
	}
	char folder[16];
	if (MissionFiles_EndsWith(name, ".mdl"))
	{
		strcopy(folder, sizeof(folder), "models/");
	}
	else if (MissionFiles_EndsWith(name, ".vmt") || MissionFiles_EndsWith(name, ".vtf"))
	{
		strcopy(folder, sizeof(folder), "materials/");
	}
	else if (MissionFiles_EndsWith(name, ".wav") || MissionFiles_EndsWith(name, ".mp3"))
	{
		strcopy(folder, sizeof(folder), "sound/");
	}
	else if (MissionFiles_EndsWith(name, ".pcf"))
	{
		strcopy(folder, sizeof(folder), "particles/");
	}
	else
	{
		return false;
	}
	if (StrContains(name, "..") != -1)
	{
		return true;	// "../hud/x.vtf" leaves the folder: the game cannot send it
	}
	if (StrContains(name[start], folder, false) == 0)
	{
		strcopy(path, sizeof(path), name[start]);
	}
	else
	{
		FormatEx(path, sizeof(path), "%s%s", folder, name[start]);
	}
	if (mustExist)
	{
		char disk[PLATFORM_MAX_PATH], found[PLATFORM_MAX_PATH];
		if (MissionFiles_Find(path, disk, found) == -1)
		{
			return false;
		}
	}
	MissionFiles_Queue(path, false);
	return true;
}

void MissionFiles_Uncomment(char[] line)
{
	int comment = StrContains(line, "//");
	if (comment != -1)
	{
		line[comment] = '\0';
	}
}

bool MissionFiles_EndsWith(const char[] text, const char[] suffix)
{
	int len = strlen(text);
	int suffixLen = strlen(suffix);
	return len > suffixLen && strcmp(text[len - suffixLen], suffix, false) == 0;
}
