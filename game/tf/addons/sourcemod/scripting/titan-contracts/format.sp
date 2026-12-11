// titan-contracts: display helpers (legacy Job_CalculateTimeleft in
// titan/contract/stock.sp and ConTracker_FormatProgress in function.sp).
// Fix vs legacy: the task progress bar summed task 0 for every task.
// The estimate follows the website's PACE_RULES (packages/contracts/src/
// contract-time.ts, pinned by scripts/game/contract-pace.test.ts): every task
// weighs the same, the time still needed counts from now, and there is no
// estimate under 5% done or 2 minutes in.

#define CHAR_FULL "▬"
#define CHAR_PROGRESS "|"
#define CHAR_EMPTY "  "
#define PROGRESS_CHARS 15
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
static const char RANK_LABELS[][] = { "S Class", "SS Class", "SSS Class", "Grand Quest", "10 Year Quest", "100 Year Quest" };
static const char RANK_STAMPS[][] = { "S", "SS", "SSS", "GQ", "10Y", "100Y" };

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
 * "Expected Mon 01:00 PM (due Tue 03:00 AM)", "Behind pace (due ...)" when
 * the pace would miss the deadline, "Due ..." before there is a pace, or the
 * due time alone once overdue. Times are the game server's local time.
 */
void Format_Expected(int client, bool overdue, bool withPrefix, char[] out, int maxlen)
{
	char finish[32], due[32];
	int now = GetTime();
	int offset = Contracts_Now() - now; // API clock vs server clock
	int deadline = g_Contract[client].deadline - offset;
	FormatTime(due, sizeof(due), "%a %I:%M %p", deadline);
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
		FormatTime(finish, sizeof(finish), "%a %I:%M %p", now + toFinish);
		Format(out, maxlen, withPrefix ? "Expected %s (due %s)" : "%s (due %s)", finish, due);
	}
}

/** Seconds left (negative once overdue). */
int Format_SecondsLeft(int client)
{
	return g_Contract[client].deadline - Contracts_Now();
}

/** Progress line + bar (legacy ConTracker_FormatProgress). */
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
	int filled = total > 0 ? RoundToCeil(float(current) / float(total) * float(PROGRESS_CHARS)) : 0;
	bool marked = false;
	for (int j = 1; j <= PROGRESS_CHARS; j++)
	{
		if (j < filled)
		{
			StrCat(bar, barLen, CHAR_FULL);
		}
		else if ((j == filled || j == filled + 1) && filled > 0)
		{
			if (!marked)
			{
				StrCat(bar, barLen, CHAR_PROGRESS);
				marked = true;
			}
		}
		else
		{
			StrCat(bar, barLen, CHAR_EMPTY);
		}
	}
	marked = false;
	char number[16];
	for (int j = 1; j <= PROGRESS_CHARS; j++)
	{
		if ((j == filled || j == filled + 1) && !marked)
		{
			if (g_Contract[client].scoreMode)
			{
				Objective_Number(current, number, sizeof(number));
				Format(progress, progressLen, "%s%s CP", progress, number);
			}
			else
			{
				Format(progress, progressLen, "%s%.1f％ (%d/%d)", progress, total > 0 ? float(current) / float(total) * 100.0 : 0.0, current, total);
			}
			marked = true;
		}
		else if (j < filled || j > filled + 1)
		{
			StrCat(progress, progressLen, "  ");
		}
	}
	StrCat(progress, progressLen, "\n");
	if (g_Contract[client].scoreMode)
	{
		Objective_Number(total, number, sizeof(number));
		Format(bar, barLen, "|%s|  %s CP", bar, number);
	}
	else
	{
		Format(bar, barLen, "|%s|  100％", bar);
	}
}
