// titan-legends: the community target line (#871). `GET /legends` (poll.sp)
// answers the running turn of the rotation as `target` (the API's schedule,
// no second copy of it here) and its clock as `now`. Each player sees
// "Community target: Legend IV · <name>, next in 2h 13m: Legend V · <name>."
// on their first spawn of every map, and everyone in a team sees it again
// when the next turn takes over. Nothing while the hunt is over. Each new
// target is logged ("Legends: community target ...") for the server logs.
//
// Play codes count for the legend they were done around (Target_PlayLegend):
// `legend:do:<legendId>:<code>...` while the API answers `playById: true`
// (it takes the id); with no id or an older API they hit the target.

#define TARGET_TELL_DELAY 2.0

static int s_iTargetEndsAt;
static int s_iTargetSlot;
static bool s_bTargetDefeated;
static char s_sTargetTitle[128];
static char s_sTargetNext[128];
/** The API's clock minus this server's (seconds). */
static int s_iTargetClockOffset;
/** User id each client slot was told the target as, this map. */
static int s_iTargetToldUserId[MAXPLAYERS + 1];
/** The API takes a legend id in play keys (`playById` of `GET /legends`). */
static bool s_bPlayById;

void Target_Init()
{
	HookEvent("player_spawn", Target_OnPlayerSpawn);
}

void Target_OnMapStart()
{
	for (int i = 0; i <= MaxClients; i++)
	{
		s_iTargetToldUserId[i] = 0;
	}
}

/** Read `target` and `now` from a `GET /legends` answer. */
void Target_Read(JSONObject root)
{
	if (root.HasKey("now") && !root.IsNull("now"))
	{
		s_iTargetClockOffset = root.GetInt("now") - GetTime();
	}
	s_bPlayById = root.HasKey("playById") && !root.IsNull("playById") && root.GetBool("playById");
	if (!root.HasKey("target") || root.IsNull("target"))
	{
		s_iTargetEndsAt = 0;
		return;
	}
	JSONObject target = view_as<JSONObject>(root.Get("target"));
	if (target == null)
	{
		return;
	}
	int endsAt = target.GetInt("endsAt");
	s_iTargetSlot = target.GetInt("slot");
	s_bTargetDefeated = target.HasKey("defeated") && !target.IsNull("defeated") && target.GetBool("defeated");
	Target_ReadTitle(target, s_sTargetTitle, sizeof(s_sTargetTitle));
	s_sTargetNext[0] = '\0';
	if (target.HasKey("next") && !target.IsNull("next"))
	{
		JSONObject next = view_as<JSONObject>(target.Get("next"));
		if (next != null)
		{
			Target_ReadTitle(next, s_sTargetNext, sizeof(s_sTargetNext));
			delete next;
		}
	}
	delete target;
	bool newTurn = LegendTarget_IsNewTurn(s_iTargetEndsAt, endsAt);
	if (endsAt != s_iTargetEndsAt)
	{
		char until[32], next[128] = "none";
		FormatTime(until, sizeof(until), "%Y-%m-%d %H:%M:%S", endsAt - s_iTargetClockOffset);
		if (s_sTargetNext[0] != '\0')
		{
			strcopy(next, sizeof(next), s_sTargetNext);
		}
		LogMessage("Legends: community target %s (slot %d)%s until %s (%d), next %s%s", s_sTargetTitle, s_iTargetSlot,
			s_bTargetDefeated ? " defeated" : "", until, endsAt, next, newTurn ? ", a new turn" : "");
	}
	s_iTargetEndsAt = endsAt;
	if (!newTurn)
	{
		return;
	}
	for (int client = 1; client <= MaxClients; client++)
	{
		s_iTargetToldUserId[client] = 0;
		if (Legends_IsHuman(client) && GetClientTeam(client) > 1)
		{
			s_iTargetToldUserId[client] = GetClientUserId(client);
			Target_Tell(client);
		}
	}
}

/** "Legend IV · Name" from a target row ({numeral, name}), sanitized. */
static void Target_ReadTitle(JSONObject row, char[] out, int maxlen)
{
	char numeral[8], name[96];
	if (row.HasKey("numeral") && !row.IsNull("numeral"))
	{
		row.GetString("numeral", numeral, sizeof(numeral));
	}
	if (row.HasKey("name") && !row.IsNull("name"))
	{
		row.GetString("name", name, sizeof(name));
	}
	TitanAPI_SanitizeRemoteText(numeral, sizeof(numeral));
	TitanAPI_SanitizeRemoteText(name, sizeof(name));
	FormatEx(out, maxlen, "Legend %s · %s", numeral, name);
}

public void Target_OnPlayerSpawn(Event event, const char[] name, bool dontBroadcast)
{
	int userId = event.GetInt("userid");
	int client = GetClientOfUserId(userId);
	if (s_iTargetEndsAt == 0 || !Legends_IsHuman(client) || s_iTargetToldUserId[client] == userId)
	{
		return;
	}
	s_iTargetToldUserId[client] = userId;
	CreateTimer(TARGET_TELL_DELAY, Timer_TargetTell, userId, TIMER_FLAG_NO_MAPCHANGE);
}

public Action Timer_TargetTell(Handle timer, any userId)
{
	int client = GetClientOfUserId(userId);
	if (Legends_IsHuman(client))
	{
		Target_Tell(client);
	}
	return Plugin_Stop;
}

static void Target_Tell(int client)
{
	int left = s_iTargetEndsAt - (GetTime() + s_iTargetClockOffset);
	if (s_iTargetEndsAt == 0 || left <= 0)
	{
		return;
	}
	char color[8], leftText[32];
	strcopy(color, sizeof(color), "FFD700");
	for (int i = 0; i < g_iLegendCount; i++)
	{
		if (g_Legends[i].slot == s_iTargetSlot)
		{
			Legends_TeamColor(g_Legends[i], color, sizeof(color));
			break;
		}
	}
	LegendTarget_FormatLeft(left, leftText, sizeof(leftText));
	if (s_sTargetNext[0] != '\0')
	{
		PrintToChat(client, TITAN_PLAIN ... "Community target: \x07%s%s" ... TITAN_TAG_TEXT_COLOR ... "%s, next in %s: %s.",
			color, s_sTargetTitle, s_bTargetDefeated ? " (defeated)" : "", leftText, s_sTargetNext);
	}
	else
	{
		PrintToChat(client, TITAN_PLAIN ... "Community target: \x07%s%s" ... TITAN_TAG_TEXT_COLOR ... "%s, next in %s.",
			color, s_sTargetTitle, s_bTargetDefeated ? " (defeated)" : "", leftText);
	}
}

/** A slot that holds a pool legend robot now (not a test or egg), else -1. */
static int Target_PoolSlot(int slot)
{
	return slot >= 0 && slot < MAX_LEGENDS_ACTIVE && g_iBoss[slot] != 0 && Legends_ReportsPool(slot) ? slot : -1;
}

/**
 * The legend `client`'s play counts for, as the play key's `<legendId>:` part
 * (#871): the pool legend robot it was done to (`victimSlot`), else the one
 * they hit last, else the only pool legend out on this server. "" (the API
 * gives it to the rotation's target) when none fits, or while the API does
 * not take the id.
 */
void Target_PlayLegend(int client, int victimSlot, char[] out, int maxlen)
{
	out[0] = '\0';
	if (!s_bPlayById)
	{
		return;
	}
	int slot = Target_PoolSlot(victimSlot);
	if (slot == -1 && client > 0 && client <= MaxClients)
	{
		slot = Target_PoolSlot(g_iHudSlot[client]);
	}
	if (slot == -1)
	{
		for (int i = 0; i < MAX_LEGENDS_ACTIVE; i++)
		{
			if (Target_PoolSlot(i) == -1)
			{
				continue;
			}
			if (slot != -1)
			{
				return; // more than one out: the target
			}
			slot = i;
		}
	}
	if (slot != -1 && g_Boss[slot].id[0] != '\0')
	{
		FormatEx(out, maxlen, "%s:", g_Boss[slot].id);
	}
}
