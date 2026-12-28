// titan-legends: scheduled raids (#383). Staff schedule a raid on a Titan
// server as an approved event tagged `raid` with that server set (the event
// editor's "Legends raid" switch; a weekly series makes a standing schedule).
// `GET /legends` (poll.sp) answers the raids running now or starting within
// 7 days as `raids` (services/legends/raid-schedule.ts): this server's
// (`here`) and the other servers', at most RAIDS_MAX. Nothing changes on a
// server with no raid of its own (no schedule, no raid).
// - While a raid of this server runs, the neutral cadence of a normal server
//   (neutral.sp) brings the next legend RAIDS_LEGEND_INTERVAL seconds after
//   the last left, with RAIDS_MIN_HUMANS humans or more: a legend stays out
//   from start to end while the Legends hunt has one awake. Robot servers
//   keep their wave legends.
// - Chat says when a raid of this server is on (to each player once a map, when
//   they are in the game, #4046) and when it is over.
// - `!raids` opens the list of every raid, running and coming, with its
//   server and time; picking another server's raid opens TF2's connect box
//   (F3) and prints its `connect` line.
// A raid's boost is the event's own boost rows (the API applies them on that
// server while the event runs): a "Raid Hour" is a short event, a "Raid Day"
// a 24 h one, named so in the list.

#define RAIDS_MAX               8
#define RAIDS_LEGEND_INTERVAL   60.0
#define RAIDS_MIN_HUMANS        2
#define RAIDS_HOUR_MAX_SECONDS  7200
#define RAIDS_DAY_MIN_SECONDS   72000
#define RAIDS_MENU_SECONDS      30
/** Raids on one menu page: each takes two lines, and a page holds 511 bytes. */
#define RAIDS_MENU_ROWS         4

enum struct Raid
{
	char id[32];
	char title[96];
	char server[64];
	char address[64];
	int startsAt;
	int endsAt;
	bool here;
}

static Raid s_Raids[RAIDS_MAX];
static int s_iRaidCount;
/** The API's clock minus this server's (seconds). */
static int s_iRaidClockOffset;
/** A raid of this server was running at the last answer (reset each map). */
static bool s_bRaidHereLive;

void Raids_Init()
{
	RegConsoleCmd("sm_raids", Command_Raids, "List the scheduled raids running now or coming in the next 7 days on every Titan server; pick one to connect");
	HookEvent("player_spawn", Raids_OnPlayerSpawn);
}

/** The user id that was told of the running raid on this map. */
static int s_iRaidTold[MAXPLAYERS + 1];

static void Raids_ForgetTold()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		s_iRaidTold[client] = 0;
	}
}

void Raids_OnMapStart()
{
	s_bRaidHereLive = false;
	Raids_ForgetTold();
}

public void Raids_OnPlayerSpawn(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (s_bRaidHereLive && client > 0)
	{
		Raids_Tell(client, Raids_HereIndex());
	}
}

/** Say once a map that raid `index` runs here. A player who still loads, or has no team yet, reads it at the first spawn. */
static void Raids_Tell(int client, int index)
{
	if (index == -1 || !IsClientInGame(client) || IsFakeClient(client) || GetClientTeam(client) <= 0)
	{
		return;
	}
	int userid = GetClientUserId(client);
	if (s_iRaidTold[client] == userid)
	{
		return;
	}
	s_iRaidTold[client] = userid;
	char kind[24], left[32];
	Raids_Format(s_Raids[index], kind, sizeof(kind));
	Raids_FormatSpan(s_Raids[index].endsAt - Raids_Now(), left, sizeof(left));
	Legend legend;
	// None standing: no wave and no server brings one any more (#3788).
	PrintToChat(client, "\x07FFD700[Raid]\x01 %s%s is on this server for %s%s. Type \x07FFD700!raids\x01 for every raid.",
		kind, s_Raids[index].title, left, Poll_Pick(legend) ? ": legends keep coming" : "");
}

/** The API's clock now (unix seconds). */
static int Raids_Now()
{
	return GetTime() + s_iRaidClockOffset;
}

/** The running raid of this server, -1 when none. */
static int Raids_HereIndex()
{
	int now = Raids_Now();
	for (int i = 0; i < s_iRaidCount; i++)
	{
		if (s_Raids[i].here && s_Raids[i].startsAt <= now && now < s_Raids[i].endsAt)
		{
			return i;
		}
	}
	return -1;
}

/** A raid of this server is running now. */
bool Raids_HereLive()
{
	return Raids_HereIndex() != -1;
}

/** neutral.sp: seconds between neutral legends, RAIDS_LEGEND_INTERVAL during a raid here. */
float Raids_Interval(float normal)
{
	return Raids_HereLive() && normal > RAIDS_LEGEND_INTERVAL ? RAIDS_LEGEND_INTERVAL : normal;
}

/** neutral.sp: fewest humans for a neutral legend, at most RAIDS_MIN_HUMANS during a raid here. */
int Raids_MinHumans(int normal)
{
	return Raids_HereLive() && normal > RAIDS_MIN_HUMANS ? RAIDS_MIN_HUMANS : normal;
}

/** No route (poll.sp 404): no raids. */
void Raids_Clear()
{
	s_iRaidCount = 0;
	Raids_Update();
}

static void Raids_String(JSONObject row, const char[] key, char[] out, int maxlen)
{
	out[0] = '\0';
	if (row.HasKey(key) && !row.IsNull(key))
	{
		row.GetString(key, out, maxlen);
	}
}

/** Read `raids` (and the clock `now`) from a `GET /legends` answer; an older API has none. */
void Raids_Read(JSONObject root)
{
	if (root.HasKey("now") && !root.IsNull("now"))
	{
		s_iRaidClockOffset = root.GetInt("now") - GetTime();
	}
	s_iRaidCount = 0;
	JSONArray list = null;
	if (root.HasKey("raids") && !root.IsNull("raids"))
	{
		list = view_as<JSONArray>(root.Get("raids"));
	}
	if (list != null)
	{
		for (int i = 0; i < list.Length && s_iRaidCount < RAIDS_MAX; i++)
		{
			JSONObject row = view_as<JSONObject>(list.Get(i));
			if (row == null)
			{
				continue;
			}
			Raid raid;
			Raids_String(row, "id", raid.id, sizeof(raid.id));
			Raids_String(row, "title", raid.title, sizeof(raid.title));
			Raids_String(row, "server", raid.server, sizeof(raid.server));
			Raids_String(row, "address", raid.address, sizeof(raid.address));
			raid.startsAt = row.HasKey("startsAt") && !row.IsNull("startsAt") ? row.GetInt("startsAt") : 0;
			raid.endsAt = row.HasKey("endsAt") && !row.IsNull("endsAt") ? row.GetInt("endsAt") : 0;
			raid.here = row.HasKey("here") && !row.IsNull("here") && row.GetBool("here");
			delete row;
			if (raid.id[0] == '\0' || raid.endsAt <= raid.startsAt)
			{
				continue;
			}
			TitanAPI_SanitizeRemoteText(raid.title, sizeof(raid.title));
			TitanAPI_SanitizeRemoteText(raid.server, sizeof(raid.server));
			s_Raids[s_iRaidCount++] = raid;
		}
		delete list;
	}
	Raids_Update();
}

/** Time as chat text: "2d 4h", else LegendTarget_FormatLeft ("2h 13m", "45m"). */
static void Raids_FormatSpan(int seconds, char[] out, int maxlen)
{
	if (seconds >= 86400)
	{
		FormatEx(out, maxlen, "%dd %dh", seconds / 86400, (seconds % 86400) / 3600);
		return;
	}
	LegendTarget_FormatLeft(seconds, out, maxlen);
}

/** "Raid Hour " for a short raid, "Raid Day " for a 20 h+ one, else "". */
static void Raids_Format(const Raid raid, char[] out, int maxlen)
{
	int length = raid.endsAt - raid.startsAt;
	if (length <= RAIDS_HOUR_MAX_SECONDS)
	{
		strcopy(out, maxlen, "Raid Hour · ");
	}
	else if (length >= RAIDS_DAY_MIN_SECONDS)
	{
		strcopy(out, maxlen, "Raid Day · ");
	}
	else
	{
		out[0] = '\0';
	}
}

/** After an answer: chat says a raid of this server began (or is on) or ended. */
static void Raids_Update()
{
	int index = Raids_HereIndex();
	bool live = index != -1;
	if (live == s_bRaidHereLive)
	{
		return;
	}
	s_bRaidHereLive = live;
	Raids_ForgetTold();
	if (!live)
	{
		PrintToChatAll("\x07FFD700[Raid]\x01 The raid on this server is over. Type \x07FFD700!raids\x01 for the next ones.");
		LogMessage("Raid over on this server");
		return;
	}
	for (int client = 1; client <= MaxClients; client++)
	{
		Raids_Tell(client, index);
	}
	char left[32];
	Raids_FormatSpan(s_Raids[index].endsAt - Raids_Now(), left, sizeof(left));
	LogMessage("Raid on this server: %s (event %s, %s left)", s_Raids[index].title, s_Raids[index].id, left);
}

/** One list line: "NOW · Raid Hour · title · server (ends in 45m)". */
static void Raids_Line(const Raid raid, int now, char[] out, int maxlen)
{
	char kind[24], span[32], where[64], status[16];
	Raids_Format(raid, kind, sizeof(kind));
	bool running = raid.startsAt <= now;
	if (running)
	{
		strcopy(status, sizeof(status), "NOW · ");
		Raids_FormatSpan(raid.endsAt - now, span, sizeof(span));
		Format(span, sizeof(span), "ends in %s", span);
	}
	else
	{
		status[0] = '\0';
		Raids_FormatSpan(raid.startsAt - now, span, sizeof(span));
		Format(span, sizeof(span), "in %s", span);
	}
	if (raid.here)
	{
		strcopy(where, sizeof(where), "this server");
	}
	else
	{
		strcopy(where, sizeof(where), raid.server);
	}
	FormatEx(out, maxlen, "%s%s%s · %s (%s)", status, kind, raid.title, where, span);
}

/** A menu row in two lines that fit the screen: "Raid Hour · title", then "server (now, 45m left)" or "server (in 2d 4h)". */
static void Raids_Row(const Raid raid, int now, char[] out, int maxlen)
{
	char kind[24], span[32], left[48], text[128], title[128], where[64];
	Raids_Format(raid, kind, sizeof(kind));
	FormatEx(text, sizeof(text), "%s%s", kind, raid.title);
	TitanMenu_Fit(title, sizeof(title), text);
	if (raid.startsAt <= now && raid.endsAt - now < 60)
	{
		strcopy(left, sizeof(left), "(ends soon)"); // the span "under a minute" leaves no room for the server
	}
	else if (raid.startsAt <= now)
	{
		Raids_FormatSpan(raid.endsAt - now, span, sizeof(span));
		FormatEx(left, sizeof(left), "(now, %s left)", span);
	}
	else
	{
		Raids_FormatSpan(raid.startsAt - now, span, sizeof(span));
		FormatEx(left, sizeof(left), "(in %s)", span);
	}
	// 4: the indent and the space before the time.
	if (raid.here)
	{
		strcopy(where, sizeof(where), "This server");
	}
	else
	{
		TitanMenu_Fit(where, sizeof(where), raid.server, TITAN_MENU_WIDTH - 4 - strlen(left));
	}
	FormatEx(out, maxlen, FIT_NAME ... "\n   " ... FIT_NAME ... " %s", title, where, left);
}

public Action Command_Raids(int client, int args)
{
	int now = Raids_Now();
	if (g_fPolledAt <= 0.0)
	{
		ReplyToCommand(client, "[Raid] The raid list did not load yet. Try again in a minute, or see titan.tf/raids.");
		return Plugin_Handled;
	}
	if (s_iRaidCount == 0)
	{
		ReplyToCommand(client, "[Raid] No raids are scheduled in the next 7 days. See titan.tf/raids.");
		return Plugin_Handled;
	}
	char line[192];
	if (client == 0 || GetCmdReplySource() == SM_REPLY_TO_CONSOLE)
	{
		for (int i = 0; i < s_iRaidCount; i++)
		{
			Raids_Line(s_Raids[i], now, line, sizeof(line));
			if (s_Raids[i].here || s_Raids[i].address[0] == '\0')
			{
				ReplyToCommand(client, "[Raid] %s", line);
			}
			else
			{
				ReplyToCommand(client, "[Raid] %s · connect %s", line, s_Raids[i].address);
			}
		}
		return Plugin_Handled;
	}
	Menu menu = new Menu(Raids_MenuHandler);
	Titan_MenuTitle(menu, "Raids: now and the next 7 days\nPick one to join its server");
	menu.Pagination = RAIDS_MENU_ROWS;
	for (int i = 0; i < s_iRaidCount; i++)
	{
		Raids_Row(s_Raids[i], now, line, sizeof(line));
		bool stay = s_Raids[i].here || s_Raids[i].address[0] == '\0'; // nothing to join (#2029)
		menu.AddItem(s_Raids[i].id, line, stay ? ITEMDRAW_DISABLED : ITEMDRAW_DEFAULT);
	}
	Titan_FitMenu(menu, "raids menu");
	menu.Display(client, RAIDS_MENU_SECONDS);
	return Plugin_Handled;
}

public int Raids_MenuHandler(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
		return 0;
	}
	if (action != MenuAction_Select)
	{
		return 0;
	}
	char id[32];
	menu.GetItem(item, id, sizeof(id));
	for (int i = 0; i < s_iRaidCount; i++)
	{
		if (!StrEqual(s_Raids[i].id, id))
		{
			continue;
		}
		if (s_Raids[i].here || s_Raids[i].address[0] == '\0')
		{
			PrintToChat(client, "\x07FFD700[Raid]\x01 %s is on this server.", s_Raids[i].title);
			return 0;
		}
		DisplayAskConnectBox(client, float(RAIDS_MENU_SECONDS), s_Raids[i].address);
		PrintToChat(client, "\x07FFD700[Raid]\x01 Press F3 to join %s, or type in console: connect %s", s_Raids[i].server, s_Raids[i].address);
		return 0;
	}
	PrintToChat(client, "\x07FFD700[Raid]\x01 That raid is no longer listed. Type \x07FFD700!raids\x01 again.");
	return 0;
}
