// titan-hud: the level HUD, in the top-left corner unless the player moved it
// (`levelHudX` and `levelHudY`, #120; legacy titan/hud.sp Client_PostThink,
// first half). Setting `levelHud`: 0 off, 1 Level + XP bar,
// 2 Level + XP, 3 XP bar, 4 XP, 5 Level; `levelHudAnimation`: 0 static,
// 1 basic, 2 inverse, 3 matrix; `levelHudPercent` adds the percentage and
// `levelHudTitle` off leaves out the equipped title after the level (#320,
// #945: only a title the player picked shows, never a rank by itself).
// Titan+ players see it in their target HUD colour; after 30 min on the
// server it flashes yellow ("ϟ" supercharge) and orange right after an XP gain.
// The gain ("+N" after the XP, the total of titan-economy's XP message) is
// pushed by titan-economy through TitanHud_AddLevelXp and reset every 3.5 s.
// The level is the shown one with the season level ("Level 12 · Season Lvl 7",
// no R mark since #1916) and the bar counts the XP since the last rebirth
// (include/titan/level.inc).

// native void TitanHud_AddLevelXp(int client, int milliXp);
public any Native_AddLevelXp(Handle plugin, int numParams)
{
	int client = GetNativeCell(1);
	int milli = GetNativeCell(2);
	g_bLiveXp = true;
	if (milli <= 0 || client <= 0 || client > MaxClients || !IsClientInGame(client) || IsFakeClient(client))
	{
		return 0;
	}
	g_Cache[client].lastXpMilli += milli;
	return 0;
}

/** XP x 1000 gained since the last reset: titan-economy's live gain, else profile score jumps. */
int Level_GainMilli(int client)
{
	if (g_Cache[client].lastXpMilli > 0)
	{
		return g_Cache[client].lastXpMilli;
	}
	return g_Cache[client].lastXp * 1000;
}

/** " +N" like titan-economy's Display_Xp: three decimals under 1 XP, else whole XP. */
void Level_FormatGain(int milli, char[] out, int maxlen)
{
	out[0] = '\0';
	if (milli <= 0)
	{
		return;
	}
	if (milli < 1000)
	{
		Format(out, maxlen, " +0.%03d", milli); // integer digits, as Display_Xp
		return;
	}
	char gain[16];
	Titan_FormatNumber(milli / 1000, gain, sizeof(gain));
	Format(out, maxlen, " +%s", gain);
}

/** Game modes without the level HUD (legacy checks in Client_PostThink). */
bool Level_Hidden(int client)
{
	if (Hud_MapContains("mvm_ma_") || Hud_ServerTypeContains("SCP") || Hud_ServerTypeContains("Boss Fight")
		|| Hud_MapContains("warioware_") || Hud_MapContains("tf2ware") || Hud_MapContains("rp_"))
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
		if (Hud_IsHuman(client) && IsPlayerAlive(client))
		{
			Logo_Draw(client);
		}
		if (g_bJustSpawned[client] && GetGameTime() - g_flSpawnedAt[client] >= JUST_SPAWNED)
		{
			g_bJustSpawned[client] = false;
		}
	}
	return Plugin_Continue;
}

// native void TitanHud_SetLevelPlace(int client, int x, int y);
public any Native_SetLevelPlace(Handle plugin, int numParams)
{
	int client = GetNativeCell(1);
	if (client > 0 && client <= MaxClients)
	{
		g_Cache[client].levelHudX = GetNativeCell(2);
		g_Cache[client].levelHudY = GetNativeCell(3);
	}
	return 0;
}

/** A percent of the screen as SetHudTextParams takes it: 0.0 to 1.0. */
float Level_Fraction(int percent)
{
	if (percent < 0)
	{
		return 0.0;
	}
	return percent > 100 ? 1.0 : float(percent) / 100.0;
}

void Level_SetParams(int client)
{
	float x = Level_Fraction(g_Cache[client].levelHudX);
	float y = Level_Fraction(g_Cache[client].levelHudY);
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
				SetHudTextParams(x, y, 1.1, fg[0], fg[1], fg[2], 255);
				isStatic = true;
			}
		}
		float time = TitanSupercharge_Seconds(GetClientTime(client), g_Cache[client].carried);
		if (time >= SUPERCHARGE_TIME && RoundFloat(time / 60.0) % 2 == 0)
		{
			fg[0] = 247;
			fg[1] = 247;
			fg[2] = 3;
			if (animation == 0)
			{
				SetHudTextParams(x, y, 1.1, 247, 247, 3, 255);
			}
			isStatic = true;
		}
		if (Level_GainMilli(client) > 0)
		{
			fg[0] = 255;
			fg[1] = 200;
			fg[2] = 50;
			if (animation == 0)
			{
				SetHudTextParams(x, y, 1.1, 50, 200, 50, 255);
			}
			isStatic = true;
		}
	}
	if (animation == 1)
	{
		SetHudTextParamsEx(x, y, 1.1, fg, fx, 2, 0.2, 0.02, 0.02);
	}
	else if (animation > 1)
	{
		SetHudTextParamsEx(x, y, 1.1, fx, fg, 2, 0.2, 0.02, 0.02);
	}
	else if (!isStatic)
	{
		SetHudTextParams(x, y, 1.1, 255, 255, 255, 255);
	}
}

void Level_Draw(int client)
{
	Level_SetParams(client);

	int current, span;
	TitanLevel_Progress(TitanLevel_ShownXp(g_Cache[client].score, g_Cache[client].spentXp), current, span);
	float part = 100.0 * float(current) / float(span);

	char currentText[16], spanText[16], levelText[TITAN_LEVEL_TEXT];
	Titan_FormatNumber(current, currentText, sizeof(currentText));
	Titan_FormatNumber(span, spanText, sizeof(spanText));
	TitanLevel_Format(g_Cache[client].level, levelText, sizeof(levelText), _, g_Cache[client].season);

	char afk[72], afkLine[80];
	Hud_FormatAfk(client, afk, sizeof(afk));
	Format(afkLine, sizeof(afkLine), "\n \n%s", afk);

	char supercharged[8];
	if (TitanSupercharge_Seconds(GetClientTime(client), g_Cache[client].carried) >= SUPERCHARGE_TIME)
	{
		strcopy(supercharged, sizeof(supercharged), "ϟ ");
	}

	char lastXp[32];
	Level_FormatGain(Level_GainMilli(client), lastXp, sizeof(lastXp));

	char title[72];
	if (g_Cache[client].levelHudTitle)
	{
		Format(title, sizeof(title), " %s", g_Cache[client].ranks);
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
			Format(line, sizeof(line), "%s%s%s %s", supercharged, bar, lastXp, spanText);
		}
		if (mode == 1)
		{
			ShowSyncHudText(client, g_hLevelHud[client], "Level %s%s\n%s%s", levelText, title, line, afkLine);
		}
		else
		{
			ShowSyncHudText(client, g_hLevelHud[client], "%s%s", line, afkLine);
		}
	}
	else if (mode == 2)
	{
		ShowSyncHudText(client, g_hLevelHud[client], "Level %s%s\n%s%s/%s%s%s%s", levelText, title, supercharged,
			currentText, spanText, lastXp, percent, afkLine);
	}
	else if (mode == 4)
	{
		ShowSyncHudText(client, g_hLevelHud[client], "%s%s/%s%s%s%s", supercharged, currentText, spanText, lastXp, percent, afkLine);
	}
	else if (mode == 5)
	{
		ShowSyncHudText(client, g_hLevelHud[client], "Level %s%s%s", levelText, title, afkLine);
	}
}
