// titan-consumables: the Reanimator (legacy consumable/reanimate.sp and the
// round-start reset of consumable.sp). The target is chosen BEFORE the
// consume is emitted (legacy consumed first and lost the item when the menu
// was closed); the respawn timer starts when `store.consume` is applied.
// Delay by rarity: Rare 120 s, Epic 10 s, Legendary 4 s, Titanium 2 s.
// FF2 / VSH / Dodgeball: 5 reanimations per round and one per player.

#define SOUND_REANIMATED "Titan2.1/Content/Items/1/4.mp3"

int g_iReanimators;                          // reanimations this round (boss modes)
int g_iReanimatorUsed[MAXPLAYERS + 1];       // used by this player this round
float g_flReanimateTime[MAXPLAYERS + 1];     // seconds left (HUD)
Handle g_hReanimateTimer[MAXPLAYERS + 1];
Handle g_hReanimateHud;

void Reanimate_Init()
{
	g_hReanimateHud = CreateHudSynchronizer();
}

void Reanimate_OnMapStart()
{
	PrecacheSound(SOUND_REANIMATED, true);
	g_iReanimators = 0;
	for (int i = 1; i <= MaxClients; i++)
	{
		g_hReanimateTimer[i] = null;
		g_flReanimateTime[i] = 0.0;
		g_iReanimatorUsed[i] = 0;
	}
	CreateTimer(0.1, Timer_ReanimateHud, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
}

void Reanimate_ResetClient(int client)
{
	Titan_ClearTimer(g_hReanimateTimer[client]);
	g_flReanimateTime[client] = 0.0;
	g_iReanimatorUsed[client] = 0;
}

bool Reanimate_TeamLimitReached()
{
	return g_iReanimators >= CONS_REANIMATOR_LIMIT;
}

bool Reanimate_UsedThisRound(int client)
{
	return g_iReanimatorUsed[client] >= 1;
}

bool Reanimate_IsPending(int client)
{
	return g_hReanimateTimer[client] != null;
}

/** teamplay_round_start: reset the per-round limits and announce them in boss modes. */
void Reanimate_OnRoundStart()
{
	g_iReanimators = 0;
	for (int i = 1; i <= MaxClients; i++)
	{
		g_iReanimatorUsed[i] = 0;
	}
	if (Gamemode_IsFF2())
	{
		PrintToChatAll("\x0799CCFF[FF2] \x07FFFFFFThe reanimator limit is %d.", CONS_REANIMATOR_LIMIT);
	}
	else if (Gamemode_IsVSH())
	{
		PrintToChatAll("\x0799CCFF[VSH] \x07FFFFFFThe reanimator limit is %d.", CONS_REANIMATOR_LIMIT);
	}
	else if (Gamemode_IsDodgeball())
	{
		PrintToChatAll("\x07FFFFFFThe reanimator limit is %d.", CONS_REANIMATOR_LIMIT);
	}
}

static bool Reanimate_CanTarget(int target)
{
	return Cons_IsValid(target) && !IsPlayerAlive(target) && g_iReanimatorUsed[target] == 0 && g_hReanimateTimer[target] == null;
}

/** "Who to use Reanimator on?" — myself and dead team mates. */
void Reanimate_ChooseTarget(int client, int slot)
{
	Menu menu = new Menu(Reanimate_MenuHandler);
	menu.SetTitle("Who to use Reanimator on?");
	char info[32], name[MAX_NAME_LENGTH];
	Format(info, sizeof(info), "%d_%d", GetClientUserId(client), slot);
	menu.AddItem(info, "Myself");
	int team = GetClientTeam(client);
	for (int i = 1; i <= MaxClients; i++)
	{
		if (i != client && Reanimate_CanTarget(i) && GetClientTeam(i) == team)
		{
			Format(info, sizeof(info), "%d_%d", GetClientUserId(i), slot);
			GetClientName(i, name, sizeof(name));
			menu.AddItem(info, name);
		}
	}
	menu.ExitBackButton = false;
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Reanimate_MenuHandler(Menu menu, MenuAction action, int client, int param)
{
	if (action == MenuAction_Select)
	{
		char info[32], parts[2][16];
		menu.GetItem(param, info, sizeof(info));
		ExplodeString(info, "_", parts, sizeof(parts), sizeof(parts[]));
		int targetUserId = StringToInt(parts[0]);
		int target = GetClientOfUserId(targetUserId);
		if (target == 0 || !Reanimate_CanTarget(target))
		{
			Titan_PrintToChat(client, "\x07FF4040This player can no longer be reanimated. The item was not consumed.");
		}
		else
		{
			Slots_Emit(client, StringToInt(parts[1]), targetUserId);
		}
	}
	else if (action == MenuAction_End)
	{
		delete menu;
	}
	return 0;
}

/** Applied consume: start the respawn timer. False when it can no longer be delivered. */
bool Reanimate_Apply(int client, int targetUserId, const char[] quality)
{
	int target = targetUserId != 0 ? GetClientOfUserId(targetUserId) : client;
	if (target == 0 || !Reanimate_CanTarget(target) || GetClientTeam(target) != GetClientTeam(client))
	{
		return false;
	}
	float delay;
	if (StrEqual(quality, "Rare"))
	{
		delay = 120.0;
	}
	else if (StrEqual(quality, "Epic"))
	{
		delay = 10.0;
	}
	else if (StrEqual(quality, "Legendary"))
	{
		delay = 4.0;
	}
	else if (StrEqual(quality, "Titanium"))
	{
		delay = 2.0;
	}
	else
	{
		return false;
	}
	if (Gamemode_IsBossMode())
	{
		g_iReanimators++;
		g_iReanimatorUsed[client]++;
		int team = GetClientTeam(target);
		for (int i = 1; i <= MaxClients; i++)
		{
			if (Cons_IsHuman(i) && GetClientTeam(i) == team)
			{
				PrintToChat(i, "\x07FFFFFF%d resurrects left.", CONS_REANIMATOR_LIMIT - g_iReanimators);
			}
		}
	}
	g_flReanimateTime[target] = delay;
	g_hReanimateTimer[target] = CreateTimer(delay, Timer_Reanimate, GetClientUserId(target), TIMER_FLAG_NO_MAPCHANGE);
	if (target != client)
	{
		Titan_PrintToChatAll("%N has used their %s Reanimator on %N!", client, quality, target);
		PrintCenterText(target, "%N has used their %s Reanimator on you!", client, quality);
	}
	return true;
}

public Action Timer_Reanimate(Handle timer, int userid)
{
	int client = GetClientOfUserId(userid);
	if (client == 0)
	{
		return Plugin_Stop;
	}
	g_hReanimateTimer[client] = null;
	if (IsPlayerAlive(client))
	{
		return Plugin_Stop;
	}
	g_flReanimateTime[client] = 0.0;
	if ((Gamemode_IsFF2() || Gamemode_IsVSH()) && TF2_GetClientTeam(client) == TFTeam_Blue)
	{
		ChangeClientTeam(client, view_as<int>(TFTeam_Red));
	}
	TF2_RespawnPlayer(client);
	EmitSoundToAll(SOUND_REANIMATED, client, SNDCHAN_BODY);
	Titan_PrintToChat(client, "\x0732CD32You have successfully reanimated.");
	if (!(GetClientButtons(client) & IN_SCORE))
	{
		SetHudTextParams(-1.0, -1.0, 2.0, 255, 255, 255, 255);
		ShowSyncHudText(client, g_hReanimateHud, "You have successfully reanimated.");
	}
	Cons_LawProgress(client, LAW_REANIMATE);
	return Plugin_Stop;
}

/** Countdown HUD; cancel when the player respawned or the round ended. */
public Action Timer_ReanimateHud(Handle timer)
{
	bool active = Gamemode_IsRoundActive() || Gamemode_IsDodgeball();
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!Cons_IsHuman(client) || g_flReanimateTime[client] <= 0.0)
		{
			continue;
		}
		if (!active)
		{
			g_flReanimateTime[client] = 0.0;
			Titan_ClearTimer(g_hReanimateTimer[client]);
			Titan_PrintToChat(client, "\x07FF4040You failed to reanimate in time.");
			if (!(GetClientButtons(client) & IN_SCORE))
			{
				SetHudTextParams(-1.0, -1.0, 5.0, 255, 255, 255, 255);
				ShowSyncHudText(client, g_hReanimateHud, "You failed to reanimate in time.");
			}
			Titan_PrintToChatAll("%N failed to reanimate in time.", client);
			continue;
		}
		if (IsPlayerAlive(client))
		{
			g_flReanimateTime[client] = 0.0;
			Titan_ClearTimer(g_hReanimateTimer[client]);
			Titan_PrintToChat(client, "\x07FF4040The reanimator was cancelled because you respawned.");
			continue;
		}
		if (!(GetClientButtons(client) & IN_SCORE))
		{
			SetHudTextParams(-1.0, -1.0, 0.5, 255, 255, 255, 255);
			if (g_flReanimateTime[client] > 60.0)
			{
				int seconds = RoundFloat(g_flReanimateTime[client]);
				ShowSyncHudText(client, g_hReanimateHud, "Reanimating (%02d:%02d)", seconds / 60, seconds % 60);
			}
			else
			{
				ShowSyncHudText(client, g_hReanimateHud, "Reanimating (%.1fs)", g_flReanimateTime[client]);
			}
		}
		g_flReanimateTime[client] -= 0.1;
	}
	return Plugin_Continue;
}
