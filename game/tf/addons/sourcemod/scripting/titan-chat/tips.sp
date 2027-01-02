// titan-chat: rotating chat tips (legacy titan/tip.sp, rewritten for #1157).
// Every 180 s the next tip that applies on this server and map is printed to
// players with the `tips` setting. The tips, their tags and the special
// entries are in tips_data.sp. The rotation goes on across map changes from a
// random start, so short maps do not show the same first tips every time. On MvM
// servers the MvM tips have a rotation of their own and most of the turns, on Idle
// servers the tips about that server have one of three (tips-pure.sp, #1600, #1815).

static int g_iCurrentTip = -1;
static int g_iModeTip;      // where the MvM or Idle tips go on
static int g_iTipTurn;      // turns on MvM or Idle servers so far
static bool g_bIdleTipLogged[sizeof(g_sTips)]; // one log line for each Idle tip and map
static int g_iLastTip = -1; // the tip shown last: never twice in a row
static Handle g_hTipTimer;
static ConVar g_cvDiscordInvite;

void Tips_Init()
{
	g_cvDiscordInvite = CreateConVar("titan_discord_invite_code", "VxPwYfXduh",
		"Discord invite code used for the %DISCORD% tip (public invite, not a secret)");
	RegAdminCmd("sm_nexttip", Command_NextTip, ADMFLAG_CONFIG, "Show the next chat tip now");
}

void Tips_OnMapStart()
{
	if (g_iCurrentTip < 0)
	{
		g_iCurrentTip = GetRandomInt(0, sizeof(g_sTips) - 1);
		g_iModeTip = GetRandomInt(0, sizeof(g_sTips) - 1);
	}
	for (int i = 0; i < sizeof(g_sTips); i++)
	{
		g_bIdleTipLogged[i] = false;
	}
	g_hTipTimer = CreateTimer(180.0, Timer_ShowTip, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
}

/** On join (not from cache): the cvar checks the legacy settings fetch ran. */
void Tips_OnPlayerLoaded(int client, bool fromCache)
{
	if (!fromCache && g_Cache[client].tips)
	{
		QueryClientConVar(client, "cl_downloadfilter", OnQuery_DownloadFilter);
	}
}

public Action Command_NextTip(int client, int args)
{
	Tips_ShowNext();
	LogAction(client, -1, "\"%L\" showed the next chat tip", client);
	return Plugin_Handled;
}

public Action Timer_ShowTip(Handle timer)
{
	if (timer != g_hTipTimer)
	{
		return Plugin_Stop;
	}
	Tips_ShowNext();
	return Plugin_Continue;
}

static bool Tips_IsMinigames()
{
	return Chat_ServerTypeContains("Minigames") || Chat_ServerTypeContains("Ware")
		|| Chat_ServerTypeContains("Slide");
}

/** The maps where titan-mvm has run modifiers and !spot (its Mvm_IsSpecial maps do not). */
static bool Tips_IsNormalMvm()
{
	return Chat_MapContains("mvm_") && !Chat_MapContains("mvm_ma_") && !Chat_MapContains("mvm_l6f")
		&& !Chat_MapContains("mvm_adventure_of_30wave");
}

/** One mode tag of tips_data.sp: does this server or map have that mode? */
bool Tips_ModeTag(const char[] tag)
{
	if (StrEqual(tag, "MVM")) return Chat_IsMvM();
	if (StrEqual(tag, "NORM")) return Tips_IsNormalMvm();
	if (StrEqual(tag, "MA")) return Chat_MapContains("mvm_ma_");
	if (StrEqual(tag, "SF2")) return Chat_ServerTypeContains("Slender Fortress");
	if (StrEqual(tag, "FF2")) return Chat_ServerTypeContains("Freak Fortress");
	if (StrEqual(tag, "AOT")) return Chat_ServerTypeContains("Attack on Teufort");
	if (StrEqual(tag, "BLU")) return Titan_HumansOnBlu();
	if (StrEqual(tag, "x10")) return Chat_ServerTypeContains("x10");
	if (StrEqual(tag, "MINI")) return Tips_IsMinigames();
	if (StrEqual(tag, "IDLE")) return TitanNoPay_Is();
	if (StrEqual(tag, "TFDB")) return Chat_ServerTypeContains("Dodgeball");
	if (StrEqual(tag, "DR")) return Chat_ServerTypeContains("Deathrun");
	if (StrEqual(tag, "REG")) return !Chat_IsMvM() && !Tips_IsMinigames();
	return false;
}

/**
 * Does the command (with "sm_") work in this mode? The tips about a command carry the modes it is
 * for. A command without such a tip fits, and so do the map votes: their tips differ by mode, but
 * every server has them.
 */
bool Tips_FitsMode(const char[] command)
{
	if (StrEqual(command, "sm_rtv") || StrEqual(command, "sm_nominate"))
	{
		return true;
	}
	char tag[64], wanted[64];
	FormatEx(wanted, sizeof(wanted), "cmd:%s", command);
	bool named = false;
	for (int i = 0; i < sizeof(g_sTips); i++)
	{
		if (StrContains(g_sTips[i], wanted) == -1)
		{
			continue;
		}
		bool about = false, moded = false, fits = false;
		int pos = 0;
		while (TipsPure_NextTag(g_sTips[i], pos, tag, sizeof(tag)))
		{
			about = about || StrEqual(tag, wanted);
			if (FindCharInString(tag, ':') == -1)
			{
				moded = true;
				fits = fits || Tips_ModeTag(tag);
			}
		}
		if (about && (fits || !moded))
		{
			return true;
		}
		named = named || about;
	}
	return !named;
}

/** {{date:MMDD-MMDD}}: today (server date) in the window; a window may wrap the new year. */
static bool Tips_DateMatches(const char[] range)
{
	char parts[2][8], today[8];
	if (ExplodeString(range, "-", parts, sizeof(parts), sizeof(parts[])) != 2)
	{
		return false;
	}
	FormatTime(today, sizeof(today), "%m%d", GetTime());
	int now = StringToInt(today), from = StringToInt(parts[0]), to = StringToInt(parts[1]);
	return from <= to ? (now >= from && now <= to) : (now >= from || now <= to);
}

/** {{open:key}}: that is open on the site now (bootstrap section `applications`). */
static bool Tips_IsOpen(const char[] key)
{
	char path[64];
	int open;
	Format(path, sizeof(path), "applications.%s", key);
	return g_bApi && TitanAPI_GetServerInt(path, open) && open != 0;
}

/**
 * Reads the tags in front of a tip. Mode tags: one match is enough (none: every
 * server). {{cmd:}}, {{map:}}, {{file:}}, {{date:}}, {{season:}}, {{open:}} and {{not:}} must all hold.
 * `text` is where the tip's own text starts.
 */
static bool Tips_Applies(const char[] tip, int &text)
{
	bool moded = false, modeMatch = false, ok = true;
	char tag[64];
	text = 0;
	while (TipsPure_NextTag(tip, text, tag, sizeof(tag)))
	{
		if (strncmp(tag, "cmd:", 4) == 0) ok = ok && CommandExists(tag[4]);
		else if (strncmp(tag, "map:", 4) == 0) ok = ok && Chat_MapContains(tag[4]);
		else if (strncmp(tag, "file:", 5) == 0) ok = ok && FileExists(tag[5]);
		else if (strncmp(tag, "date:", 5) == 0) ok = ok && Tips_DateMatches(tag[5]);
		else if (strncmp(tag, "season:", 7) == 0) ok = ok && StrEqual(tag[7], "christmas") && Season_IsActive(Season_Christmas);
		else if (strncmp(tag, "open:", 5) == 0) ok = ok && Tips_IsOpen(tag[5]);
		else if (strncmp(tag, "not:", 4) == 0) ok = ok && !Tips_ModeTag(tag[4]);
		else
		{
			moded = true;
			modeMatch = modeMatch || Tips_ModeTag(tag);
		}
	}
	return ok && (!moded || modeMatch);
}

/** "Tip | " in front, white text, each `quoted` part (command or link) blue. */
void Tips_Format(const char[] text, char[] out, int maxlength)
{
	strcopy(out, maxlength, "Tip | \x07FFFFFF");
	bool blue = false;
	char one[2];
	for (int i = 0; text[i] != '\0'; i++)
	{
		if (text[i] == '`')
		{
			blue = !blue;
			StrCat(out, maxlength, blue ? "\x074BDEFF" : "\x07FFFFFF");
			continue;
		}
		one[0] = text[i];
		StrCat(out, maxlength, one);
	}
}

/** Once per player, after a won mission: the website says when, and what (#2090). */
void Tips_OnInvite(int client, JSONObject data)
{
	if (data == null || !Chat_IsHuman(client) || !g_Cache[client].tips)
	{
		return;
	}
	char text[256];
	if (!data.GetString("text", text, sizeof(text)))
	{
		return;
	}
	TitanAPI_SanitizeRemoteText(text, sizeof(text));
	char tip[512];
	Tips_Format(text, tip, sizeof(tip));
	PrintToChat(client, "\x01%s%s", C_GREY, tip);
}

/** Shows the next tip that applies here; MvM and Idle servers have turns for their own tips. */
static void Tips_ShowNext()
{
	Cache_RefreshAllSettings();
	int kind = TIPS_GENERAL;
	if (Chat_IsMvM())
	{
		kind = TipsPure_MvmTurn(g_iTipTurn++) ? TIPS_MVM : TIPS_GENERAL;
	}
	else if (TitanNoPay_Is())
	{
		kind = TipsPure_IdleTurn(g_iTipTurn++) ? TIPS_IDLE : TIPS_GENERAL;
	}
	if (kind == TIPS_GENERAL || !Tips_Walk(g_iModeTip, kind))
	{
		Tips_Walk(g_iCurrentTip, TIPS_GENERAL);
	}
}

/**
 * Shows the next tip of that kind (TIPS_GENERAL, ...) from `current` on, at most
 * one full turn of the list; false when none applies here.
 */
static bool Tips_Walk(int &current, int kind)
{
	for (int tries = 0; tries < sizeof(g_sTips); tries++)
	{
		int index = current < 0 ? 0 : current;
		current = (index + 1) % sizeof(g_sTips);
		if (TipsPure_Kind(g_sTips[index]) != kind || (g_iLastTip >= 0 && TipsPure_Same(g_sTips[index], g_sTips[g_iLastTip])))
		{
			continue;
		}
		if (Tips_Show(g_sTips[index]))
		{
			g_iLastTip = index;
			if (kind == TIPS_IDLE && !g_bIdleTipLogged[index])
			{
				g_bIdleTipLogged[index] = true;
				LogMessage("Idle tip shown: %s", g_sTips[index]);
			}
			return true;
		}
	}
	return false;
}

/** Prints one entry; false when it does not apply here (the rotation moves on). */
static bool Tips_Show(const char[] entry)
{
	if (StrEqual(entry, "%PROGRESS%")) Tips_Progress();
	else if (StrEqual(entry, "%DOWNLOADS%")) Tips_QueryAll("cl_downloadfilter");
	else if (StrEqual(entry, "%MOTD%")) Tips_QueryAll("cl_disablehtmlmotd");
	else if (StrEqual(entry, "%PLAYERS%")) Tips_Players();
	else if (StrEqual(entry, "%DISCORD%")) Tips_Discord();
	else if (StrEqual(entry, "%ARCADE%")) TipsArcade_ShowNext();
	else
	{
		int text;
		if (!Tips_Applies(entry, text))
		{
			return false;
		}
		char tip[512];
		Tips_Format(entry[text], tip, sizeof(tip));
		for (int client = 1; client <= MaxClients; client++)
		{
			if (Chat_IsHuman(client) && g_Cache[client].tips)
			{
				PrintToChat(client, "\x01%s%s", C_GREY, tip);
			}
		}
	}
	return true;
}

/** "Titan Level: N" + coloured progress bar (legacy Tip_Progress). */
static void Tips_Progress()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!Chat_IsHuman(client) || !g_Cache[client].tips || !g_bApi)
		{
			continue;
		}
		float progress;
		if (!TitanAPI_GetFloat(client, "profile.levelProgress", progress))
		{
			progress = 0.0;
		}
		float part = progress * 100.0;
		char bar[512], level[TITAN_LEVEL_TEXT];
		strcopy(bar, sizeof(bar), part <= 33.0 ? "\x07d56767" : (part <= 66.0 ? "\x07ece97e" : "\x0767d773"));
		bool rest = false;
		for (int i = 0; i < 100; i += 5)
		{
			if (!rest && float(i) > part)
			{
				StrCat(bar, sizeof(bar), "\x07abaca6");
				rest = true;
			}
			StrCat(bar, sizeof(bar), "▬");
		}
		TitanLevel_FormatChat(g_Cache[client].level, "FFFFFF", level, sizeof(level), _, g_Cache[client].season);
		PrintToChat(client, "\x01%sTitan Level: %s", C_WHITE, level);
		PrintToChat(client, "\x01%s %s(%s%02.1f%%%s)", bar, C_GREY, C_WHITE, part, C_GREY);
	}
}

static void Tips_QueryAll(const char[] cvar)
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Chat_IsHuman(client) && g_Cache[client].tips)
		{
			QueryClientConVar(client, cvar, StrEqual(cvar, "cl_downloadfilter") ? OnQuery_DownloadFilter : OnQuery_Motd);
		}
	}
}

public void OnQuery_DownloadFilter(QueryCookie cookie, int client, ConVarQueryResult result, const char[] cvarName, const char[] cvarValue)
{
	if (result == ConVarQuery_Okay && Chat_IsHuman(client) && g_Cache[client].tips && !StrEqual(cvarValue, "all"))
	{
		PrintToChat(client, "\x01%sSome of your game settings are not optimal. We recommend that you fix this right away.\n \n%scl_downloadfilter all", C_YELLOW, C_WHITE);
		PrintToChat(client, "\x01%sCopy the above string into your developer console to avoid issues with custom content.", C_BLUE);
	}
}

public void OnQuery_Motd(QueryCookie cookie, int client, ConVarQueryResult result, const char[] cvarName, const char[] cvarValue)
{
	if (result == ConVarQuery_Okay && Chat_IsHuman(client) && g_Cache[client].tips && StrEqual(cvarValue, "1"))
	{
		PrintToChat(client, "\x01%sSome of your game settings are not optimal. We recommend that you fix this right away.\n \n%scl_disablehtmlmotd 0", C_YELLOW, C_WHITE);
		PrintToChat(client, "\x01%sCopy the above string into your developer console to avoid issues with web pages.", C_BLUE);
	}
}

static void Tips_Players()
{
	if (g_bApi)
	{
		TitanAPI_Get("/stats/online", null, OnTipsOnline, 0, 60, 0, 60);
	}
}

public void OnTipsOnline(int status, JSON body, const char[] error, any data)
{
	if (status != 200 || body == null)
	{
		return;
	}
	int players = view_as<JSONObject>(body).GetInt("players");
	char count[16];
	Titan_FormatNumber(players, count, sizeof(count));
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Chat_IsHuman(client) && g_Cache[client].tips)
		{
			Titan_PrintPlain(client, "Online: %s%s", C_BLUE, count);
		}
	}
}

static void Tips_Discord()
{
	char code[64];
	g_cvDiscordInvite.GetString(code, sizeof(code));
	if (code[0] == '\0')
	{
		return;
	}
	char url[192];
	Format(url, sizeof(url), "https://discord.com/api/v9/invites/%s?with_counts=true&with_expiration=true", code);
	HTTPRequest request = new HTTPRequest(url);
	request.Get(OnTipsDiscord);
}

public void OnTipsDiscord(HTTPResponse response, any value, const char[] error)
{
	// Never read .Data before checking the status (non-JSON bodies raise native errors).
	if (error[0] != '\0' || response.Status != HTTPStatus_OK)
	{
		return;
	}
	JSONObject data = view_as<JSONObject>(response.Data);
	if (data == null)
	{
		return;
	}
	char online[16], members[16];
	Titan_FormatNumber(data.GetInt("approximate_presence_count"), online, sizeof(online));
	Titan_FormatNumber(data.GetInt("approximate_member_count"), members, sizeof(members));
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Chat_IsHuman(client) && g_Cache[client].tips)
		{
			Titan_PrintPlain(client, "Discord Server: %s%s%s/%s online\n%stitan.tf/discord", C_GREEN2, online, C_WHITE, members, C_BLUE);
		}
	}
}
