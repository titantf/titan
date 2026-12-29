// titan-admin: staff presence for admin XP (#1164). Every 30 s the players
// in game with admin flag `b` (admin), `o` (moderator) or `z` (root) are sampled: in game,
// and active when not idle (include/titan/afk.inc; every sample counts without it) with
// at least one other human on. Every 5 minutes the window goes out as one
// server-scoped `admin.presence` (official servers): per staff member flags,
// team, idle state, seconds in game and active seconds, plus the humans now.
// The API checks their staff rights again and counts the active seconds as
// admin time. A staff member who leaves mid-window is not reported for it.

// Contract (packages/game-contract server-admin-staff.ts):
// ADMIN_PRESENCE_INTERVAL_SECONDS, ADMIN_PRESENCE_SAMPLE_SECONDS, ADMIN_PRESENCE_MIN_HUMANS.
#define PRESENCE_INTERVAL   300
#define PRESENCE_SAMPLE     30
#define PRESENCE_MIN_HUMANS 2

int g_iPresenceSeconds[MAXPLAYERS + 1];
int g_iPresenceActive[MAXPLAYERS + 1];
int g_iPresenceWindow;

void Presence_Init()
{
	// Not TIMER_FLAG_NO_MAPCHANGE: the window runs on across map changes.
	CreateTimer(float(PRESENCE_SAMPLE), Presence_Sample, _, TIMER_REPEAT);
}

void Presence_Reset(int client)
{
	g_iPresenceSeconds[client] = 0;
	g_iPresenceActive[client] = 0;
}

static bool Presence_IsIdle(int client)
{
	return TitanAfk_Is(client);
}

static int Presence_Humans()
{
	int humans;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Admin_IsHuman(client))
		{
			humans++;
		}
	}
	return humans;
}

public Action Presence_Sample(Handle timer)
{
	int humans = Presence_Humans();
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!Admin_IsStaff(client))
		{
			continue;
		}
		g_iPresenceSeconds[client] += PRESENCE_SAMPLE;
		if (humans >= PRESENCE_MIN_HUMANS && !Presence_IsIdle(client))
		{
			g_iPresenceActive[client] += PRESENCE_SAMPLE;
		}
	}
	g_iPresenceWindow += PRESENCE_SAMPLE;
	if (g_iPresenceWindow >= PRESENCE_INTERVAL)
	{
		g_iPresenceWindow = 0;
		Presence_Report(humans);
	}
	return Plugin_Continue;
}

/** SourceMod flag letters of `bits` (a..t, z). */
static void Presence_FlagLetters(int bits, char[] out, int maxlen)
{
	out[0] = '\0';
	int letter, length;
	for (int i = 0; i < view_as<int>(AdminFlags_TOTAL) && length < maxlen - 1; i++)
	{
		AdminFlag flag = view_as<AdminFlag>(i);
		if ((bits & FlagToBit(flag)) != 0 && FindFlagChar(flag, letter))
		{
			out[length++] = letter;
			out[length] = '\0';
		}
	}
}

static JSONObject Presence_Entry(int client)
{
	char steamId[32], flags[32];
	if (!TitanAPI_GetSteamId64(client, steamId, sizeof(steamId)))
	{
		return null;
	}
	Presence_FlagLetters(GetUserFlagBits(client), flags, sizeof(flags));
	int team = GetClientTeam(client);
	JSONObject entry = new JSONObject();
	entry.SetInt("activeSeconds", g_iPresenceActive[client]);
	entry.SetString("flags", flags);
	if (g_bIdle || TitanAfk_HasPlayers())
	{
		entry.SetBool("idle", Presence_IsIdle(client));
	}
	else
	{
		entry.SetNull("idle");
	}
	entry.SetInt("seconds", g_iPresenceSeconds[client]);
	entry.SetString("steamId", steamId);
	entry.SetInt("team", team < 0 || team > 3 ? 0 : team);
	return entry;
}

static void Presence_Report(int humans)
{
	bool emit = Admin_CanEmit();
	JSONArray staff = new JSONArray();
	for (int client = 1; client <= MaxClients; client++)
	{
		if (emit && g_iPresenceSeconds[client] > 0 && Admin_IsStaff(client))
		{
			JSONObject entry = Presence_Entry(client);
			if (entry != null)
			{
				staff.Push(entry);
				delete entry;
			}
		}
		Presence_Reset(client);
	}
	if (staff.Length > 0)
	{
		JSONObject payload = new JSONObject();
		payload.SetInt("humans", humans);
		payload.Set("staff", staff);
		TitanAPI_Emit(0, TITAN_EV_ADMIN_PRESENCE, payload, TITAN_EV_ADMIN_PRESENCE_FLAGS);
		delete payload;
	}
	delete staff;
}
