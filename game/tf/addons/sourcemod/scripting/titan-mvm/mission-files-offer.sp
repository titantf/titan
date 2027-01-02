// titan-mvm: which missions' files a first join downloads (titantf/titan#1690). TF2 fetches the files of a join
// one by one, and a map can have 60 missions with 1,000 custom files between them, while 6 of 7 rounds of a map play
// one mission only. So the download list gets the files of the mission this map starts with, and those of the
// missions somebody switched to here in the last OFFER_DAYS days, while they bring OFFER_MOST files at most together.
// mission-files.sp still precaches for all of them.
//
// Half of the missions bring 10 files or fewer, but one in twenty more than 200, a wait of a minute for a new player.
// So a map does not start by chance with a mission of more than OFFER_MOST files. Players can still switch to it.
//
// After a switch to another mission its files go in the list within seconds (mission-files-walk.sp), for everyone who joins from then on. Players
// who are here already and do not have Titan Launcher are told how to get them. The missions switched to are kept in
// OFFER_FILE without player data, "<unix time> <mission>" per line.
//
// Log lines (grep "mission files:"):
//   mission files: <mission> brings <n> files of its own, so this map starts with <mission> (<n> files)
//   mission files: a switch to <mission> put <n> more files in the download list, in <n> frames of at most <ms> ms

#include <titan/common/launcher-files>
#include "mission-files-offer-pure.sp"

#define OFFER_FILE "data/titan-mission-switches.txt"
#define OFFER_LOOK 2.0
/** The most files of its own a mission brings to be started by chance. */
#define OFFER_MOST 60
/** Missions looked at for that; on a few maps every mission brings more. */
#define OFFER_TRIES 12
/** TF2 starts a map with the map's own mission, before ours loads (mission-wait.sp): not a switch until then. */
#define OFFER_SETTLE 30.0

/** Lower-case mission -> unix time of the last switch to it on this server. */
static StringMap s_OfferSwitched;
/** Lower-case missions of this map whose files are in the download list. */
static StringMap s_OfferListed;
static char s_sOfferPicked[PLATFORM_MAX_PATH];
static char s_sOfferLast[PLATFORM_MAX_PATH];

/** The mission this map starts with, "" for none (Mission_LoadRandom). */
void MissionOffer_Picked(const char[] popfile)
{
	strcopy(s_sOfferPicked, sizeof(s_sOfferPicked), popfile);
}

/** Puts a lighter mission of the map in `popfile`, a mission picked by chance, when that brings too many files. */
void MissionOffer_Lighten(ArrayList popfiles, char[] popfile, int maxlen)
{
	int files = MissionFiles_Weigh(popfile);
	if (files <= OFFER_MOST)
	{
		return;
	}
	char heavy[PLATFORM_MAX_PATH], name[PLATFORM_MAX_PATH];
	strcopy(heavy, sizeof(heavy), popfile);
	int least = files;
	ArrayList left = popfiles.Clone();
	left.Erase(Mission_FindName(left, heavy));
	for (int i = 1; i < OFFER_TRIES && left.Length > 0 && least > OFFER_MOST; i++)
	{
		int at = Pool_Pick(left);
		left.GetString(at, name, sizeof(name));
		left.Erase(at);
		int weight = MissionFiles_Weigh(name);
		if (weight < least)
		{
			least = weight;
			strcopy(popfile, maxlen, name);
		}
	}
	delete left;
	LogMessage("mission files: %s brings %d files of its own, so this map starts with %s (%d files)", heavy, files, popfile, least);
}

/** Before the files of this map's missions are looked up: which missions' files go in the download list. */
void MissionOffer_OnMapStart(ArrayList popfiles)
{
	if (s_OfferSwitched == null)
	{
		MissionOffer_Read();
		s_OfferListed = new StringMap();
	}
	s_OfferListed.Clear();
	s_sOfferLast[0] = '\0';
	char name[PLATFORM_MAX_PATH], key[PLATFORM_MAX_PATH];
	int room = OFFER_MOST;
	if (s_sOfferPicked[0] != '\0')
	{
		strcopy(key, sizeof(key), s_sOfferPicked);
		Mission_Lower(key);
		s_OfferListed.SetValue(key, true);
		room -= MissionFiles_Weigh(s_sOfferPicked);
	}
	int at;
	for (int i = 0; i < popfiles.Length && room > 0; i++)
	{
		popfiles.GetString(i, name, sizeof(name));
		strcopy(key, sizeof(key), name);
		Mission_Lower(key);
		if (MissionOffer_Wants(key) || !s_OfferSwitched.GetValue(key, at) || GetTime() - at >= OFFER_DAYS * 86400)
		{
			continue;
		}
		int weight = MissionFiles_Weigh(name);
		if (weight <= room)
		{
			s_OfferListed.SetValue(key, true);
			room -= weight;
		}
	}
	CreateTimer(OFFER_LOOK, MissionOffer_Look, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
}

/** The files of this mission go in the download list at map start. */
bool MissionOffer_Wants(const char[] popfile)
{
	char key[PLATFORM_MAX_PATH];
	strcopy(key, sizeof(key), popfile);
	Mission_Lower(key);
	bool listed;
	return s_OfferListed.GetValue(key, listed);
}

public Action MissionOffer_Look(Handle timer)
{
	if (MissionWalk_Running())
	{
		return Plugin_Continue; // a newer switch waits for the files of this one
	}
	char running[PLATFORM_MAX_PATH];
	Mvm_Popfile(running, sizeof(running));
	if (running[0] == '\0' || StrEqual(running, s_sOfferLast, false))
	{
		return Plugin_Continue;
	}
	bool picked = StrEqual(running, s_sOfferPicked, false);
	if (s_sOfferLast[0] == '\0' && !picked && GetGameTime() < OFFER_SETTLE)
	{
		return Plugin_Continue;
	}
	strcopy(s_sOfferLast, sizeof(s_sOfferLast), running);
	ArrayList list = picked ? null : Mission_CurrentPopfiles();
	if (list == null || Mission_FindName(list, running) == -1)
	{
		return Plugin_Continue;
	}
	char key[PLATFORM_MAX_PATH];
	strcopy(key, sizeof(key), running);
	Mission_Lower(key);
	s_OfferSwitched.SetValue(key, GetTime());
	MissionOffer_Write();
	bool listed;
	if (!s_OfferListed.GetValue(key, listed))
	{
		s_OfferListed.SetValue(key, true);
		MissionWalk_Start(running);
	}
	return Plugin_Continue;
}

/** The files of a mission somebody switched to are in the download list now (mission-files-walk.sp). */
void MissionOffer_Added(const char[] popfile, int added, int frames, float longest)
{
	LogMessage("mission files: a switch to %s put %d more files in the download list, in %d frames of at most %.1f ms",
		popfile, added, frames, longest);
	if (added <= 0)
	{
		return;
	}
	for (int i = 1; i <= MaxClients; i++)
	{
		if (Mvm_IsHuman(i) && !Titan_HasLauncherFiles(i))
		{
			Titan_PrintPlain(i, "This mission has its own robot pictures or sounds. If you miss some, reconnect to download most of them. Titan Launcher has them all.");
		}
	}
}

static void MissionOffer_Read()
{
	s_OfferSwitched = new StringMap();
	char path[PLATFORM_MAX_PATH], line[PLATFORM_MAX_PATH + 16], mission[PLATFORM_MAX_PATH];
	BuildPath(Path_SM, path, sizeof(path), OFFER_FILE);
	File file = OpenFile(path, "r");
	int now = GetTime();
	int at;
	while (file != null && file.ReadLine(line, sizeof(line)))
	{
		if (Offer_Parse(line, now, at, mission, sizeof(mission)))
		{
			s_OfferSwitched.SetValue(mission, at);
		}
	}
	delete file;
}

static void MissionOffer_Write()
{
	char path[PLATFORM_MAX_PATH], mission[PLATFORM_MAX_PATH];
	BuildPath(Path_SM, path, sizeof(path), OFFER_FILE);
	File file = OpenFile(path, "w");
	if (file == null)
	{
		LogError("titan-mvm: cannot write %s", path);
		return;
	}
	int now = GetTime();
	int at;
	StringMapSnapshot missions = s_OfferSwitched.Snapshot();
	for (int i = 0; i < missions.Length; i++)
	{
		missions.GetKey(i, mission, sizeof(mission));
		if (s_OfferSwitched.GetValue(mission, at) && now - at < OFFER_DAYS * 86400)
		{
			file.WriteLine("%d %s", at, mission);
		}
	}
	delete missions;
	delete file;
}
