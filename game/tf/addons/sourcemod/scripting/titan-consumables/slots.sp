// titan-consumables: the 8 consumable slots (legacy Command_Consumable,
// Item_Comsumable and the gating of T_Item_Comsumable). Slots are read from
// the items `loadout` snapshot section, counts from `inventory.consumables`.

char g_sSlotRef[MAXPLAYERS + 1][CONS_SLOTS][CONS_REF_LEN];
char g_sSlotName[MAXPLAYERS + 1][CONS_SLOTS][96];
char g_sSlotQuality[MAXPLAYERS + 1][CONS_SLOTS][24];
char g_sSlotFunction[MAXPLAYERS + 1][CONS_SLOTS][48];

enum struct ConsumePending
{
	int userid;
	int slot;          // 1..8
	int target;        // reanimate target userid (0 = none)
	char session[80];
	char itemRef[CONS_REF_LEN];
	char func[48];
	char name[96];
	char quality[24];
}

StringMap g_Pending;   // eventId → ConsumePending

void Slots_Init()
{
	g_Pending = new StringMap();
	RegConsoleCmd("sm_c", Command_Consumable, "Use a consumable: sm_c [1-8]");
	RegConsoleCmd("sm_con", Command_Consumable, "Use a consumable: sm_c [1-8]");
	RegConsoleCmd("sm_cons", Command_Consumable, "Use a consumable: sm_c [1-8]");
	RegConsoleCmd("sm_consum", Command_Consumable, "Use a consumable: sm_c [1-8]");
	RegConsoleCmd("sm_consume", Command_Consumable, "Use a consumable: sm_c [1-8]");
	RegConsoleCmd("sm_consumable", Command_Consumable, "Use a consumable: sm_c [1-8]");
}

void Slots_ResetClient(int client)
{
	for (int i = 0; i < CONS_SLOTS; i++)
	{
		g_sSlotRef[client][i][0] = '\0';
	}
}

/** Cache the equipped consumables of a player (on load and on loadout/inventory updates). */
void Slots_Load(int client)
{
	if (!g_bApi || !Cons_IsHuman(client))
	{
		return;
	}
	char fmt[96], base[96], path[128];
	g_cvSlotPath.GetString(fmt, sizeof(fmt));
	for (int i = 0; i < CONS_SLOTS; i++)
	{
		Format(base, sizeof(base), fmt, i + 1);
		Format(path, sizeof(path), "%s.itemRef", base);
		if (!TitanAPI_GetString(client, path, g_sSlotRef[client][i], sizeof(g_sSlotRef[][])))
		{
			g_sSlotRef[client][i][0] = '\0';
			continue;
		}
		Format(path, sizeof(path), "%s.name", base);
		TitanAPI_GetString(client, path, g_sSlotName[client][i], sizeof(g_sSlotName[][]));
		Format(path, sizeof(path), "%s.quality", base);
		TitanAPI_GetString(client, path, g_sSlotQuality[client][i], sizeof(g_sSlotQuality[][]));
		Format(path, sizeof(path), "%s.function", base);
		TitanAPI_GetString(client, path, g_sSlotFunction[client][i], sizeof(g_sSlotFunction[][]));
	}
}

/** Units owned of the item in a slot (snapshot + nothing pending locally). */
static int Slots_Count(int client, int index)
{
	char path[64];
	Format(path, sizeof(path), "inventory.consumables.%s", g_sSlotRef[client][index]);
	int count = 0;
	TitanAPI_GetInt(client, path, count);
	return count;
}

public Action Command_Consumable(int client, int args)
{
	if (!Cons_IsHuman(client))
	{
		return Plugin_Handled;
	}
	if (args > 0)
	{
		char arg[16];
		GetCmdArgString(arg, sizeof(arg));
		TrimString(arg);
		int slot = StringToInt(arg);
		if (slot >= 1 && slot <= CONS_SLOTS && strlen(arg) == 1)
		{
			Slots_Use(client, slot);
		}
		else
		{
			Titan_PrintToChat(client, "Please use a number from 1 to 8 to indicate the consumable slot you want to use.");
		}
		return Plugin_Handled;
	}
	Panel panel = new Panel();
	char line[160];
	bool alive = IsPlayerAlive(client);
	for (int i = 0; i < CONS_SLOTS; i++)
	{
		if (g_sSlotRef[client][i][0] == '\0')
		{
			panel.DrawItem("", ITEMDRAW_DISABLED);
			continue;
		}
		Format(line, sizeof(line), "%s %s", g_sSlotQuality[client][i], g_sSlotName[client][i]);
		Titan_RemoveHexColors(line, sizeof(line));
		bool reanimate = StrEqual(g_sSlotFunction[client][i], "Item_Reanimate");
		panel.DrawItem(line, alive || reanimate ? ITEMDRAW_DEFAULT : ITEMDRAW_DISABLED);
	}
	panel.DrawItem(" ", ITEMDRAW_NOTEXT);
	panel.DrawItem("Consumables: Cancel", ITEMDRAW_CONTROL);
	panel.Send(client, Slots_PanelHandler, 5);
	delete panel;
	return Plugin_Handled;
}

public int Slots_PanelHandler(Menu menu, MenuAction action, int client, int param)
{
	if (action == MenuAction_Select && param >= 1 && param <= CONS_SLOTS)
	{
		Slots_Use(client, param);
	}
	return 0;
}

static bool Slots_IsAoe(const char[] fn)
{
	return Aoe_IndexOf(fn) != -1;
}

/** Legacy gating of T_Item_Comsumable, in the legacy order. */
static bool Slots_CheckUsable(int client, const char[] fn)
{
	bool boss = Gamemode_IsBossMode();
	bool reanimate = StrEqual(fn, "Item_Reanimate");
	bool alive = IsPlayerAlive(client);
	if (boss && reanimate && Reanimate_TeamLimitReached())
	{
		Titan_PrintToChat(client, "\x07FF4040The team has reached the reanimator limit this round.");
	}
	else if (boss && StrEqual(fn, "Item_PocketRTD"))
	{
		Titan_PrintToChat(client, "\x07FF4040You cannot use this item here.");
	}
	else if (boss && reanimate && Reanimate_UsedThisRound(client))
	{
		Titan_PrintToChat(client, "\x07FF4040You can only use this item once per round.");
	}
	else if (boss && Reanimate_IsPending(client))
	{
		Titan_PrintToChat(client, "\x07FF4040You have a pending reanimation.");
	}
	else if (alive && reanimate)
	{
		Titan_PrintToChat(client, "\x07FF4040You cannot use this item while alive.");
	}
	else if (Gamemode_IsJailbreak())
	{
		Titan_PrintToChat(client, "\x07FF4040You cannot use this item here.");
	}
	else if (Slots_IsAoe(fn) && !alive)
	{
		Titan_PrintToChat(client, "\x07FF4040You cannot use this item while dead.");
	}
	else if (Slots_IsAoe(fn) && Aoe_IsActive(client, fn))
	{
		Titan_PrintToChat(client, "\x07FF4040You cannot spawn another one until your previous one wears off.");
	}
	else if (StrEqual(fn, "Item_SpaceWarp") && (Gamemode_IsFF2() || Gamemode_IsVSH()) && TF2_GetClientTeam(client) == TFTeam_Blue)
	{
		Titan_PrintToChat(client, "\x07FF4040You cannot use this item as a boss.");
	}
	else if (StrEqual(fn, "Item_SpaceWarp") && Player_IsTeleporting(client))
	{
		Titan_PrintToChat(client, "\x07FF4040You are already phasing away..");
	}
	else if (StrEqual(fn, "Item_SpaceWarp") && alive && GetEntPropEnt(client, Prop_Send, "m_hGroundEntity") == -1)
	{
		Titan_PrintToChat(client, "\x07FF4040You must be on the ground to use this.");
	}
	else if (StrEqual(fn, "Item_SpaceWarp") && !alive)
	{
		Titan_PrintToChat(client, "\x07FF4040You must be alive to use this.");
	}
	else if (!Cons_CanSpawnEntity(client))
	{
		// message printed by the entity-limit check
	}
	else if (!Gamemode_IsDodgeball() && !Gamemode_IsRoundActive())
	{
		Titan_PrintToChat(client, "\x07FF4040You cannot use consumables while a round is not running.");
	}
	else if (!Slots_ModeAllows(fn))
	{
		Titan_PrintToChat(client, "\x07FF4040This item is not meant to be used here. The item was not consumed.");
	}
	else
	{
		return true;
	}
	return false;
}

/** Per-item game mode rules of the legacy dispatcher (and items this server can deliver). */
static bool Slots_ModeAllows(const char[] fn)
{
	if (StrEqual(fn, "Item_Slender_SpecialRound") || StrEqual(fn, "Item_DrTrager")
		|| StrEqual(fn, "Item_EscapeTicket") || StrEqual(fn, "Item_EntryTicket"))
	{
		return Gamemode_IsSF2();
	}
	if (StrEqual(fn, "Item_QueueCutter"))
	{
		return Gamemode_IsVSH() || Gamemode_IsFF2() || Gamemode_IsDeathrun();
	}
	if (StrEqual(fn, "Item_JuggernautDisc"))
	{
		return Gamemode_IsDodgeball();
	}
	if (StrEqual(fn, "Item_Nuke") || StrEqual(fn, "Item_MerasmusEgg") || StrEqual(fn, "Item_MonoculusEgg")
		|| StrEqual(fn, "Item_SkeletonHordeEgg"))
	{
		return Gamemode_IsNormalMode() || Gamemode_IsMvM();
	}
	if (StrEqual(fn, "Item_ThanosSnap"))
	{
		return Gamemode_IsNormalMode() && !Gamemode_IsMvM();
	}
	if (StrEqual(fn, "Item_SSfSS"))
	{
		char command[64];
		g_cvSsfssCommand.GetString(command, sizeof(command));
		return command[0] != '\0';
	}
	if (StrEqual(fn, "Item_TheDesigner"))
	{
		return g_bChat;
	}
	return Results_IsKnownFunction(fn);
}

/** Use the consumable in `slot` (1..8): gate locally, then emit `store.consume`. */
void Slots_Use(int client, int slot)
{
	int index = slot - 1;
	if (g_sSlotRef[client][index][0] == '\0')
	{
		Titan_PrintToChat(client, "\x07FF4040You do not have any items equipped in this slot.");
		return;
	}
	if (Slots_Count(client, index) <= 0)
	{
		Titan_PrintToChat(client, "\x07FF4040You do not have any %ss.", g_sSlotName[client][index]);
		return;
	}
	if (!Slots_CheckUsable(client, g_sSlotFunction[client][index]))
	{
		return;
	}
	if (StrEqual(g_sSlotFunction[client][index], "Item_Reanimate"))
	{
		Reanimate_ChooseTarget(client, slot);
		return;
	}
	Slots_Emit(client, slot, 0);
}

/** Emit `store.consume` and remember what to deliver when it is applied. */
void Slots_Emit(int client, int slot, int targetUserId)
{
	int index = slot - 1;
	if (!g_bApi || !TitanAPI_IsOnline())
	{
		Titan_PrintToChat(client, "Service temporarily unavailable. The item was not consumed.");
		return;
	}
	JSONObject payload = new JSONObject();
	payload.SetString("itemRef", g_sSlotRef[client][index]);
	payload.SetInt("slot", slot);
	char eventId[80];
	bool queued = TitanAPI_EmitEx(client, TITAN_EV_STORE_CONSUME, payload, TITAN_EV_STORE_CONSUME_FLAGS, eventId, sizeof(eventId));
	delete payload;
	if (!queued)
	{
		Titan_PrintToChat(client, "Service temporarily unavailable. The item was not consumed.");
		return;
	}
	ConsumePending pending;
	pending.userid = GetClientUserId(client);
	pending.slot = slot;
	pending.target = targetUserId;
	TitanAPI_GetSessionId(client, pending.session, sizeof(pending.session));
	strcopy(pending.itemRef, sizeof(pending.itemRef), g_sSlotRef[client][index]);
	strcopy(pending.func, sizeof(pending.func), g_sSlotFunction[client][index]);
	strcopy(pending.name, sizeof(pending.name), g_sSlotName[client][index]);
	strcopy(pending.quality, sizeof(pending.quality), g_sSlotQuality[client][index]);
	g_Pending.SetArray(eventId, pending, sizeof(pending));
}
