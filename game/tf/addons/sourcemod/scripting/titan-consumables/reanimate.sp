// titan-consumables: the Reanimator (legacy consumable/reanimate.sp and the
// round-start reset of consumable.sp). The target is chosen BEFORE the
// consume is emitted (legacy consumed first and lost the item when the menu
// was closed); the respawn timer starts as soon as `store.consume` is queued
// (#41: applied from the local count, refunded when it cannot be delivered).
// Delay by rarity: Rare 120 s, Epic 10 s, Legendary 3 s, Titanium 1 s: the shop texts (#2458).
// FF2 / VSH / Dodgeball: 5 reanimations per round and one per player, also after they left and came back (#6912).
// When the wait ends without a respawn (the target came back another way, left or changed team, the
// round or the map ended) the user gets the item back and it does not count for the round.
// Not in an MvM run that keeps the downed down (Hardcore, No Respawns; #2893): refused before
// the use, and one that is counting down when that starts is given back.
// A use counts for contracts and quests once the target is back, for the player who used it (#5180).

#define SOUND_REANIMATED "Titan2.1/Content/Items/1/4.mp3"
#define REANIMATE_HELD 99998.0 // titan-mvm holds RED's respawn time at 99999 (MODS_RESPAWN_LOCK, mods-pure.sp)

int g_iReanimators;                          // reanimations this round (boss modes)
static ArrayList s_hReanimatorUsed;          // the accounts of who used one this round (boss modes)
float g_flReanimateTime[MAXPLAYERS + 1];     // seconds left (HUD)
Handle g_hReanimateTimer[MAXPLAYERS + 1];
static int s_iReanimateUser[MAXPLAYERS + 1];      // who used it on this player: a client, 0 = nothing to give back or they left
static char s_sReanimateEvent[MAXPLAYERS + 1][80]; // its consume
static int s_iReanimateTeam[MAXPLAYERS + 1];      // the team this player was on when it was used
Handle g_hReanimateHud;

void Reanimate_Init()
{
	g_hReanimateHud = CreateHudSynchronizer();
	s_hReanimatorUsed = new ArrayList();
	LogMessage("titan-consumables: menu sweep, reanimate yourself without a list, slots after a fail chance, loadout when empty");
}

void Reanimate_OnMapStart()
{
	PrecacheSound(SOUND_REANIMATED, true);
	g_iReanimators = 0;
	s_hReanimatorUsed.Clear();
	for (int i = 1; i <= MaxClients; i++)
	{
		g_hReanimateTimer[i] = null;
		g_flReanimateTime[i] = 0.0;
		s_iReanimateUser[i] = 0;
	}
	CreateTimer(0.1, Timer_ReanimateHud, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
}

void Reanimate_ResetClient(int client)
{
	Titan_ClearTimer(g_hReanimateTimer[client]);
	g_flReanimateTime[client] = 0.0;
}

/** The wait for `target` ended without a respawn: the item goes back to who used it. */
static void Reanimate_GiveBack(int target)
{
	int user = s_iReanimateUser[target];
	s_iReanimateUser[target] = 0;
	if (user == 0)
	{
		return;
	}
	if (Gamemode_IsBossMode())
	{
		g_iReanimators -= g_iReanimators > 0 ? 1 : 0;
		int place = s_hReanimatorUsed.FindValue(GetSteamAccountID(user, false));
		if (place != -1)
		{
			s_hReanimatorUsed.Erase(place);
		}
	}
	if (Cons_IsHuman(user))
	{
		Results_Undelivered(user, s_sReanimateEvent[target], "Item_Reanimate");
	}
}

/** The player leaves, or the map ends with them on it. A Reanimator they used on somebody else goes on unless the map ends. */
void Reanimate_OnLeaving(int client, bool mapChange)
{
	for (int target = 1; target <= MaxClients; target++)
	{
		if (s_iReanimateUser[target] != 0 && (target == client || (mapChange && s_iReanimateUser[target] == client)))
		{
			Reanimate_GiveBack(target);
		}
		else if (s_iReanimateUser[target] == client)
		{
			s_iReanimateUser[target] = 0;
			Keep_Drop(s_sReanimateEvent[target]);
		}
	}
}

bool Reanimate_TeamLimitReached()
{
	return g_iReanimators >= CONS_REANIMATOR_LIMIT;
}

bool Reanimate_UsedThisRound(int client)
{
	return s_hReanimatorUsed.FindValue(GetSteamAccountID(client, false)) != -1;
}

bool Reanimate_IsPending(int client)
{
	return g_hReanimateTimer[client] != null;
}

/** teamplay_round_start: reset the per-round limits and announce them in boss modes. */
void Reanimate_OnRoundStart()
{
	g_iReanimators = 0;
	s_hReanimatorUsed.Clear();
	if (Gamemode_IsFF2())
	{
		PrintToChatAll("\x01\x07FFFFFFThe reanimator limit is %d.", CONS_REANIMATOR_LIMIT);
	}
	else if (Gamemode_IsVSH())
	{
		PrintToChatAll("\x01\x07FFFFFFThe reanimator limit is %d.", CONS_REANIMATOR_LIMIT);
	}
	else if (Gamemode_IsDodgeball())
	{
		PrintToChatAll("\x07FFFFFFThe reanimator limit is %d.", CONS_REANIMATOR_LIMIT);
	}
}

/** This MvM run is played without respawns right now: Hardcore during a wave, No Respawns all the time. */
bool Reanimate_IsHeld(int client)
{
	return Gamemode_PlayingMvM() && TF2_GetClientTeam(client) == TFTeam_Red
		&& GameRules_GetPropFloat("m_TeamRespawnWaveTimes", view_as<int>(TFTeam_Red)) >= REANIMATE_HELD;
}

static bool Reanimate_CanTarget(int target)
{
	return Cons_IsValid(target) && !IsPlayerAlive(target) && GetClientTeam(target) >= 2 && !Reanimate_UsedThisRound(target) && g_hReanimateTimer[target] == null
		&& GetEntProp(target, Prop_Send, "m_iDesiredPlayerClass") != 0; // no class yet: the game would not respawn them
}

/**
 * "Who to use Reanimator on?" — myself when dead, and dead team mates. With nobody else
 * to pick it is used on you at once (#2029).
 */
void Reanimate_ChooseTarget(int client, int slot)
{
	Menu menu = new Menu(Reanimate_MenuHandler);
	Titan_MenuTitle(menu, "Who to use Reanimator on?");
	char info[32], name[MAX_NAME_LENGTH];
	bool myself = Reanimate_CanTarget(client);
	if (myself)
	{
		Format(info, sizeof(info), "%d_%d", GetClientUserId(client), slot);
		menu.AddItem(info, "Myself");
	}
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
	if (menu.ItemCount == 0)
	{
		delete menu;
		Titan_PrintPlain(client, "\x07FF4040There is no dead team mate to reanimate right now. The item was not consumed.");
		return;
	}
	if (menu.ItemCount == 1 && myself)
	{
		delete menu;
		if (Slots_StillUsable(client, slot, "Item_Reanimate"))
		{
			Slots_Emit(client, slot, GetClientUserId(client));
		}
		return;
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
		int slot = StringToInt(parts[1]);
		if (target == 0 || !Reanimate_CanTarget(target))
		{
			Titan_PrintPlain(client, "\x07FF4040This player can no longer be reanimated. The item was not consumed.");
		}
		else if (Slots_StillUsable(client, slot, "Item_Reanimate")) // the cap, once-per-round and count again
		{
			Slots_Emit(client, slot, targetUserId);
		}
	}
	else if (action == MenuAction_End)
	{
		delete menu;
	}
	return 0;
}

/** Applied consume `eventId`: start the respawn timer. False when it can no longer be delivered. */
bool Reanimate_Apply(int client, int targetUserId, const char[] quality, const char[] eventId)
{
	int target = targetUserId != 0 ? GetClientOfUserId(targetUserId) : client;
	if (target == 0 || !Reanimate_CanTarget(target) || GetClientTeam(target) != GetClientTeam(client) || Reanimate_IsHeld(target))
	{
		return false;
	}
	if (Gamemode_IsBossMode() && (Reanimate_TeamLimitReached() || Reanimate_UsedThisRound(client)))
	{
		return false; // two uses at once must not beat the team cap or once per round (#804): refunded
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
		delay = 3.0;
	}
	else if (StrEqual(quality, "Titanium"))
	{
		delay = 1.0;
	}
	else
	{
		return false;
	}
	if (Gamemode_IsBossMode())
	{
		g_iReanimators++;
		s_hReanimatorUsed.Push(GetSteamAccountID(client, false));
		int team = GetClientTeam(target);
		for (int i = 1; i <= MaxClients; i++)
		{
			if (Cons_IsHuman(i) && GetClientTeam(i) == team)
			{
				int left = CONS_REANIMATOR_LIMIT - g_iReanimators;
				PrintToChat(i, "\x07FFFFFF%d %s left.", left, left == 1 ? "resurrect" : "resurrects");
			}
		}
	}
	s_iReanimateUser[target] = client;
	strcopy(s_sReanimateEvent[target], sizeof(s_sReanimateEvent[]), eventId);
	Results_Keep(client, eventId, "Item_Reanimate");
	s_iReanimateTeam[target] = GetClientTeam(target);
	g_flReanimateTime[target] = delay;
	g_hReanimateTimer[target] = CreateTimer(delay, Timer_Reanimate, GetClientUserId(target), TIMER_FLAG_NO_MAPCHANGE);
	if (target != client)
	{
		char name[TITAN_CHAT_NAME_BYTES], targetName[TITAN_CHAT_NAME_BYTES];
		TitanChat_StyledName(client, name, sizeof(name));
		TitanChat_StyledName(target, targetName, sizeof(targetName));
		Titan_PrintPlainAll("%s has used their %s Reanimator on %s!", name, quality, targetName);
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
	g_flReanimateTime[client] = 0.0;
	if (IsPlayerAlive(client) || GetClientTeam(client) != s_iReanimateTeam[client] || Reanimate_IsHeld(client))
	{
		Reanimate_GiveBack(client);
		return Plugin_Stop;
	}
	int user = s_iReanimateUser[client]; // 0 = they left
	s_iReanimateUser[client] = 0; // delivered
	Keep_Drop(s_sReanimateEvent[client]);
	if ((Gamemode_IsFF2() || Gamemode_IsVSH()) && TF2_GetClientTeam(client) == TFTeam_Blue)
	{
		ChangeClientTeam(client, view_as<int>(TFTeam_Red));
	}
	TF2_RespawnPlayer(client);
	EmitSoundToAll(SOUND_REANIMATED, client, SNDCHAN_BODY);
	Titan_PrintPlain(client, "\x0764E765You have successfully reanimated.");
	if (!(GetClientButtons(client) & IN_SCORE))
	{
		SetHudTextParams(-1.0, -1.0, 2.0, 255, 255, 255, 255);
		ShowSyncHudText(client, g_hReanimateHud, "You have successfully reanimated.");
	}
	Cons_LawProgress(user, LAW_REANIMATE);
	Cons_Log(user, "Item_Reanimate", user == client ? "delivered on=self" : "delivered on=other");
	return Plugin_Stop;
}

/** Countdown HUD; cancel when the player respawned or the round ended. */
public Action Timer_ReanimateHud(Handle timer)
{
	bool active = Gamemode_IsRoundActive();
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!Cons_IsValid(client) || g_flReanimateTime[client] <= 0.0) // a bot too: it can be brought back by a team mate
		{
			continue;
		}
		if (!active)
		{
			g_flReanimateTime[client] = 0.0;
			Titan_ClearTimer(g_hReanimateTimer[client]);
			Titan_PrintPlain(client, "\x07FF4040You failed to reanimate in time.");
			if (!(GetClientButtons(client) & IN_SCORE))
			{
				SetHudTextParams(-1.0, -1.0, 5.0, 255, 255, 255, 255);
				ShowSyncHudText(client, g_hReanimateHud, "You failed to reanimate in time.");
			}
			char name[TITAN_CHAT_NAME_BYTES];
			TitanChat_StyledName(client, name, sizeof(name));
			Titan_PrintPlainAll("%s failed to reanimate in time.", name);
			Reanimate_GiveBack(client);
			continue;
		}
		if (IsPlayerAlive(client))
		{
			g_flReanimateTime[client] = 0.0;
			Titan_ClearTimer(g_hReanimateTimer[client]);
			Titan_PrintPlain(client, "\x07FF4040The reanimator was cancelled because you respawned.");
			Reanimate_GiveBack(client);
			continue;
		}
		if (GetClientTeam(client) != s_iReanimateTeam[client])
		{
			g_flReanimateTime[client] = 0.0;
			Titan_ClearTimer(g_hReanimateTimer[client]);
			Titan_PrintPlain(client, "\x07FF4040The reanimator was cancelled because you changed team.");
			Reanimate_GiveBack(client);
			continue;
		}
		if (Reanimate_IsHeld(client))
		{
			g_flReanimateTime[client] = 0.0;
			Titan_ClearTimer(g_hReanimateTimer[client]);
			Titan_PrintPlain(client, "\x07FF4040The reanimator was cancelled: this run is played without respawns.");
			Reanimate_GiveBack(client);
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
