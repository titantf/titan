// titan-consumables: the fight of a Showdown (titantf/titan#274, showdown.sp): the
// start after the consume was applied, the clock, the end and the winner's XP.
// What the two can do to each other and nobody else to them: showdown_guard.sp.

#define SHOWDOWN_MIN_DAMAGE 50.0  // the winner did at least this much to the opponent
#define SHOWDOWN_ANNOTATION 9353  // show_annotation id (the Hot Potato uses 9352)

static bool s_bDownSameNetwork;
static char s_sDownConsume[80];
static char s_sDownSteamId[2][24]; // of both, read at the start

/** The consume was applied: the fight starts. False = refund. */
bool Showdown_Apply(int client, int targetUserId, const char[] eventId)
{
	int target = GetClientOfUserId(targetUserId);
	if (g_iDownState != Showdown_Paying || Showdown_Side(client) != 0 || target == 0 || Showdown_Side(target) != 1)
	{
		return false;
	}
	if (!Showdown_CanFight(client) || !Showdown_CanFight(target) || GetClientTeam(client) == GetClientTeam(target)
		|| ShowGuard_OnObjective(client) || ShowGuard_OnObjective(target)
		|| !TitanAPI_GetSteamId64(client, s_sDownSteamId[0], sizeof(s_sDownSteamId[]))
		|| !TitanAPI_GetSteamId64(target, s_sDownSteamId[1], sizeof(s_sDownSteamId[])))
	{
		Showdown_CallOff("a player was not ready at the start");
		return false;
	}
	g_iDownState = Showdown_Fight;
	g_iDownLeft = SHOWDOWN_SECONDS;
	strcopy(s_sDownConsume, sizeof(s_sDownConsume), eventId);
	s_bDownSameNetwork = Showdown_SameNetwork(client, target);
	Trick_End(client, true); // a Mirror or Black Hole from before it (#3943)
	Trick_End(target, true);
	ShowGuard_Start(client, target);
	Showdown_Brief(client, target);
	Showdown_Brief(target, client);
	char name[TITAN_CHAT_NAME_BYTES], other[TITAN_CHAT_NAME_BYTES];
	TitanChat_StyledName(client, name, sizeof(name));
	TitanChat_StyledName(target, other, sizeof(other));
	Titan_PrintNamed(0, "\x01Showdown: %s\x01 against %s\x01! Only they can hurt each other now.", name, other);
	LogMessage("Showdown: %L against %L started (consume %s)", client, target, eventId);
	return true;
}

/** Both play from one address: most likely one person with two accounts. */
static bool Showdown_SameNetwork(int client, int target)
{
	char mine[64], theirs[64];
	return GetClientIP(client, mine, sizeof(mine)) && GetClientIP(target, theirs, sizeof(theirs)) && StrEqual(mine, theirs);
}

/** The rules for one fighter, and the marker over the opponent. */
static void Showdown_Brief(int client, int opponent)
{
	Titan_PrintPlain(client, "Defeat your opponent in %d seconds. Until then you cannot be healed, take objectives or use items.", SHOWDOWN_SECONDS);
	if (TF2_GetPlayerClass(opponent) == TFClass_Spy)
	{
		Titan_PrintPlain(client, "Your opponent is a Spy, so no marker shows where they are.");
		return;
	}
	Event event = CreateEvent("show_annotation", true);
	if (event == null)
	{
		return;
	}
	float pos[3];
	GetClientAbsOrigin(opponent, pos);
	event.SetFloat("worldPosX", pos[0]);
	event.SetFloat("worldPosY", pos[1]);
	event.SetFloat("worldPosZ", pos[2] + 90.0);
	event.SetInt("id", SHOWDOWN_ANNOTATION);
	event.SetInt("follow_entindex", opponent);
	event.SetFloat("lifetime", float(SHOWDOWN_SECONDS));
	event.SetString("text", "Your opponent");
	event.SetInt("visibilityBitfield", -1);
	event.SetBool("show_distance", true);
	event.SetBool("show_effect", false);
	event.SetString("play_sound", "misc/null.wav");
	event.FireToClient(client);
	event.Cancel();
}

static void Showdown_HideMarker(int client)
{
	if (!Cons_IsHuman(client))
	{
		return;
	}
	Event event = CreateEvent("hide_annotation", true);
	if (event == null)
	{
		return;
	}
	event.SetInt("id", SHOWDOWN_ANNOTATION);
	event.FireToClient(client);
	event.Cancel();
}

/** One tick a second, from the question to the end. */
public Action Timer_Showdown(Handle timer, int serial)
{
	if (serial != g_iDownSerial || g_iDownState == Showdown_None)
	{
		return Plugin_Stop;
	}
	g_iDownLeft--;
	if (g_iDownState == Showdown_Asked)
	{
		int target = Showdown_Client(1);
		if (g_iDownLeft <= 0)
		{
			Showdown_Declined("no answer");
		}
		else if (g_bDownShowAgain && Cons_IsHuman(target) && GetClientMenu(target) == MenuSource_None)
		{
			Showdown_ShowQuestion(target);
		}
	}
	else if (g_iDownState == Showdown_Paying)
	{
		int client = Showdown_Client(0);
		if (g_iDownLeft <= 0 || client == 0 || !Slots_IsWaiting(client))
		{
			Showdown_CallOff("the item was not confirmed");
		}
	}
	else if (g_iDownLeft <= 0)
	{
		Showdown_Draw("time is up");
	}
	else if (g_iDownLeft == 30 || g_iDownLeft == 10)
	{
		for (int side = 0; side < 2; side++)
		{
			Titan_PrintPlain(Showdown_Client(side), "%d seconds left in your Showdown.", g_iDownLeft);
		}
	}
	return serial == g_iDownSerial ? Plugin_Continue : Plugin_Stop;
}

/* ----------------------------------- end ---------------------------------- */

public void Showdown_OnDeath(Event event, const char[] name, bool dontBroadcast)
{
	if (!(event.GetInt("death_flags") & TF_DEATHFLAG_DEADRINGER))
	{
		Showdown_Lost(GetClientOfUserId(event.GetInt("userid")), "died");
	}
}

/** A fighter who spawns without dying changed class in the spawn room. */
public void Showdown_OnSpawn(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (client == 0)
	{
		return;
	}
	if (g_iDownState == Showdown_Fight)
	{
		Showdown_Lost(client, "changed class");
	}
	ShowGuard_OnSpawn(client);
}

public void Showdown_OnTeam(Event event, const char[] name, bool dontBroadcast)
{
	if (event.GetInt("team") != event.GetInt("oldteam"))
	{
		Showdown_Lost(GetClientOfUserId(event.GetInt("userid")), event.GetBool("disconnect") ? "left" : "changed team");
	}
}

public void Showdown_OnRoundEdge(Event event, const char[] name, bool dontBroadcast)
{
	Showdown_Stop("the round is over");
}

/** Round, map or plugin end: called off before the fight, a draw in it. */
void Showdown_Stop(const char[] why)
{
	if (g_iDownState == Showdown_Fight)
	{
		Showdown_Draw(why);
	}
	else if (g_iDownState != Showdown_None)
	{
		Showdown_CallOff(why);
	}
}

/** The state, the hooks and the markers go. */
void Showdown_Close()
{
	bool fight = g_iDownState == Showdown_Fight;
	g_iDownState = Showdown_None;
	g_iDownSerial++;
	g_bDownShowAgain = false;
	ShowGuard_Stop();
	if (fight)
	{
		Showdown_HideMarker(Showdown_Client(0));
		Showdown_HideMarker(Showdown_Client(1));
	}
}

static void Showdown_Draw(const char[] why)
{
	int client = Showdown_Client(0);
	int target = Showdown_Client(1);
	Showdown_Close();
	if (!Cons_IsHuman(client) || !Cons_IsHuman(target))
	{
		return;
	}
	char name[TITAN_CHAT_NAME_BYTES], other[TITAN_CHAT_NAME_BYTES];
	TitanChat_StyledName(client, name, sizeof(name));
	TitanChat_StyledName(target, other, sizeof(other));
	Titan_PrintNamed(0, "\x01Showdown: a draw between %s\x01 and %s\x01, %s.", name, other, why);
	LogMessage("Showdown: %L and %L, a draw, %s", client, target, why);
}

/** This player died, left, went AFK, or changed team or class. Before the fight it is called off. */
void Showdown_Lost(int loser, const char[] how)
{
	int side = Showdown_Side(loser);
	if (side == -1)
	{
		return;
	}
	if (g_iDownState != Showdown_Fight)
	{
		Showdown_CallOff(how);
		return;
	}
	int winner = Showdown_Client(1 - side);
	int seconds = SHOWDOWN_SECONDS - g_iDownLeft;
	Showdown_Close();
	if (!Cons_IsHuman(winner))
	{
		return;
	}
	char name[TITAN_CHAT_NAME_BYTES], other[TITAN_CHAT_NAME_BYTES];
	TitanChat_StyledName(winner, name, sizeof(name));
	TitanChat_StyledName(loser, other, sizeof(other));
	if (StrEqual(how, "died"))
	{
		Titan_PrintNamed(0, "\x01%s\x01 won the Showdown against %s\x01!", name, other);
	}
	else
	{
		Titan_PrintNamed(0, "\x01%s\x01 won the Showdown: %s\x01 %s.", name, other, how);
	}
	LogMessage("Showdown: %L won against %L (%s) after %d s, damage %.0f to %.0f", winner, loser, how, seconds,
		ShowGuard_Dealt(1 - side), ShowGuard_Dealt(side));
	Showdown_Reward(winner, side, seconds);
}

/** A bot does not fight a Showdown for a player: who goes AFK in it has lost it (#4251). */
public void Titan_OnAutoplayStart(int client)
{
	Showdown_Lost(client, "went AFK");
}

/** Ask the server for the winner's XP. `side` is the loser's. */
static void Showdown_Reward(int winner, int side, int seconds)
{
	if (ShowGuard_Dealt(1 - side) < SHOWDOWN_MIN_DAMAGE)
	{
		Showdown_NoXp(winner, "you did less than 50 damage to your opponent");
		return;
	}
	if (!ShowGuard_Fought(side))
	{
		Showdown_NoXp(winner, "your opponent did not fight");
		return;
	}
	if (s_bDownSameNetwork)
	{
		Showdown_NoXp(winner, "you both play from the same network");
		return;
	}
	if (!g_bApi)
	{
		Showdown_NoXp(winner, "the titan.tf service could not be reached");
		return;
	}
	JSONObject payload = new JSONObject();
	payload.SetString("consumeEventId", s_sDownConsume);
	payload.SetString("loserSteamId", s_sDownSteamId[side]);
	payload.SetInt("seconds", seconds);
	bool queued = TitanAPI_Emit(winner, TITAN_EV_STORE_SHOWDOWN_WIN, payload, TITAN_EV_STORE_SHOWDOWN_WIN_FLAGS);
	delete payload;
	if (!queued)
	{
		Showdown_NoXp(winner, "the titan.tf service could not be reached");
	}
}

static void Showdown_NoXp(int winner, const char[] why)
{
	Titan_PrintPlain(winner, "No XP for this Showdown: %s.", why);
	LogMessage("Showdown: no XP for %L: %s", winner, why);
}

/** The server decided on the XP; `message` says how much, or why none. */
void Showdown_OnResult(const char[] steamId64, TitanEventStatus status, const char[] code, JSONObject result)
{
	if (status == TitanEvent_Retry)
	{
		return; // still queued: the final result follows
	}
	int winner = g_bApi ? TitanAPI_FindClientBySteamId64(steamId64) : 0;
	if (winner == 0)
	{
		return;
	}
	if ((status == TitanEvent_Applied || status == TitanEvent_Duplicate) && result != null)
	{
		char message[160];
		result.GetString("message", message, sizeof(message));
		Titan_PrintPlain(winner, "%s", message);
		LogMessage("Showdown: %L: %s", winner, message);
		return;
	}
	LogMessage("Showdown: XP for %L refused: %s", winner, code);
	Titan_PrintPlain(winner, "You got no XP for this Showdown.");
}
