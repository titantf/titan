// titan-challenges: the First steps of a new player (#2089), a campaign pack
// that starts by itself at their first join. The step they are at is one block on
// the side panel, without tracking it and without a menu. It shows once they
// picked a team and a class, so never over the welcome page or the class choice.
//
// The step for the next day is not open yet when they reach it: it shows for
// FIRST_SOON_TIME, once per join, so a player sees it after the step before
// and again when they come back too early.

#define FIRST_OWNER "first-steps"
/** Below the level and the hire line, above the mission blocks. On Auto it counts as live. */
#define FIRST_ORDER 6
#define FIRST_SOON_TIME 90.0

static int s_iSoonUserId[MAXPLAYERS + 1];
static float s_fSoonUntil[MAXPLAYERS + 1];

/** The first step that is not done and can progress on this map. */
static bool First_Current(int client, ChallengeSlot step)
{
	ChallengeSlot slot;
	bool found = false;
	for (int i = 0; i < Cache_Count(client); i++)
	{
		g_hSlots[client].GetArray(i, slot, sizeof(slot));
		if (slot.firstStep < 1 || !slot.local || slot.completing || Challenges_Current(client, slot) >= slot.goal)
		{
			continue;
		}
		if (!found || slot.firstStep < step.firstStep)
		{
			step = slot;
			found = true;
		}
	}
	return found;
}

/** A step that opens later is told for a short time per join. */
static bool First_SoonShows(int client)
{
	int userid = GetClientUserId(client);
	if (s_iSoonUserId[client] != userid)
	{
		s_iSoonUserId[client] = userid;
		s_fSoonUntil[client] = GetEngineTime() + FIRST_SOON_TIME;
	}
	return GetEngineTime() < s_fSoonUntil[client];
}

void First_Panel(int client)
{
	TitanHud_ClearPanel(client, FIRST_OWNER);
	ChallengeSlot slot;
	if (!g_bApi || !g_bFirstSteps[client] || GetClientTeam(client) <= view_as<int>(TFTeam_Spectator)
		|| TF2_GetPlayerClass(client) == TFClass_Unknown || !First_Current(client, slot))
	{
		return;
	}
	int wait = slot.opensAt - TitanAPI_Now();
	if (wait > 0 && !First_SoonShows(client))
	{
		return;
	}
	char task[256], pays[256], count[40], opens[32], name[32], text[FIRST_BLOCK_BYTES];
	Cache_StepText(client, slot, task, sizeof(task), pays, sizeof(pays));
	First_Words(task, sizeof(task), FIRST_TASK_BYTES, slot.name);
	First_Words(pays, sizeof(pays), FIRST_PAYS_BYTES, "");
	if (wait > 0)
	{
		Objective_TimeToString(wait, opens, sizeof(opens));
	}
	else if (slot.objectives > 0)
	{
		// Its ways that work on this map, each with its own count.
		Objectives_Panel(client, slot, task, sizeof(task));
	}
	else if (slot.goal > 1)
	{
		char progress[16], goal[16];
		Objective_Number(Challenges_Current(client, slot), progress, sizeof(progress));
		Objective_Number(slot.goal, goal, sizeof(goal));
		FormatEx(count, sizeof(count), "%s/%s", progress, goal);
	}
	TitanMenu_Fit(name, sizeof(name), slot.setName, 20);
	First_Build(text, sizeof(text), name, slot.firstStep, slot.firstSteps, task, count, opens, pays);
	TitanHud_SetPanelLine(client, FIRST_OWNER, FIRST_ORDER, text);
}

/** A step paid something to put on: say how, right away. */
void First_OnCompleted(int client, JSONObject data)
{
	JSONArray rewards = data.HasKey("rewards") ? view_as<JSONArray>(data.Get("rewards")) : null;
	char label[128];
	for (int i = 0; rewards != null && i < rewards.Length; i++)
	{
		JSONObject reward = view_as<JSONObject>(rewards.Get(i));
		if (reward == null)
		{
			continue;
		}
		reward.GetString("label", label, sizeof(label));
		delete reward;
		if (StrContains(label, "Trail: ") != -1)
		{
			Titan_PrintPlain(client, "Your new trail is in your inventory. Put it on now: type !equip");
			break;
		}
	}
	delete rewards;
}
