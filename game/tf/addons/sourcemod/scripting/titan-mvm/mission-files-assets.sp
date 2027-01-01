// titan-mvm: what mission-files.sp does with a custom file it found (titantf/titan#890): it goes in
// the download list, a model or sound is precached, and a model's parts and materials and a
// material's textures are queued in turn.

// "IDST", the first 4 bytes of a model file.
#define MISSION_FILES_MDL_ID 0x54534449

// No .dx80.vtx and .sw.vtx: include/titan/common/model.inc says why.
static const char g_sMissionFilesModelParts[][] = { ".vvd", ".dx90.vtx", ".phy" };

/**
 * True when a string table (downloadables, modelprecache, soundprecache) has `entry` already, as after a
 * plugin reload (titantf/titan#1579), or has room to spare for it. Otherwise the file counts as left out.
 */
bool MissionFiles_Room(const char[] table, const char[] entry)
{
	int index = FindStringTable(table);
	if (index != INVALID_STRING_TABLE)
	{
		int used = GetStringTableNumStrings(index);
		int found = FindStringIndex(index, entry);
		// "Not found" is -1 or 65535, depending on the game.
		if ((found >= 0 && found < used) || used + MISSION_FILES_HEADROOM < GetStringTableMaxStrings(index))
		{
			return true;
		}
	}
	if (g_iMissionFilesFull++ == 0)
	{
		FormatEx(g_sMissionFilesFull, sizeof(g_sMissionFilesFull), "%s (%s)", entry, table);
	}
	return false;
}

void MissionFiles_Download(const char[] name)
{
	if (g_bMissionFilesCount)
	{
		g_iMissionFilesDownloads++;
		return;
	}
	if (!g_bMissionFilesOffer)
	{
		g_iMissionFilesLater++;
		return;
	}
	if (g_bMissionFilesBare && StrContains(name, STOCK_PICTURE, false) == 0)
	{
		g_iMissionFilesLater++;
		return;
	}
	if (!MissionFiles_Room("downloadables", name))
	{
		return;
	}
	AddFileToDownloadsTable(name);
	g_iMissionFilesDownloads++;
}

void MissionFiles_Sound(const char[] name)
{
	// The game names a sound without the leading "sound/".
	if (g_bMissionFilesCount || !MissionFiles_Room("soundprecache", name[6]))
	{
		return;
	}
	PrecacheSound(name[6], true);
	g_iMissionFilesSounds++;
}

void MissionFiles_Model(const char[] name, const char[] disk)
{
	if (!g_bMissionFilesCount && MissionFiles_Room("modelprecache", name))
	{
		PrecacheModel(name, true);
		g_iMissionFilesModels++;
	}
	char base[PLATFORM_MAX_PATH], path[PLATFORM_MAX_PATH];
	strcopy(base, sizeof(base), name);
	base[strlen(base) - 4] = '\0';
	for (int i = 0; i < sizeof(g_sMissionFilesModelParts); i++)
	{
		FormatEx(path, sizeof(path), "%s%s", base, g_sMissionFilesModelParts[i]);
		// Every model has a .vvd and a .dx90.vtx; the rest depends on how it was compiled.
		MissionFiles_Queue(path, i > 1);
	}
	MissionFiles_ReadModel(name, disk);
}

/**
 * Queues the materials a model uses: materials/<one of its material folders>/<texture>.vmt.
 * Offsets from studiohdr_t: numtextures 204, textureindex 208, numcdtextures 212,
 * cdtextureindex 216; a mstudiotexture_t is 64 bytes and starts with its name's offset.
 */
void MissionFiles_ReadModel(const char[] name, const char[] disk)
{
	File file = OpenFile(disk, "rb");
	if (file == null)
	{
		return;
	}
	int id, textures, textureIndex, folders, folderIndex, offset;
	if (!file.ReadInt32(id) || id != MISSION_FILES_MDL_ID || !file.Seek(204, SEEK_SET)
		|| !file.ReadInt32(textures) || !file.ReadInt32(textureIndex)
		|| !file.ReadInt32(folders) || !file.ReadInt32(folderIndex)
		|| textures < 0 || textures > 256 || folders < 0 || folders > 64)
	{
		delete file;
		return;
	}
	ArrayList list = new ArrayList(ByteCountToCells(PLATFORM_MAX_PATH));
	char text[PLATFORM_MAX_PATH];
	for (int i = 0; i < folders; i++)
	{
		if (file.Seek(folderIndex + 4 * i, SEEK_SET) && file.ReadInt32(offset)
			&& file.Seek(offset, SEEK_SET) && file.ReadString(text, sizeof(text)) >= 0)
		{
			MissionFiles_Folder(text, sizeof(text));
			list.PushString(text);
		}
	}
	if (list.Length == 0)
	{
		list.PushString("");
	}
	char texture[PLATFORM_MAX_PATH], path[PLATFORM_MAX_PATH], found[PLATFORM_MAX_PATH], spelt[PLATFORM_MAX_PATH];
	for (int t = 0; t < textures; t++)
	{
		int start = textureIndex + 64 * t;
		if (!file.Seek(start, SEEK_SET) || !file.ReadInt32(offset)
			|| !file.Seek(start + offset, SEEK_SET) || file.ReadString(texture, sizeof(texture)) < 0)
		{
			continue;
		}
		ReplaceString(texture, sizeof(texture), "\\", "/");
		bool exists = false;
		for (int i = 0; i < list.Length; i++)
		{
			list.GetString(i, text, sizeof(text));
			FormatEx(path, sizeof(path), "materials/%s%s.vmt", text, texture);
			int where = MissionFiles_Find(path, found, spelt);
			exists = exists || where != -1;
			if (where == 1)
			{
				MissionFiles_Queue(path, true);
			}
		}
		if (!exists)
		{
			FormatEx(path, sizeof(path), "material %s of %s", texture, name);
			MissionFiles_Missing(path);
		}
	}
	delete list;
	delete file;
}

/** A model's material folder ("models\bots\heavy\") as a path with a trailing slash. */
void MissionFiles_Folder(char[] folder, int maxlen)
{
	ReplaceString(folder, maxlen, "\\", "/");
	int start = 0;
	while (folder[start] == '/')
	{
		start++;
	}
	if (start > 0)
	{
		char rest[PLATFORM_MAX_PATH];
		strcopy(rest, sizeof(rest), folder[start]);
		strcopy(folder, maxlen, rest);
	}
	int len = strlen(folder);
	if (len > 0 && folder[len - 1] != '/' && len + 1 < maxlen)
	{
		folder[len] = '/';
		folder[len + 1] = '\0';
	}
}

/** Queues what a material needs: its textures ($basetexture and the like) and an `include`. */
void MissionFiles_ReadMaterial(const char[] disk)
{
	File file = OpenFile(disk, "r");
	if (file == null)
	{
		return;
	}
	char line[MISSION_FILES_LINE], key[64], value[PLATFORM_MAX_PATH], path[PLATFORM_MAX_PATH];
	while (file.ReadLine(line, sizeof(line)))
	{
		MissionFiles_Uncomment(line);
		TrimString(line);
		int next = BreakString(line, key, sizeof(key));
		if (next == -1)
		{
			continue;
		}
		BreakString(line[next], value, sizeof(value));
		if (StrEqual(key, "include", false))
		{
			MissionFiles_AddRaw(value);
			continue;
		}
		if ((key[0] != '$' && key[0] != '%') || !(IsCharAlpha(value[0]) || value[0] == '_'))
		{
			continue;
		}
		ReplaceString(value, sizeof(value), "\\", "/");
		if (MissionFiles_EndsWith(value, ".vtf"))
		{
			value[strlen(value) - 4] = '\0';
		}
		FormatEx(path, sizeof(path), "materials/%s.vtf", value);
		// Other parameters ($surfaceprop metal) hold words that are not files.
		bool texture = StrContains(key, "texture", false) != -1 || StrEqual(key, "$bumpmap", false);
		MissionFiles_Queue(path, !texture);
	}
	delete file;
}
