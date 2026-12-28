// titan-server: did several games crash while they loaded the same map (#1453)? dropwatch.sp calls this. Log only.
//
// A game that loads a map is often silent for a while, so silence alone says nothing here. Only a player whose
// connection ends with "timed out" before entering counts, at the time of their last packet: the engine can take
// five minutes to give up. That one player is in the log already ("[Join] ... why=timed_out", launcherlog.sp).
// With the third one whose last packet lies within DROPLOADING_WINDOW seconds, one line is written for all of them:
//
//   [Drop] loading group: map=<map> started=14s gone=3 spread=6s quiet=1 loading=2 players=5 silent=0
//
// started = seconds from the start of the map to the first of these last packets, below 0 = before it. spread = from
// the first to the last of them. quiet = players still on the list as loading, whose game went silent in the same
// moments. loading = all who load now, players = who is in the game, silent = those of them who went silent then too.

/** The last games of a group are given up a little later: the line waits this many seconds. */
#define DROPLOADING_SETTLE 10.0
#define DROPLOADING_KEEP 32

static bool s_bDropLoading[MAXPLAYERS + 1];
static float s_fLoadingSilent[MAXPLAYERS + 1]; // time of the last packet, 0 = answers
static float s_fLoadingGone[DROPLOADING_KEEP]; // last packets of those who timed out, the oldest is overwritten
static int s_iLoadingGone;
static float s_fLoadingNoted;                  // see DropLoading_Step
static float s_fLoadingWrite;                  // when the line is written, 0 = no line waits
static float s_fLoadingMapStart;
static float s_fLoadingNotedMapStart;
static char s_sLoadingMap[PLATFORM_MAX_PATH];

void DropLoading_OnMapStart()
{
	s_fLoadingMapStart = GetEngineTime();
}

/** Also runs on a map change: everybody loads again. */
void DropLoading_OnClientConnected(int client)
{
	s_bDropLoading[client] = !IsFakeClient(client);
	s_fLoadingSilent[client] = 0.0;
}

void DropLoading_OnClientPutInServer(int client)
{
	s_bDropLoading[client] = false;
}

/** The player leaves. */
void DropLoading_OnDisconnect(int client, bool timedOut)
{
	if (!s_bDropLoading[client])
	{
		return;
	}
	s_bDropLoading[client] = false;
	if (!timedOut)
	{
		return;
	}
	float now = GetEngineTime();
	float last = s_fLoadingSilent[client] == 0.0 ? now : s_fLoadingSilent[client];
	s_fLoadingGone[s_iLoadingGone] = last;
	s_iLoadingGone = (s_iLoadingGone + 1) % DROPLOADING_KEEP;
	if (DropLoading_Step(s_fLoadingGone, DROPLOADING_KEEP, last, s_fLoadingNoted))
	{
		s_fLoadingWrite = now + DROPLOADING_SETTLE;
		s_fLoadingNotedMapStart = s_fLoadingMapStart;
		Server_GetMapName(s_sLoadingMap, sizeof(s_sLoadingMap));
	}
}

/** Each tick of dropwatch.sp. `silent` holds the last packets of the players in the game, 0 = answers. */
void DropLoading_Tick(const float[] silent, float now, float quiet)
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!s_bDropLoading[client] || !IsClientConnected(client) || IsClientInGame(client))
		{
			continue;
		}
		if (!IsClientTimingOut(client))
		{
			s_fLoadingSilent[client] = 0.0;
		}
		else if (s_fLoadingSilent[client] == 0.0)
		{
			// Silent since the last map already: the game was gone before this one.
			s_fLoadingSilent[client] = silent[client] != 0.0 ? silent[client] : now - quiet;
		}
	}
	if (s_fLoadingWrite != 0.0 && now >= s_fLoadingWrite)
	{
		s_fLoadingWrite = 0.0;
		DropLoading_Write(silent);
	}
}

static void DropLoading_Write(const float[] silent)
{
	float first, last;
	int gone = DropLoading_Together(s_fLoadingGone, DROPLOADING_KEEP, s_fLoadingNoted, first, last);
	int quiet, loading, players, dropped;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!IsClientConnected(client) || IsFakeClient(client))
		{
			continue;
		}
		if (IsClientInGame(client))
		{
			players++;
			dropped += DropLoading_Has(silent[client], s_fLoadingNoted) ? 1 : 0;
		}
		else if (s_bDropLoading[client])
		{
			loading++;
			quiet += DropLoading_Has(s_fLoadingSilent[client], s_fLoadingNoted) ? 1 : 0;
		}
	}
	LogMessage("[Drop] loading group: map=%s started=%ds gone=%d spread=%ds quiet=%d loading=%d players=%d silent=%d",
		s_sLoadingMap, RoundToFloor(first - s_fLoadingNotedMapStart), gone, RoundToFloor(last - first),
		quiet, loading, players, dropped);
}
