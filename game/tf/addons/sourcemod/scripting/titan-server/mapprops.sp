// titan-server: props and pickups of a map whose model nobody ever shipped show a big ERROR sign (titantf/titan#3709,
// titantf/titan#3887, titantf/titan#4696), and a sky that does not exist draws as nothing (titantf/titan#4200). A teleporter to a point that
// the map does not have moves nobody (titantf/titan#4344).
// They are changed before the map's entities exist. The lists are in mapprops-pure.sp and mapfiles-pure.sp.

void MapProps_OnMapInit(const char[] map)
{
	if (!MapProps_Listed(map))
	{
		return;
	}
	char id[16], model[PLATFORM_MAX_PATH], sky[64], scale[8];
	bool newSky = MapProps_Sky(map, sky, sizeof(sky));
	int changed = 0;
	for (int i = EntityLump.Length() - 1; i >= 0; i--)
	{
		EntityLumpEntry entry = EntityLump.Get(i);
		model[0] = '\0';
		bool found = entry.GetNextKey("hammerid", id, sizeof(id)) != -1 && MapProps_Find(map, id, model, sizeof(model));
		int key = entry.FindKey("model");
		scale[0] = '\0';
		if (!found && key != -1)
		{
			entry.Get(key, _, _, model, sizeof(model));
			found = MapProps_Model(map, model, sizeof(model), scale, sizeof(scale));
		}
		int texture = found ? -1 : entry.FindKey("texture");
		if (texture != -1)
		{
			entry.Get(texture, _, _, model, sizeof(model));
			found = MapProps_Decal(map, model);
			model[0] = '\0';
		}
		bool gone = found && model[0] == '\0';
		if (found && !gone && key != -1)
		{
			entry.Update(key, NULL_STRING, model);
		}
		if (scale[0] != '\0')
		{
			int size = entry.FindKey("modelscale");
			if (size != -1)
			{
				entry.Update(size, NULL_STRING, scale);
			}
			else
			{
				entry.Append("modelscale", scale);
			}
		}
		int pickup = entry.FindKey("powerup_model");
		if (pickup != -1)
		{
			entry.Get(pickup, _, _, model, sizeof(model));
			if (MapProps_Pickup(map, model, sizeof(model)))
			{
				entry.Update(pickup, NULL_STRING, model);
				changed++;
			}
		}
		int skyKey = newSky ? entry.FindKey("skyname") : -1;
		if (skyKey != -1)
		{
			entry.Update(skyKey, NULL_STRING, sky);
			changed++;
		}
		delete entry;
		if (found)
		{
			changed++;
			if (gone)
			{
				EntityLump.Erase(i);
			}
		}
	}
	char name[64], origin[64], angles[64];
	int at = 0;
	while (MapProps_NextPoint(map, at, name, sizeof(name), origin, sizeof(origin), angles, sizeof(angles)))
	{
		EntityLumpEntry point = EntityLump.Get(EntityLump.Append());
		point.Append("classname", "info_teleport_destination");
		point.Append("targetname", name);
		point.Append("origin", origin);
		point.Append("angles", angles);
		delete point;
		changed++;
	}
	LogMessage("Map props: %d on %s had a model, picture, sky or point that does not exist", changed, map);
}

void MapProps_OnMapStart()
{
	char map[PLATFORM_MAX_PATH], path[PLATFORM_MAX_PATH];
	GetCurrentMap(map, sizeof(map));
	int at = 0;
	while (MapProps_NextFile(map, at, path, sizeof(path)))
	{
		AddFileToDownloadsTable(path);
	}
}
