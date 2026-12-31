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
#define BOOST_MVM 7
#define BOOST_COUNT 8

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
	"lowPlayers",
	"mvm"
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
	"Sponsored Server",
	"Event",
	"Daily Raids",
	"Twilight Hours",
	"Double XP Friday",
	"Friday Multiplier",
	"< 5 Players",
	"MvM"
};

static const int g_iBoostDefaultPct[BOOST_COUNT] = { 500, 200, 200, 400, 200, 200, 50, MVM_BOOST_BASE_PCT };

void Boosts_Init()
{
	for (int i = 0; i < BOOST_COUNT; i++)
	{
		strcopy(g_Boost[i].name, sizeof(BoostFlag::name), g_sBoostDefaultNames[i]);
		g_Boost[i].pct = g_iBoostDefaultPct[i];
	}
	HookEvent("player_spawn", Event_BoostsSpawn);
	RegConsoleCmd("sm_boost", Command_Boosts, "Show the XP boosts in force for you");
	RegConsoleCmd("sm_boosts", Command_Boosts, "Show the XP boosts in force for you");
}

void Boosts_OnMapStart()
{
	g_bRaidAnnounced = false;
	Boosts_ServerOnMapStart();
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
	Boosts_ServerOnBootstrap();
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
		case BOOST_MVM:
		{
			// Same rule as the server (an mvm_ map or Attack on Teufort), recomputed live: the bootstrap is per map.
			return Gamemode_IsMvM();
		}
	}
	return g_Boost[kind].active;
}

/** MvM defenders (#140): humans on the players' side (BLU in Attack on Teufort); bots, SourceTV and spectators never count. */
static int Boosts_MvMDefenders()
{
	return Titan_CountPlayers(Titan_HumanTeam());
}

/** Defender slots of the MvM fill (sv_visiblemaxplayers, clamped like the server). */
int Boosts_MvMFillSlots()
{
	ConVar visibleMax = FindConVar("sv_visiblemaxplayers");
	return Boosts_MvMSlots(visibleMax != null ? visibleMax.IntValue : 0);
}

/** Bonus ×100 of boost `kind` now: the MvM boost follows the fill, the rest come from the bootstrap. */
int Boosts_Pct(int kind)
{
	if (kind == BOOST_MVM)
	{
		return Boosts_MvMPct(Boosts_MvMDefenders(), Boosts_MvMFillSlots());
	}
	return g_Boost[kind].pct;
}

/** Display name of boost `kind` ("MvM 4/10 Players", "MvM Full Server" for the MvM boost). */
void Boosts_Name(int kind, char[] out, int maxlen)
{
	if (kind != BOOST_MVM)
	{
		strcopy(out, maxlen, g_Boost[kind].name);
		return;
	}
	int defenders = Boosts_MvMDefenders();
	int slots = Boosts_MvMFillSlots();
	if (defenders >= slots)
	{
		strcopy(out, maxlen, "MvM Full Server");
	}
	else
	{
		Format(out, maxlen, "MvM %d/%d Players", defenders, slots);
	}
}

/** Supercharge tier index for the client's play time, servers before this one included (-1 = none). */
int Boosts_SuperchargeTier(int client)
{
	return Boosts_TierFor(TitanSupercharge_Seconds(GetClientTime(client), g_iSuperCarried[client]), g_iSuperSeconds, SUPERCHARGE_TIERS);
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

/** Seconds left of the client's welcome boost (#1716, snapshot `profile.welcomeBoost`), 0 = none. */
static int Boosts_WelcomeLeft(int client)
{
	int until;
	if (!TitanAPI_GetInt(client, "profile.welcomeBoost.until", until))
	{
		return 0;
	}
	int left = until - TitanAPI_Now();
	return left > 0 ? left : 0;
}

/** Bonus ×100 of the client's welcome boost while it runs, 0 = none. */
int Boosts_WelcomePct(int client)
{
	int pct;
	return Boosts_WelcomeLeft(client) > 0 && TitanAPI_GetInt(client, "profile.welcomeBoost.pct", pct) && pct > 0 ? pct : 0;
}

/** Extra credits for playing in percent of the client's welcome boost while it runs, 0 = none. */
static int Boosts_WelcomeCreditPct(int client)
{
	int pct;
	return Boosts_WelcomeLeft(client) > 0 && TitanAPI_GetInt(client, "profile.welcomeBoost.creditPct", pct) && pct > 0 ? pct : 0;
}

static void Boosts_WelcomeName(int client, char[] out, int maxlen)
{
	char kind[16];
	TitanAPI_GetString(client, "profile.welcomeBoost.kind", kind, sizeof(kind));
	strcopy(out, maxlen, StrEqual(kind, "new") ? "New player boost" : "Welcome back boost");
}

/** The join that starts a welcome boost: the server's own line, what they get and until when. */
void Boosts_OnWelcome(int client, JSONObject data)
{
	char text[256];
	if (!Economy_IsHuman(client) || data == null || !data.HasKey("text") || !data.GetString("text", text, sizeof(text)))
	{
		return;
	}
	TitanAPI_SanitizeRemoteText(text, sizeof(text));
	Titan_PrintToChat(client, "%s", text);
}

/** Additive XP bonus ×100 for the client (display). */
int Boosts_BonusPct(int client)
{
	int pct = 0;
	for (int i = 0; i < BOOST_COUNT; i++)
	{
		if (Boosts_Applies(client, i))
		{
			pct += Boosts_Pct(i);
		}
	}
	int tier = Boosts_SuperchargeTier(client);
	if (tier >= 0)
	{
		pct += g_iSuperPct[tier];
	}
	pct += Boosts_WelcomePct(client);
	// On top of everything else: 15 % of (base + the other bonuses).
	pct += (100 + pct) * Boosts_TitlePct(client) / 100;
	if (Boosts_CheatLeft(client) > 0)
	{
		// Double XP code (#264): all of it counts twice.
		pct = (100 + pct) * 2 - 100;
	}
	return pct;
}

/**
 * Append one line per active boost ("Name (2X) +amount") for a base award
 * (legacy center panel, setting dropXp = 1). Returns the bonus milli-XP.
 */
int Boosts_DescribeAward(int client, int baseMilli, char[] out, int maxlen, bool lines)
{
	int bonus = 0;
	char label[16], amount[24], name[64];
	for (int i = 0; i < BOOST_COUNT; i++)
	{
		if (!Boosts_Applies(client, i))
		{
			continue;
		}
		int pct = Boosts_Pct(i);
		int milli = baseMilli * pct / 100;
		bonus += milli;
		if (lines)
		{
			Boosts_Label(pct, label, sizeof(label));
			Display_Xp(milli, amount, sizeof(amount));
			Boosts_Name(i, name, sizeof(name));
			Format(out, maxlen, "%s%s (%s) +%s\n", out, name, label, amount);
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
	int welcomePct = Boosts_WelcomePct(client);
	if (welcomePct > 0)
	{
		int milli = baseMilli * welcomePct / 100;
		bonus += milli;
		if (lines)
		{
			Boosts_Label(welcomePct, label, sizeof(label));
			Display_Xp(milli, amount, sizeof(amount));
			Boosts_WelcomeName(client, name, sizeof(name));
			Format(out, maxlen, "%s%s (%s) +%s\n", out, name, label, amount);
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
	if (Boosts_CheatLeft(client) > 0)
	{
		int milli = baseMilli + bonus;
		bonus += milli;
		if (lines)
		{
			Display_Xp(milli, amount, sizeof(amount));
			Format(out, maxlen, "%sDouble XP code +%s\n", out, amount);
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
	char label[16], name[64];
	bool any = false;
	for (int i = 0; i < BOOST_COUNT; i++)
	{
		if (Boosts_Applies(client, i))
		{
			Boosts_Label(Boosts_Pct(i), label, sizeof(label));
			Boosts_Name(i, name, sizeof(name));
			Format(text, sizeof(text), "%s\n%s (%s)", text, name, label);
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
	int welcomePct = Boosts_WelcomePct(client);
	if (welcomePct > 0)
	{
		char left[32];
		Titan_DurationToString(Boosts_RoundLeft(Boosts_WelcomeLeft(client)), left, sizeof(left));
		TrimString(left);
		Boosts_Label(welcomePct, label, sizeof(label));
		Boosts_WelcomeName(client, name, sizeof(name));
		int creditPct = Boosts_WelcomeCreditPct(client);
		if (creditPct > 0)
		{
			char credits[16];
			Boosts_Label(creditPct, credits, sizeof(credits));
			Format(text, sizeof(text), "%s\n%s (%s XP, %s credits), %s left", text, name, label, credits, left);
		}
		else
		{
			Format(text, sizeof(text), "%s\n%s (%s), %s left", text, name, label, left);
		}
		any = true;
	}
	int titlePct = Boosts_TitlePct(client);
	if (titlePct > 0)
	{
		Boosts_Label(titlePct, label, sizeof(label));
		Format(text, sizeof(text), "%s\nRegion owner (%s)", text, label);
		any = true;
	}
	int codeLeft = Boosts_CheatLeft(client);
	if (codeLeft > 0)
	{
		char left[32];
		Titan_DurationToString(Boosts_RoundLeft(codeLeft), left, sizeof(left));
		TrimString(left);
		Format(text, sizeof(text), "%s\nDouble XP code (all XP counts twice), %s left", text, left);
		any = true;
	}
	if (Boosts_Applies(client, BOOST_MVM) && Boosts_Pct(BOOST_MVM) < MVM_BOOST_FULL_PCT)
	{
		Boosts_Label(MVM_BOOST_FULL_PCT, label, sizeof(label));
		Format(text, sizeof(text), "%s\nFill all %d slots: MvM (%s). Invite your friends!", text, Boosts_MvMFillSlots(), label);
	}
	// With more boosts than fit in one hint, the others show next.
	Titan_HintShow(client, any ? text : "No active XP multipliers.", "XP Boosts");
}

public Action Command_Boosts(int client, int args)
{
	if (client == 0)
	{
		ReplyToCommand(client, "%sIn-game only.", TITAN_TAG_PLAIN);
		return Plugin_Handled;
	}
	Boosts_ShowHint(client);
	Boosts_ServerPanel(client);
	return Plugin_Handled;
}
