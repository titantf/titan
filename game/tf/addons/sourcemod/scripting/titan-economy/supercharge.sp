// Supercharge announcements (legacy titan/progression/supercharge.sp): the
// XP bonus for long sessions is applied server-side from the session's start;
// this only tells the player when a tier unlocks.

Handle g_hSuperHud;

static const char g_sSuperLabel[SUPERCHARGE_TIERS][] = { "1.25X", "1.5X", "2X", "4X", "6X", "8X" };
static const char g_sSuperRarity[SUPERCHARGE_TIERS][] = { "Legendary", "Legendary", "Mythic", "Mythic", "Exotic", "Titanium" };
static const char g_sSuperDuration[SUPERCHARGE_TIERS][] = { "30 minutes", "1 hour", "2 hours", "3 hours", "4 hours", "6 hours" };

void Supercharge_OnMapStart()
{
	if (g_hSuperHud == null)
	{
		g_hSuperHud = CreateHudSynchronizer();
	}
	CreateTimer(1.0, Timer_Supercharge, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
}

public Action Timer_Supercharge(Handle timer)
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!Economy_IsHuman(client))
		{
			continue;
		}
		int seconds = RoundFloat(GetClientTime(client));
		for (int tier = 0; tier < SUPERCHARGE_TIERS; tier++)
		{
			if (seconds == g_iSuperSeconds[tier])
			{
				Supercharge_Announce(client, tier);
				break;
			}
		}
	}
	return Plugin_Continue;
}

void Supercharge_Announce(int client, int tier)
{
	if (tier == SUPERCHARGE_TIERS - 1)
	{
		Titan_PrintToChat(client, "\x07ADFF2FYou have unlocked the final %s Supercharge XP for playing more than %s on the server.", g_sSuperLabel[tier], g_sSuperDuration[tier]);
	}
	else
	{
		Titan_PrintToChat(client, "\x07ADFF2FYou have unlocked %s Supercharge XP for playing more than %s on the server.", g_sSuperLabel[tier], g_sSuperDuration[tier]);
		Titan_PrintToChat(client, "\x07FFF4A3The next supercharge level unlocks at %s which multiplies at %s.", g_sSuperDuration[tier + 1], g_sSuperLabel[tier + 1]);
	}
	char color[16], text[160], prefix[96];
	Display_RarityColor(g_sSuperRarity[tier], color, sizeof(color));
	Display_Notification(client, "unlocked", prefix, sizeof(prefix));
	Format(text, sizeof(text), "%s\x07%s%s Supercharge XP", prefix, color, g_sSuperLabel[tier]);
	Display_ItemMessage(client, text);
	int mode = g_iLevelUpMode[client];
	if (Display_NotInScore(client) && (mode == 1 || mode == 3))
	{
		SetHudTextParamsEx(-1.0, 0.2, 5.0, { 247, 247, 3, 255 }, { 0, 0, 0, 0 }, 2, 0.1, 0.1, 0.1);
		ShowSyncHudText(client, g_hSuperHud, "UNLOCKED %s Supercharge XP", g_sSuperLabel[tier]);
	}
}
