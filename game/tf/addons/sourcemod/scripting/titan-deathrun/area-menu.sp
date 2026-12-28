// titan-deathrun: !drarea, the start and the finish of this map for staff with the config flag (#4164). It shows
// both as boxes in the world, says which one the staff member stands in, and saves a box between two corners for
// every server (`deathrun.area`). The website keeps who changed what in the staff log.

#define AREA_SHOW 60          // seconds the boxes stay
#define AREA_BEAM "materials/sprites/laserbeam.vmt"

static float s_vAreaCorner[MAXPLAYERS + 1][2][3];
static bool s_bAreaCorner[MAXPLAYERS + 1][2];
static int s_iAreaShow[MAXPLAYERS + 1];
static int s_iAreaBeam;

void AreaMenu_Init()
{
	RegAdminCmd("sm_drarea", Command_Area, ADMFLAG_CONFIG, "Shows, checks and sets the start and the finish of a Deathrun map: sm_drarea");
	CreateTimer(1.0, AreaMenu_OnSecond, _, TIMER_REPEAT);
}

void AreaMenu_OnMapStart()
{
	s_iAreaBeam = PrecacheModel(AREA_BEAM);
	for (int client = 0; client <= MaxClients; client++)
	{
		AreaMenu_OnDisconnect(client);
	}
}

void AreaMenu_OnDisconnect(int client)
{
	s_bAreaCorner[client][0] = false;
	s_bAreaCorner[client][1] = false;
	s_iAreaShow[client] = 0;
}

public Action Command_Area(int client, int args)
{
	if (!Dr_IsHuman(client))
	{
		char start[64], finish[64];
		Areas_Text(g_iDrStart, start, sizeof(start));
		Areas_Text(g_iDrFinish, finish, sizeof(finish));
		ReplyToCommand(client, "%sStart: %s. Finish: %s. Map: %s.", TITAN_TAG_PLAIN, start, finish, g_sDrMap);
		return Plugin_Handled;
	}
	if (!g_bDrMode)
	{
		ReplyToCommand(client, "%sThis is no Deathrun map.", TITAN_TAG_PLAIN);
		return Plugin_Handled;
	}
	s_iAreaShow[client] = AREA_SHOW;
	AreaMenu_Show(client);
	return Plugin_Handled;
}

static void AreaMenu_Show(int client)
{
	float at[3];
	GetClientAbsOrigin(client, at);
	bool start = Dr_BoxHolds(g_iDrStart, at);
	bool finish = Dr_BoxHolds(g_iDrFinish, at);
	Menu menu = new Menu(Menu_Area);
	Titan_MenuTitle(menu, "Deathrun areas\nStart: %s\nFinish: %s\nYou stand in: %s", Dr_BoxKnown(g_iDrStart) ? "set" : "none",
		Dr_BoxKnown(g_iDrFinish) ? "set" : "none", start && finish ? "both" : start ? "the start" : finish ? "the finish" : "neither");
	bool ready = s_bAreaCorner[client][0] && s_bAreaCorner[client][1];
	menu.AddItem("look", "Show both and check again");
	menu.AddItem("one", s_bAreaCorner[client][0] ? "First corner here (set)" : "First corner here");
	menu.AddItem("two", s_bAreaCorner[client][1] ? "Second corner here (set)" : "Second corner here");
	menu.AddItem("start", "Save as the start", ready ? ITEMDRAW_DEFAULT : ITEMDRAW_DISABLED);
	menu.AddItem("finish", "Save as the finish", ready ? ITEMDRAW_DEFAULT : ITEMDRAW_DISABLED);
	menu.AddItem("oldstart", "Put the first start back");
	menu.AddItem("oldfinish", "Put the first finish back");
	Titan_FitMenu(menu, "Deathrun areas");
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Menu_Area(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Select && CheckCommandAccess(client, "sm_drarea", ADMFLAG_CONFIG))
	{
		char info[12];
		menu.GetItem(item, info, sizeof(info));
		s_iAreaShow[client] = AREA_SHOW;
		if (StrEqual(info, "one") || StrEqual(info, "two"))
		{
			int corner = StrEqual(info, "one") ? 0 : 1;
			GetClientAbsOrigin(client, s_vAreaCorner[client][corner]);
			s_bAreaCorner[client][corner] = true;
		}
		else if (StrEqual(info, "start") || StrEqual(info, "finish"))
		{
			AreaMenu_Save(client, info, true);
		}
		else if (StrEqual(info, "oldstart") || StrEqual(info, "oldfinish"))
		{
			AreaMenu_Save(client, info[3], false);
		}
		AreaMenu_Show(client);
	}
	return 0;
}

static void AreaMenu_Save(int client, const char[] which, bool set)
{
	int box[6];
	if (set && !Dr_BoxOf(s_vAreaCorner[client][0], s_vAreaCorner[client][1], box))
	{
		Titan_PrintToChat(client, "That area is too small or too large: each side needs 1 to %d units.", DR_AREA_MAX);
		return;
	}
	if (!g_bApi)
	{
		Titan_PrintToChat(client, "Areas are saved on the website, and this server cannot reach it now.");
		return;
	}
	JSONObject payload = new JSONObject();
	payload.SetString("map", g_sDrMap);
	payload.SetString("which", which);
	if (set)
	{
		JSONArray list = new JSONArray();
		for (int i = 0; i < 6; i++)
		{
			list.PushInt(box[i]);
		}
		payload.Set("area", list);
		delete list;
	}
	else
	{
		payload.SetNull("area");
	}
	TitanAPI_EmitWithCallback(client, TITAN_EV_DEATHRUN_AREA, payload, TITAN_EV_DEATHRUN_AREA_FLAGS, AreaMenu_OnSaved, GetClientUserId(client));
	delete payload;
}

public void AreaMenu_OnSaved(TitanEventStatus status, const char[] eventId, const char[] code, JSONObject result, any userid)
{
	int client = GetClientOfUserId(userid);
	if (status == TitanEvent_Retry)
	{
		return; // still in the queue
	}
	bool saved = (status == TitanEvent_Applied || status == TitanEvent_Duplicate) && result != null;
	if (saved)
	{
		Areas_Load(0); // the last answer is from before this save
	}
	if (client < 1)
	{
		return;
	}
	if (saved)
	{
		Titan_PrintToChat(client, "Saved for every server. Runs of this round that did not begin in the start have no time.");
		return;
	}
	Titan_PrintToChat(client, "The website did not save that area (%s).", code);
}

// --- the boxes in the world ----------------------------------------------------

public Action AreaMenu_OnSecond(Handle timer)
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (s_iAreaShow[client] < 1 || !Dr_IsHuman(client))
		{
			continue;
		}
		s_iAreaShow[client]--;
		AreaMenu_Draw(client, g_iDrStart, { 100, 231, 101, 255 });
		AreaMenu_Draw(client, g_iDrFinish, { 255, 64, 64, 255 });
		int box[6];
		if (s_bAreaCorner[client][0] && s_bAreaCorner[client][1]
			&& Dr_BoxOf(s_vAreaCorner[client][0], s_vAreaCorner[client][1], box))
		{
			AreaMenu_Draw(client, box, { 224, 218, 102, 255 });
		}
	}
	return Plugin_Continue;
}

/** The twelve edges of a box, for a second. */
static void AreaMenu_Draw(int client, const int box[6], const int color[4])
{
	if (!Dr_BoxKnown(box) || s_iAreaBeam < 1)
	{
		return;
	}
	float from[3], to[3];
	for (int corner = 0; corner < 8; corner++)
	{
		for (int axis = 0; axis < 3; axis++)
		{
			if ((corner & (1 << axis)) != 0)
			{
				continue; // each edge once, from its low end
			}
			for (int i = 0; i < 3; i++)
			{
				from[i] = float(box[(corner & (1 << i)) != 0 ? i + 3 : i]);
			}
			to = from;
			to[axis] = float(box[axis + 3]);
			TE_SetupBeamPoints(from, to, s_iAreaBeam, 0, 0, 0, 1.1, 4.0, 4.0, 1, 0.0, color, 0);
			TE_SendToClient(client);
		}
	}
}
