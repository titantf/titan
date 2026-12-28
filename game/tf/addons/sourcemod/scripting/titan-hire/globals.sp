// titan-hire: shared state. Offers and jobs of this server as the website last
// sent them, plus the clock this server counts for each job. A job is found by
// its id and its players by SteamID64, so nothing here depends on a slot.

#define HIRE_JOBS_MAX 32
#define HIRE_OFFERS_MAX 64
#define HIRE_ID_LEN 28
#define HIRE_STEAM_LEN 24
#define HIRE_NAME_LEN 48
#define HIRE_NOTE_LEN 96
#define HIRE_WORD_LEN 12
#define HIRE_POLL_SECONDS 5.0
#define HIRE_POLL_LIMIT 30.0        // a read without an answer after this is given up
#define HIRE_REPORT_SECONDS 30.0    // a running clock reports at least this often (the site pauses it after 90)
#define HIRE_SWITCH_SECONDS 3.0     // a clock that starts and stops reports no faster than this
#define HIRE_TRUST_SECONDS 20.0     // this long after a report the site may still answer with the state before it
#define HIRE_PLACE_GRACE 5.0        // off the spot this long is a death or a step, not leaving it
#define HIRE_WAIT_SECONDS 300       // a job whose clock stands still ends after this (awaySeconds there)
#define HIRE_MIN_MINUTES 5          // HIRE_LIMITS of packages/contracts/src/hire-rules.ts
#define HIRE_MAX_MINUTES 240

enum struct HireOffer
{
	char id[HIRE_ID_LEN];
	char steamId[HIRE_STEAM_LEN];
	char name[HIRE_NAME_LEN];
	char note[HIRE_NOTE_LEN];
	bool standsAsTarget;   // else the player looks for a target
	int price;             // gems per minute
	int minMinutes;
	int maxMinutes;
	int reputation;
}

enum struct HireJob
{
	char id[HIRE_ID_LEN];
	char status[HIRE_WORD_LEN];     // asked, waiting, running, done, declined, expired
	char asker[HIRE_STEAM_LEN];
	char hirer[HIRE_STEAM_LEN];
	char hirerName[HIRE_NAME_LEN];
	char target[HIRE_STEAM_LEN];
	char targetName[HIRE_NAME_LEN];
	char endedWhy[HIRE_WORD_LEN];
	int minutes;
	int price;
	int total;
	int feePercent;
	int fee;
	int paid;
	int refunded;
	int answerIn;                   // seconds, at `at`
	int waitIn;                     // seconds, at `at`
	float at;                       // GetEngineTime() of the site's answer
	// The clock of this server:
	float worked;                   // seconds worked in all
	char state[HIRE_WORD_LEN];      // run, or why it stands still: start, left, team, away, map
	char sent[HIRE_WORD_LEN];       // the state the site knows
	int sentMinute;                 // full minutes the site knows
	float sentAt;
	float inPlaceAt;                // last time the target stood in place
}

/** What a player is choosing in the menus. */
enum struct HireChoice
{
	char offerId[HIRE_ID_LEN];
	char name[HIRE_NAME_LEN];
	bool asTarget;                  // the player who chooses would be the target
	int price;
	int minutes;
	int minMinutes;
	int maxMinutes;
	int feePercent;
}

bool g_bApi;
bool g_bHud;
int g_FeePercent = 10;
int g_JobCount;
HireJob g_Jobs[HIRE_JOBS_MAX];
int g_OfferCount;
HireOffer g_Offers[HIRE_OFFERS_MAX];
bool g_Loaded;                      // the board was read at least once
bool g_Polling;
float g_PollAt;
int g_Epoch;                        // bumped by every answer newer than a read in flight
int g_PollEpoch;
bool g_Pending[MAXPLAYERS + 1];     // one choice of the player is on its way
HireChoice g_Choice[MAXPLAYERS + 1];
char g_Steam[MAXPLAYERS + 1][HIRE_STEAM_LEN];

bool Hire_IsHuman(int client)
{
	return client > 0 && client <= MaxClients && IsClientInGame(client) && !IsFakeClient(client);
}

void Hire_ResetClient(int client)
{
	g_Pending[client] = false;
	g_Steam[client][0] = '\0';
}

/** The player's SteamID64, kept because the clock asks every second. */
bool Hire_SteamOf(int client, char[] steamId, int maxlen)
{
	if (g_Steam[client][0] == '\0' && (!g_bApi || !TitanAPI_GetSteamId64(client, g_Steam[client], HIRE_STEAM_LEN)))
	{
		g_Steam[client][0] = '\0';
		steamId[0] = '\0';
		return false;
	}
	strcopy(steamId, maxlen, g_Steam[client]);
	return true;
}

/** The player in game with this SteamID64, else 0. */
int Hire_FindClient(const char[] steamId)
{
	char own[HIRE_STEAM_LEN];
	for (int i = 1; i <= MaxClients; i++)
	{
		if (Hire_IsHuman(i) && Hire_SteamOf(i, own, sizeof(own)) && StrEqual(own, steamId))
		{
			return i;
		}
	}
	return 0;
}

bool Hire_IsOpen(int job)
{
	return StrEqual(g_Jobs[job].status, "waiting") || StrEqual(g_Jobs[job].status, "running");
}

bool Hire_IsAsked(int job)
{
	return StrEqual(g_Jobs[job].status, "asked");
}

int Hire_FindJob(const char[] id)
{
	for (int i = 0; i < g_JobCount; i++)
	{
		if (StrEqual(g_Jobs[i].id, id))
		{
			return i;
		}
	}
	return -1;
}

/** The job this player is in: the held one first, then a question; -1 without one. */
int Hire_JobOf(int client)
{
	char steamId[HIRE_STEAM_LEN];
	if (!Hire_SteamOf(client, steamId, sizeof(steamId)))
	{
		return -1;
	}
	int asked = -1;
	for (int i = 0; i < g_JobCount; i++)
	{
		if (!StrEqual(g_Jobs[i].hirer, steamId) && !StrEqual(g_Jobs[i].target, steamId))
		{
			continue;
		}
		if (Hire_IsOpen(i))
		{
			return i;
		}
		if (Hire_IsAsked(i) && (asked == -1 || !StrEqual(g_Jobs[i].asker, steamId)))
		{
			asked = i;
		}
	}
	return asked;
}

int Hire_FindOffer(const char[] id)
{
	for (int i = 0; i < g_OfferCount; i++)
	{
		if (StrEqual(g_Offers[i].id, id))
		{
			return i;
		}
	}
	return -1;
}

int Hire_OfferOf(int client)
{
	char steamId[HIRE_STEAM_LEN];
	if (!Hire_SteamOf(client, steamId, sizeof(steamId)))
	{
		return -1;
	}
	for (int i = 0; i < g_OfferCount; i++)
	{
		if (StrEqual(g_Offers[i].steamId, steamId))
		{
			return i;
		}
	}
	return -1;
}

void Hire_NameOf(int job, bool hirer, char[] out, int maxlen)
{
	if (hirer)
	{
		strcopy(out, maxlen, g_Jobs[job].hirerName);
	}
	else
	{
		strcopy(out, maxlen, g_Jobs[job].targetName);
	}
}

/** What the target gets for `minutes`, after the fee (hireSplit of the site). */
int Hire_Payout(int minutes, int price, int feePercent)
{
	int gross = minutes * price;
	return gross - gross * feePercent / 100;
}

/** Full minutes worked, as this server counts them. */
int Hire_Minutes(int job)
{
	int minutes = RoundToFloor(g_Jobs[job].worked) / 60;
	return minutes < g_Jobs[job].minutes ? minutes : g_Jobs[job].minutes;
}

int Hire_SecondsLeft(int job)
{
	int left = g_Jobs[job].minutes * 60 - RoundToFloor(g_Jobs[job].worked);
	return left > 0 ? left : 0;
}

/** Seconds the site gave, counted down since its answer. */
int Hire_Left(int seconds, float at)
{
	int left = seconds - RoundToFloor(GetEngineTime() - at);
	return left > 0 ? left : 0;
}

/** Both on one internet connection: the site makes no deal between them. */
bool Hire_SameAddress(const char[] one, const char[] two)
{
	int a = Hire_FindClient(one);
	int b = Hire_FindClient(two);
	char ipA[64], ipB[64];
	return a != 0 && b != 0 && GetClientIP(a, ipA, sizeof(ipA)) && GetClientIP(b, ipB, sizeof(ipB))
		&& StrEqual(ipA, ipB);
}

void Hire_Unavailable(int client)
{
	Titan_PrintToChat(client, "The farm market is unavailable right now. Please try again later.");
}
