// The in-game casino gate (CEO, 12 Dec 2026): the website's rule for the
// casino, coinflips, bounties, the lottery, giveaways and chest opening, not
// for Titan Farm (#1753; apps/server/src/lib/age-gate.ts `arcadeGate`), read from the
// player's private `arcade` snapshot section (game-contract
// domains/casino-arcade.ts: { adult, answer }). Every gated command and menu row
// goes through these stocks: only a live-loaded player whose linked account
// confirmed 18 or older may play. Anything unknown (no linked account or
// answer, no session yet, loaded from the offline cache, API down) is refused
// with one line that says the real reason (#1447, TitanArcade_Why). A player
// with no stored 18+ answer gets the question in game instead of a line
// (titan/arcade_question.inc). The
// section's `enabled` field (the old `arcade` flag, always true since #1377)
// is false only on a server without the casino, and only picks the line.
// titan-api loads the section once per connect and refetches it when its rev
// rises (the answer changed on titan.tf), so these reads stay cheap and
// current. Not for hot paths (OnGameFrame, HUD ticks).
// A refusal does not trust that push alone: it asks titan-api for the
// player's `arcade` section again (async, at most once per
// TITAN_ARCADE_RECHECK_SECONDS per player and plugin), and a gated command
// waits up to TITAN_ARCADE_RECHECK_WAIT for that answer before it refuses, so
// the first command after confirming on titan.tf runs without a reconnect.
#if defined _titan_arcade_included
 #endinput
#endif
#define _titan_arcade_included

#include <titan/api>
#include <titan/common/chat>
#include <titan/events/casino>
#include <titan/menu>

/**
 * Under the title of every menu of a game of chance or a chest (#5104), after an
 * empty line. The website's words: WINNINGS_NOTE in packages/contracts/src/gem-withdrawals.ts.
 */
#define TITAN_WINNINGS_NOTE "Winnings can't be withdrawn\nas TF2 items or money."

/**
 * After the "titan.tf | " tag: 54 visible characters. titan.tf/arcade is the page with
 * the confirm step (sign in with Steam, answer once); the answer reaches this
 * server through the `arcade` rev within seconds, no reconnect needed.
 */
#define TITAN_ARCADE_REFUSAL "Confirm you're 18+ at " ... TITAN_COLOR_GOLD ... "titan.tf/arcade" ... TITAN_COLOR_DEFAULT ... ", then try again."

/** Refused although nothing says the player has not confirmed: the reason, without the 18+ line. */
#define TITAN_ARCADE_REFUSAL_LOADING "Your profile is still loading, try again in a moment."
#define TITAN_ARCADE_REFUSAL_OFFLINE "titan.tf can't be reached right now, try again soon."
#define TITAN_ARCADE_REFUSAL_SERVER "This isn't available on this server."
/** The stored answer is under 18: final, so no way to confirm is offered. */
#define TITAN_ARCADE_REFUSAL_MINOR "This is only for players 18 or older."

/** A refused player's `arcade` section is refetched at most this often (per plugin). */
#define TITAN_ARCADE_RECHECK_SECONDS 10.0
/** How long a refused command waits for that refetch before it refuses. */
#define TITAN_ARCADE_RECHECK_WAIT 1.5
#define TITAN_ARCADE_RECHECK_TICK 0.1
/** Longest held command line, with its arguments. */
#define TITAN_ARCADE_LINE_LEN 260

#include <titan/arcade_question>

// Per client slot: the userid and engine time of the last refetch.
stock int g_iTitanArcadeRecheckUser[MAXPLAYERS + 1];
stock float g_fTitanArcadeRecheckAt[MAXPLAYERS + 1];

// 1 and 2 since before #1377 (0 was the `arcade` flag off): titan_livetest_arcade forces these numbers.
enum TitanArcade
{
	TitanArcade_Refused = 1, // not confirmed 18+, or unknown: one line with the reason, nothing happens
	TitanArcade_Allowed
};

/** Why a player is refused; picks the line and nothing else. */
enum TitanArcadeWhy
{
	TitanArcadeWhy_Confirm = 0, // the live section says: not confirmed 18+
	TitanArcadeWhy_Loading,     // the live section is not here yet
	TitanArcadeWhy_Offline,     // titan-api can't reach titan.tf
	TitanArcadeWhy_Server,      // this server has no casino
	TitanArcadeWhy_Minor,       // the stored answer is under 18
	TitanArcadeWhy_Ask          // no 18+ answer stored: the in-game question
};

/** Per client slot: the userid whose first pass this plugin logged. */
stock int g_iTitanArcadePassLogged[MAXPLAYERS + 1];

#if defined TITAN_LIVETEST
/**
 * Test build only (docs/game/LIVE-TESTS.md, never shipped): the state the
 * titan-livetest convar `titan_livetest_arcade` forces on bots, which have no
 * Steam account to link; -1 when unset, not a TitanArcade value, or for anyone else.
 */
stock int TitanArcade_TestState(int client)
{
	if (client < 1 || client > MaxClients || !IsClientInGame(client) || !IsFakeClient(client))
	{
		return -1;
	}
	ConVar forced = FindConVar("titan_livetest_arcade");
	int state = forced == null ? -1 : forced.IntValue;
	return state == view_as<int>(TitanArcade_Refused) || state == view_as<int>(TitanArcade_Allowed) ? state : -1;
}

/** Test build only: one console line per gated command, read by the live `arcade` suite. */
stock void TitanArcade_TestLog(int client, bool pass)
{
	char cmd[64];
	GetCmdArg(0, cmd, sizeof(cmd));
	PrintToServer("[TITAN ARCADE] %s client=%d -> %s", cmd, client, pass ? "pass" : "handled");
}
#endif

/** Whether `client` is a connected human (the gate does not apply to the console or bots). */
stock bool TitanArcade_IsHuman(int client)
{
#if defined TITAN_LIVETEST
	if (TitanArcade_TestState(client) >= 0)
	{
		return true;
	}
#endif
	return client > 0 && client <= MaxClients && IsClientInGame(client) && !IsFakeClient(client);
}

/**
 * The decision for one live `arcade` section ({ adult }) while titan-api is
 * `online` or not: only a confirmed 18+ answer with the API up plays. Null or
 * malformed is Refused; `enabled` is ignored.
 */
stock TitanArcade TitanArcade_FromSection(JSONObject section, bool online)
{
	if (section == null || !section.HasKey("adult"))
	{
		return TitanArcade_Refused;
	}
	return section.GetBool("adult") && online ? TitanArcade_Allowed : TitanArcade_Refused;
}

/** The gate for one human player; fails closed (Refused) whenever the section is not live. */
stock TitanArcade TitanArcade_State(int client)
{
#if defined TITAN_LIVETEST
	int forced = TitanArcade_TestState(client);
	if (forced >= 0)
	{
		return view_as<TitanArcade>(forced);
	}
#endif
	if (!TitanArcade_IsHuman(client) || !LibraryExists(TITAN_API_LIBRARY)
		|| !TitanAPI_IsPlayerLoaded(client) || TitanAPI_IsPlayerFromCache(client))
	{
		return TitanArcade_Refused;
	}
	// Live sections only (null when loaded from the cache); `{ error }` before the session.
	JSONObject section = view_as<JSONObject>(TitanAPI_GetJSON(client, "arcade"));
	TitanArcade state = TitanArcade_FromSection(section, TitanAPI_IsOnline());
	delete section;
	return state;
}

/**
 * The reason in one live `arcade` section that does not allow play. Null or
 * `{ error }` is not here yet, except on a dev server that does not serve
 * this player.
 */
stock TitanArcadeWhy TitanArcade_WhySection(JSONObject section)
{
	if (section == null)
	{
		return TitanArcadeWhy_Loading;
	}
	if (!section.HasKey("adult"))
	{
		char error[32];
		return section.HasKey("error") && section.GetString("error", error, sizeof(error))
			&& StrEqual(error, "DEV_SERVER_RESTRICTED") ? TitanArcadeWhy_Server : TitanArcadeWhy_Loading;
	}
	if (section.HasKey("enabled") && !section.GetBool("enabled"))
	{
		return TitanArcadeWhy_Server;
	}
	if (section.GetBool("adult"))
	{
		return TitanArcadeWhy_Loading;
	}
	char answer[16];
	if (!section.HasKey("answer") || !section.GetString("answer", answer, sizeof(answer)))
	{
		return TitanArcadeWhy_Confirm; // an API without the in-game question
	}
	return StrEqual(answer, "none") ? TitanArcadeWhy_Ask : TitanArcadeWhy_Minor;
}

/** Why TitanArcade_State refuses this human player. */
stock TitanArcadeWhy TitanArcade_Why(int client)
{
#if defined TITAN_LIVETEST
	if (TitanArcade_TestState(client) >= 0)
	{
		return TitanArcadeWhy_Confirm;
	}
#endif
	if (!LibraryExists(TITAN_API_LIBRARY))
	{
		return TitanArcadeWhy_Offline;
	}
	TitanApiState api = TitanAPI_GetState();
	if (api == TitanApi_Degraded || api == TitanApi_Misconfigured
		|| TitanAPI_GetPlayerLoadState(client) == TitanLoad_Failed)
	{
		return TitanArcadeWhy_Offline;
	}
	if (api != TitanApi_Online || !TitanAPI_IsPlayerLoaded(client) || TitanAPI_IsPlayerFromCache(client))
	{
		return TitanArcadeWhy_Loading;
	}
	JSONObject section = view_as<JSONObject>(TitanAPI_GetJSON(client, "arcade"));
	TitanArcadeWhy why = TitanArcade_WhySection(section);
	delete section;
	if (why == TitanArcadeWhy_Ask)
	{
		// Answered a moment ago: the section with that answer is on its way.
		switch (TitanArcade_RecentAnswer(client))
		{
			case TitanArcadeAnswer_Adult: return TitanArcadeWhy_Loading;
			case TitanArcadeAnswer_Minor: return TitanArcadeWhy_Minor;
		}
	}
	return why;
}

/** The refusal line for one reason, with its colour codes. */
stock void TitanArcade_Line(TitanArcadeWhy why, char[] buffer, int maxlength)
{
	switch (why)
	{
		case TitanArcadeWhy_Loading: strcopy(buffer, maxlength, TITAN_ARCADE_REFUSAL_LOADING);
		case TitanArcadeWhy_Offline: strcopy(buffer, maxlength, TITAN_ARCADE_REFUSAL_OFFLINE);
		case TitanArcadeWhy_Server: strcopy(buffer, maxlength, TITAN_ARCADE_REFUSAL_SERVER);
		case TitanArcadeWhy_Minor: strcopy(buffer, maxlength, TITAN_ARCADE_REFUSAL_MINOR);
		default: strcopy(buffer, maxlength, TITAN_ARCADE_REFUSAL);
	}
}

/** One server log line for a player's first pass per connection and plugin. */
stock void TitanArcade_LogPass(int client)
{
	int user = GetClientUserId(client);
	if (g_iTitanArcadePassLogged[client] != user)
	{
		g_iTitanArcadePassLogged[client] = user;
		LogMessage("[arcade] #%d passed: confirmed 18+", user);
	}
}

/**
 * The rate limit of the refetch: due for a new player in the slot (another
 * userid), or once TITAN_ARCADE_RECHECK_SECONDS passed since the last one.
 */
stock bool TitanArcade_RecheckDue(int lastUser, float lastAt, int user, float now)
{
	return lastUser != user || now - lastAt >= TITAN_ARCADE_RECHECK_SECONDS;
}

/**
 * A refused human: ask titan-api for their `arcade` section again (async
 * GET, never blocks), rate-limited per player. True when the refetch was
 * asked for; false while titan-api is down or the player is not loaded,
 * within the rate limit, and for the live tests' forced states.
 */
stock bool TitanArcade_Recheck(int client)
{
#if defined TITAN_LIVETEST
	if (TitanArcade_TestState(client) >= 0)
	{
		return false;
	}
#endif
	if (!TitanArcade_IsHuman(client) || !LibraryExists(TITAN_API_LIBRARY)
		|| !TitanAPI_IsOnline() || !TitanAPI_IsPlayerLoaded(client))
	{
		return false;
	}
	int user = GetClientUserId(client);
	float now = GetEngineTime();
	if (!TitanArcade_RecheckDue(g_iTitanArcadeRecheckUser[client], g_fTitanArcadeRecheckAt[client], user, now))
	{
		return false;
	}
	g_iTitanArcadeRecheckUser[client] = user;
	g_fTitanArcadeRecheckAt[client] = now;
	TitanAPI_RefreshPlayer(client, "arcade");
	return true;
}

/** Inside a gated command: the command as the player typed it, with its arguments. */
stock void TitanArcade_CommandLine(char[] line, int maxlength)
{
	char args[192];
	GetCmdArg(0, line, maxlength);
	GetCmdArgString(args, sizeof(args));
	if (args[0] != '\0')
	{
		Format(line, maxlength, "%s %s", line, args);
	}
}

/**
 * Hold a refused command after a refetch was asked for (TitanArcade_Recheck,
 * or an answer to the in-game question) until the fresh section allows it
 * (then run it again as the player typed it) or `wait` seconds pass (then
 * TitanArcade_Refuse).
 */
stock void TitanArcade_HoldLine(int client, const char[] line, ReplySource source, float wait)
{
	DataPack pack;
	CreateDataTimer(TITAN_ARCADE_RECHECK_TICK, TitanArcade_HeldTick, pack, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	pack.WriteCell(GetClientUserId(client));
	pack.WriteFloat(GetEngineTime() + wait);
	pack.WriteCell(source);
	pack.WriteString(line);
}

/** A held command: run it once allowed, refuse at the deadline. */
stock Action TitanArcade_HeldTick(Handle timer, DataPack pack)
{
	pack.Reset();
	int client = GetClientOfUserId(pack.ReadCell());
	float deadline = pack.ReadFloat();
	ReplySource source = view_as<ReplySource>(pack.ReadCell());
	char line[TITAN_ARCADE_LINE_LEN];
	pack.ReadString(line, sizeof(line));
	if (client == 0)
	{
		return Plugin_Stop;
	}
	if (TitanArcade_State(client) == TitanArcade_Allowed)
	{
		char cmd[64];
		BreakString(line, cmd, sizeof(cmd));
		LogMessage("[arcade] #%d held command runs: %s", GetClientUserId(client), cmd);
		ReplySource previous = SetCmdReplySource(source);
		FakeClientCommand(client, "%s", line);
		SetCmdReplySource(previous);
		return Plugin_Stop;
	}
	if (GetEngineTime() < deadline)
	{
		return Plugin_Continue;
	}
	TitanArcade_Refuse(client, line, source);
	return Plugin_Stop;
}

/**
 * The one refusal line, with the real reason, and one server log line. A
 * player with no stored 18+ answer gets the in-game question instead;
 * `command` (empty for a menu row) then runs after an "18 or older".
 */
stock void TitanArcade_Refuse(int client, const char[] command, ReplySource source)
{
	TitanArcadeWhy why = TitanArcade_Why(client);
	if (why == TitanArcadeWhy_Ask)
	{
		TitanArcade_Ask(client, command, source);
		return;
	}
	char line[128];
	TitanArcade_Line(why, line, sizeof(line));
	Titan_PrintToChat(client, "%s", line);
	static const char reasons[][] = {
		"not confirmed 18+", "profile still loading", "API unreachable", "no casino on this server", "said under 18", "no 18+ answer"
	};
	LogMessage("[arcade] #%d refused: %s", GetClientUserId(client), reasons[view_as<int>(why)]);
#if defined TITAN_LIVETEST
	char plain[128];
	TitanArcade_PlainRefusal(plain, sizeof(plain), why);
	PrintToServer("[TITAN ARCADE] refusal to client=%d: titan.tf | %s", client, plain);
#endif
}

/** A refusal line as players read it: the colour codes taken out. */
stock int TitanArcade_PlainRefusal(char[] buffer, int maxlength, TitanArcadeWhy why = TitanArcadeWhy_Confirm)
{
	char raw[128];
	TitanArcade_Line(why, raw, sizeof(raw));
	int n = 0;
	for (int i = 0; raw[i] != '\0' && n < maxlength - 1; i++)
	{
		if (raw[i] == '\x07')
		{
			i += 6; // \x07RRGGBB
			continue;
		}
		if (raw[i] == '\x01')
		{
			continue;
		}
		buffer[n++] = raw[i];
	}
	buffer[n] = '\0';
	return n;
}

/**
 * Before a play, bet or chest opening that did not start from a gated command
 * (menu rows, a duel invitation): true when allowed; otherwise false after the
 * refusal line or the 18+ question.
 */
stock bool TitanArcade_CanPlay(int client)
{
	TitanArcade state = TitanArcade_State(client);
	if (state == TitanArcade_Refused && TitanArcade_IsHuman(client))
	{
		// A menu row cannot be replayed: refetch for the retry the line asks for.
		TitanArcade_Recheck(client);
		TitanArcade_Refuse(client, "", SM_REPLY_TO_CHAT);
	}
	else if (state == TitanArcade_Allowed)
	{
		TitanArcade_LogPass(client);
	}
	return state == TitanArcade_Allowed;
}

/**
 * The first line of every gated command:
 *     Action gate;
 *     if (!TitanArcade_Command(client, gate)) return gate;
 * false with `result` Plugin_Handled when refused: the refusal line or the 18+
 * question at once, or, when the player's section is being refetched, the
 * command held for the fresh answer (TitanArcade_HoldLine). The server console and bots pass
 * through to the handler, which already ignores them.
 */
stock bool TitanArcade_Command(int client, Action &result)
{
	result = Plugin_Handled;
	if (!TitanArcade_IsHuman(client))
	{
		return true;
	}
	bool pass = TitanArcade_State(client) == TitanArcade_Allowed;
	if (pass)
	{
		TitanArcade_LogPass(client);
	}
	else
	{
		char line[TITAN_ARCADE_LINE_LEN];
		TitanArcade_CommandLine(line, sizeof(line));
		if (TitanArcade_Recheck(client))
		{
			TitanArcade_HoldLine(client, line, GetCmdReplySource(), TITAN_ARCADE_RECHECK_WAIT);
		}
		else
		{
			TitanArcade_Refuse(client, line, GetCmdReplySource());
		}
	}
#if defined TITAN_LIVETEST
	TitanArcade_TestLog(client, pass);
#endif
	return pass;
}
