// titan-plus: the lost trails menu (sm_lt / sm_lost / sm_losttrail /
// sm_losttrails): pick a point, then a hat or taunt effect group and a
// particle, open the presets (lost_presets.sp), or copy another player's
// trails. Text after the command searches the effects (lost_search.sp). The
// trails themselves (spawn, remove, the values) are in lost.sp.
//
// The menu is for everyone (#1817). What needs Titan+ (the taunt effects and
// the special point) is in it with "(Titan+)" behind the name, as in !pets
// and !skins (titan/rolemenu.inc); picking it says how to get it.

/** The menu needs the account: the saved trails, and to know who has Titan+. */
bool Lost_Ready(int client)
{
	if (client == 0)
	{
		return false;
	}
	if (!g_bApi || !g_Plus[client].loaded)
	{
		Plus_Reply(client, "Your account is still loading. Try again in a moment.");
		return false;
	}
	return true;
}

/** True, with the answer in chat, when the player may not wear `value` at `point`. */
bool Lost_Refuse(int client, int point, const char[] value, const char[] name)
{
	if (Lost_MayWear(client, point, value))
	{
		return false;
	}
	RoleMenu_Refuse(client, name, point == LOST_POINTS - 1 ? "special effect" : "taunt effect", GROUP_PLUS, true);
	return true;
}

public Action Command_LostTrails(int client, int args)
{
	if (Lost_Ready(client) && (args < 1 || !LostSearch_Command(client)))
	{
		Lost_Menu(client);
	}
	return Plugin_Handled;
}

/** The points, from row `first`: Back returns to the page the player left. */
void Lost_Menu(int client, int first = 0)
{
	if (!Lost_Ready(client))
	{
		return;
	}
	Menu menu = new Menu(Menu_LostTrails);
	Titan_MenuTitle(menu, "Lost Trails\n \n");
	char label[160], name[96], text[128], id[4];
	bool plus = Lost_HasPlus(client);
	for (int i = 0; i < LOST_POINTS; i++)
	{
		Lost_EffectName(i, g_sLost[client][i], name, sizeof(name));
		Format(text, sizeof(text), "%s (%s)", g_sLostLabels[i], name);
		// A saved taunt effect that does not show without Titan+ is marked too.
		bool open = plus || (i < LOST_POINTS - 1 && Lost_MayWear(client, i, g_sLost[client][i]));
		RoleMenu_Label(label, sizeof(label), text, GROUP_PLUS, open, false, TITAN_MENU_WIDTH);
		IntToString(i, id, sizeof(id));
		menu.AddItem(id, label);
	}
	IntToString(LOST_ALL, id, sizeof(id));
	menu.AddItem(id, "Apply To All");
	Format(label, sizeof(label), "Presets (%d/%d)", Lost_PresetCount(client), LOST_PRESETS_MAX);
	menu.AddItem("presets", label);
	menu.AddItem("copy", "Copy");
	menu.ExitBackButton = plus;   // back to the Titan+ menu (menu.sp); without Titan+ that is an offer
	menu.DisplayAt(client, first, MENU_TIME_FOREVER);
}

public int Menu_LostTrails(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Cancel)
	{
		if (item == MenuCancel_ExitBack)
		{
			PlusMenu_Show(client);
		}
	}
	else if (action == MenuAction_Select)
	{
		char info[8];
		menu.GetItem(item, info, sizeof(info));
		g_iLostMenuFirst[client] = menu.Selection;
		if (StrEqual(info, "copy"))
		{
			Lost_CopyMenu(client);
		}
		else if (StrEqual(info, "presets"))
		{
			Lost_PresetsMenu(client);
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
	int index;
	if (!g_LostIndex.GetValue(value, index))
	{
		return -1;
	}
	return index < LOST_TAUNT_FROM ? LOST_GROUP_HATS : LOST_GROUP_TAUNTS;
}

/**
 * Off, Random (each spawn), Random (once), then the special effects or the
 * two particle groups. Random (once) stays enabled so it can be rolled again.
 */
void Lost_EffectsMenu(int client, int position)
{
	if (!Lost_Ready(client))
	{
		return;
	}
	int point = g_iLostMenuPoint[client];
	Menu menu = new Menu(Menu_LostEffects);
	Titan_MenuTitle(menu, "Lost Trails -> %s\n \n", point == LOST_ALL ? "Apply To All" : g_sLostLabels[point]);
	char current[LOST_VALUE_MAX], label[160], info[96];
	bool plus = Lost_HasPlus(client);
	bool open = plus || point != LOST_POINTS - 1; // the special point is Titan+ but for "Off"
	Lost_MenuCurrent(client, current, sizeof(current));
	menu.AddItem(":", current[0] == '\0' ? "Off ✓" : "Off", current[0] == '\0' ? ITEMDRAW_DISABLED : ITEMDRAW_DEFAULT);
	bool random = StrEqual(current, "Random");
	RoleMenu_Label(label, sizeof(label), "Random (each spawn)", GROUP_PLUS, open, random);
	menu.AddItem("Random:Random (each spawn)", label, random ? ITEMDRAW_DISABLED : ITEMDRAW_DEFAULT);
	RoleMenu_Label(label, sizeof(label), "Random (once)", GROUP_PLUS, open);
	menu.AddItem("#once", label);
	if (point == LOST_POINTS - 1)
	{
		for (int i = 0; i < sizeof(g_sLostSpecial); i++)
		{
			bool selected = StrEqual(current, g_sLostSpecial[i]);
			Format(info, sizeof(info), "%s:%s", g_sLostSpecial[i], g_sLostSpecialNames[i]);
			RoleMenu_Label(label, sizeof(label), g_sLostSpecialNames[i], GROUP_PLUS, plus, selected, TITAN_MENU_WIDTH);
			menu.AddItem(info, label, selected ? ITEMDRAW_DISABLED : ITEMDRAW_DEFAULT);
		}
	}
	else
	{
		int group = Lost_ParticleGroup(current);
		Format(label, sizeof(label), group == LOST_GROUP_HATS ? "Unusual Hat Effects (%d) ✓" : "Unusual Hat Effects (%d)", LOST_TAUNT_FROM);
		menu.AddItem("#hats", label);
		Format(info, sizeof(info), "Unusual Taunt Effects (%d)", sizeof(g_sLostParticles) - LOST_TAUNT_FROM);
		RoleMenu_Label(label, sizeof(label), info, GROUP_PLUS, plus, group == LOST_GROUP_TAUNTS);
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
			Lost_Menu(client, g_iLostMenuFirst[client]);
		}
	}
	else if (action == MenuAction_Select)
	{
		char info[96], parts[2][64];
		menu.GetItem(item, info, sizeof(info));
		if (StrEqual(info, "#once"))
		{
			Lost_SelectRandomOnce(client);
			Lost_EffectsMenu(client, menu.Selection);
			return 0;
		}
		if (info[0] == '#')
		{
			g_iLostMenuGroup[client] = StrEqual(info, "#hats") ? LOST_GROUP_HATS : LOST_GROUP_TAUNTS;
			Lost_ParticlesMenu(client);
			return 0;
		}
		ExplodeString(info, ":", parts, sizeof(parts), sizeof(parts[]));
		Lost_Select(client, parts[0], parts[1]);
		Lost_EffectsMenu(client, menu.Selection);
	}
	return 0;
}

/** The particles of the chosen group (hat effects or taunt effects); -1: the page of the worn one. */
void Lost_ParticlesMenu(int client, int position = -1)
{
	if (!Lost_Ready(client))
	{
		return;
	}
	int point = g_iLostMenuPoint[client];
	bool hats = g_iLostMenuGroup[client] == LOST_GROUP_HATS;
	Menu menu = new Menu(Menu_LostParticles);
	Titan_MenuTitle(menu, "Lost Trails -> %s -> %s\n \n", point == LOST_ALL ? "Apply To All" : g_sLostLabels[point], hats ? "Unusual Hat Effects" : "Unusual Taunt Effects");
	char current[LOST_VALUE_MAX], label[160], info[96];
	bool open = hats || Lost_HasPlus(client);
	Lost_MenuCurrent(client, current, sizeof(current));
	int from = hats ? 0 : LOST_TAUNT_FROM;
	int to = hats ? LOST_TAUNT_FROM : sizeof(g_sLostParticles);
	for (int i = from; i < to; i++)
	{
		bool selected = StrEqual(current, g_sLostParticles[i]);
		if (selected && position == -1)
		{
			position = (i - from) / 7 * 7;
		}
		Format(info, sizeof(info), "%s:%s", g_sLostParticles[i], g_sLostNames[i]);
		RoleMenu_Label(label, sizeof(label), g_sLostNames[i], GROUP_PLUS, open, selected, TITAN_MENU_WIDTH);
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
	if (Lost_Refuse(client, point, value, name))
	{
		return;
	}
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
		PrintHintText(client, "Updated special lost trail to \"%s\".", name);
	}
	else
	{
		PrintHintText(client, "Updated lost trail to \"%s\".", name);
	}
}

/**
 * Random (once): one random effect is picked now and saved as the player's
 * choice, so it stays until they change it. Apply To All rolls each of the
 * six particle points on its own. Without Titan+ only hat effects are rolled.
 */
void Lost_SelectRandomOnce(int client)
{
	int point = g_iLostMenuPoint[client];
	if (point == LOST_POINTS - 1)
	{
		if (Lost_Refuse(client, point, "Random", "Random (once)"))
		{
			return;
		}
		int pick = GetRandomInt(0, sizeof(g_sLostSpecial) - 1);
		Lost_Select(client, g_sLostSpecial[pick], g_sLostSpecialNames[pick]);
		return;
	}
	if (point != LOST_ALL)
	{
		int pick = Lost_Roll(client);
		Lost_Select(client, g_sLostParticles[pick], g_sLostNames[pick]);
		return;
	}
	int saved = 0;
	for (int i = 0; i < LOST_POINTS - 1; i++)
	{
		int pick = Lost_Roll(client);
		if (!Plus_SetLostTrail(client, g_sLostKeys[i], g_sLostParticles[pick]))
		{
			Plus_Reply(client, "Your lost trail could not be saved right now.");
			break;
		}
		strcopy(g_sLost[client][i], LOST_VALUE_MAX, g_sLostParticles[pick]);
		saved++;
	}
	if (saved == 0)
	{
		return;
	}
	g_bLostMenuPicked[client] = true;
	Lost_Spawn(client);
	if (saved == LOST_POINTS - 1)
	{
		PrintHintText(client, "Each lost trail got its own random effect.");
	}
}

/* ----------------------------------- copy ---------------------------------- */

void Lost_CopyMenu(int client)
{
	Menu menu = new Menu(Menu_LostCopy);
	Titan_MenuTitle(menu, "Lost Trails -> Copy\n \n");
	menu.AddItem("aim", ">> Looking at Player");
	char id[16], name[MAX_NAME_LENGTH], label[MAX_NAME_LENGTH];
	for (int i = 1; i <= MaxClients; i++)
	{
		if (Plus_IsHuman(i) && i != client)
		{
			IntToString(GetClientUserId(i), id, sizeof(id));
			GetClientName(i, name, sizeof(name));
			TitanMenu_Fit(label, sizeof(label), name);
			menu.AddItem(id, label);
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
			Lost_Menu(client, g_iLostMenuFirst[client]);
		}
	}
	else if (action == MenuAction_Select)
	{
		char info[16];
		menu.GetItem(item, info, sizeof(info));
		int target = StrEqual(info, "aim") ? GetClientAimTarget(client, true) : GetClientOfUserId(StringToInt(info));
		if (!Plus_IsHuman(target) || target == client)
		{
			Plus_Reply(client, StrEqual(info, "aim") ? "Look at a player first, then pick this row."
				: "The target has left the server and is no longer valid.");
			Lost_CopyMenu(client);
			return 0;
		}
		Lost_Copy(client, target);
	}
	return 0;
}

/** Without Titan+ only the points with a hat effect, Random or nothing are taken; the server does the same. A target not loaded yet has no trails here. */
void Lost_Copy(int client, int target)
{
	int left = 0;
	for (int i = 0; i < LOST_PARTICLE_POINTS; i++)
	{
		left += Lost_MayWear(client, i, g_sLost[target][i]) ? 0 : 1;
	}
	if (left == LOST_PARTICLE_POINTS)
	{
		Plus_Reply(client, "%N wears only unusual taunt effects, which need Titan+. Get it at titan.tf/plus or type /plus.", target);
		Lost_Menu(client, g_iLostMenuFirst[client]);
		return;
	}
	char steamId[24];
	if (!g_Plus[target].loaded || !TitanAPI_GetSteamId64(target, steamId, sizeof(steamId)))
	{
		Plus_Reply(client, "%N's account is still loading. Try again in a moment.", target);
		Lost_Menu(client, g_iLostMenuFirst[client]);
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
	for (int i = 0; i < LOST_PARTICLE_POINTS; i++)
	{
		if (!Lost_MayWear(client, i, g_sLost[target][i]))
		{
			continue;
		}
		strcopy(g_sLost[client][i], LOST_VALUE_MAX, g_sLost[target][i]);
		patch.SetString(g_sLostKeys[i], g_sLost[target][i]);
	}
	TitanAPI_PatchLocal(client, "plus.lostTrails", patch);
	delete patch;
	Lost_Spawn(client);
	PrintHintText(client, "Copied %N's lost trails.", target);
	if (left > 0)
	{
		Plus_Reply(client, "The unusual taunt effects of %N were left out: they need Titan+.", target);
	}
	Lost_Menu(client, g_iLostMenuFirst[client]);
}
