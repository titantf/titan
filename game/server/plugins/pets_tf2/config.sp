// pets_tf2: configs/pets.cfg, read once per map (the old build read the file again for every pet).

void LoadConfig()
{
	char path[PLATFORM_MAX_PATH], key[32], value[PLATFORM_MAX_PATH];
	BuildPath(Path_SM, path, sizeof path, "configs/pets.cfg");
	KeyValues kv = new KeyValues("Pets");
	if (!kv.ImportFromFile(path))
	{
		delete kv;
		SetFailState("Unable to read %s", path);
	}
	g_Text.Clear();
	int count = 0, missing = 0;
	int groups[GROUP_COUNT]; // pets this server can show, by group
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
		g_Pet[i].group = PetGroup(g_Pet[i].flags);
		if (!g_Pet[i].missing)
			groups[g_Pet[i].group]++;
		g_Pet[i].canBeColored = kv.GetNum("can_be_colored", 1) == 1;
		g_Pet[i].hidden = kv.GetNum("hidden") == 1;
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
			FormatEx(key, sizeof key, "skin_%d_name", n);
			kv.GetString(key, value, sizeof value);
			FormatEx(key, sizeof key, "skin %d %d", i, n);
			g_Text.SetString(key, value);
		}
		kv.GetString("sound_jumping", g_Pet[i].soundJump, PLATFORM_MAX_PATH);
		g_Pet[i].pitch = kv.GetNum("pitch", SNDPITCH_NORMAL);
		kv.GetString("anim_idle", g_Pet[i].animIdle, NAME_LEN);
		kv.GetString("anim_walk", g_Pet[i].animWalk, NAME_LEN);
		kv.GetString("anim_jump", g_Pet[i].animJump, NAME_LEN);
		// How it moves (#1606); a pets.cfg without these keys gives a pet that follows smoothly and nothing more.
		kv.GetString("anim_kill", g_Pet[i].animKill, NAME_LEN);
		kv.GetString("idle_extra", g_Pet[i].extra, EXTRA_LEN);
		TrimString(g_Pet[i].extra);
		g_Pet[i].extras = 0; // counted when the names are checked (Anim_CheckAll)
		kv.GetString("motion", value, sizeof value, "none");
		g_Pet[i].motion = Move_Motion(value);
		g_Pet[i].moveRate = kv.GetFloat("move_rate");
		g_Pet[i].heightRest = kv.GetFloat("height_rest", -1.0);
		g_Pet[i].turn = kv.GetFloat("turn");
		g_Pet[i].lift = kv.GetFloat("lift");
		g_Pet[i].jumpFall = kv.GetFloat("jump_fall");
		g_Pet[i].height = kv.GetNum("height_type");
		g_Pet[i].heightCustom = kv.GetNum("height_custom");
		g_Pet[i].skin = kv.GetNum("skin");
		g_Pet[i].modelScale = kv.GetFloat("modelscale");
		kv.GoBack();
	}
	if (kv.JumpToKey("Downloads") && kv.GotoFirstSubKey(false))
	{
		do
		{
			kv.GetString(NULL_STRING, value, sizeof value);
			if (value[0] != '\0')
				AddFileToDownloadsTable(value);
		}
		while (kv.GotoNextKey(false));
	}
	delete kv;
	if (count == 0)
		SetFailState("No pets in %s", path);
	g_PetCount = count;
	LogMessage("pets_tf2 %s: %d pets from configs/pets.cfg, %d without a model on this server%s%s", TITAN_VERSION,
		count, missing, missing > 0 ? ", pet " : "", missingNames);
	LogMessage("pets_tf2 %s: %d free pets, %d Titan+ pets, %d staff pets on this server", TITAN_VERSION,
		groups[GROUP_FREE], groups[GROUP_PLUS], groups[GROUP_STAFF]);
}
