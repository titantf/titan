// pets_tf2: configs/pets.cfg, read at a map start when the file is new (the old build read it again for every pet).

static int g_ConfigTime; // when the file in use was written
static ArrayList g_Downloads; // its "Downloads": the game forgets the download list at every map change

/** A map starts: pets.cfg is read again when it is new, or when a model came that the server did not have (#2496). */
void Config_MapStart()
{
	char path[PLATFORM_MAX_PATH];
	BuildPath(Path_SM, path, sizeof path, "configs/pets.cfg");
	bool read = GetFileTime(path, FileTime_LastChange) != g_ConfigTime || g_ActsWrong > 0;
	for (int i = 1; i <= g_PetCount && !read; i++)
		read = g_Pet[i].missing && g_Pet[i].model[0] != '\0' && FileExists(g_Pet[i].model, true);
	if (read)
	{
		LoadConfig();
		return;
	}
	for (int i = 0; i < g_Downloads.Length; i++)
	{
		g_Downloads.GetString(i, path, sizeof path);
		AddFileToDownloadsTable(path);
	}
}

/** Checks the animation names and reads the sizes of all pets, about 0.3 seconds. */
void Pets_CheckAll()
{
	g_PetsChecked = Anim_CheckAll();
	Space_MeasureAll(); // after the animation names are right
}

void LoadConfig()
{
	g_PetsChecked = false;
	char path[PLATFORM_MAX_PATH], key[32], value[PLATFORM_MAX_PATH];
	BuildPath(Path_SM, path, sizeof path, "configs/pets.cfg");
	KeyValues kv = new KeyValues("Pets");
	if (!kv.ImportFromFile(path))
	{
		delete kv;
		SetFailState("Unable to read %s", path);
	}
	g_ConfigTime = GetFileTime(path, FileTime_LastChange);
	delete g_Downloads;
	g_Downloads = new ArrayList(ByteCountToCells(PLATFORM_MAX_PATH));
	g_Text.Clear();
	int count = 0, missing = 0;
	int staff = 0; // pets for staff that this server can show
	g_ActsWrong = 0;
	char missingNames[256];
	for (int i = 1; i <= MAX_PETS; i++)
	{
		IntToString(i, key, sizeof key);
		if (!kv.JumpToKey(key))
			break;
		count = i;
		kv.GetString("name", g_Pet[i].name, NAME_LEN);
		TrimString(g_Pet[i].name);
		kv.GetString("model", g_Pet[i].model, PLATFORM_MAX_PATH);
		// A model the server does not have (in TF2's VPKs or as a file) cannot be shown to anyone (#48).
		g_Pet[i].missing = g_Pet[i].model[0] == '\0' || !FileExists(g_Pet[i].model, true);
		if (g_Pet[i].missing)
		{
			missing++;
			if (strlen(missingNames) < sizeof missingNames - 8) // pet numbers, Format copes with the same buffer
				Format(missingNames, sizeof missingNames, "%s%s%d", missingNames, missingNames[0] == '\0' ? "" : " ", i);
		}
		kv.GetString("adminflag", value, sizeof value, "0");
		g_Pet[i].flags = ReadFlagString(value);
		g_Pet[i].staff = PetForStaff(g_Pet[i].flags);
		if (g_Pet[i].staff && !g_Pet[i].missing)
			staff++;
		g_Pet[i].canBeColored = kv.GetNum("can_be_colored", 1) == 1;
		g_Pet[i].skins = kv.GetNum("skins");
		g_Pet[i].sounds = 0;
		int sounds = kv.GetNum("sound_idle_amount");
		for (int n = 1; n <= sounds && n <= MAX_SOUNDS; n++)
		{
			if (n == 1)
				kv.GetString("sound_idle", value, sizeof value);
			else
			{
				FormatEx(key, sizeof key, "sound_idle_%d", n);
				kv.GetString(key, value, sizeof value);
			}
			if (value[0] == '\0')
				continue; // the Bot Workers have none
			FormatEx(key, sizeof key, "sound %d %d", i, ++g_Pet[i].sounds);
			g_Text.SetString(key, value);
		}
		for (int n = 1; n <= g_Pet[i].skins && n <= MAX_SKINS; n++)
		{
			FormatEx(key, sizeof key, "skin_%d_number", n);
			int skin = kv.GetNum(key, n - 1); // its number in the model (#2672)
			FormatEx(key, sizeof key, "skin_%d_name", n);
			kv.GetString(key, value, sizeof value);
			SetText("skin", i, skin, value);
			FormatEx(key, sizeof key, "skin_%d_groups", n);
			kv.GetString(key, value, sizeof value);
			SetText("groups", i, skin, value);
		}
		kv.GetString("sound_jumping", g_Pet[i].soundJump, PLATFORM_MAX_PATH);
		g_Pet[i].pitch = kv.GetNum("pitch", SNDPITCH_NORMAL);
		kv.GetString("anim_idle", g_Pet[i].animIdle, NAME_LEN);
		kv.GetString("anim_walk", g_Pet[i].animWalk, NAME_LEN);
		kv.GetString("anim_jump", g_Pet[i].animJump, NAME_LEN);
		// How it moves (#1606); a pets.cfg without these keys gives a pet that follows smoothly and nothing more.
		kv.GetString("anim_kill", g_Pet[i].animKill, NAME_LEN);
		kv.GetString("anim_eat", g_Pet[i].animEat, NAME_LEN);
		kv.GetString("favourite_food", g_Pet[i].favourite, FOOD_LEN);
		kv.GetString("idle_extra", g_Pet[i].extra, EXTRA_LEN);
		TrimString(g_Pet[i].extra);
		g_Pet[i].extras = 0; // counted when the names are checked (Anim_CheckAll)
		kv.GetString("motion", value, sizeof value, "none");
		g_Pet[i].motion = Move_Motion(value);
		g_Pet[i].moveRate = kv.GetFloat("move_rate");
		g_Pet[i].heightRest = kv.GetFloat("height_rest", -1.0);
		g_Pet[i].turn = kv.GetFloat("turn");
		g_Pet[i].lift = kv.GetFloat("lift");
		kv.GetVector("feet", g_Pet[i].feet);
		g_Pet[i].hasFeet = GetVectorLength(g_Pet[i].feet) > 0.0;
		kv.GetVector("wheels", g_Pet[i].wheels);
		ReadActs(kv, i);
		g_Pet[i].height = kv.GetNum("height_type");
		g_Pet[i].heightCustom = kv.GetNum("height_custom");
		g_Pet[i].skin = kv.GetNum("skin");
		g_Pet[i].modelScale = kv.GetFloat("modelscale");
		ReadHat(kv, i);
		g_Pet[i].sizeMin = kv.GetNum("size_min", SIZE_MIN);
		g_Pet[i].sizeMax = kv.GetNum("size_max", SIZE_MAX);
		kv.GoBack();
	}
	if (kv.JumpToKey("Downloads") && kv.GotoFirstSubKey(false))
	{
		do
		{
			kv.GetString(NULL_STRING, value, sizeof value);
			if (value[0] == '\0')
				continue;
			AddFileToDownloadsTable(value);
			g_Downloads.PushString(value);
		}
		while (kv.GotoNextKey(false));
	}
	delete kv;
	if (count == 0)
		SetFailState("No pets in %s", path);
	g_PetCount = count;
	LogMessage("pets_tf2 %s: %d pets from configs/pets.cfg, %d without a model on this server%s%s", TITAN_VERSION,
		count, missing, missing > 0 ? ", pet " : "", missingNames);
	LogMessage("pets_tf2 %s: %d pets for staff on this server", TITAN_VERSION, staff);
}

/** Where its hats stand (hats.sp, #1998): "hat" "x y z width turn", and "hat_on" "attachment x y z pitch yaw roll". */
static void ReadHat(KeyValues kv, int type)
{
	char value[128], words[7][NAME_LEN];
	kv.GetString("hat", value, sizeof value);
	int count = ExplodeString(value, " ", words, sizeof words, sizeof words[]);
	for (int i = 0; i < 4; i++)
		g_Pet[type].hat[i] = count >= 4 ? StringToFloat(words[i]) : 0.0;
	g_Pet[type].hatTurn = count >= 5 ? StringToFloat(words[4]) : 0.0;

	kv.GetString("hat_on", value, sizeof value);
	count = ExplodeString(value, " ", words, sizeof words, sizeof words[]);
	strcopy(g_Pet[type].hatOn, NAME_LEN, count == 7 ? words[0] : "");
	for (int i = 0; i < 3; i++)
	{
		g_Pet[type].hatOnAt[i] = count == 7 ? StringToFloat(words[1 + i]) : 0.0;
		g_Pet[type].hatOnTurn[i] = count == 7 ? StringToFloat(words[4 + i]) : 0.0;
	}
}

/** What a pet does and the other models it has for it (acts.sp, #1605); none of these keys = nothing. */
static void ReadActs(KeyValues kv, int type)
{
	char key[32], value[PLATFORM_MAX_PATH + 2 * NAME_LEN];
	kv.GetString("acts", value, sizeof value);
	TrimString(value);
	g_Pet[type].acts = Acts_Words(value, g_ActsWrong);
	kv.GetString("anim_act", g_Pet[type].animAct, NAME_LEN);
	g_Pet[type].body = kv.GetNum("body");
	ReadModel(kv, "model_near", "near", type, 0);
	ReadModel(kv, "model_act", "act", type, 0);
	ReadModel(kv, "model_done", "done", type, 0);
	g_Pet[type].hurts = 0;
	for (int n = 1; n <= MAX_HURTS; n++)
	{
		FormatEx(key, sizeof key, "model_hurt_%d", n);
		if (ReadModel(kv, key, "hurt", type, g_Pet[type].hurts + 1))
			g_Pet[type].hurts++;
	}

	// "part_1" "<model> <animation> <word>": a word is the pet's animation it joins, or when and how fast it plays.
	g_Pet[type].parts = 0;
	for (int n = 1; n < ACT_PARTS; n++)
	{
		FormatEx(key, sizeof key, "part_%d", n);
		kv.GetString(key, value, sizeof value);
		if (value[0] == '\0')
			break;
		char words[3][PLATFORM_MAX_PATH];
		ExplodeString(value, " ", words, sizeof words, sizeof words[]);
		if (!FileExists(words[0], true))
		{
			g_ActsWrong++;
			continue;
		}
		int part = ++g_Pet[type].parts;
		g_Pet[type].partShow[part - 1] = PART_ALWAYS;
		g_Pet[type].partRate[part - 1] = 0.0;
		SetText("part", type, part, words[0]);
		SetText("partanim", type, part, words[1]);
		if (StrEqual(words[2], "moving"))
			g_Pet[type].partShow[part - 1] = PART_MOVING;
		else if (StrEqual(words[2], "resting"))
			g_Pet[type].partShow[part - 1] = PART_RESTING;
		else if (StrContains(words[2], "rate:") == 0)
			g_Pet[type].partRate[part - 1] = StringToFloat(words[2][5]);
		else if (words[2][0] != '\0')
			SetText("partjoin", type, part, words[2]);
	}
}

static void SetText(const char[] what, int type, int n, const char[] value)
{
	char key[32];
	FormatEx(key, sizeof key, "%s %d %d", what, type, n);
	g_Text.SetString(key, value);
}

/** One model of an act into g_Text; false when there is none, or the server does not have it. */
static bool ReadModel(KeyValues kv, const char[] key, const char[] what, int type, int n)
{
	char model[PLATFORM_MAX_PATH];
	kv.GetString(key, model, sizeof model);
	if (model[0] == '\0')
		return false;
	if (!FileExists(model, true))
	{
		g_ActsWrong++;
		return false;
	}
	SetText(what, type, n, model);
	return true;
}
