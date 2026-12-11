// titan-hud: the target HUD under the crosshair (legacy titan/hud.sp
// Client_PostThink, second half). Shows level, ranks, status, badge and AFK
// time of the teammate you aim at (anyone in SF2 / dodgeball / jailbreak),
// of the player you spectate, or yourself for 5 s after spawning when
// `targetHudSpawn` is on. A disguised spy shows the disguise target. Titan+
// targets are drawn in their target HUD colour.

bool Target_AnyTeam()
{
	return Hud_IsSF2() || Hud_ServerTypeContains("Dodgeball") || Hud_ServerTypeContains("Jailbreak");
}

int Target_Find(int client)
{
	int target;
	if (!IsPlayerAlive(client))
	{
		target = GetEntPropEnt(client, Prop_Send, "m_hObserverTarget");
	}
	else if (g_bJustSpawned[client] && g_Cache[client].targetHudSpawn)
	{
		target = client;
	}
	else
	{
		target = GetClientAimTarget(client, true);
	}
	if (target > 0 && target <= MaxClients && IsClientInGame(target) && TF2_IsPlayerInCondition(target, TFCond_Disguised))
	{
		target = GetEntPropEnt(target, Prop_Send, "m_hDisguiseTarget");
	}
	return target;
}

bool Target_IsInvisible(int target)
{
	return TF2_IsPlayerInCondition(target, TFCond_Cloaked) || TF2_IsPlayerInCondition(target, TFCond_Stealthed);
}

public Action Timer_TargetHud(Handle timer)
{
	bool botMode = Hud_IsBotMode();
	bool anyTeam = Target_AnyTeam();
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!Hud_IsHuman(client) || !g_Cache[client].targetHud || !Hud_NotInScore(client)
			|| Hud_MapContains("mvm_ma_") || Hud_ServerTypeContains("SCP") || Hud_ServerTypeContains("Boss Fight")
			|| Hud_MapContains("warioware_") || Hud_MapContains("tf2ware2_"))
		{
			continue;
		}
		int target = Target_Find(client);
		g_iTarget[client] = target;
		if (botMode || target <= 0 || target > MaxClients || !Hud_IsHuman(target) || !IsPlayerAlive(target)
			|| !g_Cache[target].loaded || Target_IsInvisible(target))
		{
			continue;
		}
		if (!(anyTeam || GetClientTeam(target) == GetClientTeam(client) || TF2_IsPlayerInCondition(target, TFCond_Disguised)))
		{
			continue;
		}
		Target_Draw(client, target);
	}
	return Plugin_Continue;
}

void Target_Draw(int client, int target)
{
	if (g_Cache[target].plus && g_Cache[target].hudColor)
	{
		SetHudTextParams(-1.0, 0.57, 3.1, g_Cache[target].hudR, g_Cache[target].hudG, g_Cache[target].hudB, 255);
	}
	else
	{
		SetHudTextParams(-1.0, 0.57, 3.1, 255, 255, 255, 255);
	}
	char level[16];
	Titan_FormatNumber(g_Cache[target].level, level, sizeof(level));
	char badge[128];
	if (g_Cache[target].badge[0] != '\0')
	{
		Format(badge, sizeof(badge), " \nBadge: %s", g_Cache[target].badge);
	}
	char afk[72], afkLine[80];
	Hud_FormatAfk(target, afk, sizeof(afk));
	if (afk[0] != '\0')
	{
		Format(afkLine, sizeof(afkLine), "%s%s", badge[0] == '\0' ? " \n" : "", afk);
	}
	ShowSyncHudText(client, g_hTargetHud[client], "Level %s %s\n%s\n%s\n%s", level, g_Cache[target].ranks,
		g_Cache[target].status, badge, afkLine);
	Cards_DrawTitle(client, target);
}
