// titan-chat: private messages (#1967), sending one line. Each typed line gets an id
// of its own; every try of it uses that id, so the API stores it once however often it
// is asked. "To <name>" is shown only after the API said it is stored. A line to the
// party (DM_TO_PARTY, dm_party.sp) goes the same way.

/** Seconds before each new try of a line whose answer did not come. */
static const float s_fDmRetry[] = { 1.0, 3.0, 6.0 };

/** RFC 4122 version 4 UUID (titan-api/util.sp has the same for its events). */
static void Dm_NewId(char[] buffer, int maxlen)
{
	int b[16];
	for (int i = 0; i < 16; i++)
	{
		b[i] = GetURandomInt() & 0xFF;
	}
	b[6] = (b[6] & 0x0F) | 0x40;
	b[8] = (b[8] & 0x3F) | 0x80;
	FormatEx(buffer, maxlen, "%02x%02x%02x%02x-%02x%02x-%02x%02x-%02x%02x-%02x%02x%02x%02x%02x%02x",
		b[0], b[1], b[2], b[3], b[4], b[5], b[6], b[7], b[8], b[9], b[10], b[11], b[12], b[13], b[14], b[15]);
}

/** `partner`: a SteamID64, or DM_TO_PARTY. */
void Dm_Send(int client, const char[] partner, const char[] name, const char[] text)
{
	char steamId[DM_STEAMID_LEN], id[40];
	if (Chat_IsGagged(client))
	{
		Chat_Reply(client, "You are muted in chat, so you cannot write private messages in game. Nothing was sent.");
		return;
	}
	if (!g_bApi || !TitanAPI_GetSteamId64(client, steamId, sizeof(steamId)))
	{
		Chat_Reply(client, "Private messages do not work right now. Nothing was sent.");
		return;
	}
	Dm_NewId(id, sizeof(id));
	// The same body for every try: the API refuses an id that comes back with another one.
	StringMap job = new StringMap();
	job.SetValue("user", GetClientUserId(client));
	job.SetString("from", steamId);
	job.SetString("to", partner);
	job.SetString("name", name);
	job.SetString("text", text);
	job.SetString("id", id);
	job.SetValue("seen", Dm_Seen(client, partner));
	job.SetValue("tries", 0);
	job.SetValue("unsure", false);
	Dm_Post(job);
}

static void Dm_Post(StringMap job)
{
	char from[DM_STEAMID_LEN], to[DM_STEAMID_LEN], id[40], text[DM_TEXT_LEN], path[160];
	int seen;
	job.GetString("from", from, sizeof(from));
	job.GetString("to", to, sizeof(to));
	job.GetString("id", id, sizeof(id));
	job.GetString("text", text, sizeof(text));
	job.GetValue("seen", seen);
	JSONObject body = new JSONObject();
	body.SetString("text", text);
	if (StrEqual(to, DM_TO_PARTY))
	{
		FormatEx(path, sizeof(path), "/players/%s/party/chat/%s", from, id);
	}
	else
	{
		FormatEx(path, sizeof(path), "/players/%s/messages/%s/send/%s", from, to, id);
		body.SetInt("seen", seen);
	}
	TitanAPI_Post(path, body, Dm_OnSent, job);
	delete body;
}

public Action Timer_DmRetry(Handle timer, StringMap job)
{
	if (g_bApi)
	{
		Dm_Post(job);
	}
	else
	{
		Dm_Finish(job, false, "");
	}
	return Plugin_Stop;
}

/** The code of an API error answer, "" when there is none. */
static void Dm_ErrorCode(JSON body, char[] code, int maxlen)
{
	code[0] = '\0';
	JSONObject answer = view_as<JSONObject>(body);
	JSONObject reason = answer != null && answer.HasKey("error") ? view_as<JSONObject>(answer.Get("error")) : null;
	if (reason != null)
	{
		reason.GetString("code", code, maxlen);
		delete reason;
	}
}

public void Dm_OnSent(int status, JSON body, const char[] error, any data)
{
	StringMap job = view_as<StringMap>(data);
	if (status == 200 && body != null)
	{
		char result[16], message[192], name[DM_NAME_LEN];
		JSONObject answer = view_as<JSONObject>(body);
		answer.GetString("status", result, sizeof(result));
		answer.GetString("message", message, sizeof(message));
		if (answer.GetString("name", name, sizeof(name)) && name[0] != '\0')
		{
			TitanAPI_SanitizeRemoteText(name, sizeof(name));
			job.SetString("name", name);
		}
		TitanAPI_SanitizeRemoteText(message, sizeof(message));
		Dm_Finish(job, StrEqual(result, "sent"), message);
		return;
	}
	char code[48];
	if (status == 409)
	{
		Dm_ErrorCode(body, code, sizeof(code));
		if (StrEqual(code, "IDEMPOTENT_REPLAY_UNAVAILABLE"))
		{
			Dm_Finish(job, true, ""); // an earlier try stored it
			return;
		}
	}
	bool unsure;
	int tries;
	job.GetValue("unsure", unsure);
	job.GetValue("tries", tries);
	bool never = Dm_NeverLeft(status, error);
	bool refused = status == 400 || status == 401 || status == 403 || status == 404 || status == 429;
	if ((never || refused) && !unsure)
	{
		Dm_Finish(job, false, status == 429 ? "You are writing too fast." : "");
		return;
	}
	if (!never && !refused)
	{
		job.SetValue("unsure", true);
	}
	if (tries >= sizeof(s_fDmRetry))
	{
		Dm_Finish(job, false, "");
		return;
	}
	if (tries == 0)
	{
		Dm_Tell(job, "titan.tf is slow to answer. Your message is still being sent.");
	}
	job.SetValue("tries", tries + 1);
	CreateTimer(s_fDmRetry[tries], Timer_DmRetry, job);
}

static void Dm_Tell(StringMap job, const char[] text)
{
	int user;
	job.GetValue("user", user);
	int client = GetClientOfUserId(user);
	if (Chat_IsHuman(client))
	{
		Chat_Reply(client, "%s", text);
	}
}

/** The end of a line: tells its writer how it went. `reason`: the API's words when it refused it. */
static void Dm_Finish(StringMap job, bool sent, const char[] reason)
{
	char name[DM_NAME_LEN], to[DM_STEAMID_LEN], text[DM_TEXT_LEN];
	int user;
	bool unsure;
	job.GetValue("user", user);
	job.GetValue("unsure", unsure);
	job.GetString("name", name, sizeof(name));
	job.GetString("to", to, sizeof(to));
	job.GetString("text", text, sizeof(text));
	delete job;
	int client = GetClientOfUserId(user);
	if (!Chat_IsHuman(client))
	{
		return;
	}
	bool party = StrEqual(to, DM_TO_PARTY);
	if (sent)
	{
		char line[CHAT_MAX_FORMATTED];
		TitanAPI_SanitizeRemoteText(text, sizeof(text));
		if (party)
		{
			GetClientName(client, name, sizeof(name));
			Chat_StripColorBytes(name);
			DmParty_Print(client, name, text, false);
			return;
		}
		FormatEx(line, sizeof(line), "\x01%sTo %s:%s %s", C_DM, name, C_WHITE, text);
		Chat_SendRaw(client, 0, line);
		if (g_Dm[client].open && StrEqual(g_Dm[client].partner, to))
		{
			DmMenu_Open(client, to, name);
		}
		return;
	}
	if (reason[0] != '\0')
	{
		Chat_Reply(client, "%s Nothing was sent.", reason);
		return;
	}
	if (party)
	{
		strcopy(name, sizeof(name), "your party");
	}
	if (unsure)
	{
		Chat_Reply(client, "titan.tf did not answer, so your message to %s may be lost. Look in %s%s%s before you send it again.", name, C_BLUE, party ? "!pc" : "!dm", C_WHITE);
		return;
	}
	Chat_Reply(client, "titan.tf cannot be reached. Your message to %s was not sent, try again in a moment.", name);
}
