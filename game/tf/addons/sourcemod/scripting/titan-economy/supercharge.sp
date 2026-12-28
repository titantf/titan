// Supercharge announcements (legacy titan/progression/supercharge.sp): the
// XP bonus for long play is applied server-side, and goes along to the next
// server (#319); this only tells the player when a tier unlocks, or that it
// came along.

/** Seconds after the connect before the first look: the profile is on its way until then. */
#define SUPER_SETTLE 30.0
/** A first look later than this is a map change or a plugin reload, not a join. */
#define SUPER_JOINED 90.0

static const char g_sSuperLabel[SUPERCHARGE_TIERS][] = { "1.25X", "1.5X", "2X", "4X", "6X", "8X" };
static const char g_sSuperRarity[SUPERCHARGE_TIERS][] = { "Legendary", "Legendary", "Mythic", "Mythic", "Exotic", "Titanium" };
static const char g_sSuperDuration[SUPERCHARGE_TIERS][] = { "30 minutes", "1 hour", "2 hours", "3 hours", "4 hours", "6 hours" };

void Supercharge_OnMapStart()
{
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
		float connected = GetClientTime(client);
		if (connected < SUPER_SETTLE || !g_bLoaded[client])
		{
			continue;
		}
		int tier = Boosts_SuperchargeTier(client);
		int told = g_iSuperTold[client];
		g_iSuperTold[client] = tier;
		if (told != SUPER_NOT_LOOKED)
		{
			if (tier > told)
			{
				Supercharge_Announce(client, tier);
			}
		}
		else if (tier >= 0 && g_iSuperCarried[client] > 0 && connected < SUPER_JOINED)
		{
			Titan_PrintPlain(client, "\x07ADFF2FYour %s Supercharge XP came with you to this server.", g_sSuperLabel[tier]);
		}
	}
	return Plugin_Continue;
}

void Supercharge_Announce(int client, int tier)
{
	if (tier == SUPERCHARGE_TIERS - 1)
	{
		Titan_PrintPlain(client, "\x07ADFF2FYou have unlocked the final %s Supercharge XP for playing more than %s on Titan servers.", g_sSuperLabel[tier], g_sSuperDuration[tier]);
	}
	else
	{
		Titan_PrintPlain(client, "\x07ADFF2FYou have unlocked %s Supercharge XP for playing more than %s on Titan servers.", g_sSuperLabel[tier], g_sSuperDuration[tier]);
		Titan_PrintPlain(client, "\x07E0DA66The next supercharge level unlocks at %s which multiplies at %s.", g_sSuperDuration[tier + 1], g_sSuperLabel[tier + 1]);
	}
	char color[16], text[512], prefix[512];
	Display_RarityColor(g_sSuperRarity[tier], color, sizeof(color));
	Display_Notification(client, "unlocked", prefix, sizeof(prefix));
	Format(text, sizeof(text), "%s\x07%s%s Supercharge XP", prefix, color, g_sSuperLabel[tier]);
	Display_ItemMessage(client, text);
	int mode = g_iLevelUpMode[client];
	if (Display_NotInScore(client) && (mode == 1 || mode == 3))
	{
		Format(text, sizeof(text), "UNLOCKED %s Supercharge XP", g_sSuperLabel[tier]);
		TitanNews_Show(client, { 247, 247, 3, 255 }, text);
	}
}
