// titan-players: chat line about an open community vote (#401). Every
// `titan_vote_ad_interval` seconds (1800 by default, 0 = off) one vote of the
// website's board that is open now is named, the featured ones first, the next
// one each time, for players who keep the chat tips on. No open vote, nobody on
// the server or an API that does not know the votes yet: no line. It keeps away
// from the event line (events_ad.sp), so the two never stand under each other.
// `!votes` is the menu to vote (votes_menu.sp); the line names the word that
// opens this vote in it at once.

/** Seconds the event line has to itself, before and after it. */
#define VOTE_AD_GAP 120.0
/** Letters of the shortest word the line offers for `!votes <word>`. */
#define VOTE_AD_WORD_MIN 4

static ConVar g_cvVoteAdInterval;
static Handle g_hVoteAdTimer;
/** Which of the open votes the next line is about. */
static int g_iVoteAdNext;

void VotesAd_Init()
{
	g_cvVoteAdInterval = CreateConVar("titan_vote_ad_interval", "1800", "Seconds between the chat lines about open community votes (0 = off)", _, true, 0.0);
	g_cvVoteAdInterval.AddChangeHook(VotesAd_OnIntervalChanged);
	VotesAd_Schedule(g_cvVoteAdInterval.FloatValue);
}

public void VotesAd_OnIntervalChanged(ConVar convar, const char[] oldValue, const char[] newValue)
{
	VotesAd_Schedule(g_cvVoteAdInterval.FloatValue);
}

/** The next line is due in `seconds` (0 = none). */
static void VotesAd_Schedule(float seconds)
{
	if (g_hVoteAdTimer != null)
	{
		KillTimer(g_hVoteAdTimer);
		g_hVoteAdTimer = null;
	}
	if (seconds > 0.0)
	{
		g_hVoteAdTimer = CreateTimer(seconds, Timer_VoteAd);
	}
}

/** Log line per map: the vote lines are loaded, and how often they come. */
void VotesAd_OnMapStart()
{
	LogMessage("votes: a chat line about an open community vote every %d seconds (titan-players %s)", g_cvVoteAdInterval.IntValue, TITAN_VERSION);
}

public Action Timer_VoteAd(Handle timer)
{
	// This timer ends here: its handle must not be killed by the next schedule.
	g_hVoteAdTimer = null;
	float wait = EventsAd_Wait(VOTE_AD_GAP);
	if (wait > 0.0)
	{
		VotesAd_Schedule(wait);
		return Plugin_Stop;
	}
	VotesAd_Schedule(g_cvVoteAdInterval.FloatValue);
	if (g_bApi && Players_CountHumans() > 0)
	{
		TitanAPI_Get("/votes/open", null, OnVoteAdList, 0, 60, 0, 60);
	}
	return Plugin_Stop;
}

public void OnVoteAdList(int status, JSON body, const char[] error, any data)
{
	if (status != 200 || body == null)
	{
		return;
	}
	JSONArray items = view_as<JSONArray>(view_as<JSONObject>(body).Get("items"));
	if (items == null)
	{
		return;
	}
	if (items.Length > 0)
	{
		int index = g_iVoteAdNext++ % items.Length;
		JSONObject vote = view_as<JSONObject>(items.Get(index));
		char title[128], word[TITAN_SEARCH_LEN];
		vote.GetString("title", title, sizeof(title));
		bool featured = vote.GetBool("featured");
		delete vote;
		TitanAPI_SanitizeRemoteText(title, sizeof(title));
		if (title[0] != '\0')
		{
			VotesAd_Word(items, index, title, word, sizeof(word));
			VotesAd_Print(title, featured, word);
		}
	}
	delete items;
}

/** A word of this title that opens the vote at once in `!votes <word>`; "" without one. */
static void VotesAd_Word(JSONArray items, int index, const char[] title, char[] word, int maxlen)
{
	ArrayList names = new ArrayList(ByteCountToCells(128));
	ArrayList hits = new ArrayList();
	char name[128];
	for (int i = 0; i < items.Length; i++)
	{
		JSONObject vote = view_as<JSONObject>(items.Get(i));
		vote.GetString("title", name, sizeof(name));
		delete vote;
		TitanAPI_SanitizeRemoteText(name, sizeof(name));
		ReplaceString(name, sizeof(name), "|", " "); // splits names in a search
		names.PushString(name);
	}
	int len = 0;
	bool found = false;
	for (int i = 0; !found && i <= strlen(title); i++)
	{
		if (IsCharAlpha(title[i]) || IsCharNumeric(title[i]))
		{
			if (len < maxlen - 1)
			{
				word[len] = title[i];
			}
			len++;
			continue;
		}
		if (len >= VOTE_AD_WORD_MIN && len < maxlen)
		{
			word[len] = '\0';
			found = Lists_Find(names, word, hits) == 1 && hits.Get(0) == index;
		}
		len = 0;
	}
	if (!found)
	{
		word[0] = '\0';
	}
	delete names;
	delete hits;
}

static void VotesAd_Print(const char[] title, bool featured, const char[] word)
{
	char typed[TITAN_SEARCH_LEN + 8];
	FormatEx(typed, sizeof(typed), "!votes%s%s", word[0] != '\0' ? " " : "", word);
	int shown = 0;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Players_IsHuman(client) && Setting_Get(client, "tips", 1) != 0)
		{
			Titan_PrintPlain(client, "%s vote: %s%s%s (type %s%s%s to vote)", featured ? "Featured" : "Community", C_LIGHTYELLOW, title, C_WHITE, C_BLUE, typed, C_WHITE);
			shown++;
		}
	}
	LogMessage("votes: told %d players about \"%s\"", shown, title);
}
