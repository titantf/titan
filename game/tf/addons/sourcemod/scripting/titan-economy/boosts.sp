// XP boosts for DISPLAY (legacy Client_AddXP multipliers, Client_XPBoosts,
// T_DailyRaid). The server applies the real boosts per award (§1.7); this
// module mirrors them from the bootstrap `boosts` section so the hint panel,
// `sm_boosts` and TitanEconomy_GetMultiplier/AwardXP estimates match.

#define BOOST_SPONSOR 0
#define BOOST_EVENT 1
#define BOOST_DAILY_RAID 2
#define BOOST_TWILIGHT 3
#define BOOST_FRIDAY 4
#define BOOST_FRIDAY_NAME_TAG 5
#define BOOST_LOW_PLAYERS 6
#define BOOST_COUNT 7

enum struct BoostFlag
{
	bool active;
	int pct;
	char name[64];
}

static const char g_sBoostKeys[BOOST_COUNT][] =
{
	"sponsor",
	"event",
	"dailyRaid",
	"twilight",
	"friday",
	"fridayNameTag",
	"lowPlayers"
};

#define SUPERCHARGE_TIERS 6

BoostFlag g_Boost[BOOST_COUNT];
char g_sSponsorSteamId[32];
char g_sRaidGamemode[64];
bool g_bRaidActive;
bool g_bRaidAnnounced;
int g_iSuperSeconds[SUPERCHARGE_TIERS] = { 1800, 3600, 7200, 10800, 14400, 21600 };
int g_iSuperPct[SUPERCHARGE_TIERS] = { 125, 150, 200, 400, 600, 800 };

static const char g_sBoostDefaultNames[BOOST_COUNT][] =
{
	"Server Sponsor",
	"Event",
	"Daily Raids",
	"Twilight Hours",
	"Double XP Friday",
	"Friday Multiplier",
	"< 5 Players"
};

static const int g_iBoostDefaultPct[BOOST_COUNT] = { 500, 200, 200, 400, 200, 200, 50 };

void Boosts_Init()
{
	for (int i = 0; i < BOOST_COUNT; i++)
	{
		strcopy(g_Boost[i].name, sizeof(BoostFlag::name), g_sBoostDefaultNames[i]);
		g_Boost[i].pct = g_iBoostDefaultPct[i];
	}
	RegConsoleCmd("sm_boost", Command_Boosts, "Show the XP boosts in force for you");
	RegConsoleCmd("sm_boosts", Command_Boosts, "Show the XP boosts in force for you");
}

void Boosts_OnMapStart()
{
	g_bRaidAnnounced = false;
}

/** Re-read the bootstrap `boosts` section (on every bootstrap load). */
void Boosts_OnBootstrap()
{
	char path[96];
	for (int i = 0; i < BOOST_COUNT; i++)
	{
		int value;
		Format(path, sizeof(path), "boosts.xp.%s.active", g_sBoostKeys[i]);
		g_Boost[i].active = TitanAPI_GetServerInt(path, value) && value != 0;
		Format(path, sizeof(path), "boosts.xp.%s.bonusPct", g_sBoostKeys[i]);
		g_Boost[i].pct = TitanAPI_GetServerInt(path, value) && value > 0 ? value : g_iBoostDefaultPct[i];
		Format(path, sizeof(path), "boosts.xp.%s.name", g_sBoostKeys[i]);
		if (!TitanAPI_GetServerString(path, g_Boost[i].name, sizeof(BoostFlag::name)) || g_Boost[i].name[0] == '\0')
		{
			strcopy(g_Boost[i].name, sizeof(BoostFlag::name), g_sBoostDefaultNames[i]);
		}
	}
	for (int i = 0; i < SUPERCHARGE_TIERS; i++)
	{
		int value;
		Format(path, sizeof(path), "boosts.supercharge.%d.seconds", i);
		if (TitanAPI_GetServerInt(path, value))
		{
			g_iSuperSeconds[i] = value;
		}
		Format(path, sizeof(path), "boosts.supercharge.%d.bonusPct", i);
		if (TitanAPI_GetServerInt(path, value))
		{
			g_iSuperPct[i] = value;
		}
	}
	if (!TitanAPI_GetServerString("boosts.sponsorSteamId", g_sSponsorSteamId, sizeof(g_sSponsorSteamId)))
	{
		g_sSponsorSteamId[0] = '\0';
	}
	int raid;
	g_bRaidActive = TitanAPI_GetServerInt("boosts.raid.active", raid) && raid != 0;
	if (!TitanAPI_GetServerString("boosts.raid.gamemode", g_sRaidGamemode, sizeof(g_sRaidGamemode)))
	{
		g_sRaidGamemode[0] = '\0';
	}
	TitanAPI_SanitizeRemoteText(g_sRaidGamemode, sizeof(g_sRaidGamemode));
	for (int i = 0; i < BOOST_COUNT; i++)
	{
		TitanAPI_SanitizeRemoteText(g_Boost[i].name, sizeof(BoostFlag::name));
	}
	Boosts_AnnounceRaid();
}

/** Legacy T_DailyRaid announcement, once per map. */
void Boosts_AnnounceRaid()
{
	if (!g_bRaidActive || g_bRaidAnnounced)
	{
		return;
	}
	g_bRaidAnnounced = true;
	Titan_PrintToChatAll("This server is running the daily raid gamemode. 2x XP and 2x gems boosts are active.");
	PrintCenterTextAll("Daily raid gamemode - 2x XP and 2x gems boosts active.");
}

static bool Boosts_HasNameTag(int client)
{
	char name[MAX_NAME_LENGTH];
	GetClientName(client, name, sizeof(name));
	return StrContains(name, "titan.tf", false) != -1 && StrContains(name, "suck", false) == -1;
}

static bool Boosts_IsSponsor(int client)
{
	if (g_sSponsorSteamId[0] == '\0' || !g_bApi)
	{
		return false;
	}
	char steamId[32];
	return TitanAPI_GetSteamId64(client, steamId, sizeof(steamId)) && StrEqual(steamId, g_sSponsorSteamId);
}

/** Whether boost `kind` applies to `client` right now (display mirror of the server rules). */
bool Boosts_Applies(int client, int kind)
{
	switch (kind)
	{
		case BOOST_SPONSOR:
		{
			return Boosts_IsSponsor(client);
		}
		case BOOST_FRIDAY_NAME_TAG:
		{
			return g_Boost[BOOST_FRIDAY_NAME_TAG].active && Boosts_HasNameTag(client);
		}
		case BOOST_LOW_PLAYERS:
		{
			int humans = Gamemode_HumanCount();
			return Gamemode_IsMvM() ? humans < 3 : humans < 5;
		}
	}
	return g_Boost[kind].active;
}

/** Supercharge tier index for the client's connection time (-1 = none). */
int Boosts_SuperchargeTier(int client)
{
	return Boosts_TierFor(GetClientTime(client), g_iSuperSeconds, SUPERCHARGE_TIERS);
}

/**
 * Region owner title: the holder's own XP bonus ×100 (snapshot `profile.title.xpBoostPct`, 0 = none).
 * Unlike the boosts above it is applied on top of them: the server multiplies the boosted award by it.
 */
int Boosts_TitlePct(int client)
{
	int pct;
	return TitanAPI_GetInt(client, "profile.title.xpBoostPct", pct) && pct > 0 ? pct : 0;
}

/** Additive XP bonus ×100 for the client (display). */
int Boosts_BonusPct(int client)
{
	int pct = 0;
	for (int i = 0; i < BOOST_COUNT; i++)
	{
		if (Boosts_Applies(client, i))
		{
			pct += g_Boost[i].pct;
		}
	}
	int tier = Boosts_SuperchargeTier(client);
	if (tier >= 0)
	{
		pct += g_iSuperPct[tier];
	}
	// On top of everything else: 15 % of (base + the other bonuses).
	pct += (100 + pct) * Boosts_TitlePct(client) / 100;
	return pct;
}

/**
 * Append one line per active boost ("Name (2X) +amount") for a base award
 * (legacy center panel, setting dropXp = 1). Returns the bonus milli-XP.
 */
int Boosts_DescribeAward(int client, int baseMilli, char[] out, int maxlen, bool lines)
{
	int bonus = 0;
	char label[16], amount[24];
	for (int i = 0; i < BOOST_COUNT; i++)
	{
		if (!Boosts_Applies(client, i))
		{
			continue;
		}
		int pct = g_Boost[i].pct;
		int milli = baseMilli * pct / 100;
		bonus += milli;
		if (lines)
		{
			Boosts_Label(pct, label, sizeof(label));
			Display_Xp(milli, amount, sizeof(amount));
			Format(out, maxlen, "%s%s (%s) +%s\n", out, g_Boost[i].name, label, amount);
		}
	}
	int tier = Boosts_SuperchargeTier(client);
	if (tier >= 0)
	{
		int milli = baseMilli * g_iSuperPct[tier] / 100;
		bonus += milli;
		if (lines)
		{
			Boosts_Label(g_iSuperPct[tier], label, sizeof(label));
			Display_Xp(milli, amount, sizeof(amount));
			Format(out, maxlen, "%s%s Supercharged +%s\n", out, label, amount);
		}
	}
	int titlePct = Boosts_TitlePct(client);
	if (titlePct > 0)
	{
		int milli = (baseMilli + bonus) * titlePct / 100;
		bonus += milli;
		if (lines)
		{
			Boosts_Label(titlePct, label, sizeof(label));
			Display_Xp(milli, amount, sizeof(amount));
			Format(out, maxlen, "%sRegion owner (%s) +%s\n", out, label, amount);
		}
	}
	return bonus;
}

/** Legacy Client_XPBoosts: hint with every boost in force for the client. */
void Boosts_ShowHint(int client)
{
	if (!Economy_IsHuman(client))
	{
		return;
	}
	char text[512] = "XP Boosts";
	char label[16];
	bool any = false;
	for (int i = 0; i < BOOST_COUNT; i++)
	{
		if (Boosts_Applies(client, i))
		{
			Boosts_Label(g_Boost[i].pct, label, sizeof(label));
			Format(text, sizeof(text), "%s\n%s (%s)", text, g_Boost[i].name, label);
			any = true;
		}
	}
	int tier = Boosts_SuperchargeTier(client);
	if (tier >= 0)
	{
		Boosts_Label(g_iSuperPct[tier], label, sizeof(label));
		Format(text, sizeof(text), "%s\n%s Supercharged", text, label);
		any = true;
	}
	int titlePct = Boosts_TitlePct(client);
	if (titlePct > 0)
	{
		Boosts_Label(titlePct, label, sizeof(label));
		Format(text, sizeof(text), "%s\nRegion owner (%s)", text, label);
		any = true;
	}
	PrintHintText(client, "%s", any ? text : "No active XP multipliers.");
}

void Boosts_ShowOnJoin(int client)
{
	Boosts_ShowHint(client);
	if (g_bRaidActive)
	{
		Titan_PrintToChat(client, "This server is running the daily raid gamemode (%s). 2x XP and 2x gems boosts are active.", g_sRaidGamemode);
	}
}

public Action Command_Boosts(int client, int args)
{
	if (client == 0)
	{
		ReplyToCommand(client, "[Titan] In-game only.");
		return Plugin_Handled;
	}
	Boosts_ShowHint(client);
	return Plugin_Handled;
}
