// Level-ups (legacy Client_LevelUp / Client_DropChest / Client_LevelUp_VO):
// the server detects the level-up while applying XP (reward kernel) and
// grants the rewards; this module presents them from the notices
// `economy.levelUp {from, level}` and `economy.levelReward {level, cents,
// chest, items}`: announcement, tier unlocks, panel, sounds and voice lines.

Handle g_hLevelHud;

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

/** Legacy Client_LevelUp_VO: a random rank-up line of the player's class, heard by everyone. */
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
	EmitSoundToClient(client, sound);
	EmitSoundToAll(sound, client);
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
	char levelText[32], formatted[16], prefix[96], text[192];
	Titan_FormatNumber(level, formatted, sizeof(formatted));
	Format(levelText, sizeof(levelText), "Level %s", formatted);
	Display_Notification(client, "reached", prefix, sizeof(prefix));
	Format(text, sizeof(text), "%s\x07%s%s", prefix, ECON_RARITY_MYTHIC, levelText);
	Display_ItemMessageAll(text);

	char tier[64], color[16];
	if (LevelUp_Tier(level, tier, sizeof(tier), color, sizeof(color)))
	{
		Display_Notification(client, "unlocked", prefix, sizeof(prefix));
		PrintToChatAll("\x01%s\x07%s%s", prefix, color, tier);
	}

	int mode = g_iLevelUpMode[client];
	if (Display_NotInScore(client) && (mode == 1 || mode == 3))
	{
		SetHudTextParamsEx(-1.0, 0.2, 5.0, { 255, 255, 255, 255 }, { 0, 0, 0, 0 }, 2, 0.1, 0.1, 0.1);
		ShowSyncHudText(client, g_hLevelHud, "UNLOCKED %s", levelText);
	}
	int rank = -1;
	switch (level)
	{
		case 26:
		{
			rank = 0;
		}
		case 51:
		{
			rank = 1;
		}
		case 76:
		{
			rank = 2;
		}
		case 101:
		{
			rank = 3;
		}
		case 126:
		{
			rank = 4;
		}
		case 150:
		{
			rank = 5;
		}
	}
	EmitSoundToClient(client, rank >= 0 ? g_sRankSounds[rank] : LEVELUP_SOUND_DEFAULT);
	LevelUp_PlayVoice(client);
	Natives_FireLevelUp(client, level);
}

void LevelUp_OnReward(int client, JSONObject data)
{
	if (!Economy_IsHuman(client) || data == null)
	{
		return;
	}
	int level = data.GetInt("level");
	int cents = data.GetInt("cents");
	char chest[32], credits[32], prefix[96], text[192];
	data.GetString("chest", chest, sizeof(chest));
	Titan_FormatCredits(cents, credits, sizeof(credits));

	Display_Notification(client, "earned", prefix, sizeof(prefix));
	Format(text, sizeof(text), "%s\x07%s%s", prefix, ECON_RARITY_MYTHIC, credits);
	Display_ItemMessage(client, text);
	PrintHintText(client, "Reward Earned: %s Chest", chest);

	int mode = g_iLevelUpMode[client];
	if (mode != 1 && mode != 2)
	{
		return;
	}
	Panel panel = new Panel();
	panel.SetTitle(LevelUp_IsPromotion(level) ? "PROMOTION\n \n" : "Level Up\n \n");
	char line[192], formatted[16];
	Titan_FormatNumber(level, formatted, sizeof(formatted));
	Format(line, sizeof(line), "You have reached\nLevel %s!\n \nYou have earned:", formatted);
	panel.DrawText(line);
	char tier[64], color[16];
	if (LevelUp_Tier(level, tier, sizeof(tier), color, sizeof(color)))
	{
		panel.DrawText("Unlocked:");
		Format(line, sizeof(line), " ⤷ %s", tier);
		panel.DrawText(line);
	}
	Format(line, sizeof(line), " ⤷ %s Chest", chest);
	panel.DrawText(line);
	Format(line, sizeof(line), " ⤷ %s\n \n", credits);
	panel.DrawText(line);
	panel.DrawItem("Continue", ITEMDRAW_CONTROL);
	panel.Send(client, Titan_MenuHandler_Close, MENU_TIME_FOREVER);
	delete panel;
	EmitSoundToClient(client, LEVELUP_SOUND_PANEL);
}
