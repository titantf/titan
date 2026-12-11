// titan-seasonal: game-mode glue (legacy titan/gamemode/{sf2,ff2,ma}.sp and the
// SF2 XP of titan/event.sp):
// - Slender Fortress: every page collected gives every RED human 20 base XP
//   (`xp:pageCollected`), escaping gives 50 (`xp:escaped`), through
//   titan-economy; the boss pack vote runs 5 min into the map. Law progress
//   `sf_finditem` / `sf_escape` is titan-law's own SF2 hook;
// - Freak Fortress 2: a bot boss is renamed after its boss at round start;
// - Machine Attacks: the premium upgrades HUD tip at every wave and the crash
//   warning on episodes 13+.
// The FF2 include does not compile on SourceMod 1.12, so its three natives are
// declared here (optional, library "freak_fortress_2").

#define SF2_PAGE_MILLI_XP   20000
#define SF2_ESCAPE_MILLI_XP 50000

native bool FF2_IsFF2Enabled();
native int FF2_GetBossUserId(int boss = 0);
native bool FF2_GetBossSpecial(int boss = 0, char[] buffer, int bufferLength, int bossMeaning = 0);

void Gamemodes_MarkOptional()
{
	MarkNativeAsOptional("FF2_IsFF2Enabled");
	MarkNativeAsOptional("FF2_GetBossUserId");
	MarkNativeAsOptional("FF2_GetBossSpecial");
}

void Gamemodes_Init()
{
	HookEvent("arena_round_start", Event_FF2RoundStart);
	HookEvent("mvm_begin_wave", Event_MachineAttacksWave);
}

void Gamemodes_OnMapStart()
{
	if (Seasonal_IsSF2())
	{
		CreateTimer(300.0, Timer_SF2BossPackVote, _, TIMER_FLAG_NO_MAPCHANGE);
	}
}

public Action Timer_SF2BossPackVote(Handle timer)
{
	if (Seasonal_IsSF2())
	{
		ServerCommand("sm_sf2_bosspack_vote");
	}
	return Plugin_Stop;
}

/** SF2 forward (legacy SF2_OnClientCollectPage in titan/event.sp). */
public void SF2_OnClientCollectPage(int pageEnt, int collector)
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Seasonal_IsHuman(client) && GetClientTeam(client) == view_as<int>(TFTeam_Red))
		{
			Seasonal_AwardXP(client, SF2_PAGE_MILLI_XP, "pageCollected");
		}
	}
}

/** SF2 forward (legacy SF2_OnClientEscape in titan/event.sp). */
public void SF2_OnClientEscape(int client)
{
	if (Seasonal_IsHuman(client) && GetClientTeam(client) == view_as<int>(TFTeam_Red))
	{
		Seasonal_AwardXP(client, SF2_ESCAPE_MILLI_XP, "escaped");
	}
}

public void Event_FF2RoundStart(Event event, const char[] name, bool dontBroadcast)
{
	if (!Seasonal_ServerTypeContains("Freak Fortress") || !LibraryExists("freak_fortress_2") || !FF2_IsFF2Enabled())
	{
		return;
	}
	int boss = GetClientOfUserId(FF2_GetBossUserId(0));
	if (boss <= 0 || !IsClientInGame(boss) || !IsFakeClient(boss))
	{
		return;
	}
	char special[MAX_NAME_LENGTH];
	if (FF2_GetBossSpecial(0, special, sizeof(special)))
	{
		SetClientInfo(boss, "name", special);
	}
}

public void Event_MachineAttacksWave(Event event, const char[] name, bool dontBroadcast)
{
	if (!Seasonal_IsMachineAttacks())
	{
		return;
	}
	PrintToChatAll("%sInstall the premium upgrades hud to get free access to more upgrades. Type \x0799CCFF/pu\x01 into chat to download and install it from our website.", SEASONAL_TAG);
	if (Seasonal_MapContains("mvm_ma_ep13_") || Seasonal_MapContains("mvm_ma_ep14_") || Seasonal_MapContains("mvm_ma_ep15_")
		|| Seasonal_MapContains("mvm_ma_ep16_") || Seasonal_MapContains("mvm_ma_ep16b_"))
	{
		PrintToChatAll("%sWarning: Due to their poor map optimizations, Episodes 13 and up are known to crash the server and/or players.", SEASONAL_TAG);
	}
}
