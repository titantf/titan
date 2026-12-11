// titan-cosmetics: the speak menu (legacy titan/misc/speak/function.sp): play
// any of ~8 600 voice lines on the player's voice channel, heard by everyone.
// The previous line of the player is stopped first. Tables in speak_data.sp.

static const char g_sSpeakCategories[][] =
{
	"Bombinomicon",
	"HHH",
	"Monoculus",
	"Mann Brothers",
	"Merasmus",
	"Wheatley",
	"Destruction Robot",
	"Miss Pauling",
	"Administrator",
	"Scout",
	"Soldier",
	"Pyro",
	"Demoman",
	"Heavy",
	"Engineer",
	"Medic",
	"Sniper",
	"Spy",
	"Others"
};

int g_iSpeakCategory[MAXPLAYERS + 1];
char g_sSpeakLast[MAXPLAYERS + 1][PLATFORM_MAX_PATH];

void Speak_Init()
{
	// No sm_say: stock basechat owns it (admin broadcast), docs/ops/game-servers.md.
	static const char aliases[][] = { "sm_speak", "sm_speakmenu", "sm_vo", "sm_voice", "sm_voices", "sm_voiceline", "sm_voicelines" };
	for (int i = 0; i < sizeof(aliases); i++)
	{
		RegConsoleCmd(aliases[i], Command_Speak, "Open the voice line menu");
	}
}

void Speak_OnDisconnect(int client)
{
	g_sSpeakLast[client][0] = '\0';
	g_iSpeakCategory[client] = 0;
}

/** Number of lines of a category. */
int Speak_Count(int category)
{
	switch (category)
	{
		case 0:
		{
			return sizeof(g_sSpeakBombinomicon);
		}
		case 1:
		{
			return sizeof(g_sSpeakHHH);
		}
		case 2:
		{
			return sizeof(g_sSpeakMonoculus);
		}
		case 3:
		{
			return sizeof(g_sSpeakMannBrothers);
		}
		case 4:
		{
			return sizeof(g_sSpeakMeasmus);
		}
		case 5:
		{
			return sizeof(g_sSpeakWheatley);
		}
		case 6:
		{
			return sizeof(g_sSpeakDestructionBot);
		}
		case 7:
		{
			return sizeof(g_sSpeakMissPauling);
		}
		case 8:
		{
			return sizeof(g_sSpeakAdministrator);
		}
		case 9:
		{
			return sizeof(g_sSpeakScout);
		}
		case 10:
		{
			return sizeof(g_sSpeakSoldier);
		}
		case 11:
		{
			return sizeof(g_sSpeakPyro);
		}
		case 12:
		{
			return sizeof(g_sSpeakDemoman);
		}
		case 13:
		{
			return sizeof(g_sSpeakHeavy);
		}
		case 14:
		{
			return sizeof(g_sSpeakEngineer);
		}
		case 15:
		{
			return sizeof(g_sSpeakMedic);
		}
		case 16:
		{
			return sizeof(g_sSpeakSniper);
		}
		case 17:
		{
			return sizeof(g_sSpeakSpy);
		}
		case 18:
		{
			return sizeof(g_sSpeakOthers);
		}
	}
	return 0;
}

/** Sound path and display name of line `index` of `category`. */
void Speak_Line(int category, int index, char[] path, int pathLen, char[] name, int nameLen)
{
	switch (category)
	{
		case 0:
		{
			strcopy(path, pathLen, g_sSpeakBombinomicon[index]);
			strcopy(name, nameLen, g_sSpeakBombinomiconNames[index]);
		}
		case 1:
		{
			strcopy(path, pathLen, g_sSpeakHHH[index]);
			strcopy(name, nameLen, g_sSpeakHHHNames[index]);
		}
		case 2:
		{
			strcopy(path, pathLen, g_sSpeakMonoculus[index]);
			strcopy(name, nameLen, g_sSpeakMonoculusNames[index]);
		}
		case 3:
		{
			strcopy(path, pathLen, g_sSpeakMannBrothers[index]);
			strcopy(name, nameLen, g_sSpeakMannBrothersNames[index]);
		}
		case 4:
		{
			strcopy(path, pathLen, g_sSpeakMeasmus[index]);
			strcopy(name, nameLen, g_sSpeakMeasmusNames[index]);
		}
		case 5:
		{
			strcopy(path, pathLen, g_sSpeakWheatley[index]);
			strcopy(name, nameLen, g_sSpeakWheatleyNames[index]);
		}
		case 6:
		{
			strcopy(path, pathLen, g_sSpeakDestructionBot[index]);
			strcopy(name, nameLen, g_sSpeakDestructionBotNames[index]);
		}
		case 7:
		{
			strcopy(path, pathLen, g_sSpeakMissPauling[index]);
			strcopy(name, nameLen, g_sSpeakMissPaulingNames[index]);
		}
		case 8:
		{
			strcopy(path, pathLen, g_sSpeakAdministrator[index]);
			strcopy(name, nameLen, g_sSpeakAdministratorNames[index]);
		}
		case 9:
		{
			strcopy(path, pathLen, g_sSpeakScout[index]);
			strcopy(name, nameLen, g_sSpeakScoutNames[index]);
		}
		case 10:
		{
			strcopy(path, pathLen, g_sSpeakSoldier[index]);
			strcopy(name, nameLen, g_sSpeakSoldierNames[index]);
		}
		case 11:
		{
			strcopy(path, pathLen, g_sSpeakPyro[index]);
			strcopy(name, nameLen, g_sSpeakPyroNames[index]);
		}
		case 12:
		{
			strcopy(path, pathLen, g_sSpeakDemoman[index]);
			strcopy(name, nameLen, g_sSpeakDemomanNames[index]);
		}
		case 13:
		{
			strcopy(path, pathLen, g_sSpeakHeavy[index]);
			strcopy(name, nameLen, g_sSpeakHeavyNames[index]);
		}
		case 14:
		{
			strcopy(path, pathLen, g_sSpeakEngineer[index]);
			strcopy(name, nameLen, g_sSpeakEngineerNames[index]);
		}
		case 15:
		{
			strcopy(path, pathLen, g_sSpeakMedic[index]);
			strcopy(name, nameLen, g_sSpeakMedicNames[index]);
		}
		case 16:
		{
			strcopy(path, pathLen, g_sSpeakSniper[index]);
			strcopy(name, nameLen, g_sSpeakSniperNames[index]);
		}
		case 17:
		{
			strcopy(path, pathLen, g_sSpeakSpy[index]);
			strcopy(name, nameLen, g_sSpeakSpyNames[index]);
		}
		case 18:
		{
			strcopy(path, pathLen, g_sSpeakOthers[index]);
			strcopy(name, nameLen, g_sSpeakOthersNames[index]);
		}
	}
}

public Action Command_Speak(int client, int args)
{
	if (!Cosmetics_IsHuman(client))
	{
		return Plugin_Handled;
	}
	Menu menu = new Menu(Menu_Speak);
	menu.SetTitle("Speak\n \n");
	char id[4];
	for (int i = 0; i < sizeof(g_sSpeakCategories); i++)
	{
		IntToString(i, id, sizeof(id));
		menu.AddItem(id, g_sSpeakCategories[i]);
	}
	menu.ExitBackButton = false;
	menu.Display(client, MENU_TIME_FOREVER);
	return Plugin_Handled;
}

public int Menu_Speak(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Select)
	{
		char id[4];
		menu.GetItem(item, id, sizeof(id));
		g_iSpeakCategory[client] = StringToInt(id);
		Speak_CategoryMenu(client, 0);
	}
	return 0;
}

void Speak_CategoryMenu(int client, int position)
{
	int category = g_iSpeakCategory[client];
	if (category < 0 || category >= sizeof(g_sSpeakCategories))
	{
		return;
	}
	Menu menu = new Menu(Menu_SpeakCategory);
	menu.SetTitle("Speak -> %s\n \n", g_sSpeakCategories[category]);
	char path[PLATFORM_MAX_PATH], name[96];
	int count = Speak_Count(category);
	for (int i = 0; i < count; i++)
	{
		Speak_Line(category, i, path, sizeof(path), name, sizeof(name));
		menu.AddItem(path, name);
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

public int Menu_SpeakCategory(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Cancel)
	{
		if (item == MenuCancel_ExitBack)
		{
			Command_Speak(client, 0);
		}
	}
	else if (action == MenuAction_Select)
	{
		char sound[PLATFORM_MAX_PATH];
		menu.GetItem(item, sound, sizeof(sound));
		if (g_sSpeakLast[client][0] != '\0')
		{
			StopSound(client, SNDCHAN_VOICE, g_sSpeakLast[client]);
		}
		strcopy(g_sSpeakLast[client], sizeof(g_sSpeakLast[]), sound);
		PrecacheSound(sound);
		EmitSoundToAll(sound, client, SNDCHAN_VOICE, _, _, 1.0, 100);
		Speak_CategoryMenu(client, menu.Selection);
	}
	return 0;
}
