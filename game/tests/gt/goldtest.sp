// Scratch test (#1659), only on a throwaway GitHub runner: every weapon of TF2 under the Golden skin.
#define GT_FILE "addons/sourcemod/data/gt-items.txt"
static ArrayList s_List[10];
static int s_At[10], s_Bot[10], s_Ent[10], s_Bad, s_Done, s_Most;
static char s_Now[10][160];
static bool s_Worn[10], s_Again[10];

void GoldTest_Init()
{
	RegServerCmd("gt_bots", Command_GtBots, "gt");
	RegServerCmd("gt_items", Command_GtItems, "gt");
	RegServerCmd("gt_robots", Command_GtRobots, "gt");
	RegServerCmd("gt_dump", Command_GtDump, "gt");
}

public Action Command_GtBots(int args)
{
	for (int cls = 1; cls <= 9; cls++)
	{
		char name[32];
		FormatEx(name, sizeof(name), "Test %s", g_sClassNames[cls]);
		int bot = CreateFakeClient(name);
		ChangeClientTeam(bot, 2);
		TF2_SetPlayerClass(bot, view_as<TFClassType>(cls));
		TF2_RespawnPlayer(bot);
		SetEntProp(bot, Prop_Data, "m_takedamage", 1);
		s_Bot[cls] = bot;
	}
	PrintToServer("GT bots in");
	return Plugin_Handled;
}

static int Gt_Give(int client, int item, char[] classname)
{
	if (StrContains(classname, "tf_wearable") == 0)
	{
		return SkinApply_GiveItem(client, item, classname);
	}
	Handle spec = TF2Items_CreateItem(OVERRIDE_ALL | FORCE_GENERATION);
	TF2Items_SetClassname(spec, classname);
	TF2Items_SetItemIndex(spec, item);
	TF2Items_SetQuality(spec, 6);
	TF2Items_SetLevel(spec, 1);
	int weapon = TF2Items_GiveNamedItem(client, spec);
	delete spec;
	if (weapon <= MaxClients || !IsValidEntity(weapon))
	{
		return -1;
	}
	EquipPlayerWeapon(client, weapon);
	SetEntProp(weapon, Prop_Send, "m_bValidatedAttachedEntity", 1);
	FakeClientCommand(client, "use %s", classname);
	if (GetEntPropEnt(client, Prop_Send, "m_hActiveWeapon") != weapon)
	{
		SetEntPropEnt(client, Prop_Send, "m_hActiveWeapon", weapon);
		SetEntProp(weapon, Prop_Send, "m_fEffects", GetEntProp(weapon, Prop_Send, "m_fEffects") & ~SKIN_EF_NODRAW);
		SkinWeapons_OnSwitch(client, weapon);
	}
	return weapon;
}

static void Gt_Strip(int client)
{
	for (int slot = 0; slot < 6; slot++)
	{
		TF2_RemoveWeaponSlot(client, slot);
	}
}

public Action Command_GtItems(int args)
{
	File file = OpenFile(GT_FILE, "r");
	char line[160];
	for (int cls = 1; cls <= 9; cls++)
	{
		s_List[cls] = new ArrayList(ByteCountToCells(160));
		s_At[cls] = -1;
	}
	while (file.ReadLine(line, sizeof(line)))
	{
		TrimString(line);
		if (line[0] != '\0')
		{
			s_List[line[0] - '0'].PushString(line[2]);
		}
	}
	delete file;
	for (int cls = 1; cls <= 9; cls++)
	{
		strcopy(g_sSkinLive[s_Bot[cls]], SKIN_VALUE_MAX, g_sStatueSkin[STATUE_GOLD]);
		SkinApply_Put(s_Bot[cls]);
	}
	CreateTimer(0.5, Timer_Gt, _, TIMER_REPEAT);
	return Plugin_Handled;
}

public Action Timer_Gt(Handle timer)
{
	bool more = false;
	for (int cls = 1; cls <= 9; cls++)
	{
		int client = s_Bot[cls];
		if (s_At[cls] >= 0 && s_At[cls] < s_List[cls].Length)
		{
			if (EntRefToEntIndex(s_Ent[cls]) <= MaxClients && !s_Again[cls])
			{
				PrintToServer("GT again %s | %s: the round took it away", g_sClassNames[cls], s_Now[cls]);
				s_Again[cls] = true;
				s_At[cls]--;
			}
			else
			{
				s_Again[cls] = false;
				Gt_Check(client, cls);
			}
		}
		s_At[cls]++;
		if (s_At[cls] >= s_List[cls].Length)
		{
			continue;
		}
		more = true;
		if (!IsPlayerAlive(client))
		{
			PrintToServer("GT DEAD %s", g_sClassNames[cls]);
			TF2_RespawnPlayer(client);
		}
		char line[160], part[3][64];
		s_List[cls].GetString(s_At[cls], line, sizeof(line));
		ExplodeString(line, ";", part, 3, 64);
		strcopy(s_Now[cls], 160, line);
		if (s_Worn[cls] && EntRefToEntIndex(s_Ent[cls]) > MaxClients)
		{
			TF2_RemoveWearable(client, EntRefToEntIndex(s_Ent[cls]));
		}
		Gt_Strip(client);
		s_Worn[cls] = StrContains(part[1], "tf_wearable") == 0;
		int entity = Gt_Give(client, StringToInt(part[0]), part[1]);
		s_Ent[cls] = entity == -1 ? INVALID_ENT_REFERENCE : EntIndexToEntRef(entity);
		if (s_Worn[cls])
		{
			SkinWeapons_Put(client, STATUE_GOLD);
		}
	}
	if (more)
	{
		return Plugin_Continue;
	}
	PrintToServer("GT ITEMS DONE %d checked, %d bad, most copies of one player %d", s_Done, s_Bad, s_Most);
	return Plugin_Stop;
}

static void Gt_Check(int client, int cls)
{
	int entity = EntRefToEntIndex(s_Ent[cls]), copies = 0, copy = -1;
	char text[256] = "NOT GIVEN";
	bool ok = false;
	static const char kinds[][] = { "tf_wearable", "tf_wearable_vm" };
	for (int i = 0; i < 2; i++)
	{
		int wearable = -1;
		while ((wearable = FindEntityByClassname(wearable, kinds[i])) != -1)
		{
			copies += SkinCopy_Owns(client, wearable) ? 1 : 0;
		}
	}
	s_Most = copies > s_Most ? copies : s_Most;
	if (entity > MaxClients)
	{
		if (s_Worn[cls])
		{
			copy = SkinCopy_Of(client, entity);
			int c[4];
			GetEntityRenderColor(entity, c[0], c[1], c[2], c[3]);
			ok = copy != -1 && c[0] == 255 && c[1] == 196 && c[2] == 48;
			FormatEx(text, sizeof(text), "worn, copy item %d, colour %d %d %d", copy == -1 ? -1 : GetEntProp(copy, Prop_Send, "m_iItemDefinitionIndex"), c[0], c[1], c[2]);
		}
		else
		{
			ok = SkinWeapons_Shows(client, STATUE_GOLD, text, sizeof(text));
			if (SkinWeapons_Active(client) != entity)
			{
				ok = false;
				StrCat(text, sizeof(text), " (ANOTHER WEAPON IN THE HANDS)");
			}
		}
	}
	s_Done++;
	s_Bad += ok ? 0 : 1;
	int item = entity > MaxClients ? GetEntProp(entity, Prop_Send, "m_iItemDefinitionIndex") : -1;
	PrintToServer("GT %s %s | %s | item now %d | %s | %d copies", ok ? "ok" : "BAD", g_sClassNames[cls], s_Now[cls], item, text, copies);
}

/** No skin; the weapons a robot has, then titan-mvm's call through gt-robot.smx. */
public Action Command_GtRobots(int args)
{
	static const int items[] = { 0, 45, 56, 442, 308, 305, 43, 38, 61, 527 };
	static const char names[][] = { "", "tf_weapon_scattergun", "tf_weapon_compound_bow", "tf_weapon_raygun", "tf_weapon_grenadelauncher", "tf_weapon_crossbow", "tf_weapon_fists", "tf_weapon_fireaxe", "tf_weapon_revolver", "tf_weapon_shotgun_primary" };
	for (int cls = 1; cls <= 9; cls++)
	{
		int client = s_Bot[cls];
		g_sSkinLive[client][0] = '\0';
		SkinApply_Remove(client);
		PrintToServer("GT clean %s: %s", g_sClassNames[cls], SkinWeapons_Clean(client) ? "ok" : "BAD");
		Gt_Strip(client);
		char name[64];
		strcopy(name, sizeof(name), names[cls]);
		Gt_Give(client, items[cls], name);
	}
	return Plugin_Handled;
}

public Action Command_GtDump(int args)
{
	for (int cls = 1; cls <= 9; cls++)
	{
		int client = s_Bot[cls], weapon = SkinWeapons_Active(client), c[4];
		char how[128] = "no weapon";
		bool gold = weapon != -1 && SkinWeapons_HasGold(client, weapon, how, sizeof(how));
		if (weapon != -1)
		{
			GetEntityRenderColor(weapon, c[0], c[1], c[2], c[3]);
		}
		PrintToServer("GT robot %s item %d gold %d (%s) colour %d %d %d copies %d", g_sClassNames[cls], weapon == -1 ? -1 : GetEntProp(weapon, Prop_Send, "m_iItemDefinitionIndex"), gold, how, c[0], c[1], c[2], SkinCopy_Any(client));
	}
	PrintToServer("GT DUMP DONE");
	return Plugin_Handled;
}
