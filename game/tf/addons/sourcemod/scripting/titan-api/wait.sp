// titan-api: what a player sees while an action waits for the server (#1467).
//
// One place for every plugin: an event of a type in s_WaitTypes that a player
// emits gets a line at the top of the screen until its result is there, so no
// action goes quiet. The plugins only say what happened once the result came.
//
//   from the press    "Opening your item.."
//   after 5 s         "The server is slow. Your item is safe."
//   after 15 s        never sent: dropped (TitanEvent_Expired), nothing was used;
//                     already sent: "Still checking with the server", then the
//                     real result (the server refuses what it had not applied by then)
//   player gone       the result is kept and shown on the next join

/** Never-sent actions of a waiting player are given up after this (Outbox_ExpireUnsent). */
#define WAIT_DEADLINE_SECONDS 15
#define WAIT_SLOW_SECONDS 5.0
/** The line leaves the screen after this; the result still comes. */
#define WAIT_LINE_SECONDS 60.0
/** Quick probes and resends only this long, so an API that is down is not hammered. */
#define WAIT_HURRY_SECONDS 120.0
/** With the breaker open: the longest pause between two probes while a player waits. */
#define WAIT_PROBE_SECONDS 5
#define WAIT_FORGET_SECONDS 900.0
#define WAIT_LOG_SECONDS 2.5
#define WAIT_HUD_INTERVAL 0.5
#define WAIT_LATE_DAYS 30
#define WAIT_LATE_SHOWN 5
#define WAIT_LABEL_LEN 64
#define WAIT_TEXT_LEN 96

#if !defined IN_SCORE
 #define IN_SCORE (1 << 16)
#endif

/**
 * "type|doing|done|not done|seconds before the line shows". The delay is for
 * actions with a loading menu of their own (the line then only says it is slow).
 * `done` and `not done` are for a result that came while the player was away;
 * empty: such a result needs no message.
 */
static const char s_WaitTypes[][] = {
	"store.use|Opening your item|Your item was opened.|Your item was not opened and nothing was used.|0",
	"store.consume|Using your item||Your item was not used.|0",
	"store.purchase|Buying|Your purchase went through.|Your purchase did not go through. You were not charged.|5",
	"store.cart.add|Adding to your cart|||2",
	"store.cart.set|Changing your cart|||5",
	"store.cart.clear|Emptying your cart|||5",
	"store.cart.checkout|Paying for your cart|Your cart was paid. The items are in your inventory.|Your cart was not paid. You were not charged.|5",
	"contracts.accept|Accepting the contract|You have a new contract.|The contract was not accepted.|5",
	"contracts.abandon|Cancelling the contract|Your contract was cancelled.|Your contract was not cancelled.|5",
	"contracts.turnIn|Turning in the contract|Your contract was turned in.|Your contract was not turned in. You can try again.|5",
	"casino.age.answer|Saving your answer|Your 18+ answer was saved.|Your 18+ answer was not saved.|0",
	"casino.jackpot.deposit|Placing your bet|Your jackpot bet was placed.|Your jackpot bet was not placed. You were not charged.|0",
	"casino.duel.create|Sending your duel||Your duel was not sent. You were not charged.|0",
	"casino.duel.accept|Accepting the duel||The duel was not accepted. You were not charged.|0",
	"casino.towers.start|Starting your game||Your game did not start. You were not charged.|0",
	"casino.towers.step|Checking your pick|||0",
	"casino.towers.cashout|Cashing out|Your winnings were paid.||0",
	"casino.bounty.place|Placing the bounty|Your bounty was placed.|Your bounty was not placed. You were not charged.|0",
	"economy.rebirth|Rebirthing|Your rebirth is done.|You were not reborn and nothing changed.|0",
	"farm.plant|Planting|Your seed was planted.|Your seed was not planted.|5",
	"farm.water|Watering|||5",
	"farm.harvest|Harvesting|Your plant was harvested.|Your plant was not harvested. You can try again.|5",
	"items.sell|Selling|Your items were sold.|Your items were not sold.|5",
	"items.delete|Deleting|Your items were deleted.|Your items were not deleted.|5",
	"items.tradeLink|Creating your trade link|||0",
	"items.loadout.reroll|Rerolling your loadout|||1",
	"items.preset.set|Saving your loadout|||5",
	"items.equip|Saving your loadout|||5",
	"items.unequip|Saving your loadout|||5",
	"items.unequipAll|Saving your loadout|||5",
	"social.propose|Sending your proposal|Your proposal was sent.|Your proposal was not sent.|0",
	"social.accept|Accepting the proposal|You accepted the proposal.|The proposal was not accepted.|0",
	"social.decline|Declining the proposal|||0",
	"social.cancelProposal|Cancelling your proposal|||0",
	"social.divorce|Divorcing|You are divorced.|Your divorce did not go through.|0",
	"quests.replace|Replacing your daily contract|Your daily contract was replaced.|Your daily contract was not replaced.|0",
	"maps.rate|Saving your vote|||5",
	"maps.feedback|Sending your feedback|||5",
	"support.report|Sending your report|Your report was sent.|Your report was not sent. Please send it again.|5"
};

enum struct WaitEntry
{
	int seq;
	char steamid[STEAMID_LEN];
	char type[TYPE_LEN];
	char label[WAIT_LABEL_LEN];
	/** Engine times: the press, when the line may show, the first send (0 = not sent). */
	float since;
	float showAt;
	float sentAt;
	int tries;
	/** Given up when never sent by WAIT_DEADLINE_SECONDS; false: kept until it is applied. */
	bool hasDeadline;
	bool toldChecking;
}

static ArrayList s_Waits;
static Handle s_hWaitHud;
static Handle s_hWaitTimer;
static bool s_bWaitShown[MAXPLAYERS + 1];

void Wait_Init()
{
	s_Waits = new ArrayList(sizeof(WaitEntry));
	s_hWaitHud = CreateHudSynchronizer();
}

/* ------------------------------- type table -------------------------------- */

/** Field `field` (1 doing, 2 done, 3 not done, 4 delay) of `type`. False: nobody waits on this type. */
static bool Wait_TypeField(const char[] type, int field, char[] out, int maxlen)
{
	out[0] = '\0';
	int len = strlen(type);
	for (int i = 0; i < sizeof(s_WaitTypes); i++)
	{
		if (strncmp(s_WaitTypes[i], type, len) != 0 || s_WaitTypes[i][len] != '|')
		{
			continue;
		}
		char parts[5][WAIT_TEXT_LEN];
		ExplodeString(s_WaitTypes[i], "|", parts, sizeof(parts), sizeof(parts[]));
		strcopy(out, maxlen, parts[field]);
		return true;
	}
	return false;
}

bool Wait_IsWaited(const char[] type)
{
	char label[WAIT_TEXT_LEN];
	return Wait_TypeField(type, 1, label, sizeof(label));
}

/* --------------------------------- entries --------------------------------- */

/** A player's action was queued as `seq`: `age` seconds ago (0 = now), `tries` sends so far. */
void Wait_Begin(int seq, const char[] steamid, const char[] type, bool hasDeadline, float age = 0.0, int tries = 0)
{
	WaitEntry wait;
	char field[WAIT_TEXT_LEN];
	if (!Wait_TypeField(type, 1, field, sizeof(field)))
	{
		return;
	}
	strcopy(wait.label, sizeof(wait.label), field);
	Wait_TypeField(type, 4, field, sizeof(field));
	wait.seq = seq;
	strcopy(wait.steamid, sizeof(wait.steamid), steamid);
	strcopy(wait.type, sizeof(wait.type), type);
	wait.since = GetEngineTime() - age;
	wait.showAt = wait.since + StringToFloat(field);
	wait.sentAt = tries > 0 ? wait.since : 0.0;
	wait.tries = tries;
	wait.hasDeadline = hasDeadline;
	s_Waits.PushArray(wait, sizeof(wait));
	if (s_hWaitTimer == null)
	{
		s_hWaitTimer = CreateTimer(WAIT_HUD_INTERVAL, Timer_WaitHud, _, TIMER_REPEAT);
	}
	// Next frame: the plugin may name the action first (TitanAPI_SetWaitText).
	RequestFrame(Frame_WaitHud);
}

/** titan-api was reloaded: the actions still waiting keep their line. */
void Wait_Restore()
{
	DBStatement stmt = Store_Prepare("SELECT seq, type, steamid, occurred_at, attempts FROM outbox WHERE deadline_at > 0 AND steamid != '' ORDER BY seq LIMIT 100");
	if (stmt == null)
	{
		return;
	}
	if (Store_Exec(stmt))
	{
		char type[TYPE_LEN], steamid[STEAMID_LEN];
		while (SQL_FetchRow(stmt))
		{
			SQL_FetchString(stmt, 1, type, sizeof(type));
			SQL_FetchString(stmt, 2, steamid, sizeof(steamid));
			Wait_Begin(SQL_FetchInt(stmt, 0), steamid, type, true,
				float(TitanAPI_NowInternal() - SQL_FetchInt(stmt, 3)), SQL_FetchInt(stmt, 4));
		}
	}
	delete stmt;
}

/** The batch with this row leaves now. */
void Wait_OnSent(int seq)
{
	int index = s_Waits.FindValue(seq, WaitEntry::seq);
	if (index == -1)
	{
		return;
	}
	WaitEntry wait;
	s_Waits.GetArray(index, wait, sizeof(wait));
	if (wait.tries++ == 0)
	{
		wait.sentAt = GetEngineTime();
	}
	s_Waits.SetArray(index, wait, sizeof(wait));
}

/** A player's action whose final result is still to come. */
bool Wait_Has(int seq)
{
	return s_Waits.FindValue(seq, WaitEntry::seq) != -1;
}

/** Somebody has been waiting for less than WAIT_HURRY_SECONDS. */
bool Wait_Any()
{
	return Wait_HasSteamId("");
}

/** This player (any player for "") has been waiting for less than WAIT_HURRY_SECONDS. */
bool Wait_HasSteamId(const char[] steamid)
{
	WaitEntry wait;
	float now = GetEngineTime();
	for (int i = 0; i < s_Waits.Length; i++)
	{
		s_Waits.GetArray(i, wait, sizeof(wait));
		if (now - wait.since < WAIT_HURRY_SECONDS && (steamid[0] == '\0' || StrEqual(wait.steamid, steamid)))
		{
			return true;
		}
	}
	return false;
}

/** The final answer of any event: clear the line, or keep the result for a player who left. */
void Wait_End(const char[] eventId, const char[] type, const char[] steamid, TitanEventStatus status,
	const char[] code, JSONObject result)
{
	int client = Players_FindBySteamId(steamid);
	bool inGame = client > 0 && IsClientInGame(client);
	int index = s_Waits.FindValue(SeqFromEventId(eventId), WaitEntry::seq);
	if (index != -1)
	{
		WaitEntry wait;
		s_Waits.GetArray(index, wait, sizeof(wait));
		s_Waits.Erase(index);
		float total = GetEngineTime() - wait.since;
		if (total >= WAIT_LOG_SECONDS)
		{
			LogMessage("%s slow action %s: answered after %.1f s (first sent after %.1f s, sent %d times, status %d %s)%s",
				PLUGIN_TAG, type, total, wait.tries > 0 ? wait.sentAt - wait.since : total, wait.tries, status, code,
				inGame ? "" : ", player gone: kept for the next join");
		}
		if (inGame)
		{
			Wait_Clear(client);
		}
	}
	if (!inGame && steamid[0] != '\0')
	{
		Wait_KeepLate(eventId, type, steamid, status, result);
	}
}

/** Name the action the client started last (TitanAPI_SetWaitText); the line shows `delay` s after the press. */
void Wait_SetText(int client, const char[] text, float delay)
{
	WaitEntry wait;
	for (int i = s_Waits.Length - 1; i >= 0; i--)
	{
		s_Waits.GetArray(i, wait, sizeof(wait));
		if (StrEqual(wait.steamid, g_sSteamId[client]))
		{
			strcopy(wait.label, sizeof(wait.label), text);
			wait.showAt = wait.since + delay;
			s_Waits.SetArray(i, wait, sizeof(wait));
			return;
		}
	}
}

/* ---------------------------------- line ----------------------------------- */

public void Frame_WaitHud(any unused)
{
	Wait_Draw();
}

public Action Timer_WaitHud(Handle timer)
{
	float now = GetEngineTime();
	for (int i = s_Waits.Length - 1; i >= 0; i--)
	{
		if (now - view_as<float>(s_Waits.Get(i, WaitEntry::since)) > WAIT_FORGET_SECONDS)
		{
			s_Waits.Erase(i);
		}
	}
	if (s_Waits.Length == 0)
	{
		s_hWaitTimer = null;
		return Plugin_Stop;
	}
	Wait_Draw();
	return Plugin_Continue;
}

/** One line per waiting player: the action started last. */
static void Wait_Draw()
{
	bool drawn[MAXPLAYERS + 1];
	WaitEntry wait;
	float now = GetEngineTime();
	for (int i = s_Waits.Length - 1; i >= 0; i--)
	{
		s_Waits.GetArray(i, wait, sizeof(wait));
		int client = Players_FindBySteamId(wait.steamid);
		if (client == 0 || drawn[client] || !IsClientInGame(client) || now < wait.showAt)
		{
			continue;
		}
		float age = now - wait.since;
		if (age > WAIT_LINE_SECONDS)
		{
			continue;
		}
		drawn[client] = true;
		bool checking = wait.hasDeadline && wait.tries > 0 && age > float(WAIT_DEADLINE_SECONDS);
		if (checking && !wait.toldChecking)
		{
			wait.toldChecking = true;
			s_Waits.SetArray(i, wait, sizeof(wait));
			Titan_PrintToChat(client, "The server has not answered yet. We are checking what happened, and the result shows here. Nothing is lost.");
		}
		if (GetClientButtons(client) & IN_SCORE)
		{
			Wait_Clear(client);
			continue;
		}
		char dots[4], note[WAIT_TEXT_LEN];
		strcopy(dots, 2 + RoundToFloor(age / WAIT_HUD_INTERVAL) % 3, "...");
		if (checking)
		{
			note = "\nStill checking with the server. Nothing is lost.";
		}
		else if (age > float(WAIT_DEADLINE_SECONDS) && !wait.hasDeadline)
		{
			note = "\nSaved. It finishes when the server answers.";
		}
		else if (age >= WAIT_SLOW_SECONDS)
		{
			bool item = StrEqual(wait.type, "store.use") || StrEqual(wait.type, "store.consume");
			Format(note, sizeof(note), "\nThe server is slow. %s", item ? "Your item is safe." : "Nothing is lost.");
		}
		SetHudTextParams(-1.0, TITAN_HUD_NEWS_Y, WAIT_HUD_INTERVAL + 0.7, 255, 255, 255, 255);
		ShowSyncHudText(client, s_hWaitHud, "%s%s%s", wait.label, dots, note);
		s_bWaitShown[client] = true;
	}
}

static void Wait_Clear(int client)
{
	if (s_bWaitShown[client])
	{
		s_bWaitShown[client] = false;
		ClearSyncHud(client, s_hWaitHud);
	}
}

/* ------------------------------ late results ------------------------------- */

/** The player left before the answer: keep one sentence for the next join. */
static void Wait_KeepLate(const char[] eventId, const char[] type, const char[] steamid, TitanEventStatus status, JSONObject result)
{
	char text[256];
	bool done = status == TitanEvent_Applied || status == TitanEvent_Duplicate;
	if (!Wait_TypeField(type, done ? 2 : 3, text, sizeof(text)) || text[0] == '\0')
	{
		return;
	}
	if (done && result != null && StrEqual(type, "store.use"))
	{
		char gained[160];
		Wait_ItemNames(result, gained, sizeof(gained));
		if (gained[0] != '\0')
		{
			Format(text, sizeof(text), "%s You got: %s.", text, gained);
		}
	}
	char key[STEAMID_LEN + 24];
	Format(key, sizeof(key), "late:%s:%d", steamid, SeqFromEventId(eventId));
	Store_KvSet(key, text);
}

/** "A, B" of the items a `store.use` result granted, "" when none. */
void Wait_ItemNames(JSONObject result, char[] out, int maxlen)
{
	out[0] = '\0';
	if (!result.HasKey("items") || result.IsNull("items"))
	{
		return;
	}
	JSONArray items = view_as<JSONArray>(result.Get("items"));
	char name[96];
	for (int i = 0; i < items.Length; i++)
	{
		JSONObject item = view_as<JSONObject>(items.Get(i));
		if (item.HasKey("name") && item.GetString("name", name, sizeof(name)) && strlen(out) + strlen(name) + 3 < maxlen)
		{
			Format(out, maxlen, "%s%s%s", out, out[0] != '\0' ? ", " : "", name);
		}
		delete item;
	}
	delete items;
}

/** The player is back (live load): say what happened to the actions they left waiting. */
void Wait_ShowLate(int client)
{
	char prefix[STEAMID_LEN + 8];
	Format(prefix, sizeof(prefix), "late:%s:", g_sSteamId[client]);
	DBStatement stmt = Store_Prepare("SELECT v FROM kv WHERE k >= ? AND k < ? ORDER BY fetched_at, k LIMIT ?");
	if (stmt == null)
	{
		return;
	}
	// ';' follows ':' in the key order: exactly the keys of this player, by index.
	char end[STEAMID_LEN + 8];
	Format(end, sizeof(end), "late:%s;", g_sSteamId[client]);
	SQL_BindParamString(stmt, 0, prefix, false);
	SQL_BindParamString(stmt, 1, end, false);
	SQL_BindParamInt(stmt, 2, WAIT_LATE_SHOWN);
	int shown = 0;
	if (Store_Exec(stmt))
	{
		char text[256];
		while (SQL_FetchRow(stmt))
		{
			SQL_FetchString(stmt, 0, text, sizeof(text));
			if (StrContains(text, "Welcome") == 0)
			{
				// The welcome boost of this very join (#1716), not news from before it.
				Titan_PrintToChat(client, "%s", text);
			}
			else
			{
				Titan_PrintToChat(client, "While you were away: %s", text);
			}
			shown++;
		}
	}
	delete stmt;
	if (shown == 0)
	{
		return;
	}
	// Only the lines above: the others wait for the next load (#3937).
	stmt = Store_Prepare("DELETE FROM kv WHERE k IN (SELECT k FROM kv WHERE k >= ? AND k < ? ORDER BY fetched_at, k LIMIT ?)");
	if (stmt == null)
	{
		return;
	}
	SQL_BindParamString(stmt, 0, prefix, false);
	SQL_BindParamString(stmt, 1, end, false);
	SQL_BindParamInt(stmt, 2, shown);
	Store_Exec(stmt);
	delete stmt;
}

/** Results nobody came back for (OnMapStart). */
void Wait_PurgeLate()
{
	DBStatement stmt = Store_Prepare("DELETE FROM kv WHERE k >= 'late:' AND k < 'late;' AND fetched_at < ?");
	if (stmt == null)
	{
		return;
	}
	SQL_BindParamInt(stmt, 0, GetTime() - WAIT_LATE_DAYS * 86400);
	Store_Exec(stmt);
	delete stmt;
}
