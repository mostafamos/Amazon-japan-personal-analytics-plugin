# Amazon Japan Personal Analytics Plugin

Ask ChatGPT about your Amazon.co.jp purchases and refunds using a private copy of your Amazon export. Each deployment runs on ChatGPT Sites with its own D1 database and four read-only MCP tools.

> **Try it** — “Use Amazon Personal Analytics to chart my monthly net spending in JPY. Show completed refunds separately and flag incomplete months.”

## Set up your own private ChatGPT app

You need access to ChatGPT Sites with private publishing, D1 storage and Site MCP plugins. GitHub holds the source code. Each user deploys a separate Site and imports their own data. No Amazon API key or OpenAI API key is needed.

### 1. Deploy from ChatGPT or Codex

Open a session with Sites and GitHub access. Paste this prompt.

```text
Use ChatGPT Sites to deploy https://github.com/mostafamos/Amazon-japan-personal-analytics-plugin
as a new owner-only private Site named Amazon Personal Analytics.
Copy the source to a new Sites project. Use hosting.example.json to create
.openai/hosting.json with the new project ID, D1 binding DB and mcp capability.
Run npm test and npm run build. Include drizzle/ migrations, the manifest
and dist/server/index.js. Publish privately through Sites. Verify all four
MCP tools, then give me my Site URL and the private plugin connection.
Do not publish my data, change the upstream repository or use external hosting.
```

If Sites or D1 is unavailable in your account, this deployment path will not work. Never serve this Worker directly on an untrusted public endpoint. It relies on the identity header supplied by Sites.

### 2. Connect the plugin

Publishing with the MCP capability creates a private app and plugin for the Site owner. If needed, open **Plugins → Personal → Created by you → Amazon Personal Analytics** and select **Install** or **Connect**. Start a new chat if the tools have not refreshed. The endpoint is the new Site URL followed by `/mcp`. It accepts authenticated JSON-RPC POST requests.

### 3. Import your Amazon Japan history

1. Use [Amazon Japan’s data request page](https://www.amazon.co.jp/hz/privacy-central/data-requests/preview.html) to request available order, return and refund history. Complete any verification directly with Amazon.
2. When Amazon makes your files available, download the ZIP archives. Open your private Site and select the ZIPs together.
3. Review recognized rows, skipped fields and source tables. Leave full CSV backup unchecked unless you want to retain the original text. Select **Save dataset**.
4. Ask ChatGPT to list available datasets and verify the date range. Reimport newer exports to refresh. No computer or local server needs to stay running.

**Keep personal archives out of GitHub.** Never send passwords, MFA codes, cookies or ZIP files to the repository. Amazon sign-in and download are manual. Historical questions use only saved records.

## Questions to try

- How many items did I buy in 2022, excluding cancellations?
- Chart my annual completed refunds in yen. Identify possible duplicates.
- Compare spending on coffee this year and last year through the same date.
- Which order lines lack prices? Check the original source columns before reporting totals.

## How a question becomes SQL

ChatGPT discovers tables, inspects column labels, previews records if needed and generates a read-only SQLite query. The TypeScript Worker checks the query, scopes it to the authenticated user and returns paginated results. ChatGPT can reconcile results from multiple tables and present summaries and charts.

| MCP tool | Purpose |
| --- | --- |
| `list_datasets` | Discover the normalized ledger and source tables. Returns the workflow instructions and private dashboard URL. |
| `describe_table` | Map identifiers to source headings and check supported SQL syntax. |
| `preview_records` | Inspect a small sample to understand dates, amounts and statuses. |
| `execute_readonly_sql` | Run one restricted SELECT against one dataset per call. |

Example coverage check for the ledger

```sql
SELECT substr(day, 1, 4) AS year,
       count(*) AS lines,
       count(yen) AS priced
FROM ledger
WHERE kind IN ('purchase', 'partial')
GROUP BY year
ORDER BY year
```

If fewer lines are priced than recorded, inspect the original source tables. Missing amounts do not establish zero spending. Check numeric separators, quantities, split payments and refund status before aggregating. Source tables may overlap across imports. Use one matching snapshot per file. Joins, subqueries and writes are unsupported.

The [workflow](skills/amazon-analytics/SKILL.md) is embedded in MCP initialization and dataset discovery. Native ChatGPT skill registration is separate and is not guaranteed. [AGENTS.md](AGENTS.md) guides repository work.

## Development and deployment

Use Node.js 24 and Python 3 for synthetic ZIP fixtures. The Worker has no third-party runtime packages.

```sh
git clone https://github.com/mostafamos/Amazon-japan-personal-analytics-plugin.git
cd Amazon-japan-personal-analytics-plugin
npm test
npm run build
```

Tests use synthetic records, in-memory SQLite and simulated Sites identity. They check four-tool discovery, authorization, import, pagination, SQL restrictions and deletion. The build emits `dist/server/index.js`.

| Source | Responsibility |
| --- | --- |
| `worker.ts` | HTTPS routes, MCP definitions and dispatch |
| `sql.ts` | Dataset discovery, SQL compiler and execution |
| `database.ts`, `drizzle/` | Owner-scoped storage, imports and schema migrations |
| `page.html`, `client.js`, `importer.js` | Dashboard, browser ZIP extraction and field normalization |
| `hosting.example.json` | Template for the deployment-specific Sites manifest |

Preserve migration history. Keep the real project ID in your private Sites checkout. After publishing, check that anonymous calls receive HTTP 401 and that authenticated discovery lists exactly the four tools above.

## Privacy and limitations

- ZIP extraction runs in the browser. The dashboard sends normalized records and selected source columns to your own Site. Queried results can be returned to ChatGPT. Review the source list before saving.
- Optional CSV backups can contain addresses and payment details. They are available through the private dashboard and excluded from MCP queries. Use **Delete saved data** to remove saved records, sources and backups.
- The app uses Sites authentication and managed storage. It adds no separate application encryption, telemetry, external logging or outbound Worker requests.
- Supports stored or deflated ZIPs with CSV, TSV, JSON and JSON Lines. Input limits are 64 MiB per ZIP and 48 MiB of decoded data. Unrecognized formats, missing fields and ambiguous duplicates can affect totals.
- Default reporting uses JPY and Asia/Tokyo. USD conversion requires a supplied rate. This is an independent project with no affiliation with Amazon or OpenAI.

## Acknowledgments

Reference projects by Alex Laird include [amazon-orders](https://github.com/alexdlaird/amazon-orders) and [amazon-orders-mcp](https://github.com/alexdlaird/amazon-orders-mcp). Their MIT notices are preserved in [orders.txt](notices/orders.txt) and [mcp.txt](notices/mcp.txt). This app runs its own MCP endpoint.
