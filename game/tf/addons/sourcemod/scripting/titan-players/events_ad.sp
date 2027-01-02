// titan-players: chat line about an event that starts soon (#402). Every
// `titan_event_ad_interval` seconds (900 by default, 0 = off) one event of the
// website's calendar that starts within a day is named, the next one each time,
// for players who keep the chat tips on. No event soon: no line. The start of
// an event is told by the website (`sm_ga_chat`, titan-server/broadcast.sp).

/** How far ahead an event is named. */
#define EVENT_AD_AHEAD 86400

static ConVar g_cvEventAdInterval;
static Handle g_hEventAdTimer;
/** Which of the events that start soon the next line is about. */
static int g_iEventAdNext;
/** Engine time of the last tick of the timer, or of its start. */
static float g_fEventAdTick;

void EventsAd_Init()
{
	g_cvEventAdInterval = CreateConVar("titan_event_ad_interval", "900", "Seconds between the chat lines about events that start within a day (0 = off)", _, true, 0.0);
	g_cvEventAdInterval.AddChangeHook(EventsAd_OnIntervalChanged);
	EventsAd_StartTimer();
}

public void EventsAd_OnIntervalChanged(ConVar convar, const char[] oldValue, const char[] newValue)
{
	EventsAd_StartTimer();
}

static void EventsAd_StartTimer()
{
	if (g_hEventAdTimer != null)
	{
		KillTimer(g_hEventAdTimer);
		g_hEventAdTimer = null;
	}
	float interval = g_cvEventAdInterval.FloatValue;
	if (interval > 0.0)
	{
		g_fEventAdTick = GetEngineTime();
		g_hEventAdTimer = CreateTimer(interval, Timer_EventAd, _, TIMER_REPEAT);
	}
}

/**
 * Seconds another chat line (votes_ad.sp) waits so it does not stand next to
 * the event line; 0.0 = it may come now. The event line has `gap` seconds to
 * itself before and after it, at most a fifth of its interval, so one wait is
 * always enough.
 */
float EventsAd_Wait(float gap)
{
	float interval = g_cvEventAdInterval.FloatValue;
	if (interval <= 0.0)
	{
		return 0.0;
	}
	if (gap > interval / 5.0)
	{
		gap = interval / 5.0;
	}
	float since = GetEngineTime() - g_fEventAdTick;
	return since < gap || since > interval - gap ? gap * 2.0 + 1.0 : 0.0;
}

/** Log line per map: the event lines are loaded, and how often they come. */
void EventsAd_OnMapStart()
{
	LogMessage("events: a chat line about the next event every %d seconds (titan-players %s)", g_cvEventAdInterval.IntValue, TITAN_VERSION);
}

public Action Timer_EventAd(Handle timer)
{
	g_fEventAdTick = GetEngineTime();
	if (g_bApi && Players_CountHumans() > 0)
	{
		TitanAPI_Get("/events/upcoming", null, OnEventAdList, 0, 60, 0, 60);
	}
	return Plugin_Continue;
}

public void OnEventAdList(int status, JSON body, const char[] error, any data)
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
	char title[128];
	int startAt;
	if (EventsAd_Pick(items, title, sizeof(title), startAt))
	{
		EventsAd_Print(title, startAt - GetTime());
	}
	delete items;
}

/** The next event in turn that starts within EVENT_AD_AHEAD; false when there is none. */
static bool EventsAd_Pick(JSONArray items, char[] title, int maxlen, int &startAt)
{
	int now = GetTime();
	int[] soon = new int[items.Length + 1];
	int count = 0;
	for (int i = 0; i < items.Length; i++)
	{
		JSONObject e = view_as<JSONObject>(items.Get(i));
		int at = e.GetInt("startAt");
		if (at > now && at <= now + EVENT_AD_AHEAD)
		{
			soon[count++] = i;
		}
		delete e;
	}
	if (count == 0)
	{
		return false;
	}
	JSONObject picked = view_as<JSONObject>(items.Get(soon[g_iEventAdNext++ % count]));
	startAt = picked.GetInt("startAt");
	picked.GetString("title", title, maxlen);
	delete picked;
	TitanAPI_SanitizeRemoteText(title, maxlen);
	return title[0] != '\0';
}

static void EventsAd_Print(const char[] title, int seconds)
{
	// Whole minutes: "in 42m", never "in 42m 13s".
	char wait[32];
	Titan_DurationToString(seconds < 60 ? 60 : seconds - seconds % 60, wait, sizeof(wait));
	int shown = 0;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Players_IsHuman(client) && Setting_Get(client, "tips", 1) != 0)
		{
			PrintToChat(client, "%sComing up in %s: %s%s%s. Type %s!events", TITAN_PLAIN, wait, C_LIGHTYELLOW, title, C_WHITE, C_BLUE);
			shown++;
		}
	}
	LogMessage("events: told %d players that \"%s\" starts in %s", shown, title, wait);
}
