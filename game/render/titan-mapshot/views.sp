// titan-mapshot: the views to shoot. The mapper's own cameras come first:
// point_devshot_camera (made for exactly this, "cameraname" and "FOV"), else
// info_observer_point (the spectator cameras, "targetname" and "fov"). Maps
// with neither get the fallback views (fallback.sp).

#define VIEWS_MAX         16
/** FOV of a camera that sets none (an info_observer_point "fov" of 0). */
#define VIEWS_DEFAULT_FOV 90.0

enum ViewSource
{
	ViewSource_Devshot,
	ViewSource_Observer,
	ViewSource_Fallback
}

enum struct MapView
{
	/** Caption: the camera's name in the map ("" when it has none). */
	char name[64];
	/** Eye position. */
	float pos[3];
	/** Pitch, yaw, roll. */
	float ang[3];
	float fov;
}

/** Adds the lump's cameras of one class (at most VIEWS_MAX); returns how many the map has. */
int Views_FromLump(ArrayList views, const char[] classname, const char[] nameKey, const char[] fovKey)
{
	int found = 0;
	char text[32];
	int count = EntityLump.Length();
	for (int i = 0; i < count; i++)
	{
		EntityLumpEntry entry = EntityLump.Get(i);
		MapView view;
		if (Lump_IsClass(entry, classname) && Lump_Vector(entry, "origin", view.pos))
		{
			found++;
			Lump_Vector(entry, "angles", view.ang);
			Lump_Value(entry, nameKey, view.name, sizeof(view.name));
			view.fov = Lump_Value(entry, fovKey, text, sizeof(text)) ? StringToFloat(text) : 0.0;
			if (view.fov <= 0.0)
			{
				view.fov = VIEWS_DEFAULT_FOV;
			}
			if (views.Length < VIEWS_MAX)
			{
				views.PushArray(view);
			}
		}
		delete entry;
	}
	return found;
}

/** Fills `views`; `found` is the number of cameras of the returned source (0 for the fallback). */
ViewSource Views_Collect(ArrayList views, int &found)
{
	found = Views_FromLump(views, "point_devshot_camera", "cameraname", "FOV");
	if (found > 0)
	{
		return ViewSource_Devshot;
	}
	found = Views_FromLump(views, "info_observer_point", "targetname", "fov");
	if (found > 0)
	{
		return ViewSource_Observer;
	}
	found = 0;
	Fallback_Collect(views);
	return ViewSource_Fallback;
}

public Action Command_Views(int args)
{
	static const char sources[][] = { "devshot", "observer", "fallback" };
	ArrayList views = new ArrayList(sizeof(MapView));
	int found;
	ViewSource source = Views_Collect(views, found);
	ReplyToCommand(0, "MAPSHOT SOURCE %s %d", sources[view_as<int>(source)], found);
	for (int i = 0; i < views.Length; i++)
	{
		MapView view;
		views.GetArray(i, view);
		ReplyToCommand(0, "MAPSHOT VIEW %d %.1f %.1f %.1f %.2f %.2f %.2f %.1f %s", i,
			view.pos[0], view.pos[1], view.pos[2], view.ang[0], view.ang[1], view.ang[2],
			view.fov, view.name);
	}
	ReplyToCommand(0, "MAPSHOT END views");
	delete views;
	return Plugin_Handled;
}
