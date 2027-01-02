// titan-challenges: challenge cards being played (titantf/titan#111). A card is
// a challenge another player made: a name, one LAW objective and a goal. The
// snapshot section `cards` holds the ones the player plays now (at most
// CARDS_MAX). Points count like those of a Campaign contract (progress.sp): each
// law event adds the hot counter `card:<runId>`, and the server completes the
// card and says so with the notice `cards.completed { cardId, name, runId }`.
// A card gives no items, credits or XP.

/** CARD_GAME_LIMITS.active in packages/game-contract. */
#define CARDS_MAX 3
/** Length of a name in characters (CARD_LIMITS in packages/contracts), and room for 32 of 4 bytes. */
#define CARD_NAME_BYTES 132
#define CARD_NAME_MIN 3
#define CARD_NAME_MAX 32

/** One card being played (snapshot `cards.items.<index>`). */
enum struct CardSlot
{
	char id[32];           // run id
	char cardId[32];
	char key[48];          // counter key "card:<run id>"
	char module[48];
	char name[CARD_NAME_BYTES];
	int goal;
	int progress;          // snapshot progress (pending counters come from titan-api)
	bool local;            // can progress on this map / gamemode
	bool completing;       // goal reached locally: waiting for the server
	int filter;            // index into g_hCardFilters[client], -1 = none compiled
}

ArrayList g_hCards[MAXPLAYERS + 1];
ArrayList g_hCardFilters[MAXPLAYERS + 1];

void Cards_Clear(int client)
{
	delete g_hCards[client];
	delete g_hCardFilters[client];
}

int Cards_Count(int client)
{
	return g_hCards[client] == null ? 0 : g_hCards[client].Length;
}

static void Cards_Path(int index, const char[] field, char[] out, int maxlen)
{
	FormatEx(out, maxlen, "cards.items.%d.%s", index, field);
}

static int Cards_GetInt(int client, int index, const char[] field)
{
	char path[64];
	Cards_Path(index, field, path, sizeof(path));
	int value = 0;
	TitanAPI_GetInt(client, path, value);
	return value;
}

static void Cards_GetString(int client, int index, const char[] field, char[] out, int maxlen)
{
	char path[64];
	Cards_Path(index, field, path, sizeof(path));
	out[0] = '\0';
	if (TitanAPI_GetString(client, path, out, maxlen))
	{
		TitanAPI_SanitizeRemoteText(out, maxlen);
	}
}

/** Rebuild the played cards of `client` from the snapshot. There are only a few, so progress patches do this too. */
void Cards_Load(int client)
{
	Cards_Clear(client);
	if (!g_bApi || !Challenges_IsHuman(client))
	{
		return;
	}
	int count = TitanAPI_GetArrayLength(client, "cards.items");
	if (count <= 0)
	{
		return;
	}
	g_hCards[client] = new ArrayList(sizeof(CardSlot));
	g_hCardFilters[client] = new ArrayList(sizeof(LawCompiledFilter));
	for (int i = 0; i < count && i < CARDS_MAX; i++)
	{
		CardSlot slot;
		Cards_GetString(client, i, "id", slot.id, sizeof(slot.id));
		if (slot.id[0] == '\0')
		{
			continue;
		}
		FormatEx(slot.key, sizeof(slot.key), "%s:%s", TITAN_COUNTER_CARD, slot.id);
		Cards_GetString(client, i, "cardId", slot.cardId, sizeof(slot.cardId));
		Cards_GetString(client, i, "module", slot.module, sizeof(slot.module));
		Cards_GetString(client, i, "name", slot.name, sizeof(slot.name));
		slot.goal = Cards_GetInt(client, i, "goal");
		slot.progress = Cards_GetInt(client, i, "progress");
		slot.completing = Titan_GoalWaiting(client, slot.id);
		slot.filter = -1;

		char path[64];
		Cards_Path(i, "filter", path, sizeof(path));
		// Null from the SQLite cache (no live JSON): shown, and counted once the live section is in.
		JSONObject filter = view_as<JSONObject>(TitanAPI_GetJSON(client, path));
		if (filter != null)
		{
			if (!Law_CompileFilter(filter, g_Scratch))
			{
				Law_ReportUnread("card", slot.id, slot.name);
			}
			slot.local = Objective_IsLocal(g_Scratch, g_sGamemode) && Law_CodeFitsMap(slot.module);
			if (slot.local)
			{
				slot.filter = g_hCardFilters[client].PushArray(g_Scratch, sizeof(g_Scratch));
			}
			delete filter;
		}
		g_hCards[client].PushArray(slot, sizeof(slot));
	}
}

/** The played card `cardId`: its position, -1 when it is not played. */
int Cards_Find(int client, const char[] cardId, CardSlot slot)
{
	for (int i = 0; i < Cards_Count(client); i++)
	{
		g_hCards[client].GetArray(i, slot, sizeof(slot));
		if (StrEqual(slot.cardId, cardId))
		{
			return i;
		}
	}
	return -1;
}

/** Snapshot progress and the points still on their way, up to the goal. */
int Cards_Current(int client, const CardSlot slot)
{
	int current = slot.progress + (g_bApi ? TitanAPI_GetPendingCounter(client, slot.key) : 0);
	return current > slot.goal ? slot.goal : current;
}

/** One law event: advance every played card with this objective. */
void Cards_OnLaw(int client, const char[] code, int amount, int client2, int extra)
{
	if (!g_bApi || amount <= 0 || !Challenges_IsHuman(client))
	{
		return;
	}
	char hint[TITAN_HINT_ROOM], line[256];
	bool ticked = false;
	bool completed = false;
	for (int i = 0; i < Cards_Count(client); i++)
	{
		CardSlot slot;
		g_hCards[client].GetArray(i, slot, sizeof(slot));
		if (!slot.local || slot.completing || slot.filter < 0 || !StrEqual(slot.module, code))
		{
			continue;
		}
		g_hCardFilters[client].GetArray(slot.filter, g_Scratch, sizeof(g_Scratch));
		if (!Law_TaskMatches(g_Scratch, "card", slot.name, code, client, amount, client2, extra, g_sGamemode))
		{
			continue;
		}
		int before = Cards_Current(client, slot);
		if (before >= slot.goal)
		{
			continue; // reached before a map change, and the website has not answered yet (#6912)
		}
		TitanAPI_AddCounter(client, slot.key, amount);
		int current = Cards_Current(client, slot);
		if (current >= slot.goal)
		{
			slot.completing = true;
			g_hCards[client].SetArray(i, slot, sizeof(slot));
			TitanAPI_FlushCounters(client, true);
			Titan_GoalReached(client, slot.id, slot.name, SND_CHALLENGE_COMPLETE, "Challenge card complete: '%s'.", slot.name);
			Titan_ContractText(line, sizeof(line), "Challenge card complete", slot.name, "");
			Titan_HintAdd(hint, sizeof(hint), line);
			completed = true;
		}
		else if (Progress_HintDue(client, slot.id, before, current, slot.goal))
		{
			char points[16], progress[16], goal[16];
			Objective_Number(amount, points, sizeof(points));
			Objective_Number(current, progress, sizeof(progress));
			Objective_Number(slot.goal, goal, sizeof(goal));
			Titan_ContractLine(line, sizeof(line), "Challenge card", slot.name, points, progress, goal);
			Titan_HintAdd(hint, sizeof(hint), line);
			ticked = true;
		}
	}
	if ((!ticked && !completed) || !Challenges_Setting(client, "challengeNotifications"))
	{
		return;
	}
	Titan_HintShow(client, hint, completed ? "Challenge card complete" : "Challenge card");
	if (!completed)
	{
		EmitSoundToClient(client, SND_CHALLENGE_TICK);
	}
}

/** Notice `cards.completed`: only the player hears of it, a card is not in everyone's chat. */
void Cards_OnCompleted(int client, JSONObject data)
{
	if (!Challenges_IsHuman(client) || data == null)
	{
		return;
	}
	char id[32], name[CARD_NAME_BYTES];
	data.GetString("runId", id, sizeof(id));
	data.GetString("name", name, sizeof(name));
	TitanAPI_SanitizeRemoteText(name, sizeof(name));
	if (!Titan_GoalConfirmed(client, id))
	{
		EmitSoundToClient(client, SND_CHALLENGE_COMPLETE);
		Titan_PrintPlain(client, "Challenge card complete: '%s'.", name);
	}
	// It leaves the list; the section with the others comes right after.
	for (int i = 0; i < Cards_Count(client); i++)
	{
		CardSlot slot;
		g_hCards[client].GetArray(i, slot, sizeof(slot));
		if (StrEqual(slot.id, id))
		{
			g_hCards[client].Erase(i);
			return;
		}
	}
}

/** A counter batch was answered: once its new values are in, look at the goals still waiting. */
void Cards_CheckGoalsSoon(int client)
{
	if (client > 0 && Titan_GoalsOpen(client))
	{
		RequestFrame(Cards_CheckGoals, GetClientUserId(client));
	}
}

/** The server holds a batch of this player (see Progress_HoldGoals). */
void Cards_HoldGoals(int client)
{
	if (!g_bApi || !Challenges_IsHuman(client))
	{
		return;
	}
	for (int i = 0; i < Cards_Count(client); i++)
	{
		CardSlot slot;
		g_hCards[client].GetArray(i, slot, sizeof(slot));
		bool reached = slot.progress < slot.goal && Cards_Current(client, slot) >= slot.goal;
		if ((reached || Titan_GoalWaiting(client, slot.id)) && TitanAPI_GetPendingCounter(client, slot.key) != 0)
		{
			slot.completing = true;
			g_hCards[client].SetArray(i, slot, sizeof(slot));
			Titan_GoalHeld(client, slot.id, slot.name);
		}
	}
}

/** Every point was answered and the card is not complete: the server counted fewer (see Progress_CheckGoals). */
public void Cards_CheckGoals(any userid)
{
	int client = GetClientOfUserId(userid);
	if (!g_bApi || !Challenges_IsHuman(client))
	{
		return;
	}
	for (int i = 0; i < Cards_Count(client); i++)
	{
		CardSlot slot;
		g_hCards[client].GetArray(i, slot, sizeof(slot));
		if (slot.progress >= slot.goal || !Titan_GoalWaiting(client, slot.id) || TitanAPI_GetPendingCounter(client, slot.key) != 0)
		{
			continue;
		}
		Titan_GoalRefused(client, slot.id);
		slot.completing = false;
		g_hCards[client].SetArray(i, slot, sizeof(slot));
		Titan_PrintPlain(client, "The server counted fewer points for '%s', so it is not complete yet. Keep going.", slot.name);
	}
}
