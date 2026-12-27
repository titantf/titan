// Level-ups (legacy Client_LevelUp / Client_DropChest / Client_LevelUp_VO):
// the server detects the level-up while applying XP (reward kernel) and
// grants the rewards; this module presents them from the notices
// `economy.levelUp {from, level}` and `economy.levelReward {level, cents,
// chest, items}`: announcement, tier unlocks, panel, sounds and voice lines.
// Levels are the shown ones (since the last rebirth), as plain numbers
// (include/titan/level.inc). The `levelUpSounds` setting (default on) mutes
// a player's own level-up sounds and the voice lines of everyone's level-ups
// for them. Level tiers are unlocks: they go by the lifetime
// level, so a shown level after a rebirth announces none. The
// `economy.rebirth` notice is announced here as well (LevelUp_OnRebirth), and
// the season level-ups seen in the `season` section (LevelUp_OnSeasonLevel).
// The rewards (chat line, hint, panel, chest offer) are in levelreward.sp.
// A jump of several levels (#1701) announces the highest tier it passed.

static const char g_sTierNames[6][] = { "Civilian", "Freelance", "Mercenary", "Commando", "Assassin", "Elite" };
static const char g_sTierColors[6][] = { "5E98D9", "5E98D9", "4B69FF", "8847FF", "D32CE6", "EB4B4B" };
static const char g_sTierNumerals[9][] = { "", "", "II", "III", "IV", "V", "VI", "VII", "VIII" };
static const char g_sPrestigeNames[5][] = { "Bronze", "Silver", "Gold", "Platinum", "Diamond" };
static const char g_sPrestigeColors[5][] = { "9f5538", "afbdc3", "FECE20", "cca917", "BBD3FF" };
static const char g_sStars[5][] = { "★", "★★", "★★★", "★★★★", "★★★★★" };

static const char g_sRankSounds[6][] =
{
	"ui/mm_level_one_achieved.wav",
	"ui/mm_level_two_achieved.wav",
	"ui/mm_level_three_achieved.wav",
	"ui/mm_level_four_achieved.wav",
	"ui/mm_level_five_achieved.wav",
	"ui/mm_level_six_achieved.wav"
};

#define LEVELUP_SOUND_DEFAULT "misc/achievement_earned.wav"
#define LEVELUP_SOUND_PANEL "ui/notification_alert.wav"

void LevelUp_Precache()
{
	if (g_hLevelHud == null)
	{
		g_hLevelHud = CreateHudSynchronizer();
	}
	for (int i = 0; i < sizeof(g_sRankSounds); i++)
	{
		PrecacheSound(g_sRankSounds[i]);
	}
	PrecacheSound(LEVELUP_SOUND_DEFAULT);
	PrecacheSound(LEVELUP_SOUND_PANEL);
	char sound[PLATFORM_MAX_PATH];
	for (int c = 1; c <= 9; c++)
	{
		int count = LevelUp_VoiceCount(view_as<TFClassType>(c));
		for (int i = 1; i <= count; i++)
		{
			LevelUp_VoicePath(view_as<TFClassType>(c), i, sound, sizeof(sound));
			PrecacheSound(sound);
		}
	}
}

/**
 * Level tier unlocked at `level` (legacy switch in Client_LevelUp): grades every
 * 25 levels from 26 (tier I) / 151 (tiers II–VIII), prestige every 100 from 1201.
 */
bool LevelUp_Tier(int level, char[] name, int nameLen, char[] color, int colorLen)
{
	if (level >= 26 && level <= 126 && (level - 1) % 25 == 0)
	{
		int grade = (level - 1) / 25;
		Format(name, nameLen, "%s Grade (Level Tier)", g_sTierNames[grade]);
		strcopy(color, colorLen, g_sTierColors[grade]);
		return true;
	}
	if (level >= 151 && level <= 1176 && (level - 151) % 25 == 0)
	{
		int numeral = 2 + (level - 151) / 150;
		int grade = ((level - 151) % 150) / 25;
		Format(name, nameLen, "%s %s Grade (Level Tier)", g_sTierNames[grade], g_sTierNumerals[numeral]);
		strcopy(color, colorLen, g_sTierColors[grade]);
		return true;
	}
	if (level >= 1201 && level <= 3601 && (level - 1201) % 100 == 0)
	{
		int index = (level - 1201) / 100;
		Format(name, nameLen, "%s %s (Prestige Tier)", g_sPrestigeNames[index / 5], g_sStars[index % 5]);
		strcopy(color, colorLen, g_sPrestigeColors[index / 5]);
		return true;
	}
	return false;
}

/** Legacy "PROMOTION" panel title levels. */
static bool LevelUp_IsPromotion(int level)
{
	if (level == 26 || level == 51 || level == 76 || level == 101 || level == 126)
	{
		return true;
	}
	return level >= 151 && level <= 571 && (level - 151) % 30 == 0;
}

/** The level before a level-up notice (`from`), at least one below the new one. */
int LevelUp_From(JSONObject data, int level)
{
	int from = data.HasKey("from") ? data.GetInt("from") : level - 1;
	return from < 1 || from >= level ? level - 1 : from;
}

/** The highest tier unlocked after `from` up to `level`; false when there is none. */
bool LevelUp_TierPassed(int from, int level, char[] name, int nameLen, char[] color, int colorLen)
{
	for (int l = level; l > from; l--)
	{
		if (LevelUp_Tier(l, name, nameLen, color, colorLen))
		{
			return true;
		}
	}
	return false;
}

bool LevelUp_PromotionPassed(int from, int level)
{
	for (int l = level; l > from; l--)
	{
		if (LevelUp_IsPromotion(l))
		{
			return true;
		}
	}
	return false;
}

/** The highest rank sound (g_sRankSounds) reached after `from` up to `level`, -1 for none. */
static int LevelUp_RankPassed(int from, int level)
{
	static const int levels[sizeof(g_sRankSounds)] = { 26, 51, 76, 101, 126, 150 };
	for (int i = sizeof(levels) - 1; i >= 0; i--)
	{
		if (levels[i] > from && levels[i] <= level)
		{
			return i;
		}
	}
	return -1;
}

static int LevelUp_VoiceCount(TFClassType class)
{
	switch (class)
	{
		case TFClass_Scout:
		{
			return 12;
		}
		case TFClass_Soldier, TFClass_Sniper:
		{
			return 13;
		}
		case TFClass_DemoMan, TFClass_Spy:
		{
			return 10;
		}
		case TFClass_Engineer:
		{
			return 14;
		}
		case TFClass_Heavy:
		{
			return 16;
		}
	}
	return 0;
}

static void LevelUp_VoicePath(TFClassType class, int index, char[] out, int maxlen)
{
	char prefix[16];
	switch (class)
	{
		case TFClass_Scout:
		{
			strcopy(prefix, sizeof(prefix), "scout");
		}
		case TFClass_Soldier:
		{
			strcopy(prefix, sizeof(prefix), "soldier");
		}
		case TFClass_DemoMan:
		{
			strcopy(prefix, sizeof(prefix), "demo");
		}
		case TFClass_Spy:
		{
			strcopy(prefix, sizeof(prefix), "spy");
		}
		case TFClass_Engineer:
		{
			strcopy(prefix, sizeof(prefix), "engie");
		}
		case TFClass_Sniper:
		{
			strcopy(prefix, sizeof(prefix), "sniper");
		}
		case TFClass_Heavy:
		{
			strcopy(prefix, sizeof(prefix), "heavy");
		}
	}
	Format(out, maxlen, "vo/compmode/cm_%s_rankup_%02d.mp3", prefix, index);
}

/** A level-up sound for the player, unless they turned `levelUpSounds` off. */
void LevelUp_Sound(int client, const char[] sound)
{
	if (g_bLevelUpSounds[client] && !IsFakeClient(client))
	{
		EmitSoundToClient(client, sound);
	}
}

/**
 * Legacy Client_LevelUp_VO: a random rank-up line of the player's class, heard
 * by everyone with `levelUpSounds` on.
 */
static void LevelUp_PlayVoice(int client)
{
	TFClassType class = TF2_GetPlayerClass(client);
	int count = LevelUp_VoiceCount(class);
	if (count == 0)
	{
		return;
	}
	char sound[PLATFORM_MAX_PATH];
	LevelUp_VoicePath(class, GetRandomInt(1, count), sound, sizeof(sound));
	LevelUp_Sound(client, sound);
	int[] clients = new int[MaxClients];
	int total;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (IsClientInGame(i) && !IsFakeClient(i) && g_bLevelUpSounds[i])
		{
			clients[total++] = i;
		}
	}
	if (total > 0)
	{
		EmitSound(clients, total, sound, client);
	}
}

void LevelUp_OnNotice(int client, JSONObject data)
{
	if (!Economy_IsHuman(client) || data == null)
	{
		return;
	}
	int level = data.GetInt("level");
	if (level > g_iLevel[client])
	{
		g_iLevel[client] = level;
	}
	if (level <= 1)
	{
		return;
	}
	int from = LevelUp_From(data, level);
	char levelText[TITAN_LEVEL_TEXT + 8], formatted[TITAN_LEVEL_TEXT], prefix[512], text[512];
	TitanLevel_Format(level, formatted, sizeof(formatted));
	Format(levelText, sizeof(levelText), "Level %s", formatted);
	Display_Notification(client, "reached", prefix, sizeof(prefix));
	TitanLevel_FormatChat(level, ECON_RARITY_MYTHIC, formatted, sizeof(formatted));
	Format(text, sizeof(text), "%s\x07%sLevel %s", prefix, ECON_RARITY_MYTHIC, formatted);
	Display_ItemMessageAll(text);

	char tier[64], color[16];
	if (g_iRebirths[client] == 0 && LevelUp_TierPassed(from, level, tier, sizeof(tier), color, sizeof(color)))
	{
		Display_Notification(client, "unlocked", prefix, sizeof(prefix));
		Titan_PrintNamed(0, "\x01%s\x07%s%s", prefix, color, tier);
	}

	int mode = g_iLevelUpMode[client];
	if (Display_NotInScore(client) && (mode == 1 || mode == 3))
	{
		SetHudTextParamsEx(-1.0, TITAN_HUD_NEWS_Y, 5.0, { 255, 255, 255, 255 }, { 0, 0, 0, 0 }, 2, 0.1, 0.1, 0.1);
		ShowSyncHudText(client, g_hLevelHud, "UNLOCKED %s", levelText);
	}
	int rank = LevelUp_RankPassed(from, level);
	LevelUp_Sound(client, rank >= 0 ? g_sRankSounds[rank] : LEVELUP_SOUND_DEFAULT);
	LevelUp_PlayVoice(client);
	Natives_FireLevelUp(client, level);
}

/**
 * A bot's level-up, just for show (#55, botlevel.sp): what everyone else sees
 * of a player's level-up (the "has reached" line, a tier line, the class voice
 * line). A bot has no screen, so no HUD, panel or own sound; no forward fires.
 */
void LevelUp_ShowBot(int bot, int level)
{
	char formatted[TITAN_LEVEL_TEXT], prefix[512], text[512];
	Display_Notification(bot, "reached", prefix, sizeof(prefix));
	TitanLevel_FormatChat(level, ECON_RARITY_MYTHIC, formatted, sizeof(formatted));
	Format(text, sizeof(text), "%s\x07%sLevel %s", prefix, ECON_RARITY_MYTHIC, formatted);
	Display_ItemMessageAll(text);
	char tier[64], color[16];
	if (LevelUp_Tier(level, tier, sizeof(tier), color, sizeof(color)))
	{
		Display_Notification(bot, "unlocked", prefix, sizeof(prefix));
		Titan_PrintNamed(0, "\x01%s\x07%s%s", prefix, color, tier);
	}
	LevelUp_PlayVoice(bot);
}

/**
 * `economy.rebirth {count, fromLevel, level, multiplierPct, chests}`: a rebirth
 * confirmed on the website or with !rebirth. Everyone reads the line, the
 * player hears the top rank-up sound and a voice line of their class, and the
 * level values are read again so every HUD shows the new level at once.
 */
void LevelUp_OnRebirth(int client, JSONObject data)
{
	if (!Economy_IsHuman(client) || data == null)
	{
		return;
	}
	int count = data.HasKey("count") ? data.GetInt("count") : g_iRebirths[client] + 1;
	if (count < 1)
	{
		return;
	}
	int pct = data.HasKey("multiplierPct") ? data.GetInt("multiplierPct") : 0;
	if (pct <= 100)
	{
		pct = TITAN_REBIRTH_BOOST_PCT[TitanLevel_RuleIndex(count)];
	}
	g_iRebirths[client] = count;
	g_iRebirthPct[client] = pct;
	g_iRebirthNext[client] = TITAN_REBIRTH_LEVELS[TitanLevel_RuleIndex(count + 1)];
	if (data.HasKey("level") && data.GetInt("level") >= 1)
	{
		g_iLevel[client] = data.GetInt("level");
	}

	char name[TITAN_REBIRTH_NAME], color[8], multiplier[16];
	TitanLevel_RebirthName(count, name, sizeof(name));
	TitanLevel_RebirthColor(count, color, sizeof(color));
	Boosts_Label(pct, multiplier, sizeof(multiplier));
	char playerName[TITAN_CHAT_NAME_BYTES];
	TitanChat_StyledName(client, playerName, sizeof(playerName));
	Titan_PrintNamed(0, "\x01%s was reborn: \x07%s%s\x07FFFFFF, career XP now \x07%s%s", playerName, color, name, ECON_RARITY_MYTHIC, multiplier);

	int mode = g_iLevelUpMode[client];
	if (Display_NotInScore(client) && (mode == 1 || mode == 3))
	{
		SetHudTextParamsEx(-1.0, TITAN_HUD_NEWS_Y, 5.0, { 255, 255, 255, 255 }, { 0, 0, 0, 0 }, 2, 0.1, 0.1, 0.1);
		ShowSyncHudText(client, g_hLevelHud, "REBORN: %s", name);
	}
	LevelUp_Sound(client, g_sRankSounds[sizeof(g_sRankSounds) - 1]);
	LevelUp_PlayVoice(client);
	TitanAPI_RefreshPlayer(client, "profile");
}

/**
 * A season level-up (#914), seen when the `season` section's level rises:
 * "<name> has reached: Season Lvl 7" in the metal of the season level badge.
 * The player reads every one; everyone reads a new metal or prestige star
 * (5, 15, 30, 50, then every 50). Item notifications off hides it, like the
 * level-up line.
 */
void LevelUp_OnSeasonLevel(int client, int season)
{
	if (!Economy_IsHuman(client) || season <= 1)
	{
		return;
	}
	char prefix[512], text[512], metal[8], level[32];
	Display_Notification(client, "reached", prefix, sizeof(prefix));
	TitanLevel_SeasonColor(season, metal, sizeof(metal));
	TitanLevel_SeasonText(season, level, sizeof(level));
	Format(text, sizeof(text), "%s\x07%s%s", prefix, metal, level);
	if (TitanLevel_SeasonMilestone(season))
	{
		Display_ItemMessageAll(text);
	}
	else
	{
		Display_ItemMessage(client, text);
	}
}
