// titan-cosmetics: body colour (legacy titan/misc/body.sp, §16 row 1).
// `!bodycolor <r> <g> <b>` saves `cosmetics.set {kind:"bodyColor"}`; the colour
// is applied on the next resupply or spawn (Skin_OnInventory). The legacy
// Steam-group gate was always open and is not ported.

void Body_Init()
{
	static const char aliases[][] = { "sm_colorme", "sm_bodyc", "sm_colorb", "sm_bodycolor", "sm_colorbody" };
	for (int i = 0; i < sizeof(aliases); i++)
	{
		RegConsoleCmd(aliases[i], Command_BodyColor, "Set your body colour: <red 0-255> <green 0-255> <blue 0-255>");
	}
}

public Action Command_BodyColor(int client, int args)
{
	if (!Cosmetics_IsHuman(client))
	{
		return Plugin_Handled;
	}
	char text[16], parts[3][8];
	GetCmdArgString(text, sizeof(text));
	if (ExplodeString(text, " ", parts, sizeof(parts), sizeof(parts[])) < 3 || parts[0][0] == '\0' || parts[1][0] == '\0'
		|| parts[2][0] == '\0')
	{
		Cosmetics_Reply(client, "Usage: sm_bodycolor <red 0-255> <green 0-255> <blue 0-255>");
		return Plugin_Handled;
	}
	int r = StringToInt(parts[0]);
	int g = StringToInt(parts[1]);
	int b = StringToInt(parts[2]);
	if (r < 0 || r > 255 || g < 0 || g > 255 || b < 0 || b > 255)
	{
		Cosmetics_Reply(client, "Values must be within 0 to 255.");
		return Plugin_Handled;
	}
	JSONObject payload = new JSONObject();
	payload.SetString("kind", "bodyColor");
	payload.SetInt("r", r);
	payload.SetInt("g", g);
	payload.SetInt("b", b);
	JSONObject patch = new JSONObject();
	patch.SetInt("r", r);
	patch.SetInt("g", g);
	patch.SetInt("b", b);
	bool ok = Cosmetics_Emit(client, payload, "cosmetics.bodyColor", patch);
	delete payload;
	delete patch;
	if (!ok)
	{
		Cosmetics_Reply(client, "Your body color could not be saved right now.");
		return Plugin_Handled;
	}
	g_Cos[client].bodyR = r;
	g_Cos[client].bodyG = g;
	g_Cos[client].bodyB = b;
	Cosmetics_Reply(client, "Your body color has been updated. The changes will apply when you touch the resupply locker or on your next spawn.");
	return Plugin_Handled;
}
