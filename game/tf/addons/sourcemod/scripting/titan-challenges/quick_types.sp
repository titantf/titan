// titan-challenges: quick challenge kinds (legacy GetRandomQuickChallenge and the
// memorise menus of titan/challenge/quick.sp). Kinds:
//  1 type the words      2 math (a op b)        3 math (a op b op c)   4 switch class
//  5 taunt               6 place a building     7 kill (type)          8 use a pack
//  9 memorise an order  10 word that appeared  11 word that did not   12 find the sentence
// Fix vs legacy: a division never uses 0 as divisor (legacy could produce inf).

#define QC_MATH_MAX 100

stock static void Qc_Word(char[] out, int maxlen)
{
	strcopy(out, maxlen, g_sQcWords[GetRandomInt(0, sizeof(g_sQcWords) - 1)]);
}

stock static void Qc_Class(char[] out, int maxlen)
{
	strcopy(out, maxlen, g_sQcMemorizeWords[GetRandomInt(0, sizeof(g_sQcMemorizeWords) - 1)]);
}

/** `count` random words joined by spaces. */
static void Qc_Words(int count, bool classes, char[] out, int maxlen)
{
	out[0] = '\0';
	char word[32];
	for (int i = 0; i < count; i++)
	{
		if (classes)
		{
			Qc_Class(word, sizeof(word));
		}
		else
		{
			Qc_Word(word, sizeof(word));
		}
		if (i > 0)
		{
			StrCat(out, maxlen, " ");
		}
		StrCat(out, maxlen, word);
	}
}

static int Qc_Operator()
{
	return GetRandomInt(1, 4); // 1 +, 2 -, 3 x, 4 /
}

static float Qc_Apply(int op, float a, float b)
{
	switch (op)
	{
		case 1: return a + b;
		case 2: return a - b;
		case 3: return a * b;
	}
	return a / b;
}

static void Qc_OpChar(int op, char[] out, int maxlen)
{
	strcopy(out, maxlen, op == 1 ? "+" : (op == 2 ? "-" : (op == 3 ? "x" : "/")));
}

static int Qc_Operand(int op)
{
	return GetRandomInt(op == 4 ? 1 : 0, QC_MATH_MAX);
}

/** Show `text` on every human's HUD for 10 s (legacy memorise HUD). */
static void Qc_ShowMemorize(const char[] text)
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client) && !IsFakeClient(client) && !(GetClientButtons(client) & IN_SCORE))
		{
			SetHudTextParams(-1.0, 0.3, 10.3, 255, 255, 255, 255);
			ShowSyncHudText(client, g_hQcHud, "%s", text);
		}
	}
	Qc_GameMessage(text, "voice_self", 10.0);
}

/**
 * Describe a random kind (or the forced one). With `set`, the round's answer
 * state is armed (answers, memorise strings, menus and timers).
 */
void Qc_Generate(bool set, char[] out, int maxlen)
{
	g_bQcMath = false;
	int kind = set && g_iQcForced > 0 ? g_iQcForced : GetRandomInt(1, QC_KINDS);
	if (set)
	{
		g_iQcType = kind;
	}
	char text[256];
	switch (kind)
	{
		case 1:
		{
			Qc_Words(5, false, text, sizeof(text));
			Format(out, maxlen, "Type '%s' into chat", text);
			if (set)
			{
				strcopy(g_sQcAnswer, sizeof(g_sQcAnswer), text);
			}
		}
		case 2:
		{
			int op = Qc_Operator();
			int a = GetRandomInt(0, QC_MATH_MAX), b = Qc_Operand(op);
			char sign[4];
			Qc_OpChar(op, sign, sizeof(sign));
			Format(out, maxlen, "%d %s %d = ?", a, sign, b);
			if (set)
			{
				g_iQcType = 1;
				g_bQcMath = true;
				IntToString(RoundFloat(Qc_Apply(op, float(a), float(b))), g_sQcAnswer, sizeof(g_sQcAnswer));
			}
		}
		case 3:
		{
			int op1 = Qc_Operator(), op2 = Qc_Operator();
			int a = Qc_Operand(op1), b = Qc_Operand(op1), c = Qc_Operand(op2);
			char sign1[4], sign2[4];
			Qc_OpChar(op1, sign1, sizeof(sign1));
			Qc_OpChar(op2, sign2, sizeof(sign2));
			Format(out, maxlen, "%d %s %d %s %d = ?", a, sign1, b, sign2, c);
			if (set)
			{
				g_iQcType = 1;
				g_bQcMath = true;
				float result;
				if (op2 >= 3)
				{
					// Legacy evaluation (kept): (b op2 c) op1 a when op2 is x or /.
					result = Qc_Apply(op1, Qc_Apply(op2, float(b), float(c)), float(a));
				}
				else
				{
					result = Qc_Apply(op2, Qc_Apply(op1, float(a), float(b)), float(c));
				}
				IntToString(RoundFloat(result), g_sQcAnswer, sizeof(g_sQcAnswer));
			}
		}
		case 4:
		{
			TFClassType class = view_as<TFClassType>(GetRandomInt(1, 9));
			if (set)
			{
				g_QcClass = class;
			}
			char name[16];
			Titan_ClassName(class, name, sizeof(name));
			name[0] = CharToUpper(name[0]);
			Format(out, maxlen, "Switch Class to '%s'", name);
		}
		case 5:
		{
			strcopy(out, maxlen, "Use a Taunt");
		}
		case 6:
		{
			int building = GetRandomInt(0, 3);
			if (set)
			{
				g_iQcBuilding = building;
			}
			static const char buildings[][] = { "Place a Building", "Place a 'Sentry Gun'", "Place a 'Dispenser'", "Place a 'Teleporter'" };
			strcopy(out, maxlen, buildings[building]);
		}
		case 7:
		{
			int kill = GetRandomInt(1, 6);
			if (set)
			{
				g_iQcKill = kill;
			}
			static const char kills[][] = { "", "Get a Kill", "Get a Headshot Kill", "Get a Backstab Kill", "Get an Explosive Kill", "Get a Melee Kill", "Get a Taunt Kill" };
			strcopy(out, maxlen, kills[kill]);
		}
		case 8:
		{
			int pack = GetRandomInt(1, 2);
			if (set)
			{
				g_iQcPack = pack;
			}
			strcopy(out, maxlen, pack == 1 ? "Use a 'Health Pack'" : "Use an 'Ammo Pack'");
		}
		case 9:
		{
			Qc_Words(4, true, text, sizeof(text));
			strcopy(out, maxlen, "You have 10 seconds to memorise this order");
			if (set)
			{
				strcopy(g_sQcMemorize, sizeof(g_sQcMemorize), text);
				Qc_ShowMemorize(text);
				CreateTimer(10.0, Qc_Timer_MemorizeOrder, _, TIMER_FLAG_NO_MAPCHANGE);
			}
		}
		case 10, 11:
		{
			Qc_Words(7, false, text, sizeof(text));
			strcopy(out, maxlen, "You have 10 seconds to memorise this sentence");
			if (set)
			{
				strcopy(g_sQcMemorize, sizeof(g_sQcMemorize), text);
				Qc_ShowMemorize(text);
				CreateTimer(10.0, kind == 10 ? Qc_Timer_WordAppeared : Qc_Timer_WordMissing, _, TIMER_FLAG_NO_MAPCHANGE);
			}
		}
		case 12:
		{
			strcopy(text, sizeof(text), g_sQcFindWords[GetRandomInt(0, sizeof(g_sQcFindWords) - 1)]);
			Format(out, maxlen, "Find the sentence that contains '%s'", text);
			if (set)
			{
				strcopy(g_sQcMemorize, sizeof(g_sQcMemorize), text);
				Qc_MenuFindSentence(text);
			}
		}
	}
}

/* --------------------------------- menus ---------------------------------- */

static Menu Qc_NewMenu(const char[] title)
{
	Menu menu = new Menu(Qc_MenuHandler);
	menu.SetTitle("%s\n(you only have one chance)\n \n", title);
	menu.ExitBackButton = false;
	return menu;
}

static void Qc_DisplayAll(Menu template)
{
	char info[256], display[256];
	int style;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!IsClientInGame(client) || IsFakeClient(client))
		{
			continue;
		}
		char title[256];
		template.GetTitle(title, sizeof(title));
		Menu menu = new Menu(Qc_MenuHandler);
		menu.SetTitle("%s", title);
		menu.ExitBackButton = false;
		for (int i = 0; i < template.ItemCount; i++)
		{
			template.GetItem(i, info, sizeof(info), style, display, sizeof(display));
			menu.AddItem(info, display, style);
		}
		menu.Display(client, 30);
	}
	delete template;
}

public Action Qc_Timer_MemorizeOrder(Handle timer)
{
	Menu menu = Qc_NewMenu("Find the Correct Order");
	int correct = GetRandomInt(1, 25);
	char option[256];
	for (int i = 1; i < 26; i++)
	{
		if (i == correct)
		{
			menu.AddItem(g_sQcMemorize, g_sQcMemorize);
			continue;
		}
		Qc_Words(4, true, option, sizeof(option));
		if (!StrEqual(option, g_sQcMemorize))
		{
			menu.AddItem(option, option);
		}
	}
	Qc_DisplayAll(menu);
	return Plugin_Stop;
}

public Action Qc_Timer_WordAppeared(Handle timer)
{
	Menu menu = Qc_NewMenu("Which word appeared in the sentence?");
	char words[7][32], option[32];
	int count = ExplodeString(g_sQcMemorize, " ", words, sizeof(words), sizeof(words[]));
	int correct = GetRandomInt(1, 25);
	for (int i = 1; i < 26; i++)
	{
		if (i == correct)
		{
			menu.AddItem(g_sQcMemorize, words[GetRandomInt(0, count - 1)]);
			continue;
		}
		Qc_Word(option, sizeof(option));
		if (StrContains(g_sQcMemorize, option) == -1)
		{
			menu.AddItem(option, option);
		}
	}
	Qc_DisplayAll(menu);
	return Plugin_Stop;
}

public Action Qc_Timer_WordMissing(Handle timer)
{
	Menu menu = Qc_NewMenu("Which word did NOT appear in the sentence?");
	char words[7][32], option[32];
	int count = ExplodeString(g_sQcMemorize, " ", words, sizeof(words), sizeof(words[]));
	int correct = GetRandomInt(1, 10);
	for (int i = 1; i < 11; i++)
	{
		if (i != correct)
		{
			menu.AddItem("", words[GetRandomInt(0, count - 1)]);
			continue;
		}
		// Legacy tried up to three random words for one that is not in the sentence.
		for (int attempt = 0; attempt < 3; attempt++)
		{
			Qc_Word(option, sizeof(option));
			if (StrContains(g_sQcMemorize, option) == -1)
			{
				menu.AddItem(g_sQcMemorize, option);
				break;
			}
		}
	}
	Qc_DisplayAll(menu);
	return Plugin_Stop;
}

void Qc_MenuFindSentence(const char[] word)
{
	char title[128], sentence[256], filler[256], classes[4][32];
	Format(title, sizeof(title), "Find the Sentence with '%s'", word);
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!IsClientInGame(client) || IsFakeClient(client))
		{
			continue;
		}
		Menu menu = Qc_NewMenu(title);
		int correct = GetRandomInt(1, 15);
		for (int i = 1; i < 16; i++)
		{
			if (i != correct)
			{
				Qc_Words(5, false, filler, sizeof(filler));
				menu.AddItem("", filler);
				continue;
			}
			for (int w = 0; w < 4; w++)
			{
				Qc_Class(classes[w], sizeof(classes[]));
			}
			// The word goes to a random position among four class names.
			int at = GetRandomInt(0, 4);
			sentence[0] = '\0';
			for (int w = 0, c = 0; w < 5; w++)
			{
				if (w > 0)
				{
					StrCat(sentence, sizeof(sentence), " ");
				}
				StrCat(sentence, sizeof(sentence), w == at ? word : classes[c++]);
			}
			menu.AddItem(word, sentence);
		}
		menu.Display(client, 30);
	}
}

public int Qc_MenuHandler(Menu menu, MenuAction action, int client, int param)
{
	if (action == MenuAction_Select)
	{
		if (g_iQcType < 9 || g_iQcType > 12)
		{
			PrintToChat(client, "\x07FFF8B0Too late.. the challenge has already expired.");
			return 0;
		}
		char info[256];
		menu.GetItem(param, info, sizeof(info));
		if (StrEqual(info, g_sQcMemorize))
		{
			Qc_EndRound(client);
			return 0;
		}
		char name[MAX_NAME_LENGTH + 16];
		Objective_ChatName(client, name, sizeof(name));
		PrintToChat(client, "\x07FFF8B0Oops.. that wasn't the correct answer.");
		PrintCenterText(client, "Ooops.. that wasn't the correct answer.");
		PrintToChatAll("%s did not get the answer!", name);
	}
	else if (action == MenuAction_End)
	{
		delete menu;
	}
	return 0;
}
