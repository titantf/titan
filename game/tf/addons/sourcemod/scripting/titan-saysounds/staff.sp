// titan-saysounds: what staff can do. sm_sound_ban keeps a player from playing
// sounds (they still hear them) until sm_sound_unban; it is saved on this server
// with clientprefs. sm_sound_reset gives a player, or everyone, new sounds for
// this round.

static Cookie s_hBan;
static bool s_bBanned[MAXPLAYERS + 1];

void Staff_Init()
{
	RegAdminCmd("sm_sound_ban", Command_SoundBan, ADMFLAG_BAN, "Stop a player from playing say sounds: sm_sound_ban <player>");
	RegAdminCmd("sm_sound_unban", Command_SoundUnban, ADMFLAG_BAN, "Let a player play say sounds again: sm_sound_unban <player>");
	RegAdminCmd("sm_sound_reset", Command_SoundReset, ADMFLAG_GENERIC, "Give a player new say sounds for this round: sm_sound_reset [player], everyone without a name");
	if (GetFeatureStatus(FeatureType_Native, "Cookie.Cookie") == FeatureStatus_Available)
	{
		s_hBan = new Cookie("titan_saysounds_ban", "Staff turned off say sounds for this player (1)", CookieAccess_Private);
	}
}

void Staff_ResetClient(int client)
{
	s_bBanned[client] = false;
}

/** The saved ban, once clientprefs has it. */
void Staff_ReadBan(int client)
{
	if (s_hBan == null || IsFakeClient(client) || !AreClientCookiesCached(client))
	{
		return;
	}
	char value[4];
	s_hBan.Get(client, value, sizeof(value));
	s_bBanned[client] = StrEqual(value, "1");
}

bool Staff_IsBanned(int client)
{
	return s_bBanned[client];
}

public Action Command_SoundBan(int client, int args)
{
	return Staff_SetBan(client, args, true);
}

public Action Command_SoundUnban(int client, int args)
{
	return Staff_SetBan(client, args, false);
}

static Action Staff_SetBan(int client, int args, bool banned)
{
	if (Say_OldPluginRuns())
	{
		return Plugin_Continue;
	}
	if (args < 1)
	{
		ReplyToCommand(client, "%sUsage: %s <player>", TITAN_TAG_PLAIN, banned ? "sm_sound_ban" : "sm_sound_unban");
		return Plugin_Handled;
	}
	int targets[MAXPLAYERS];
	char name[MAX_TARGET_LENGTH];
	int count = Staff_Targets(client, targets, name);
	for (int i = 0; i < count; i++)
	{
		int target = targets[i];
		s_bBanned[target] = banned;
		if (s_hBan != null)
		{
			s_hBan.Set(target, banned ? "1" : "0");
		}
		LogAction(client, target, "\"%L\" turned say sounds %s for \"%L\"", client, banned ? "off" : "on", target);
	}
	if (count > 0)
	{
		ReplyToCommand(client, "%sSay sounds are %s for %s.", TITAN_TAG_PLAIN, banned ? "off" : "on again", name);
	}
	return Plugin_Handled;
}

public Action Command_SoundReset(int client, int args)
{
	if (Say_OldPluginRuns())
	{
		return Plugin_Continue;
	}
	if (args < 1)
	{
		Play_ResetCounts();
		LogAction(client, -1, "\"%L\" gave everyone new say sounds", client);
		ReplyToCommand(client, "%sEveryone has new say sounds for this round.", TITAN_TAG_PLAIN);
		return Plugin_Handled;
	}
	int targets[MAXPLAYERS];
	char name[MAX_TARGET_LENGTH];
	int count = Staff_Targets(client, targets, name);
	for (int i = 0; i < count; i++)
	{
		Play_ResetCount(targets[i]);
		LogAction(client, targets[i], "\"%L\" gave \"%L\" new say sounds", client, targets[i]);
	}
	if (count > 0)
	{
		ReplyToCommand(client, "%s%s has new say sounds for this round.", TITAN_TAG_PLAIN, name);
	}
	return Plugin_Handled;
}

/** The players the first argument names; 0 = the staff member was told why there is none. */
static int Staff_Targets(int client, int targets[MAXPLAYERS], char name[MAX_TARGET_LENGTH])
{
	char pattern[MAX_NAME_LENGTH];
	GetCmdArg(1, pattern, sizeof(pattern));
	bool ml;
	int count = ProcessTargetString(pattern, client, targets, sizeof(targets), COMMAND_FILTER_NO_BOTS, name, sizeof(name), ml);
	if (count <= 0)
	{
		ReplyToTargetError(client, count);
		return 0;
	}
	if (ml)
	{
		Format(name, sizeof(name), "%T", name, client);
	}
	return count;
}
