// pets_tf2: the files of the Seals (#48), which are not in TF2's own VPKs, so players must download them. FastDL has
// them. They are in the download table of a map while a seal was out here in the last 24 hours (#1690).

char g_CustomFiles[][] = {
	"models/props_selbyen/seal.mdl",
	"models/props_selbyen/seal.vvd",
	"models/props_selbyen/seal.dx90.vtx",
	"models/props_selbyen/seal_small.mdl",
	"models/props_selbyen/seal_small.vvd",
	"models/props_selbyen/seal_small.dx90.vtx",
	"materials/models/props_selbyen/seal.vmt",
	"materials/models/props_selbyen/seal.vtf",
	"materials/models/props_selbyen/seal_eyes.vmt",
	"materials/models/props_selbyen/seal_normal.vtf",
	"materials/models/props_selbyen/seal_skin1.vmt",
	"materials/models/props_selbyen/seal_skin1.vtf",
	"materials/models/props_selbyen/seal_skin2.vmt",
	"materials/models/props_selbyen/seal_skin2.vtf",
	"materials/models/props_selbyen/seal_whiskers.vmt",
	"materials/models/props_selbyen/seal_whiskers.vtf",
};

bool g_SealsOffered; // they are in the download table of this map, or the first owner knows that they are not

/** OnMapStart. */
void Seals_MapStart()
{
	// Without these in the download table players have no seal model and see nothing (#48).
	int added = 0;
	g_SealsOffered = UsedLately("seal", 24);
	for (int i = 0; i < sizeof g_CustomFiles; i++)
	{
		if (g_SealsOffered && FileExists(g_CustomFiles[i], true))
		{
			AddFileToDownloadsTable(g_CustomFiles[i]);
			added++;
		}
	}
	LogMessage("pets_tf2 %s: %d of %d custom pet files in the download table", TITAN_VERSION, added, sizeof g_CustomFiles);
}
