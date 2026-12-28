// titan-admin: a call for staff on its way (#1875): the post to the website, its
// answer, what the caller and the staff in game read, and the waits. Who it is
// about and why: call.sp.

/* ----------------------------------- call ---------------------------------- */

/** Text that shows the same for staff in chat, on Discord and on the website. */
static void StaffCall_Clean(char[] text)
{
	int write;
	for (int read = 0; text[read] != '\0'; read++)
	{
		int c = text[read] & 0xFF;
		if (c >= 0x20 && c != 0x7F)
		{
			text[write++] = text[read];
		}
	}
	text[write] = '\0';
	Titan_Utf8Clean(text);
}

/** Characters of `text`, as the website counts them: two of Chinese are 6 bytes. */
static int StaffCall_Length(const char[] text)
{
	int count;
	for (int i = 0; text[i] != '\0'; i++)
	{
		if ((text[i] & 0xC0) != 0x80)
		{
			count++;
		}
	}
	return count;
}

void StaffCall_Send(int client, int target, const char[] reason)
{
	if (client == target)
	{
		PrintToChat(client, "%sYou can not call staff about yourself. For help: titan.tf/tickets/new", TITAN_CHAT_TAG);
		return;
	}
	char text[CALL_REASON_LEN], name[MAX_NAME_LENGTH], targetName[MAX_NAME_LENGTH];
	strcopy(text, sizeof(text), reason);
	StaffCall_Clean(text);
	IpBans_Redact(text, sizeof(text));
	Titan_Utf8Clean(text); // the mask is longer than a short address and can push the end out
	TrimString(text);
	if (StaffCall_Length(text) < CALL_MIN_REASON)
	{
		PrintToChat(client, "%sGive a reason of at least %d characters.", TITAN_CHAT_TAG, CALL_MIN_REASON);
		return;
	}
	g_iCallTarget[client] = 0;
	g_iCallTyping[client] = 0;
	GetClientName(client, name, sizeof(name));
	GetClientName(target, targetName, sizeof(targetName));
	StaffCall_Clean(name);
	StaffCall_Clean(targetName);
	LogMessage("\"%L\" called staff about \"%L\" (reason \"%s\")", client, target, text);

	DataPack pack = new DataPack();
	pack.WriteCell(GetClientUserId(client));
	pack.WriteCell(GetSteamAccountID(client));
	pack.WriteCell(GetClientUserId(target));
	pack.WriteCell(GetSteamAccountID(target));
	pack.WriteString(name);
	pack.WriteString(targetName);
	pack.WriteString(text);

	char steamId[32], targetSteamId[32], map[PLATFORM_MAX_PATH];
	// The website takes it from every official server, with or without the `admin`
	// capability (#3159), and answers 403 to any other.
	if (g_bApi && GetFeatureStatus(FeatureType_Native, "TitanAPI_Post") == FeatureStatus_Available
		&& TitanAPI_GetSteamId64(client, steamId, sizeof(steamId))
		&& TitanAPI_GetSteamId64(target, targetSteamId, sizeof(targetSteamId)))
	{
		GetCurrentMap(map, sizeof(map));
		JSONObject body = new JSONObject();
		body.SetString("callerName", name);
		body.SetString("callerSteamId", steamId);
		body.SetString("map", map);
		body.SetString("reason", text);
		body.SetString("targetName", targetName);
		body.SetString("targetSteamId", targetSteamId);
		g_iCallSending[client] = GetTime() + CALL_SEND_TIME;
		TitanAPI_Post(CALL_ROUTE, body, StaffCall_OnAnswer, pack);
		delete body;
	}
	else
	{
		StaffCall_Finish(pack, "", 0, 0);
	}
}

public void StaffCall_OnAnswer(int status, JSON body, const char[] error, any data)
{
	char result[16];
	int report, wait;
	if (status == 200 && body != null)
	{
		JSONObject answer = view_as<JSONObject>(body);
		answer.GetString("result", result, sizeof(result));
		wait = answer.GetInt("waitSeconds");
		if (!answer.IsNull("report"))
		{
			report = answer.GetInt("report");
		}
	}
	else
	{
		LogMessage("staff call not taken by the website: HTTP %d %s", status, error);
	}
	// "offline" never left this server, and a 4xx is a no. After a timeout, a
	// dropped connection or a server error the website may still have the call.
	if (result[0] == '\0' && (status == 200 || status >= 500 || (status == 0 && !StrEqual(error, "offline"))))
	{
		strcopy(result, sizeof(result), CALL_UNSURE);
	}
	StaffCall_FinishInGame(view_as<DataPack>(data), result, report, wait);
}

/** Finish the call; when the map just changed, once the caller has loaded the new one. */
static void StaffCall_FinishInGame(DataPack pack, const char[] result, int report, int wait)
{
	pack.Reset();
	if (Admin_IsHuman(GetClientOfUserId(pack.ReadCell())) || GetGameTime() >= CALL_JOIN_TIME)
	{
		StaffCall_Finish(pack, result, report, wait);
		return;
	}
	DataPack later;
	CreateDataTimer(3.0, StaffCall_Later, later);
	later.WriteCell(pack);
	later.WriteCell(report);
	later.WriteCell(wait);
	later.WriteString(result);
}

public Action StaffCall_Later(Handle timer, DataPack later)
{
	char result[16];
	later.Reset();
	DataPack pack = view_as<DataPack>(later.ReadCell());
	int report = later.ReadCell();
	int wait = later.ReadCell();
	later.ReadString(result, sizeof(result));
	StaffCall_FinishInGame(pack, result, report, wait);
	return Plugin_Stop;
}

/**
 * Tell staff in game and the caller. `result` "" = the website did not take the
 * call, CALL_UNSURE = nobody knows.
 */
static void StaffCall_Finish(DataPack pack, const char[] result, int report, int wait)
{
	char name[MAX_NAME_LENGTH], targetName[MAX_NAME_LENGTH], reason[CALL_REASON_LEN];
	pack.Reset();
	int client = GetClientOfUserId(pack.ReadCell());
	int account = pack.ReadCell();
	int targetId = pack.ReadCell();
	int targetAccount = pack.ReadCell();
	pack.ReadString(name, sizeof(name));
	pack.ReadString(targetName, sizeof(targetName));
	pack.ReadString(reason, sizeof(reason));
	delete pack;

	bool here = Admin_IsHuman(client);
	bool noAnswer = result[0] == '\0' || StrEqual(result, CALL_UNSURE);
	if (here)
	{
		g_iCallSending[client] = 0;
	}
	if (StrEqual(result, "wait"))
	{
		if (here)
		{
			PrintToChat(client, "%sYou just called staff. You can call again in %d %s.", TITAN_CHAT_TAG, wait, wait == 1 ? "second" : "seconds");
		}
		return;
	}
	if (StrEqual(result, "duplicate") || (noAnswer && StaffCall_Wait("for", targetAccount) > 0))
	{
		if (here)
		{
			PrintToChat(client, "%sStaff already have a call about %s. No need to call again.", TITAN_CHAT_TAG, targetName);
		}
		return;
	}
	int told = StaffCall_TellStaff(client, targetId, name, targetName, reason);
	if (told > 0)
	{
		// Staff read it: also when Discord failed, the same player does not call at once again.
		StaffCall_SetWait("by", account, CALL_WAIT);
		if (noAnswer)
		{
			StaffCall_SetWait("for", targetAccount, CALL_TARGET_WAIT);
		}
	}
	if (here)
	{
		StaffCall_Answer(client, targetName, result, report, told);
	}
}

/** What the caller reads: only what really happened. */
static void StaffCall_Answer(int client, const char[] targetName, const char[] result, int report, int told)
{
	if (StrEqual(result, "sent"))
	{
		PrintToChat(client, "%sStaff got your call about %s on Discord. Thank you.", TITAN_CHAT_TAG, targetName);
	}
	else if (StrEqual(result, "queued"))
	{
		PrintToChat(client, "%sYour call about %s is saved as report #%d. Discord did not take it yet: we try again for 15 minutes.", TITAN_CHAT_TAG, targetName, report);
	}
	else if (StrEqual(result, CALL_UNSURE))
	{
		PrintToChat(client, "%sNo answer came back, so we do not know if staff got your call about %s on Discord.", TITAN_CHAT_TAG, targetName);
		if (told == 0)
		{
			PrintToChat(client, "%sType !call again in a minute to make sure. Staff do not get it twice.", TITAN_CHAT_TAG);
		}
	}
	else if (result[0] != '\0')
	{
		PrintToChat(client, "%sDiscord did not confirm your call about %s. It is saved as report #%d for staff.", TITAN_CHAT_TAG, targetName, report);
		PrintToChat(client, "%sAdd proof on titan.tf/tickets/%d", TITAN_CHAT_TAG, report);
	}
	else
	{
		PrintToChat(client, "%sYour call about %s could not be sent to staff on Discord.", TITAN_CHAT_TAG, targetName);
		PrintToChat(client, "%sReport the player on %s", TITAN_CHAT_TAG, CALL_PAGE);
	}
	if (told > 0)
	{
		PrintToChat(client, "%sStaff on this server who got your call: %d.", TITAN_CHAT_TAG, told);
	}
	else
	{
		PrintToChat(client, "%sThere was no staff on this server to tell.", TITAN_CHAT_TAG);
	}
}

/** Print the call to the staff in game, not to the caller or the player it is about. */
static int StaffCall_TellStaff(int caller, int targetId, const char[] name, const char[] targetName, const char[] reason)
{
	int told;
	int target = GetClientOfUserId(targetId);
	for (int client = 1; client <= MaxClients; client++)
	{
		if (client == caller || client == target || !Admin_IsHuman(client) || (GetUserFlagBits(client) & (ADMFLAG_GENERIC | ADMFLAG_ROOT)) == 0)
		{
			continue;
		}
		// Two lines: names and reason together can be longer than one chat line.
		PrintToChat(client, "%s%s calls staff about %s (#%d)%s", TITAN_CHAT_TAG, name, targetName, targetId, target == 0 ? ", who left" : "");
		PrintToChat(client, "%sReason: %s", TITAN_CHAT_TAG, reason);
		told++;
	}
	return told;
}

/* ---------------------------------- waits ---------------------------------- */

static void StaffCall_SetWait(const char[] kind, int account, int seconds)
{
	char key[24];
	FormatEx(key, sizeof(key), "%s:%d", kind, account);
	g_hCallWaits.SetValue(key, GetTime() + seconds);
}

/** Seconds left of a wait, 0 when there is none. */
int StaffCall_Wait(const char[] kind, int account)
{
	char key[24];
	int until;
	FormatEx(key, sizeof(key), "%s:%d", kind, account);
	if (!g_hCallWaits.GetValue(key, until))
	{
		return 0;
	}
	int left = until - GetTime();
	if (left <= 0)
	{
		g_hCallWaits.Remove(key);
		return 0;
	}
	return left;
}
