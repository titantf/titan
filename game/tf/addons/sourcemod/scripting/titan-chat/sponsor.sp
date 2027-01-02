// titan-chat: the sponsor line (titantf/titan#99, #953), one labelled ad in chat:
//
//   titan.tf | Sponsor <name>: <text> <address>
//
// Staff book it on the website and an admin approves it; the API answers null
// when none runs, for Titan+ members and for players known to be under 18, and
// then nothing is printed. Rules here: never during a fight (a player reads it
// only while dead or between rounds), at most once per `titan_sponsor_line_minutes`
// per SteamID (kept across map changes), and never with the `tips` setting off.

#define SPONSOR_RETRY_SECONDS 300

static ConVar g_cvSponsorMinutes;
static StringMap s_SponsorNext;                    // steamId64 → GetTime() of the next ask
static int s_SponsorPending[MAXPLAYERS + 1];       // userid with a request in flight (0 = none)
static bool s_bBetweenRounds;

void Sponsor_Init()
{
	s_SponsorNext = new StringMap();
	g_cvSponsorMinutes = CreateConVar("titan_sponsor_line_minutes", "15",
		"Minutes before a player can read the sponsor line in chat again (0 = off)", _, true, 0.0, true, 1440.0);
	HookEvent("player_death", Event_SponsorDeath);
	HookEvent("teamplay_round_win", Event_SponsorRoundOver, EventHookMode_PostNoCopy);
	HookEvent("mvm_wave_complete", Event_SponsorRoundOver, EventHookMode_PostNoCopy);
	HookEvent("mvm_mission_complete", Event_SponsorRoundOver, EventHookMode_PostNoCopy);
	HookEvent("teamplay_round_start", Event_SponsorRoundOn, EventHookMode_PostNoCopy);
	HookEvent("mvm_begin_wave", Event_SponsorRoundOn, EventHookMode_PostNoCopy);
}

/** A new map starts in play; forget the players whose wait is over. */
void Sponsor_OnMapStart()
{
	s_bBetweenRounds = false;
	StringMapSnapshot players = s_SponsorNext.Snapshot();
	char steamId[24];
	for (int i = 0; i < players.Length; i++)
	{
		players.GetKey(i, steamId, sizeof(steamId));
		if (Sponsor_WaitIsOver(steamId))
		{
			s_SponsorNext.Remove(steamId);
		}
	}
	delete players;
}

void Sponsor_OnDisconnect(int client)
{
	s_SponsorPending[client] = 0;
}

static bool Sponsor_WaitIsOver(const char[] steamId)
{
	int next = 0;
	return !s_SponsorNext.GetValue(steamId, next) || GetTime() >= next;
}

/** Whether this player may read an ad at all: loaded, tips on, no Titan+. */
static bool Sponsor_MayRead(int client)
{
	return g_bApi && g_cvSponsorMinutes.IntValue > 0 && Chat_IsHuman(client)
		&& g_Cache[client].loaded && g_Cache[client].tips && !g_Cache[client].plus;
}

/** Not in a fight: dead, or the round is over. */
static bool Sponsor_IsQuiet(int client)
{
	return s_bBetweenRounds || !IsPlayerAlive(client);
}

public void Event_SponsorDeath(Event event, const char[] name, bool dontBroadcast)
{
	// A Dead Ringer spy is still alive.
	if (event.GetInt("death_flags") & TF_DEATHFLAG_DEADRINGER)
	{
		return;
	}
	Sponsor_Ask(GetClientOfUserId(event.GetInt("userid")));
}

public void Event_SponsorRoundOver(Event event, const char[] name, bool dontBroadcast)
{
	s_bBetweenRounds = true;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Sponsor_MayRead(client))
		{
			// Spread out, so a full server does not ask in one frame. The next round starts after 5 s (#7064).
			CreateTimer(GetRandomFloat(0.5, 4.0), Timer_SponsorAsk, GetClientUserId(client), TIMER_FLAG_NO_MAPCHANGE);
		}
	}
}

public void Event_SponsorRoundOn(Event event, const char[] name, bool dontBroadcast)
{
	s_bBetweenRounds = false;
}

public Action Timer_SponsorAsk(Handle timer, any userId)
{
	int client = GetClientOfUserId(userId);
	if (client != 0 && Sponsor_IsQuiet(client))
	{
		Sponsor_Ask(client);
	}
	return Plugin_Stop;
}

static void Sponsor_Ask(int client)
{
	char steamId[24];
	if (!Sponsor_MayRead(client) || s_SponsorPending[client] != 0
		|| !TitanAPI_GetSteamId64(client, steamId, sizeof(steamId)) || !Sponsor_WaitIsOver(steamId))
	{
		return;
	}
	// With no answer, no sponsor or a fight by then: ask again after this.
	s_SponsorNext.SetValue(steamId, GetTime() + SPONSOR_RETRY_SECONDS);
	s_SponsorPending[client] = GetClientUserId(client);
	char path[64];
	Format(path, sizeof(path), "/players/%s/sponsor-line", steamId);
	TitanAPI_Get(path, null, Sponsor_OnLoaded, GetClientUserId(client));
}

public void Sponsor_OnLoaded(int httpStatus, JSON body, const char[] error, any userId)
{
	int client = GetClientOfUserId(userId);
	if (client == 0)
	{
		return;
	}
	s_SponsorPending[client] = 0;
	if (httpStatus != 200 || body == null)
	{
		return;
	}
	JSONObject root = view_as<JSONObject>(body);
	if (!root.HasKey("line") || root.IsNull("line"))
	{
		return;
	}
	// Byte limits of the contract (@hype/contracts/sponsor-lines) plus the end of the string.
	char sponsor[33], text[91], link[65];
	JSONObject line = view_as<JSONObject>(root.Get("line"));
	line.GetString("sponsor", sponsor, sizeof(sponsor));
	line.GetString("text", text, sizeof(text));
	line.GetString("link", link, sizeof(link));
	delete line;
	TitanAPI_SanitizeRemoteText(sponsor, sizeof(sponsor));
	TitanAPI_SanitizeRemoteText(text, sizeof(text));
	TitanAPI_SanitizeRemoteText(link, sizeof(link));
	// The answer came later: the player may have respawned or turned tips off.
	char steamId[24];
	if (sponsor[0] == '\0' || text[0] == '\0' || !Sponsor_MayRead(client) || !Sponsor_IsQuiet(client)
		|| !TitanAPI_GetSteamId64(client, steamId, sizeof(steamId)))
	{
		return;
	}
	s_SponsorNext.SetValue(steamId, GetTime() + g_cvSponsorMinutes.IntValue * 60);
	Titan_PrintPlain(client, "%sSponsor%s %s: %s %s%s", C_SPONSOR, C_WHITE, sponsor, text, C_BLUE, link);
}
