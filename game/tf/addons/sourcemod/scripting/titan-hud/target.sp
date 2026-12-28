// titan-hud: the target HUD, centred under the crosshair and above the meters
// (#1615; places and lines are in target-pure.sp) (legacy titan/hud.sp
// Client_PostThink, second half). Shows level and season level, ranks, the
// admin XP rank of staff (with the level when the viewer is staff, admin flag
// `b` / override `sm_adminlevel`, #1164), status, badge and AFK time of the
// teammate you aim at (anyone in SF2 / dodgeball / jailbreak),
// of the player you spectate, or yourself for 5 s after spawning when
// `targetHudSpawn` is on. Enemies read the disguise target on a disguised Spy. Titan+
// targets are drawn in their target HUD colour and opacity (RRGGBBAA), and the
// status they picked (!hudstatus, #372) stands in the place of the worn title.

bool Target_AnyTeam()
{
	return Hud_IsSF2() || Hud_ServerTypeContains("Dodgeball") || Hud_ServerTypeContains("Jailbreak");
}

/** Whose lines `client` reads; `aimed` is the player they look at, another one when that is a disguised Spy. */
int Target_Find(int client, int &aimed)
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
	aimed = target;
	if (target > 0 && target <= MaxClients && IsClientInGame(target) && TF2_IsPlayerInCondition(target, TFCond_Disguised)
		&& Titan_SeesDisguise(GetClientTeam(target), GetClientTeam(client)))
	{
		target = GetEntPropEnt(target, Prop_Send, "m_hDisguiseTarget");
	}
	return target;
}

bool Target_IsInvisible(int target)
{
	return TF2_IsPlayerInCondition(target, TFCond_Cloaked) || TF2_IsPlayerInCondition(target, TFCond_Stealthed);
}

/**
 * The Slender round "Single Player" (`alone`) hides the players in the round from each
 * other, but the aim trace still finds them: no text for who `client` cannot see (#3723).
 */
static bool Target_Unseen(bool alone, int client, int aimed)
{
	return alone && aimed != client && TitanSlender_Unseen(!SF2_IsClientEliminated(aimed), !SF2_IsClientEliminated(client), SF2_DidClientEscape(client));
}

public Action Timer_TargetHud(Handle timer)
{
	bool botMode = Hud_IsBotMode();
	bool anyTeam = Target_AnyTeam();
	bool alone = TitanSlender_SinglePlayer();
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!Hud_IsHuman(client) || !g_Cache[client].targetHud || !Hud_NotInScore(client)
			|| Hud_MapContains("mvm_ma_") || Hud_ServerTypeContains("SCP") || Hud_ServerTypeContains("Boss Fight")
			|| Hud_MapContains("warioware_") || Hud_MapContains("tf2ware"))
		{
			continue;
		}
		int aimed;
		int target = Target_Find(client, aimed);
		g_iTarget[client] = target;
		if (botMode || target <= 0 || target > MaxClients || !Hud_IsHuman(target) || !g_Cache[target].loaded
			// Of a disguised Spy, not of who they copy (#3946): that one may be dead or cloaked elsewhere.
			|| !IsPlayerAlive(aimed) || Target_IsInvisible(aimed)
			|| Target_Unseen(alone, client, aimed))
		{
			continue;
		}
		if (!(anyTeam || GetClientTeam(target) == GetClientTeam(client) || TF2_IsPlayerInCondition(target, TFCond_Disguised)))
		{
			continue;
		}
		Target_Draw(client, target, aimed);
	}
	return Plugin_Continue;
}

/** The aim text (#1615): one centred block, lower when a Hud Title stands above it. The title over the head of `aimed` is left out. */
void Target_Draw(int client, int target, int aimed)
{
	bool titled = Cards_HasTitle(client, target);
	char level[TITAN_LEVEL_TEXT], ranks[64], afk[72], lines[TARGET_TEXT_LEN];
	TitanLevel_Format(g_Cache[target].level, level, sizeof(level), _, g_Cache[target].season);
	if (g_Cache[target].plus && g_Cache[target].hudStatus[0] != '\0')
	{
		strcopy(ranks, sizeof(ranks), g_Cache[target].hudStatus);
	}
	else if (!Overhead_ShowsTo(aimed, client, g_Cache[target].ranks) && !(titled && Cards_TitleIs(target, g_Cache[target].ranks)))
	{
		strcopy(ranks, sizeof(ranks), g_Cache[target].ranks);
	}
	if (target == aimed) // a Spy who walks does not read "AFK"
	{
		Hud_FormatAfk(target, afk, sizeof(afk));
	}
	Target_Lines(level, ranks, g_Cache[target].status, g_Cache[target].badge, afk, lines, sizeof(lines));
	float y = titled ? TARGET_HUD_Y_LOW : TARGET_HUD_Y;
	if (g_Cache[target].plus && g_Cache[target].hudColor)
	{
		SetHudTextParams(-1.0, y, 3.1, g_Cache[target].hudR, g_Cache[target].hudG, g_Cache[target].hudB, g_Cache[target].hudA);
	}
	else
	{
		SetHudTextParams(-1.0, y, 3.1, TARGET_GREY, TARGET_GREY, TARGET_GREY, 255);
	}
	ShowSyncHudText(client, g_hTargetHud[client], "%s", lines);
	Cards_DrawTitle(client, target);
}

/** New map: one log line with the place and size limits of the aim text. */
void Target_OnMapStart()
{
	LogMessage("Aim text: centred at height %.3f, or %.3f under a Hud Title at %.3f, at most %d lines of %d characters (%d on the last), an empty line before the badge",
		TARGET_HUD_Y, TARGET_HUD_Y_LOW, TITLE_HUD_Y, TARGET_LINES, TARGET_WIDTH, TARGET_WIDTH_LAST);
}
