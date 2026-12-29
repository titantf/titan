// titan-challenges: contracts that ask for several things (titantf/titan#248).
// Such a contract has `objectives` in the snapshot, each with its own module,
// rule, goal and progress, and its own counter `challenge:<id>:<n>`. The slot's
// `goal` is how many of them finish it (all, or one) and its `progress` how many
// are done, so lists, stars and completion treat it like any other contract. A
// contract with one module has no entry here and works as before.

/** Objective lines of one contract on the side panel: a key hint holds 254 bytes. */
#define OBJECTIVES_PANEL_LINES 3

/** One objective of a contract (snapshot `challenges.items.<index>.objectives.<n>`). */
enum struct ChallengeObjective
{
	char id[32];           // ChallengeSlot.id it belongs to
	char key[48];          // counter key "challenge:<id>:<n>"
	char module[48];
	char name[64];
	int n;                 // place in the list
	int goal;
	int progress;          // snapshot progress, like ChallengeSlot.progress
	int filter;            // index into g_hFilters[client], -1 = none compiled
	bool local;            // can progress on this map / gamemode
	TitanObjectiveState st;
}

/** The objectives of every contract of a player, in order. */
ArrayList g_hObjectives[MAXPLAYERS + 1];

static void Objectives_Path(int index, int n, const char[] field, char[] out, int maxlen)
{
	FormatEx(out, maxlen, "challenges.items.%d.objectives.%d.%s", index, n, field);
}

static int Objectives_Int(int client, int index, int n, const char[] field)
{
	char path[64];
	Objectives_Path(index, n, field, path, sizeof(path));
	int value = 0;
	TitanAPI_GetInt(client, path, value);
	return value;
}

static void Objectives_String(int client, int index, int n, const char[] field, char[] out, int maxlen)
{
	char path[64];
	Objectives_Path(index, n, field, path, sizeof(path));
	out[0] = '\0';
	if (TitanAPI_GetString(client, path, out, maxlen))
	{
		TitanAPI_SanitizeRemoteText(out, maxlen);
	}
}

/**
 * Read the `slot.objectives` objectives of a contract; sets its `ruled` and
 * `local`. The caller adds the slot to g_hSlots after this.
 */
void Objectives_Load(int client, ChallengeSlot slot)
{
	if (g_hObjectives[client] == null)
	{
		g_hObjectives[client] = new ArrayList(sizeof(ChallengeObjective));
	}
	slot.ruled = true;
	for (int n = 0; n < slot.objectives; n++)
	{
		ChallengeObjective o;
		strcopy(o.id, sizeof(o.id), slot.id);
		FormatEx(o.key, sizeof(o.key), "%s:%d", slot.key, n);
		Objectives_String(client, slot.index, n, "module", o.module, sizeof(o.module));
		Objectives_String(client, slot.index, n, "name", o.name, sizeof(o.name));
		o.n = n;
		o.goal = Objectives_Int(client, slot.index, n, "goal");
		o.progress = Objectives_Int(client, slot.index, n, "progress");
		o.filter = -1;

		char path[64];
		Objectives_Path(slot.index, n, "filter", path, sizeof(path));
		JSONObject filter = view_as<JSONObject>(TitanAPI_GetJSON(client, path));
		if (filter == null)
		{
			// From the cache: shown, but not counted until the snapshot arrives (Cache_RuleArrived).
			slot.ruled = false;
		}
		else
		{
			Objective_ReadState(filter, o.st);
			Cache_Resume(o.key, o.st);
			if (!Law_CompileFilter(filter, g_Scratch))
			{
				Law_ReportUnread("challenge", o.key, o.name);
			}
			o.local = Objective_IsLocal(g_Scratch, g_sGamemode) && Law_CodeFitsMap(o.module);
			if (o.local)
			{
				o.filter = g_hFilters[client].PushArray(g_Scratch, sizeof(g_Scratch));
				Codes_Add(g_hCodes[client], o.module, g_hSlots[client].Length);
			}
			delete filter;
		}
		g_hObjectives[client].PushArray(o, sizeof(o));
	}
	slot.local = Objectives_Local(client, slot);
}

/** New progress from the snapshot (hot patches), for the same objectives. */
void Objectives_Patch(int client, ChallengeSlot slot)
{
	ChallengeObjective o;
	for (int at = Objectives_Next(client, slot, -1, o); at != -1; at = Objectives_Next(client, slot, at, o))
	{
		o.progress = Objectives_Int(client, slot.index, o.n, "progress");
		g_hObjectives[client].SetArray(at, o, sizeof(o));
	}
	slot.local = Objectives_Local(client, slot);
}

/** The next objective of `slot` after position `at` (-1 to start); -1 after the last. */
static int Objectives_Next(int client, const ChallengeSlot slot, int at, ChallengeObjective o)
{
	if (slot.objectives == 0 || g_hObjectives[client] == null)
	{
		return -1;
	}
	for (int i = at + 1; i < g_hObjectives[client].Length; i++)
	{
		g_hObjectives[client].GetArray(i, o, sizeof(o));
		if (StrEqual(o.id, slot.id))
		{
			return i;
		}
	}
	return -1;
}

/** Its points, with those the server has not answered yet, up to its goal. */
static int Objectives_Points(int client, const ChallengeObjective o)
{
	int points = o.progress + (g_bApi ? TitanAPI_GetPendingCounter(client, o.key) : 0);
	return points > o.goal ? o.goal : points;
}

/** An objective that is not done can progress on this map. */
static bool Objectives_Local(int client, const ChallengeSlot slot)
{
	ChallengeObjective o;
	for (int at = Objectives_Next(client, slot, -1, o); at != -1; at = Objectives_Next(client, slot, at, o))
	{
		if (o.local && Objectives_Points(client, o) < o.goal)
		{
			return true;
		}
	}
	return false;
}

/** How many objectives are done, up to how many finish the contract. */
int Objectives_Done(int client, const ChallengeSlot slot)
{
	int done = 0;
	ChallengeObjective o;
	for (int at = Objectives_Next(client, slot, -1, o); at != -1; at = Objectives_Next(client, slot, at, o))
	{
		if (Objectives_Points(client, o) >= o.goal)
		{
			done++;
		}
	}
	return done > slot.goal ? slot.goal : done;
}

/** Points of a contract the server has not answered yet, over all its objectives. */
int Objectives_Pending(int client, const ChallengeSlot slot)
{
	if (slot.objectives == 0)
	{
		return TitanAPI_GetPendingCounter(client, slot.key);
	}
	int pending = 0;
	ChallengeObjective o;
	for (int at = Objectives_Next(client, slot, -1, o); at != -1; at = Objectives_Next(client, slot, at, o))
	{
		pending += TitanAPI_GetPendingCounter(client, o.key);
	}
	return pending;
}

/** How far a contract is, 0 to 100: its mean objective, or its best when one is enough. */
int Objectives_Percent(int client, ChallengeSlot slot)
{
	if (slot.objectives == 0)
	{
		return slot.goal > 0 ? RoundToFloor(float(Challenges_Current(client, slot)) * 100.0 / float(slot.goal)) : 0;
	}
	float sum = 0.0, best = 0.0;
	ChallengeObjective o;
	for (int at = Objectives_Next(client, slot, -1, o); at != -1; at = Objectives_Next(client, slot, at, o))
	{
		float part = o.goal > 0 ? float(Objectives_Points(client, o)) * 100.0 / float(o.goal) : 0.0;
		sum += part;
		best = part > best ? part : best;
	}
	return RoundToFloor(slot.anyOne ? best : sum / float(slot.objectives));
}

/** The streaks and per-life limits of every objective start again. */
void Objectives_Reset(int client, bool spawned)
{
	if (g_hObjectives[client] == null)
	{
		return;
	}
	for (int i = 0; i < g_hObjectives[client].Length; i++)
	{
		ChallengeObjective o;
		g_hObjectives[client].GetArray(i, o, sizeof(o));
		if (spawned)
		{
			Objective_OnSpawn(o.st);
		}
		else
		{
			Objective_OnRound(o.st);
		}
		g_hObjectives[client].SetArray(i, o, sizeof(o));
	}
}

/**
 * One law event for a contract with several objectives: each that matches and
 * is not done moves. Adds their progress lines to `hint` and returns whether
 * there is one. The caller looks at the whole contract (Challenges_Current).
 */
bool Objectives_OnLaw(int client, ChallengeSlot slot, const char[] code, int amount, int client2, int extra, char[] hint, int maxlen)
{
	bool told = false;
	bool done = false;
	char line[256], name[136];
	ChallengeObjective o;
	for (int at = Objectives_Next(client, slot, -1, o); at != -1; at = Objectives_Next(client, slot, at, o))
	{
		if (!o.local || o.filter < 0 || !StrEqual(o.module, code))
		{
			continue;
		}
		int before = Objectives_Points(client, o);
		if (before >= o.goal)
		{
			continue;
		}
		g_hFilters[client].GetArray(o.filter, g_Scratch, sizeof(g_Scratch));
		if (!Law_TaskMatches(g_Scratch, "challenge", o.name, code, client, amount, client2, extra, g_sGamemode))
		{
			continue;
		}
		bool counts = Objective_Gate(o.st, amount, g_fRoundStart);
		g_hObjectives[client].SetArray(at, o, sizeof(o));
		if (!counts)
		{
			continue;
		}
		TitanAPI_AddCounter(client, o.key, amount);
		int current = Objectives_Points(client, o);
		FormatEx(name, sizeof(name), "%s: %s", slot.name, o.name);
		Summary_Add(client, o.key, "Campaign Contract", name, current - before, current, o.goal);
		done = done || current >= o.goal;
		if (Challenges_Current(client, slot) >= slot.goal)
		{
			// The contract is complete: the caller says that instead.
			return told;
		}
		if (Progress_HintDue(client, o.key, before, current, o.goal))
		{
			char points[16], progress[16], goal[16];
			Objective_Number(amount, points, sizeof(points));
			Objective_Number(current, progress, sizeof(progress));
			Objective_Number(o.goal, goal, sizeof(goal));
			Titan_ContractLine(line, sizeof(line), "Campaign Contract", name, points, progress, goal);
			Titan_HintAdd(hint, maxlen, line);
			told = true;
		}
	}
	if (done)
	{
		// The next objective may be on another server: save this one now.
		TitanAPI_FlushCounters(client, true);
		slot.local = Objectives_Local(client, slot);
	}
	return told;
}

/** "Kill Scouts 3/10": one line of TITAN_MENU_WIDTH. */
static void Objectives_FormatLine(int client, const ChallengeObjective o, char[] out, int maxlen)
{
	char progress[16], goal[16], count[40], name[64];
	Objective_Number(Objectives_Points(client, o), progress, sizeof(progress));
	Objective_Number(o.goal, goal, sizeof(goal));
	FormatEx(count, sizeof(count), "%s/%s", progress, goal);
	int width = TITAN_MENU_WIDTH - strlen(count) - 1;
	TitanMenu_Fit(name, sizeof(name), o.name, width < 12 ? 12 : width);
	FormatEx(out, maxlen, "%s %s", name, count);
}

/** The objectives for the contract's page: an empty line, the rule, then one line each. */
void Objectives_Page(int client, const ChallengeSlot slot, char[] out, int maxlen)
{
	out[0] = '\0';
	if (slot.objectives == 0)
	{
		return;
	}
	strcopy(out, maxlen, slot.anyOne ? "\n \nDo any one of these:" : "\n \nDo all of these:");
	char line[80];
	ChallengeObjective o;
	for (int at = Objectives_Next(client, slot, -1, o); at != -1; at = Objectives_Next(client, slot, at, o))
	{
		Objectives_FormatLine(client, o, line, sizeof(line));
		StrCat(out, maxlen, "\n");
		StrCat(out, maxlen, line);
	}
}

/**
 * The progress part of a contract's side panel block, without a last line
 * break: what can still be done on this map, then "1/3 done" or "Any one".
 */
void Objectives_Panel(int client, const ChallengeSlot slot, char[] out, int maxlen)
{
	out[0] = '\0';
	char line[80];
	int shown = 0;
	ChallengeObjective o;
	for (int at = Objectives_Next(client, slot, -1, o); at != -1 && shown < OBJECTIVES_PANEL_LINES; at = Objectives_Next(client, slot, at, o))
	{
		if (!o.local || Objectives_Points(client, o) >= o.goal)
		{
			continue;
		}
		Objectives_FormatLine(client, o, line, sizeof(line));
		StrCat(out, maxlen, line);
		StrCat(out, maxlen, "\n");
		shown++;
	}
	if (slot.anyOne)
	{
		strcopy(line, sizeof(line), "Any one is enough");
	}
	else
	{
		FormatEx(line, sizeof(line), "%d/%d done", Objectives_Done(client, slot), slot.goal);
	}
	StrCat(out, maxlen, line);
}
