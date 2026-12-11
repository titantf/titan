// titan-hud: the level HUD in the top-left corner (legacy titan/hud.sp
// Client_PostThink, first half). Setting `levelHud`: 0 off, 1 Level + XP bar,
// 2 Level + XP, 3 XP bar, 4 XP, 5 Level; `levelHudAnimation`: 0 static,
// 1 basic, 2 inverse, 3 matrix; `levelHudPercent` adds the percentage.
// Titan+ players see it in their target HUD colour; after 30 min on the
// server it flashes yellow ("ϟ" supercharge) and orange right after an XP gain.

/** Game modes without the level HUD (legacy checks in Client_PostThink). */
bool Level_Hidden(int client)
{
	if (Hud_MapContains("mvm_ma_") || Hud_ServerTypeContains("SCP") || Hud_ServerTypeContains("Boss Fight")
		|| Hud_MapContains("warioware_") || Hud_MapContains("tf2ware2_") || Hud_MapContains("rp_"))
	{
		return true;
	}
	return Hud_IsSF2() && GetClientTeam(client) == view_as<int>(TFTeam_Red);
}

public Action Timer_LevelHud(Handle timer)
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Hud_IsHuman(client) && g_Cache[client].loaded && IsPlayerAlive(client)
			&& g_Cache[client].levelHud > 0 && Hud_NotInScore(client) && !Level_Hidden(client))
		{
			Level_Draw(client);
		}
		if (g_bJustSpawned[client] && GetGameTime() - g_flSpawnedAt[client] >= JUST_SPAWNED)
		{
			g_bJustSpawned[client] = false;
		}
	}
	return Plugin_Continue;
}

void Level_SetParams(int client)
{
	int fg[4] = { 255, 255, 255, 255 };
	int fx[4] = { 255, 255, 255, 255 };
	int animation = g_Cache[client].levelHudAnimation;
	if (animation == 3)
	{
		fx[0] = 0;
		fx[1] = 0;
		fx[2] = 0;
	}
	bool isStatic = false;
	if (g_Cache[client].plus)
	{
		if (g_Cache[client].hudColor)
		{
			fg[0] = g_Cache[client].hudR;
			fg[1] = g_Cache[client].hudG;
			fg[2] = g_Cache[client].hudB;
			if (animation == 0)
			{
				SetHudTextParams(0.03, 0.03, 1.1, fg[0], fg[1], fg[2], 255);
				isStatic = true;
			}
		}
		float time = GetClientTime(client);
		if (time >= SUPERCHARGE_TIME && RoundFloat(time / 60.0) % 2 == 0)
		{
			fg[0] = 247;
			fg[1] = 247;
			fg[2] = 3;
			if (animation == 0)
			{
				SetHudTextParams(0.03, 0.03, 1.1, 247, 247, 3, 255);
			}
			isStatic = true;
		}
		if (g_Cache[client].lastXp > 0)
		{
			fg[0] = 255;
			fg[1] = 200;
			fg[2] = 50;
			if (animation == 0)
			{
				SetHudTextParams(0.03, 0.03, 1.1, 50, 200, 50, 255);
			}
			isStatic = true;
		}
	}
	if (animation == 1)
	{
		SetHudTextParamsEx(0.03, 0.03, 1.1, fg, fx, 2, 0.2, 0.02, 0.02);
	}
	else if (animation > 1)
	{
		SetHudTextParamsEx(0.03, 0.03, 1.1, fx, fg, 2, 0.2, 0.02, 0.02);
	}
	else if (!isStatic)
	{
		SetHudTextParams(0.03, 0.03, 1.1, 255, 255, 255, 255);
	}
}

void Level_Draw(int client)
{
	Level_SetParams(client);

	int current, span;
	Hud_Progression(g_Cache[client].score, current, span);
	float part = 100.0 * float(current) / float(span);

	char currentText[16], spanText[16], levelText[16];
	Titan_FormatNumber(current, currentText, sizeof(currentText));
	Titan_FormatNumber(span, spanText, sizeof(spanText));
	Titan_FormatNumber(g_Cache[client].level, levelText, sizeof(levelText));

	char afk[72], afkLine[80];
	Hud_FormatAfk(client, afk, sizeof(afk));
	Format(afkLine, sizeof(afkLine), "\n \n%s", afk);

	char supercharged[8];
	if (GetClientTime(client) >= SUPERCHARGE_TIME)
	{
		strcopy(supercharged, sizeof(supercharged), "ϟ ");
	}

	char lastXp[32];
	if (g_Cache[client].lastXp > 0)
	{
		char gain[16];
		Titan_FormatNumber(g_Cache[client].lastXp, gain, sizeof(gain));
		Format(lastXp, sizeof(lastXp), " +%s", gain);
	}

	char percent[16];
	if (g_Cache[client].levelHudPercent)
	{
		Format(percent, sizeof(percent), " (%02.1f%%)", part);
	}

	int mode = g_Cache[client].levelHud;
	if (mode == 1 || mode == 3)
	{
		char bar[256];
		Level_FormatBar(currentText, part, bar, sizeof(bar));
		char line[320];
		if (g_Cache[client].levelHudPercent)
		{
			Format(line, sizeof(line), "%s%s %s%s%s", supercharged, bar, spanText, lastXp, percent);
		}
		else
		{
			Format(line, sizeof(line), "%s%s%s %s%s", supercharged, bar, lastXp, spanText, afkLine);
		}
		if (mode == 1)
		{
			ShowSyncHudText(client, g_hLevelHud[client], "Level %s %s\n%s%s", levelText, g_Cache[client].ranks, line, afkLine);
		}
		else
		{
			ShowSyncHudText(client, g_hLevelHud[client], "%s%s", line, afkLine);
		}
	}
	else if (mode == 2)
	{
		ShowSyncHudText(client, g_hLevelHud[client], "Level %s %s\n%s%s/%s%s%s%s", levelText, g_Cache[client].ranks, supercharged,
			currentText, spanText, lastXp, percent, afkLine);
	}
	else if (mode == 4)
	{
		ShowSyncHudText(client, g_hLevelHud[client], "%s%s/%s%s%s%s", supercharged, currentText, spanText, lastXp, percent, afkLine);
	}
	else if (mode == 5)
	{
		ShowSyncHudText(client, g_hLogoHud[client], "Level %s %s%s", levelText, g_Cache[client].ranks, afkLine);
	}
}
