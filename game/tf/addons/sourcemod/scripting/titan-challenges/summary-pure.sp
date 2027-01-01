// titan-challenges: the lines of the contract summary at round end
// (tests/test-titan-round-summary.sp, titantf/titan#347, colours and layout #6841). Pure:
// no players, no API.

/** Contracts of one summary at most; the line for the rest counts as one. */
#define SUMMARY_LINES 4
/** Bytes of a contract name in a line. */
#define SUMMARY_NAME 48
/** Buffer size for one line with its colours. */
#define SUMMARY_LINE 192
/** Goals kept per player and round: every campaign contract (CHALLENGES_MAX) and the others. */
#define SUMMARY_MAX 128

/** What one goal gained since the last summary. `id` stays first: Summary_Merge finds an entry by it. */
enum struct SummaryEntry
{
	char id[80];
	char label[32];    // "Daily Contract"
	char name[64];
	int gained;
	int current;
	int goal;
}

/** Add `entry` to `totals`: summed with the same goal, else on its own. False when the list is full. */
bool Summary_Merge(ArrayList totals, SummaryEntry entry)
{
	int index = totals.FindString(entry.id);
	if (index >= 0)
	{
		SummaryEntry known;
		totals.GetArray(index, known);
		known.gained += entry.gained;
		known.current = entry.current;
		known.goal = entry.goal;
		totals.SetArray(index, known);
		return true;
	}
	if (totals.Length >= SUMMARY_MAX)
	{
		return false;
	}
	totals.PushArray(entry);
	return true;
}

/** How much of its goal an entry gained: 0.5 for 5 of 10. */
float Summary_Share(SummaryEntry entry)
{
	return entry.goal > 0 ? float(entry.gained) / float(entry.goal) : 0.0;
}

/** Largest progress first: the share of the goal, since 500 damage can be less than 3 kills. */
void Summary_Sort(ArrayList totals)
{
	SummaryEntry best, other;
	for (int i = 0; i < totals.Length - 1; i++)
	{
		int first = i;
		totals.GetArray(i, best);
		for (int j = i + 1; j < totals.Length; j++)
		{
			totals.GetArray(j, other);
			if (Summary_Share(other) > Summary_Share(best))
			{
				first = j;
				totals.GetArray(j, best);
			}
		}
		if (first != i)
		{
			totals.SwapAt(i, first);
		}
	}
}

/** Goals told with a line of their own; the last line counts the rest when there are more. */
int Summary_Shown(int count)
{
	return count <= SUMMARY_LINES ? count : SUMMARY_LINES - 1;
}

/** Fills `entry`; a name that is too long for a line is cut. */
void Summary_Entry(SummaryEntry entry, const char[] id, const char[] label, const char[] name, int gained, int current, int goal)
{
	char title[192];
	strcopy(title, sizeof(title), name);
	Titan_HintCut(title, SUMMARY_NAME);
	strcopy(entry.id, sizeof(entry.id), id);
	strcopy(entry.label, sizeof(entry.label), label);
	strcopy(entry.name, sizeof(entry.name), title);
	entry.gained = gained;
	entry.current = current;
	entry.goal = goal;
}

/** The kind a summary names: side, class and market contracts are all the player's own. */
void Summary_Kind(const char[] label, char[] out, int maxlen)
{
	strcopy(out, maxlen, StrEqual(label, "Campaign Contract") ? "Campaign contracts"
		: StrEqual(label, "Daily Contract") ? "Daily contracts" : "Your own contracts");
}

/**
 * Puts the first `shown` contracts of one kind together: the kind with the largest progress
 * first, and the order inside a kind stays. Returns how many kinds there are.
 */
int Summary_Group(ArrayList totals, int shown)
{
	int kinds = 0;
	int next = 0;
	char kind[32], other[32];
	SummaryEntry entry;
	while (next < shown)
	{
		totals.GetArray(next, entry);
		Summary_Kind(entry.label, kind, sizeof(kind));
		kinds++;
		next++;
		for (int i = next; i < shown; i++)
		{
			totals.GetArray(i, entry);
			Summary_Kind(entry.label, other, sizeof(other));
			if (!StrEqual(kind, other))
			{
				continue;
			}
			for (int j = i; j > next; j--)
			{
				totals.SwapAt(j, j - 1);
			}
			next++;
		}
	}
	return kinds;
}

/**
 * The chat lines of one summary, in order: the heading, one line per contract under the name
 * of its kind (only with more than one kind), and how many more there are. Sorts `totals`.
 * The caller deletes the list.
 */
ArrayList Summary_Lines(ArrayList totals, bool wave)
{
	ArrayList lines = new ArrayList(ByteCountToCells(SUMMARY_LINE));
	if (totals.Length == 0)
	{
		return lines;
	}
	Summary_Sort(totals);
	int shown = Summary_Shown(totals.Length);
	int kinds = Summary_Group(totals, shown);
	char line[SUMMARY_LINE], kind[32], last[32];
	FormatEx(line, sizeof(line), TITAN_COLOR_TAG ... "Contract progress this %s", wave ? "wave" : "round");
	lines.PushString(line);
	SummaryEntry entry;
	for (int i = 0; i < shown; i++)
	{
		totals.GetArray(i, entry);
		Summary_Kind(entry.label, kind, sizeof(kind));
		if (kinds > 1 && !StrEqual(kind, last))
		{
			lines.PushString(kind);
			strcopy(last, sizeof(last), kind);
		}
		Titan_ContractChatLine(line, sizeof(line), entry.name, entry.gained, entry.current, entry.goal);
		lines.PushString(line);
	}
	if (totals.Length > shown)
	{
		FormatEx(line, sizeof(line), TITAN_COLOR_TAG ... "And %d more", totals.Length - shown);
		lines.PushString(line);
	}
	return lines;
}
