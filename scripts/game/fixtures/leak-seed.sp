// seeded leaks: every function named Leak_* must be reported, every Ok_* must not
void Leak_Panel(int client)
{
	Panel hPanel = new Panel();
	hPanel.SetTitle("x");
	hPanel.Send(client, Handler_Panel, 10);
}

void Ok_Panel(int client)
{
	Panel panel = new Panel();
	panel.SetTitle("x");
	panel.Send(client, Handler_Panel, 10);
	delete panel;
}

void Leak_EarlyReturn(int client)
{
	Menu menu = new Menu(Handler_Good);
	if (client == 0)
	{
		return;
	}
	menu.Display(client, 0);
}

void Ok_NullGuard(int client)
{
	JSONObject o = view_as<JSONObject>(TitanAPI_GetJSON(client, "a"));
	if (o == null)
	{
		return;
	}
	PrintToServer("%d", o.GetInt("x"));
	delete o;
}

void Leak_OrGuard(int client)
{
	JSONArray a = view_as<JSONArray>(TitanAPI_GetJSON(client, "a"));
	if (a == null || a.Length == 0)
	{
		return;
	}
	delete a;
}

void Leak_JsonSet()
{
	JSONObject body = new JSONObject();
	JSONArray list = new JSONArray();
	body.Set("list", list);
	delete body;
}

int Leak_InlineGet(JSONArray arr)
{
	return view_as<JSONObject>(arr.Get(0)).GetInt("x");
}

void Leak_InlineArg(int client)
{
	TitanAPI_Emit(client, "x", new JSONObject());
}

void Leak_Snapshot(StringMap map)
{
	StringMapSnapshot snap = map.Snapshot();
	PrintToServer("%d", snap.Length);
}

void Ok_Ternary(JSONObject data)
{
	JSONObject err = data.HasKey("e") ? view_as<JSONObject>(data.Get("e")) : null;
	if (err != null)
	{
		delete err;
	}
}

void Leak_Ternary(JSONObject data)
{
	JSONObject err = data.HasKey("e") ? view_as<JSONObject>(data.Get("e")) : null;
	PrintToServer("%d", err != null);
}

void Ok_Timer()
{
	DataPack pack = new DataPack();
	pack.WriteCell(1);
	CreateTimer(1.0, Timer_X, pack, TIMER_DATA_HNDL_CLOSE);
}

ArrayList Ok_Return()
{
	ArrayList list = new ArrayList();
	return list;
}

void Leak_Menu(int client)
{
	Menu menu = new Menu(Handler_Bad);
	menu.Display(client, 0);
}

public int Handler_Good(Menu menu, MenuAction action, int a, int b)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	return 0;
}

public int Handler_Bad(Menu menu, MenuAction action, int a, int b)
{
	return 0;
}

void Leak_Legacy(int client)
{
	Handle hPanel = CreatePanel();
	SetPanelTitle(hPanel, "x");
	SendPanelToClient(hPanel, client, Handler_Panel, 10);
}

void Leak_File()
{
	File f = OpenFile("a", "r");
	if (f == null)
	{
		return;
	}
	PrintToServer("x");
}
