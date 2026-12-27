// titan-server: the plugin report for the admin panel (`POST /plugins/report`,
// titantf/titan#690). Part of the plugin switch (plugins.sp): every plugin SourceMod
// has, the files it could not load (from "sm plugins list") and the files this
// server moved to plugins/disabled/, each with its name, version and error. A plugin
// that belongs on this kind of server and is not there is in it too (#2633).

static char s_PluginsList[32768]; // "sm plugins list" (its Errors: part)
static int s_iReportRevision = -1;
static char s_ReportTemplate[32];
static int s_iReportTemplateRevision = -1;

/** The report's file pattern: up to 3 folders, [A-Za-z0-9_.+-], no part starting with '.', .smx. */
bool Plugins_ValidFile(const char[] file)
{
	int len = strlen(file);
	if (len < 5 || len >= PLUGINS_FILE_LEN - 1 || !StrEqual(file[len - 4], ".smx", false)
		|| StrContains(file, "..") != -1)
	{
		return false;
	}
	int folders = 0;
	for (int i = 0; i < len; i++)
	{
		int c = file[i];
		bool partStart = i == 0 || file[i - 1] == '/';
		if (c == '/')
		{
			if (partStart || ++folders > 3)
			{
				return false;
			}
		}
		else if (partStart && c == '.')
		{
			return false;
		}
		else if (!(IsCharAlpha(c) || IsCharNumeric(c) || c == '_' || c == '.' || c == '+' || c == '-'))
		{
			return false;
		}
	}
	return true;
}

/** Cuts a text to at most `maxBytes` bytes without leaving half a UTF-8 character. */
static void Plugins_Cut(char[] text, int maxBytes)
{
	int len = strlen(text);
	if (len <= maxBytes)
	{
		return;
	}
	int end = maxBytes;
	while (end > 0 && (text[end] & 0xC0) == 0x80)
	{
		end--;
	}
	text[end] = '\0';
}

static JSONObject Plugins_Entry(const char[] file, const char[] name, const char[] version,
                                const char[] status, const char[] error)
{
	char cut[256];
	JSONObject entry = new JSONObject();
	entry.SetString("file", file);
	strcopy(cut, sizeof(cut), name);
	Plugins_Cut(cut, 64);
	entry.SetString("name", cut);
	strcopy(cut, sizeof(cut), version);
	Plugins_Cut(cut, 32);
	entry.SetString("version", cut);
	entry.SetString("status", status);
	strcopy(cut, sizeof(cut), error);
	Plugins_Cut(cut, 200);
	entry.SetString("error", cut);
	return entry;
}

/** Sends the report; `moved` holds the lines of PLUGINS_MOVED. */
void Plugins_Report(ArrayList moved, int revision)
{
	s_iReportRevision = revision;
	if (!g_bApi || GetFeatureStatus(FeatureType_Native, "TitanAPI_Post") != FeatureStatus_Available)
	{
		return;
	}
	JSONArray list = new JSONArray();
	ArrayList seen = new ArrayList(ByteCountToCells(PLUGINS_FILE_LEN));
	char file[PLUGINS_FILE_LEN], lower[PLUGINS_FILE_LEN], name[256], version[256], error[256];
	int skipped = 0;
	char skippedFiles[256];
	Plugins_ReadErrors();
	Handle iter = GetPluginIterator();
	while (MorePlugins(iter))
	{
		Handle plugin = ReadPlugin(iter);
		if (plugin == null)
		{
			// A file SourceMod could not load at all has no handle (and a null handle
			// would name this plugin): it comes from the error list below.
			continue;
		}
		GetPluginFilename(plugin, file, sizeof(file));
		ReplaceString(file, sizeof(file), "\\", "/");
		strcopy(lower, sizeof(lower), file);
		Titan_StringToLower(lower);
		if (!Plugins_ValidFile(file) || seen.FindString(lower) != -1 || list.Length >= PLUGINS_MAX_REPORT)
		{
			if (skipped++ < 4)
			{
				Format(skippedFiles, sizeof(skippedFiles), "%s%s%s", skippedFiles, skipped > 1 ? ", " : "", file);
			}
			continue;
		}
		seen.PushString(lower);
		PluginStatus status = GetPluginStatus(plugin);
		if (!GetPluginInfo(plugin, PlInfo_Name, name, sizeof(name)) || name[0] == '\0')
		{
			strcopy(name, sizeof(name), file);
		}
		if (!GetPluginInfo(plugin, PlInfo_Version, version, sizeof(version)))
		{
			version[0] = '\0';
		}
		error[0] = '\0';
		if (status != Plugin_Running && !Plugins_ErrorOf(file, error, sizeof(error)))
		{
			Plugins_StatusText(status, error, sizeof(error));
		}
		JSONObject entry = Plugins_Entry(file, name, version, status == Plugin_Running ? "running" : "failed", error);
		list.Push(entry);
		delete entry;
	}
	delete iter;
	// Files SourceMod could not load ("<file>: <error>" below "Errors:").
	int at = 0;
	while (s_PluginsList[at] != '\0' && list.Length < PLUGINS_MAX_REPORT)
	{
		int end = FindCharInString(s_PluginsList[at], '\n');
		int len = end == -1 ? strlen(s_PluginsList[at]) : end;
		char row[PLUGINS_FILE_LEN + 256];
		strcopy(row, len + 1 < sizeof(row) ? len + 1 : sizeof(row), s_PluginsList[at]);
		at += end == -1 ? len : len + 1;
		int colon = StrContains(row, ": ");
		if (colon <= 0 || colon >= PLUGINS_FILE_LEN)
		{
			continue;
		}
		strcopy(file, colon + 1, row);
		ReplaceString(file, sizeof(file), "\\", "/");
		strcopy(lower, sizeof(lower), file);
		Titan_StringToLower(lower);
		if (!Plugins_ValidFile(file) || seen.FindString(lower) != -1)
		{
			continue;
		}
		seen.PushString(lower);
		strcopy(error, sizeof(error), row[colon + 2]);
		TrimString(error);
		JSONObject entry = Plugins_Entry(file, file, "", "failed", error[0] != '\0' ? error : "could not be loaded");
		list.Push(entry);
		delete entry;
	}
	// The files this server moved to disabled/, under their own name.
	char line[PLUGINS_FILE_LEN + 128], parts[3][PLUGINS_FILE_LEN];
	for (int i = 0; i < moved.Length && list.Length < PLUGINS_MAX_REPORT; i++)
	{
		moved.GetString(i, line, sizeof(line));
		int n = ExplodeString(line, "\t", parts, sizeof(parts), sizeof(parts[]));
		strcopy(lower, sizeof(lower), parts[0]);
		Titan_StringToLower(lower);
		if (n < 1 || !Plugins_ValidFile(parts[0]) || seen.FindString(lower) != -1)
		{
			continue;
		}
		seen.PushString(lower);
		JSONObject entry = Plugins_Entry(parts[0], n >= 2 && parts[1][0] != '\0' ? parts[1] : parts[0],
			n >= 3 ? parts[2] : "", "disabled", "");
		list.Push(entry);
		delete entry;
	}
	ArrayList missing = new ArrayList(ByteCountToCells(PLUGINS_FILE_LEN));
	Rules_Missing(seen, missing);
	for (int i = 0; i < missing.Length && list.Length < PLUGINS_MAX_REPORT; i++)
	{
		missing.GetString(i, file, sizeof(file));
		LogError("titan-server: %s is not on this server, every MvM server needs it: run setup.sh", file);
		JSONObject entry = Plugins_Entry(file, file, "", "failed", "Not on this server. Every MvM server needs it: run setup.sh.");
		list.Push(entry);
		delete entry;
	}
	delete missing;
	delete seen;
	if (skipped > 0)
	{
		LogMessage("Plugins: %d plugins left out of the report (a file name the website does not take, or over %d): %s",
			skipped, PLUGINS_MAX_REPORT, skippedFiles);
	}
	JSONObject body = new JSONObject();
	body.Set("plugins", list);
	if (revision >= 0)
	{
		body.SetInt("revision", revision);
	}
	// The template in effect on this map (template.sp), so the panel shows who runs which revision.
	char templateId[32];
	int templateRevision;
	if (Template_Applied(templateId, sizeof(templateId), templateRevision))
	{
		if (templateId[0] == '\0')
		{
			body.SetNull("template");
		}
		else
		{
			JSONObject tpl = new JSONObject();
			tpl.SetString("id", templateId);
			tpl.SetInt("revision", templateRevision);
			body.Set("template", tpl);
			delete tpl;
		}
		Template_Applied(s_ReportTemplate, sizeof(s_ReportTemplate), s_iReportTemplateRevision);
	}
	else
	{
		s_ReportTemplate[0] = '\0';
		s_iReportTemplateRevision = -1;
	}
	int count = list.Length;
	delete list;
	TitanAPI_Post("/plugins/report", body, Plugins_OnReported, count);
	delete body;
}

/** Keeps the "Errors:" part of "sm plugins list" (SourceMod has no native for a load error). */
static void Plugins_ReadErrors()
{
	s_PluginsList[0] = '\0';
	ServerCommandEx(s_PluginsList, sizeof(s_PluginsList), "sm plugins list");
	int at = StrContains(s_PluginsList, "\nErrors:\n");
	if (at == -1)
	{
		s_PluginsList[0] = '\0';
		return;
	}
	// The part after "Errors:": "<file>: <error>" lines.
	strcopy(s_PluginsList, sizeof(s_PluginsList), s_PluginsList[at + 8]);
}

/** The load error SourceMod printed for `file`; false when there is none. */
static bool Plugins_ErrorOf(const char[] file, char[] error, int maxlen)
{
	char head[PLUGINS_FILE_LEN + 4];
	FormatEx(head, sizeof(head), "\n%s: ", file);
	int at = StrContains(s_PluginsList, head);
	if (at == -1)
	{
		return false;
	}
	at += strlen(head);
	int i = 0;
	while (i < maxlen - 1 && s_PluginsList[at + i] != '\0' && s_PluginsList[at + i] != '\n')
	{
		error[i] = s_PluginsList[at + i];
		i++;
	}
	error[i] = '\0';
	TrimString(error);
	return error[0] != '\0';
}

static void Plugins_StatusText(PluginStatus status, char[] text, int maxlen)
{
	switch (status)
	{
		case Plugin_Paused: strcopy(text, maxlen, "paused");
		case Plugin_Error: strcopy(text, maxlen, "stopped by a run-time error (see the SourceMod error log)");
		case Plugin_Failed: strcopy(text, maxlen, "failed to load (see the SourceMod error log)");
		case Plugin_BadLoad: strcopy(text, maxlen, "could not be loaded");
		case Plugin_Evicted: strcopy(text, maxlen, "unloaded after an error");
		default: strcopy(text, maxlen, "not running");
	}
}

public void Plugins_OnReported(int httpStatus, JSON body, const char[] error, any data)
{
	if (httpStatus == 200)
	{
		if (s_ReportTemplate[0] != '\0')
		{
			LogMessage("Plugins: reported %d plugins (switch revision %d, template %s r%d)", data, s_iReportRevision,
				s_ReportTemplate, s_iReportTemplateRevision);
		}
		else
		{
			LogMessage("Plugins: reported %d plugins (switch revision %d)", data, s_iReportRevision);
		}
	}
	else if (httpStatus == 0 || httpStatus == 429 || httpStatus >= 500)
	{
		// Offline or restarting. A refused report (4xx) would be refused again.
		Plugins_ReportAgain();
		LogMessage("Plugins: the report did not arrive (%d %s); trying again within 5 minutes", httpStatus, error);
	}
	else
	{
		LogError("titan-server: the plugin report was not taken (%d %s)", httpStatus, error);
	}
}
