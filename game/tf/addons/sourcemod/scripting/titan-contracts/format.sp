// titan-contracts: display helpers (legacy Job_CalculateTimeleft in
// titan/contract/stock.sp and ConTracker_FormatProgress in function.sp).
// Fix vs legacy: the task progress bar summed task 0 for every task.
// The estimate follows the website's PACE_RULES (packages/contracts/src/
// contract-time.ts, pinned by scripts/game/contract-pace.test.ts): every task
// weighs the same, the time still needed counts from now, and there is no
// estimate under 5% done or 2 minutes in.

#define BAR_CELLS 10
#define BAR_FULL "■"
#define BAR_EMPTY "□"
#define OBJECTIVE_MAX_BYTES 48
#define PACE_MIN_FRACTION 0.05
#define PACE_MIN_SECONDS 120

/** Share of the contract done, 0.0 to 1.0 (every task weighs the same). */
float Format_FractionDone(int client)
{
	if (g_Contract[client].scoreMode)
	{
		int goal = g_Contract[client].goal;
		return goal > 0 ? float(Contracts_ScoreCurrent(client)) / float(goal) : 0.0;
	}
	int count = g_Contract[client].taskCount;
	if (count <= 0)
	{
		return 0.0;
	}
	float sum = 0.0;
	for (int i = 0; i < count; i++)
	{
		int goal = g_Tasks[client][i].goal;
		float part = goal > 0 ? float(Contracts_TaskCurrent(client, i)) / float(goal) : 1.0;
		sum += part > 1.0 ? 1.0 : part;
	}
	return sum / float(count);
}

// Class contract ranks, lowest first (as CLASS_TIERS and RANK_NAMES in
// packages/contracts: contract-time.ts, contract-ranks.ts).
static const char RANK_TIERS[][] = { "s", "ss", "sss", "grand", "year10", "year100" };
static const char RANK_LABELS[][] = { "S Class", "SS Class", "SSS Class", "Grand Contract", "10 Year Contract", "100 Year Contract" };
static const char RANK_STAMPS[][] = { "S", "SS", "SSS", "GC", "10Y", "100Y" };

/** A class contract's rank from an offer row's `tier`. False for job and side contracts. */
bool Format_Rank(JSONObject row, char[] name, int nameLen, char[] stamp, int stampLen)
{
	name[0] = '\0';
	stamp[0] = '\0';
	if (row == null || !row.HasKey("tier") || row.IsNull("tier"))
	{
		return false;
	}
	char tier[16];
	row.GetString("tier", tier, sizeof(tier));
	for (int i = 0; i < sizeof(RANK_TIERS); i++)
	{
		if (StrEqual(tier, RANK_TIERS[i]))
		{
			strcopy(name, nameLen, RANK_LABELS[i]);
			strcopy(stamp, stampLen, RANK_STAMPS[i]);
			return true;
		}
	}
	return false;
}

/** Seconds still needed from now at the pace so far; -1 when it is too early to tell. */
int Format_SecondsToFinish(int client)
{
	float fraction = Format_FractionDone(client);
	int elapsed = Contracts_Now() - g_Contract[client].acceptedAt;
	if (fraction < PACE_MIN_FRACTION || elapsed < PACE_MIN_SECONDS)
	{
		return -1;
	}
	if (fraction >= 1.0)
	{
		return 0;
	}
	return RoundFloat(float(elapsed) * (1.0 - fraction) / fraction);
}

/**
 * "Expected Mon 1:00 PM (due Tue 3:00 AM SGT)", "Behind pace (due ...)" when
 * the pace would miss the deadline, "Due ..." before there is a pace, or the
 * due time alone once overdue. Times are in the player's own zone (#960).
 */
void Format_Expected(int client, bool overdue, bool withPrefix, char[] out, int maxlen)
{
	char finish[32], due[32], zone[16];
	int zoneOffset = Titan_PlayerZone(client, zone, sizeof(zone));
	int now = GetTime();
	int offset = Contracts_Now() - now; // API clock vs server clock
	int deadline = g_Contract[client].deadline - offset;
	Titan_FormatZoneWeekdayTime(deadline, zoneOffset, due, sizeof(due));
	Format(due, sizeof(due), "%s %s", due, zone);
	if (overdue)
	{
		strcopy(out, maxlen, due);
		return;
	}
	int toFinish = Format_SecondsToFinish(client);
	if (toFinish < 0)
	{
		Format(out, maxlen, "Due %s", due);
	}
	else if (now + toFinish > deadline)
	{
		Format(out, maxlen, "Behind pace (due %s)", due);
	}
	else
	{
		Titan_FormatZoneWeekdayTime(now + toFinish, zoneOffset, finish, sizeof(finish));
		Format(out, maxlen, withPrefix ? "Expected %s (due %s)" : "%s (due %s)", finish, due);
	}
}

/** Seconds left (negative once overdue). */
int Format_SecondsLeft(int client)
{
	return g_Contract[client].deadline - Contracts_Now();
}

/**
 * Progress line and bar (#981; legacy ConTracker_FormatProgress drew loose
 * "|" marks that the HUD font showed as two bars and "100%"): one line
 * "12.5％ (2/16)" (score contracts "1,250 / 5,000 CP"), then a ten-cell bar.
 */
void Format_Progress(int client, char[] progress, int progressLen, char[] bar, int barLen)
{
	progress[0] = '\0';
	bar[0] = '\0';
	if (g_Contract[client].status == CONTRACT_STATUS_COMPLETE)
	{
		strcopy(bar, barLen, "[  READY TO TURN IN  ]");
		return;
	}
	int current, total;
	if (g_Contract[client].scoreMode)
	{
		current = Contracts_ScoreCurrent(client);
		total = g_Contract[client].goal;
	}
	else
	{
		for (int i = 0; i < g_Contract[client].taskCount; i++)
		{
			current += Contracts_TaskCurrent(client, i);
			total += g_Tasks[client][i].goal;
		}
	}
	float part = total > 0 ? float(current) / float(total) : 0.0;
	if (g_Contract[client].scoreMode)
	{
		char number[16], goal[16];
		Objective_Number(current, number, sizeof(number));
		Objective_Number(total, goal, sizeof(goal));
		Format(progress, progressLen, "%s / %s CP\n", number, goal);
	}
	else
	{
		Format(progress, progressLen, "%.1f％ (%d/%d)\n", part * 100.0, current, total);
	}
	Format_Bar(part, bar, barLen);
}

/** BAR_CELLS cells, full up to `part` (0.0 to 1.0); any progress shows one cell. */
void Format_Bar(float part, char[] bar, int barLen)
{
	int filled = RoundToFloor(part * float(BAR_CELLS));
	if (filled == 0 && part > 0.0)
	{
		filled = 1;
	}
	bar[0] = '\0';
	for (int i = 0; i < BAR_CELLS; i++)
	{
		StrCat(bar, barLen, i < filled ? BAR_FULL : BAR_EMPTY);
	}
}

/**
 * The objective line of the side panel (#981): the first task's objective as
 * the website words it (the API sends the staff label or the hub's sentence
 * as the task name), "(+N more)" for further tasks, cut to fit the panel.
 * Empty when there is none.
 */
void Format_Objective(int client, char[] out, int maxlen)
{
	out[0] = '\0';
	int count = g_Contract[client].taskCount;
	if (count <= 0 || g_Tasks[client][0].name[0] == '\0')
	{
		return;
	}
	Format_Clip(g_Tasks[client][0].name, out, maxlen, OBJECTIVE_MAX_BYTES);
	if (count > 1)
	{
		Format(out, maxlen, "%s (+%d more)", out, count - 1);
	}
}

/** `text` into `out`, cut to `limit` bytes with "..." on a UTF-8 character boundary. */
void Format_Clip(const char[] text, char[] out, int maxlen, int limit)
{
	if (strlen(text) <= limit)
	{
		strcopy(out, maxlen, text);
		return;
	}
	int cut = limit - 3;
	while (cut > 0 && (text[cut] & 0xC0) == 0x80)
	{
		cut--;
	}
	strcopy(out, cut + 1 < maxlen ? cut + 1 : maxlen, text);
	StrCat(out, maxlen, "...");
}
