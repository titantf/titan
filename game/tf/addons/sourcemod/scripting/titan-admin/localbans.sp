// titan-admin: the bans of accounts that SourceMod keeps on this server only,
// and how a lift on the website reaches them (#5086).
//
// Such a ban is made when the website did not take it: no answer came
// (Bans_Fallback), it was not sent (Bans_LocalOnly), or `sm_addban` wrote its
// own. Each one is noted here with its time. The `banlifts` server section
// lists the bans staff lifted on the website in the last 7 days. When one of
// them was lifted after the ban was made here, the ban here goes too. A ban
// made after the lift stays, and so does one that is not in this list (the
// server's own banned_user.cfg). The list is also a file (hold-file.inc),
// because every plugin update loads this plugin anew.

#define LOCALBANS_FILE "localbans"
/** The end of a ban without one: the last second a cell can hold. */
#define LOCALBANS_NO_END 2147483647

/** A ban on this server only. */
enum struct LocalBan
{
	int end;  // unix seconds
	int made; // unix seconds
}

static StringMap g_hLocalBans; // the identity it was banned by ("STEAM_0:1:23") → LocalBan

void LocalBans_Init()
{
	g_hLocalBans = new StringMap();
	HoldFile_Load(g_hLocalBans, LOCALBANS_FILE, sizeof(LocalBan), LocalBan::end);
}

static void LocalBans_Save()
{
	HoldFile_Save(g_hLocalBans, LOCALBANS_FILE, sizeof(LocalBan), LocalBan::end);
}

/** SourceMod keeps a ban of this account from now on. An address is not noted: `ipbans.sp` knows nothing of its lift. */
void LocalBans_Note(const char[] identity, int minutes)
{
	char steamId[32];
	if (!SteamId_To64(identity, steamId, sizeof(steamId)))
	{
		return;
	}
	LocalBan ban;
	ban.made = g_bApi ? TitanAPI_Now() : GetTime();
	ban.end = minutes <= 0 || minutes > (LOCALBANS_NO_END - ban.made) / 60 ? LOCALBANS_NO_END : ban.made + minutes * 60;
	g_hLocalBans.SetArray(identity, ban, sizeof(ban));
	LocalBans_Save();
}

/** The ban of this SteamID64 on this server is gone. */
void LocalBans_Forget(const char[] steamId)
{
	StringMapSnapshot keys = g_hLocalBans.Snapshot();
	char identity[64], other[32];
	bool found;
	for (int i = 0; i < keys.Length; i++)
	{
		keys.GetKey(i, identity, sizeof(identity));
		if (SteamId_To64(identity, other, sizeof(other)) && StrEqual(other, steamId))
		{
			found = g_hLocalBans.Remove(identity) || found;
		}
	}
	delete keys;
	if (found)
	{
		LocalBans_Save();
	}
}

/** New website data: take away the bans here that staff lifted on the website after they were made. */
void LocalBans_OnBootstrap()
{
	if (!g_bApi || g_hLocalBans.Size == 0)
	{
		return;
	}
	StringMapSnapshot keys = g_hLocalBans.Snapshot();
	char identity[64], steamId[32], path[64];
	LocalBan ban;
	int lifted;
	bool changed;
	for (int i = 0; i < keys.Length; i++)
	{
		keys.GetKey(i, identity, sizeof(identity));
		if (!g_hLocalBans.GetArray(identity, ban, sizeof(ban)) || !SteamId_To64(identity, steamId, sizeof(steamId)))
		{
			continue;
		}
		if (ban.end <= TitanAPI_Now())
		{
			changed = g_hLocalBans.Remove(identity) || changed;
			continue;
		}
		FormatEx(path, sizeof(path), "banlifts.accounts.%s", steamId);
		if (!TitanAPI_GetServerInt(path, lifted) || lifted < ban.made)
		{
			continue;
		}
		RemoveBan(identity, BANFLAG_AUTHID, BAN_FALLBACK_COMMAND);
		changed = g_hLocalBans.Remove(identity) || changed;
		LogMessage("the ban of %s on this server is gone: staff lifted it on the website", identity);
	}
	delete keys;
	if (changed)
	{
		LocalBans_Save();
	}
}
