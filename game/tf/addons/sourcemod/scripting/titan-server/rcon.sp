// titan-server: website RCON relay (legacy titan/rcon.sp). The server keeps
// ONE claim call open: GET /rcon?wait=20. An API with long-poll support holds
// it until a command for this server is queued (or for `wait` seconds) and
// claims the commands atomically as it answers; the plugin runs each one,
// reports the console output as `server.rcon.ack` (outbox, so the answer
// survives an outage) and opens the next call in the next frame. An API
// without long-poll support answers at once without `wait`, and the call then
// repeats every RCON_FALLBACK_SECONDS, the old interval. Server tokens in the
// output are redacted server-side; the output is cut to 4 000 bytes (payload
// limit).

#define RCON_OUTPUT_MAX 4000
// Seconds the API may hold one claim call (LONG_POLL.maxWaitSeconds).
#define RCON_WAIT_SECONDS 20
// Old API (answers at once): the interval of the old repeat timer.
#define RCON_FALLBACK_SECONDS 5.0
// An empty answer faster than this did not wait.
#define RCON_HELD_SECONDS 1.0
// Back-off 2, 4, 8, 16, 32, 60 s while the API refuses or fails the call.
#define RCON_BACKOFF_STEPS 6
#define RCON_BACKOFF_MAX 60.0

static bool s_bRconOpen;
static float s_fRconSentAt;
static int s_iRconFailures;
static Handle s_hRconRetry;

void Rcon_OnMapStart()
{
	Rcon_Listen();
}

/** The API came back online: open the call now instead of after a back-off. */
void Rcon_OnApiOnline()
{
	delete s_hRconRetry;
	Rcon_Listen();
}

/** titan-api went away, and the answer to the open call with it (#6518). */
void Rcon_OnApiGone()
{
	s_bRconOpen = false;
}

/** Open the claim call unless one is open or a retry is scheduled. */
void Rcon_Listen()
{
	if (!g_bApi || s_bRconOpen || s_hRconRetry != null || !TitanAPI_IsOnline())
	{
		return;
	}
	s_bRconOpen = true;
	s_fRconSentAt = GetEngineTime();
	TitanAPI_Get("/rcon", null, Rcon_OnClaimed, 0, 0, RCON_WAIT_SECONDS);
}

// No TIMER_FLAG_NO_MAPCHANGE: a map change during the wait must not leave
// the relay closed until something else reopens it.
static void Rcon_RetryIn(float seconds)
{
	if (s_hRconRetry == null)
	{
		s_hRconRetry = CreateTimer(seconds, Timer_RconRetry);
	}
}

public Action Timer_RconRetry(Handle timer)
{
	s_hRconRetry = null;
	Rcon_Listen();
	return Plugin_Stop;
}

public void Frame_RconListen(any unused)
{
	Rcon_Listen();
}

public void Rcon_OnClaimed(int httpStatus, JSON body, const char[] error, any data)
{
	s_bRconOpen = false;
	if (httpStatus != 200 || body == null)
	{
		s_iRconFailures = s_iRconFailures < RCON_BACKOFF_STEPS ? s_iRconFailures + 1 : RCON_BACKOFF_STEPS;
		float delay = float(1 << s_iRconFailures);
		Rcon_RetryIn(delay > RCON_BACKOFF_MAX ? RCON_BACKOFF_MAX : delay);
		return;
	}
	s_iRconFailures = 0;
	JSONObject obj = view_as<JSONObject>(body);
	int ran = Rcon_RunClaimed(obj);
	bool held = obj.HasKey("wait") && obj.GetInt("wait") > 0;
	if (!held || (ran == 0 && GetEngineTime() - s_fRconSentAt < RCON_HELD_SECONDS))
	{
		// Old API, or an empty answer that did not wait: the old interval.
		Rcon_RetryIn(RCON_FALLBACK_SECONDS);
		return;
	}
	RequestFrame(Frame_RconListen);
}

/** Run every claimed command and ack its output. Returns how many ran. */
static int Rcon_RunClaimed(JSONObject obj)
{
	JSONArray items = view_as<JSONArray>(obj.Get("items"));
	if (items == null)
	{
		return 0;
	}
	int ran = 0;
	char id[32], command[2048], output[RCON_OUTPUT_MAX + 1];
	for (int i = 0; i < items.Length; i++)
	{
		JSONObject item = view_as<JSONObject>(items.Get(i));
		if (item == null)
		{
			continue;
		}
		if (item.GetString("id", id, sizeof(id)) && item.GetString("command", command, sizeof(command)))
		{
			output[0] = '\0';
			ServerCommandEx(output, sizeof(output), "%s", command);
			JSONObject payload = new JSONObject();
			payload.SetString("commandId", id);
			payload.SetString("response", output);
			TitanAPI_Emit(0, TITAN_EV_SERVER_RCON_ACK, payload, TITAN_EV_SERVER_RCON_ACK_FLAGS);
			delete payload;
			ran++;
		}
		delete item;
	}
	delete items;
	return ran;
}
