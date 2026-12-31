// Shared stocks of the challenges-contracts domain (titan-challenges, titan-contracts).
// No natives: both plugins compile it in.
//
// Objectives (challenges, the community challenge, contract tasks) are a law
// module code + a server-normalised LawFilter (snapshot). The stateless part of
// the filter is evaluated with the frozen law.inc stocks (compiled once per
// load); the stateful parts the filter declares (`streak`, `timer`,
// `startTimer`, legacy `onelife`/`oneround`/`timer`/`stimer` parameters of
// titan/law/function.sp `Client_CheckLaw`) are tracked per objective in
// titan/objective-state.inc.
#if defined _titan_challenges_included
 #endinput
#endif
#define _titan_challenges_included

#include <sourcemod>
#include <sdktools>
#include <tf2>
#include <tf2_stocks>
#include <ripext>
#include <titan/api>
#include <titan/common/chat>
#undef REQUIRE_PLUGIN
#include <titan/chat>
#define REQUIRE_PLUGIN
#include <titan/law>
#include <titan/lawextra>
#include <titan/modes>
#include <titan/objective-state>
#include <titan/common/time>

#define TITAN_CHALLENGES_LIBRARY "titan-challenges"
#define TITAN_CONTRACTS_LIBRARY "titan-contracts"

/** Read `streak`, `timer`, `startTimer` of a filter (state counters reset). */
stock void Objective_ReadState(JSONObject filter, TitanObjectiveState st)
{
	st.streakKind = OBJECTIVE_STREAK_NONE;
	st.streakMax = 0;
	st.timerCount = 0;
	st.timerSeconds = 0;
	st.startCount = 0;
	st.startSeconds = 0;
	Objective_ClearState(st);
	if (filter == null)
	{
		return;
	}
	if (filter.HasKey("streak"))
	{
		JSONObject streak = view_as<JSONObject>(filter.Get("streak"));
		if (streak != null)
		{
			char kind[16];
			streak.GetString("kind", kind, sizeof(kind));
			st.streakKind = StrEqual(kind, "onelife") ? OBJECTIVE_STREAK_ONELIFE : OBJECTIVE_STREAK_ONEROUND;
			st.streakMax = streak.GetInt("max");
			delete streak;
		}
	}
	if (filter.HasKey("timer"))
	{
		JSONObject timer = view_as<JSONObject>(filter.Get("timer"));
		if (timer != null)
		{
			st.timerCount = timer.GetInt("count");
			st.timerSeconds = timer.GetInt("seconds");
			delete timer;
		}
	}
	if (filter.HasKey("startTimer"))
	{
		JSONObject start = view_as<JSONObject>(filter.Get("startTimer"));
		if (start != null)
		{
			st.startCount = start.GetInt("count");
			st.startSeconds = start.GetInt("seconds");
			delete start;
		}
	}
}

/**
 * Stateful gate for `points` of one law event (state updated). ONE
 * implementation for quests, challenges, contracts and the community
 * challenge: Law_StateAccept of lawextra.inc, the legacy `Client_CheckLaw`
 * rule — a `onelife;N`/`oneround;N` streak counts only the event that takes
 * the counter PAST N (then restarts), a `timer;N;S` window only the event
 * past N points within S seconds (then restarts), a `stimer;N;S` start timer
 * once per round when N is exceeded within S seconds of the round start.
 * TypeScript reference + table test: packages/game-contract/src/law/gate.ts
 * `lawStateAccept`.
 */
stock bool Objective_Gate(TitanObjectiveState st, int points, float roundStart)
{
	LawExtra x;
	x.streakKind = st.streakKind == OBJECTIVE_STREAK_ONELIFE
		? LAW_STREAK_ONELIFE
		: (st.streakKind == OBJECTIVE_STREAK_ONEROUND ? LAW_STREAK_ONEROUND : LAW_STREAK_NONE);
	x.streakMax = st.streakMax;
	x.timerCount = st.timerCount;
	x.timerSeconds = st.timerSeconds;
	x.startCount = st.startCount;
	x.startSeconds = st.startSeconds;
	LawState s;
	s.counter = st.streakPoints;
	s.timerCounter = st.timerPoints;
	s.timerStart = st.timerStart;
	s.startCounter = st.startPoints;
	s.startRan = st.startRan;
	bool pass = Law_StateAccept(x, s, points, roundStart);
	st.streakPoints = s.counter;
	st.timerPoints = s.timerCounter;
	st.timerStart = s.timerStart;
	st.startPoints = s.startCounter;
	st.startRan = s.startRan;
	return pass;
}

/** The gamemode name law filters compare against: the mode titan-modes detected, else `sm_servertype`. */
stock void Objective_ServerType(char[] buffer, int maxlen)
{
	TitanMode_ReadGamemode(buffer, maxlen);
}

/**
 * Can the objective progress on this map and gamemode at all (legacy
 * `Law_CheckLocal`)? Wave rules are ignored here (they are checked per event).
 * An exact rule naming a mission of this map ("<map>_...") is local too: the
 * mission can change without a map change, and each event checks it.
 */
stock bool Objective_IsLocal(LawCompiledFilter f, const char[] gamemode)
{
	if (!f.valid)
	{
		return false;
	}
	char map[LAW_NAME_LEN];
	GetCurrentMap(map, sizeof(map));
	if (f.mapAnyCount > 0)
	{
		char mission[LAW_NAME_LEN];
		Law_CurrentMission(mission, sizeof(mission));
		bool found = false;
		for (int i = 0; i < f.mapAnyCount && !found; i++)
		{
			// wave -1: the rule's own wave is not checked here
			found = Law_MapOrMissionRuleMatches(f.mapAny, i, f.mapAnyFlags[i], -1, map, mission, 0)
				|| Law_MapRuleNamesMission(f.mapAny, i, f.mapAnyFlags[i], map);
		}
		if (!found)
		{
			return false;
		}
	}
	for (int i = 0; i < f.mapNoneCount; i++)
	{
		if (f.mapNoneWave[i] < 0 && Law_MapOrMissionRuleMatches(f.mapNone, i, f.mapNoneFlags[i], -1, map, "", 0))
		{
			return false;
		}
	}
	return f.gamemodes.anyCount + f.gamemodes.noneCount == 0 || Law_GamemodeSetMatches(f.gamemodes, gamemode);
}

/* ------------------------------- presentation ------------------------------ */

/** "★★★" for a difficulty level (legacy sStars loops). */
stock void Objective_Stars(int level, char[] out, int maxlen)
{
	out[0] = '\0';
	for (int i = 0; i < level && i < 10; i++)
	{
		StrCat(out, maxlen, "★");
	}
}

/** Legacy TimeToString: "1d 2h 3m", "45s", "-" for 0. */
stock void Objective_TimeToString(int seconds, char[] out, int maxlen)
{
	if (seconds == 0)
	{
		strcopy(out, maxlen, "-");
		return;
	}
	bool negative = seconds < 0;
	Titan_DurationToString(negative ? -seconds : seconds, out, maxlen);
	if (negative)
	{
		Format(out, maxlen, "-%s", out);
	}
}

/** "12,345" (legacy FormatNumberInt). */
stock void Objective_Number(int value, char[] out, int maxlen)
{
	char digits[16];
	IntToString(value < 0 ? -value : value, digits, sizeof(digits));
	int len = strlen(digits);
	int o = 0;
	if (value < 0 && o < maxlen - 1)
	{
		out[o++] = '-';
	}
	for (int i = 0; i < len && o < maxlen - 1; i++)
	{
		if (i > 0 && (len - i) % 3 == 0 && o < maxlen - 1)
		{
			out[o++] = ',';
		}
		out[o++] = digits[i];
	}
	out[o] = '\0';
}

/**
 * Styled player name for chat lines (#747): titan-chat title, tags and name
 * colour, else the team colour; text after it is the default colour (\x01).
 */
stock void Objective_ChatName(int client, char[] out, int maxlen)
{
	int team = GetClientTeam(client);
	TitanChat_StyledName(client, out, maxlen, team == 2 ? "\x07FF4040" : (team == 3 ? "\x0799CCFF" : "\x07CCCCCC"));
	StrCat(out, maxlen, "\x01");
}

/** Rarity hex color (legacy GetRarityColor). */
stock void Objective_RarityColor(const char[] rarity, char[] out, int maxlen)
{
	static const char names[][] = { "Common", "Uncommon", "Rare", "Epic", "Legendary", "Mythic", "Holy", "Divine", "Grand", "Sacred", "Exotic", "Corrupted", "Lost", "Iconic", "Titanium" };
	static const char colors[][] = { "7E7E7E", "00AA4C", "008EC1", "ac00e6", "DB9E1C", "FFD700", "1AA691", "6C70E8", "E66E32", "c887ec", "921B54", "7A1515", "0BB2D4", "FF4F9A", "EB4B4B" };
	strcopy(out, maxlen, "7E7E7E");
	for (int i = 0; i < sizeof(names); i++)
	{
		if (StrEqual(rarity, names[i]))
		{
			strcopy(out, maxlen, colors[i]);
			return;
		}
	}
}

/**
 * Item message to everyone who wants item notifications (legacy
 * PrintItemMessageAll + FormatNotificationMessage): "<name> has <method>: <label>".
 * `label` and `rarity` are remote text: sanitised and printed as arguments.
 */
stock void Objective_PrintRewardAll(int client, const char[] method, const char[] rarity, const char[] label)
{
	char name[TITAN_CHAT_NAME_BYTES];
	Objective_ChatName(client, name, sizeof(name));
	int[] clients = new int[MaxClients];
	int total;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (IsClientInGame(i) && !IsFakeClient(i))
		{
			clients[total++] = i;
		}
	}
	Objective_PrintRewardTo(clients, total, name, "", method, rarity, label);
}

/**
 * The same line for some players. `who` is an Objective_ChatName, `others` follows it when several
 * players got the reward (" and 9 other players"), else it is empty.
 */
stock void Objective_PrintRewardTo(const int[] clients, int total, const char[] who, const char[] others,
	const char[] method, const char[] rarity, const char[] label)
{
	char text[192];
	strcopy(text, sizeof(text), label);
	bool api = LibraryExists(TITAN_API_LIBRARY);
	if (api)
	{
		TitanAPI_SanitizeRemoteText(text, sizeof(text));
	}
	char color[8];
	Objective_RarityColor(rarity, color, sizeof(color));
	char reward[TITAN_CHAT_LINE_BYTES];
	FormatEx(reward, sizeof(reward), "\x07FFFFFF%s %s: \x07%s%s", others[0] == '\0' ? "has" : "have", method, color, text);
	// With a long name its colours go first, never the reward (#1644): the name
	// gets what the line has left after "\x01", the space and the reward.
	char name[TITAN_CHAT_NAME_BYTES];
	strcopy(name, sizeof(name), who);
	int room = TITAN_CHAT_PRINT_BYTES - 2 - strlen(others) - strlen(reward);
	Titan_FitStyled(name, room > MAX_NAME_LENGTH / 2 ? room : MAX_NAME_LENGTH / 2);
	for (int i = 0; i < total; i++)
	{
		int wants = 1;
		if (api && TitanAPI_GetSetting(clients[i], "itemNotifications", wants) && wants == 0)
		{
			continue;
		}
		Titan_PrintNamed(clients[i], "\x01%s%s %s", name, others, reward);
	}
}

/** Halloween event active (seasonal server section, else the TF2 holiday). */
stock bool Objective_IsHalloween()
{
	int value = 0;
	if (LibraryExists(TITAN_API_LIBRARY) && TitanAPI_GetServerInt("seasonal.halloween", value))
	{
		return value != 0;
	}
	return TF2_IsHolidayActive(TFHoliday_Halloween);
}
