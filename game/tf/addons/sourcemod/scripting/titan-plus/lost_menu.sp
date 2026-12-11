// titan-plus: the lost trails menu (sm_lt / sm_lost / sm_losttrail /
// sm_losttrails): pick a point, then a hat or taunt effect group and a
// particle, or copy another player's trails. The trails themselves (spawn,
// remove, the values) are in lost.sp.

public Action Command_LostTrails(int client, int args)
{
	if (!Plus_Require(client))
	{
		return Plugin_Handled;
	}
	Menu menu = new Menu(Menu_LostTrails);
	menu.SetTitle("Lost Trails\n \n");
	char label[128], name[96], id[4];
	for (int i = 0; i < LOST_POINTS; i++)
	{
		Lost_EffectName(i, g_sLost[client][i], name, sizeof(name));
		Format(label, sizeof(label), "%s (%s)", g_sLostLabels[i], name);
		IntToString(i, id, sizeof(id));
		menu.AddItem(id, label);
	}
	IntToString(LOST_ALL, id, sizeof(id));
	menu.AddItem(id, "Apply To All");
	menu.AddItem("copy", "Copy");
	menu.ExitBackButton = false;
	menu.Display(client, MENU_TIME_FOREVER);
	return Plugin_Handled;
}

public int Menu_LostTrails(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Select)
	{
		char info[8];
		menu.GetItem(item, info, sizeof(info));
		if (StrEqual(info, "copy"))
		{
			Lost_CopyMenu(client);
		}
		else
		{
			g_iLostMenuPoint[client] = StringToInt(info);
			g_bLostMenuPicked[client] = false;
			Lost_EffectsMenu(client, 0);
		}
	}
	return 0;
}

/** Current value of the menu's point ("Apply To All" shows the left foot once a pick was made). */
void Lost_MenuCurrent(int client, char[] out, int maxlen)
{
	int point = g_iLostMenuPoint[client];
	if (point == LOST_ALL)
	{
		if (g_bLostMenuPicked[client])
		{
			strcopy(out, maxlen, g_sLost[client][0]);
		}
		else
		{
			strcopy(out, maxlen, "\x01none\x01");
		}
		return;
	}
	strcopy(out, maxlen, g_sLost[client][point]);
}

/** Group of a particle value (LOST_GROUP_*), or -1 when it is not in the list. */
int Lost_ParticleGroup(const char[] value)
{
	for (int i = 0; i < sizeof(g_sLostParticles); i++)
	{
		if (StrEqual(value, g_sLostParticles[i]))
		{
			return i < LOST_TAUNT_FROM ? LOST_GROUP_HATS : LOST_GROUP_TAUNTS;
		}
	}
	return -1;
}

/** Off, Random, then the special effects or the two particle groups. */
void Lost_EffectsMenu(int client, int position)
{
	if (!Plus_Require(client))
	{
		return;
	}
	int point = g_iLostMenuPoint[client];
	Menu menu = new Menu(Menu_LostEffects);
	menu.SetTitle("Lost Trails -> %s\n \n", point == LOST_ALL ? "Apply To All" : g_sLostLabels[point]);
	char current[LOST_VALUE_MAX], label[128], info[96];
	Lost_MenuCurrent(client, current, sizeof(current));
	menu.AddItem(":", current[0] == '\0' ? "Off ✓" : "Off", current[0] == '\0' ? ITEMDRAW_DISABLED : ITEMDRAW_DEFAULT);
	bool random = StrEqual(current, "Random");
	menu.AddItem("Random:Random", random ? "Random ✓" : "Random", random ? ITEMDRAW_DISABLED : ITEMDRAW_DEFAULT);
	if (point == LOST_POINTS - 1)
	{
		for (int i = 0; i < sizeof(g_sLostSpecial); i++)
		{
			bool selected = StrEqual(current, g_sLostSpecial[i]);
			Format(info, sizeof(info), "%s:%s", g_sLostSpecial[i], g_sLostSpecialNames[i]);
			Format(label, sizeof(label), selected ? "%s ✓" : "%s", g_sLostSpecialNames[i]);
			menu.AddItem(info, label, selected ? ITEMDRAW_DISABLED : ITEMDRAW_DEFAULT);
		}
	}
	else
	{
		int group = Lost_ParticleGroup(current);
		Format(label, sizeof(label), group == LOST_GROUP_HATS ? "Unusual Hat Effects (%d) ✓" : "Unusual Hat Effects (%d)", LOST_TAUNT_FROM);
		menu.AddItem("#hats", label);
		Format(label, sizeof(label), group == LOST_GROUP_TAUNTS ? "Unusual Taunt Effects (%d) ✓" : "Unusual Taunt Effects (%d)", sizeof(g_sLostParticles) - LOST_TAUNT_FROM);
		menu.AddItem("#taunts", label);
	}
	menu.ExitBackButton = true;
	if (position > 0)
	{
		menu.DisplayAt(client, position, MENU_TIME_FOREVER);
	}
	else
	{
		menu.Display(client, MENU_TIME_FOREVER);
	}
}

public int Menu_LostEffects(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Cancel)
	{
		if (item == MenuCancel_ExitBack)
		{
			Command_LostTrails(client, 0);
		}
	}
	else if (action == MenuAction_Select)
	{
		char info[96], parts[2][64];
		menu.GetItem(item, info, sizeof(info));
		if (info[0] == '#')
		{
			g_iLostMenuGroup[client] = StrEqual(info, "#hats") ? LOST_GROUP_HATS : LOST_GROUP_TAUNTS;
			Lost_ParticlesMenu(client, 0);
			return 0;
		}
		ExplodeString(info, ":", parts, sizeof(parts), sizeof(parts[]));
		Lost_Select(client, parts[0], parts[1]);
		Lost_EffectsMenu(client, menu.Selection);
	}
	return 0;
}

/** The particles of the chosen group (hat effects or taunt effects). */
void Lost_ParticlesMenu(int client, int position)
{
	if (!Plus_Require(client))
	{
		return;
	}
	int point = g_iLostMenuPoint[client];
	bool hats = g_iLostMenuGroup[client] == LOST_GROUP_HATS;
	Menu menu = new Menu(Menu_LostParticles);
	menu.SetTitle("Lost Trails -> %s -> %s\n \n", point == LOST_ALL ? "Apply To All" : g_sLostLabels[point], hats ? "Unusual Hat Effects" : "Unusual Taunt Effects");
	char current[LOST_VALUE_MAX], label[128], info[96];
	Lost_MenuCurrent(client, current, sizeof(current));
	int from = hats ? 0 : LOST_TAUNT_FROM;
	int to = hats ? LOST_TAUNT_FROM : sizeof(g_sLostParticles);
	for (int i = from; i < to; i++)
	{
		bool selected = StrEqual(current, g_sLostParticles[i]);
		Format(info, sizeof(info), "%s:%s", g_sLostParticles[i], g_sLostNames[i]);
		Format(label, sizeof(label), selected ? "%s ✓" : "%s", g_sLostNames[i]);
		menu.AddItem(info, label, selected ? ITEMDRAW_DISABLED : ITEMDRAW_DEFAULT);
	}
	menu.ExitBackButton = true;
	if (position > 0)
	{
		menu.DisplayAt(client, position, MENU_TIME_FOREVER);
	}
	else
	{
		menu.Display(client, MENU_TIME_FOREVER);
	}
}

public int Menu_LostParticles(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Cancel)
	{
		if (item == MenuCancel_ExitBack)
		{
			Lost_EffectsMenu(client, 0);
		}
	}
	else if (action == MenuAction_Select)
	{
		char info[96], parts[2][64];
		menu.GetItem(item, info, sizeof(info));
		ExplodeString(info, ":", parts, sizeof(parts), sizeof(parts[]));
		Lost_Select(client, parts[0], parts[1]);
		Lost_ParticlesMenu(client, menu.Selection);
	}
	return 0;
}

void Lost_Select(int client, const char[] value, const char[] name)
{
	int point = g_iLostMenuPoint[client];
	bool all = point == LOST_ALL;
	if (!Plus_SetLostTrail(client, all ? "all" : g_sLostKeys[point], value))
	{
		Plus_Reply(client, "Your lost trail could not be saved right now.");
		return;
	}
	g_bLostMenuPicked[client] = true;
	for (int i = 0; i < LOST_POINTS; i++)
	{
		if (i == point || (all && i < LOST_POINTS - 1))
		{
			strcopy(g_sLost[client][i], LOST_VALUE_MAX, value);
		}
	}
	Lost_Spawn(client);
	if (all)
	{
		if (value[0] == '\0')
		{
			PrintHintText(client, "Removed all lost trails.");
		}
		else
		{
			PrintHintText(client, "All lost trails were set to \"%s\".", name);
		}
	}
	else if (value[0] == '\0')
	{
		PrintHintText(client, "Removed lost trail.");
	}
	else if (point == LOST_POINTS - 1)
	{
		Plus_Reply(client, "Special lost trails are only changed when you respawn.");
		PrintHintText(client, "Updated special lost trail to \"%s\".", name);
	}
	else
	{
		PrintHintText(client, "Updated lost trail to \"%s\".", name);
	}
}

/* ----------------------------------- copy ---------------------------------- */

void Lost_CopyMenu(int client)
{
	Menu menu = new Menu(Menu_LostCopy);
	menu.SetTitle("Lost Trails -> Copy\n \n");
	menu.AddItem("aim", ">> Looking at Player");
	char id[16], name[MAX_NAME_LENGTH];
	for (int i = 1; i <= MaxClients; i++)
	{
		if (Plus_IsHuman(i) && i != client)
		{
			IntToString(GetClientUserId(i), id, sizeof(id));
			GetClientName(i, name, sizeof(name));
			menu.AddItem(id, name);
		}
	}
	if (menu.ItemCount == 1)
	{
		menu.AddItem("", "There is no one on the server.", ITEMDRAW_DISABLED);
	}
	menu.ExitBackButton = true;
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Menu_LostCopy(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Cancel)
	{
		if (item == MenuCancel_ExitBack)
		{
			Command_LostTrails(client, 0);
		}
	}
	else if (action == MenuAction_Select)
	{
		char info[16];
		menu.GetItem(item, info, sizeof(info));
		int target = StrEqual(info, "aim") ? GetClientAimTarget(client, true) : GetClientOfUserId(StringToInt(info));
		if (!Plus_IsHuman(target) || target == client)
		{
			Plus_Reply(client, "The target has left the server and is no longer valid.");
			Lost_CopyMenu(client);
			return 0;
		}
		Lost_Copy(client, target);
	}
	return 0;
}

void Lost_Copy(int client, int target)
{
	char steamId[24];
	if (!TitanAPI_GetSteamId64(target, steamId, sizeof(steamId)))
	{
		Plus_Reply(client, "No valid player found.");
		Command_LostTrails(client, 0);
		return;
	}
	JSONObject payload = new JSONObject();
	payload.SetString("fromSteamId", steamId);
	bool ok = TitanAPI_Emit(client, TITAN_EV_PLUS_LOST_TRAILS_COPY, payload, TITAN_EV_PLUS_LOST_TRAILS_COPY_FLAGS);
	delete payload;
	if (!ok)
	{
		Plus_Reply(client, "Your lost trails could not be copied right now.");
		return;
	}
	// Optimistic: the target's cached trails (the server copies its stored ones).
	JSONObject patch = new JSONObject();
	for (int i = 0; i < LOST_POINTS - 1; i++)
	{
		strcopy(g_sLost[client][i], LOST_VALUE_MAX, g_sLost[target][i]);
		patch.SetString(g_sLostKeys[i], g_sLost[target][i]);
	}
	TitanAPI_PatchLocal(client, "plus.lostTrails", patch);
	delete patch;
	Lost_Spawn(client);
	PrintHintText(client, "Copied %N's lost trails.", target);
	Command_LostTrails(client, 0);
}
