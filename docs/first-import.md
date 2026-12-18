# Build your first catalog

## Start with Update now

1. [Install Chat Organizer](../README.md#getting-started) and fully quit and reopen your desktop app.
2. In a chat, select **Chat Organizer** and ask the assistant to open it. You can start with an empty board.
3. Click **Update now** once. The assistant reads the available chat and project listings. No download or import command is needed.
4. Wait for the update report. Check **Uncategorized** for your projects and individual chats. Expand a project to see its chats. New items start without a flame.
5. Review any exceptions. If a source was unavailable, restore access and try **Update now** again. **Reload saved data** only reads what the organizer has already saved.

The organizer stores titles, identifiers, links, dates and project assignments. It also reads the desktop's local project registry. A project linked to a ChatGPT project can appear as one group. An unnamed remote record may already have a named counterpart, so the organizer skips new identifier-only entries. Archived chats are excluded.

Use the same button for later updates. The organizer preserves your categories, ordering and flames. See the [illustrated guide](user-guide.md) for search, navigation, and Trash.

## Optional start from an export

An export can supply older conversations when the desktop only lists part of your history. Choose this route **before** using Update now or editing the catalog. The importer requires a fresh catalog. If you already have an organized catalog, keep using it and skip these steps.

### 1. Request your ChatGPT export

In ChatGPT, open your profile menu, then **Settings → Data controls → Export data**. Select Export and confirm the request. When the export is ready, download its ZIP while signed in to the account that requested it. OpenAI says delivery may take up to seven days and the download link expires after 24 hours. [Official export instructions](https://help.openai.com/en/articles/7260999-exporting-your-chatgpt-history-and-data)

Availability depends on the account and workspace. For organization-managed accounts, consult the workspace owner when self-service export is unavailable. The official guide covers eligibility and the Privacy Portal alternative. [Export availability](https://help.openai.com/en/articles/7260999-exporting-your-chatgpt-history-and-data)

### 2. Extract the ZIP locally

Extract the archive to a private directory, such as `C:\ChatGPT export`. Keep it outside this repository. The download can include complete messages, attachments, and other account information.

Locate the conversation JSON supplied by the export. The importer accepts an extracted directory or a supported conversation JSON file. It stores stable IDs, titles, links, and timestamps. The `is_archived` field determines which archived records are excluded from this initial import.

A directory can contain `conversations.json` or a contiguous numbered set such as `conversations-0.json`, `conversations-1.json`, and so on. Numbering may start at zero or one. Use the directory form for a multi-file export so that all supported parts are checked together. The supported JSON content is a conversation array, either at the top level or in a `conversations` property. The combined input is limited to 256 MiB.

### 3. Install and choose the catalog location

Use the [installation commands](../README.md#getting-started) for your chosen package. Wait until after the import to run **Update now** or edit the catalog.

On Windows, the default catalog is `%LOCALAPPDATA%\ChatOrganizer\catalog\catalog.sqlite`. The importer and installed service use the same directory rules. A custom `CHAT_ORGANIZER_DATA_DIR` must be an absolute directory and must be configured consistently for both processes. See [Data and compatibility](data-and-compatibility.md).

The importer requires a fresh catalog. If that location already contains imported items or user organization, it stops and reports the conflict. Review the location and existing installation before continuing. An alternate fresh directory can be selected with `--data-dir`; configure the installed plugin to use that same directory if you intend to use it. Retain an established catalog for normal ongoing use.

### 4. Import the metadata

From the source repository root, run:

```powershell
pnpm import:export -- "C:\ChatGPT export"
```

You can also name a supported conversation JSON file directly:

```powershell
pnpm import:export -- "C:\ChatGPT export\conversations.json"
```

For the built marketplace ZIP, run the bundled importer from the extracted marketplace root:

```powershell
node ./tools/import-export.mjs "C:\ChatGPT export"
```

Replace the example path with your own extracted export location. Both commands use the normal private catalog location by default. The optional `--data-dir` argument accepts an absolute path.

The importer validates the supported input before importing. Invalid IDs, malformed data, incomplete shard sequences, and conflicting duplicate records stop the import. Exact duplicate records are counted once. Missing titles or unusable dates produce metadata warnings while retaining valid records. Review the imported count, archived exclusions, duplicate count, and warnings before treating the historical catalog as complete.

Every imported chat receives the organizer category **Uncategorized**, with no flame mark. Explicitly archived export records are skipped, so the imported total can be smaller than the number of export records. Current project membership is established in the following update step.

### 5. Open the organizer and update current metadata

Fully quit and reopen Codex after installing the plugin. Select Chat Organizer in a conversation and ask it to open the organizer. Verify the imported titles under Uncategorized, then press **Update now**.

The assistant reads your project list, sidebar, local Codex metadata and the active and archived chats available through the desktop app. Review the update report for named exceptions and any sources it could not read.

On a current host the updater follows every page of chat history, up to 50 entries at a time. It can also check up to eight unmatched saved chats per run. An export remains useful as an initial record of historical chats when the host only exposes part of the history.

### 6. Organize the starting list

Add categories, then use an item's bullet to choose its destination. The two optional subcategory levels support a hierarchy such as Travel → Europe → Planning. Flame-marked chats also appear under Priority.

As the list becomes organized, use title search and Jump to to find items. Continue using Update now for new chats and metadata changes, Refresh activity for existing local chat dates and titles, and Reload saved data to display the latest saved organizer state.

The [illustrated screen guide](user-guide.md) explains the numbered controls, menus, review categories, and where each chat type opens.

The export represents the data supplied by the source account at export time. The import report and subsequent update coverage establish what entered the catalog and what still needs review.
