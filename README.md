# Powerlight ERP

Powerlight's project accounting workspace uses React and Vite, a NestJS API on Express, and PostgreSQL with Prisma. The interface follows the Powerlight theme and uses **#0180b2** as its primary color.

## Start locally

Use Node.js 22.12 or newer and PostgreSQL. The Docker Compose file provides a development database with local-only credentials. A PostgreSQL server you already manage is also supported.

~~~shell
npm ci
cp .env.example .env
docker compose up -d postgres
~~~

Set DATABASE_URL and WEB_ORIGIN in .env. Generate a JWT secret with node -e "console.log(require('node:crypto').randomBytes(48).toString('hex'))" and set JWT_SECRET. Set POWERLIGHT_ADMIN_EMAIL and POWERLIGHT_ADMIN_PASSWORD for initial provisioning. The password must have at least 12 characters and no more than 72 UTF-8 bytes.

~~~shell
npm run db:migrate
npm run db:admin
npm run dev
~~~

Open http://127.0.0.1:5173 and sign in with the account you provisioned. The UI proxies /api to port 3001. Clear POWERLIGHT_ADMIN_PASSWORD from .env once the initial account is provisioned. Keep business credentials out of source control. Release deployments use NODE_ENV=production, an HTTPS origin, a private FILE_ROOT, backups covering attachments and the database, and an explicit deployment-owned admin account. For the integrated build, run npm run build and npm start, and set WEB_ORIGIN to the actual public origin. Production deployments should terminate TLS and apply perimeter rate limits.

For a sample-only workspace, npm run db:demo creates fictional suppliers, projects, BOQ jobs, documents, and an example chart of accounts. Run it deliberately on a development database.

## Move legacy Yii2 records from phpMyAdmin

1. In phpMyAdmin, export the intended MySQL database as **SQL**. Include data and table structures, choose **INSERT**, and enable **complete inserts**. SQL and gzip-compressed SQL are supported. The official export options are documented by [phpMyAdmin](https://docs.phpmyadmin.net/en/latest/import_export.html).
2. Copy legacy attachment files separately if you need their contents. MySQL typically contains only filenames and storage metadata. Pass the root of the copied file tree using --files. Matching uses a unique filename under that tree. Duplicate names, missing bytes, and inaccessible evidence remain metadata-only.
3. Preview the export offline using the command below. It parses SQL records as data. No MySQL statements run against PostgreSQL. It detects common Yii2 table prefixes, recognizes the old purchase_order-to-invoice naming, and reports unmapped tables and reference mismatches.
4. Use a staging database for the first applied run. Check the counts, relationships, and totals against the source export before using a production database.

~~~shell
npm run import:legacy -- "/path/to/erp-export.sql.gz"
npm run import:legacy -- "/path/to/erp-export.sql.gz" --files "/path/to/copied-storage"
npm run import:legacy -- "/path/to/erp-export.sql.gz" --files "/path/to/copied-storage" --apply
~~~

Use --prefix e_ if the export contains multiple candidate table prefixes. Default source identity is yii2. Use --source to identify a different source database. Re-running the same snapshot is safe and can add attachment bytes to records imported earlier as metadata. Different snapshots using the same source identity are refused until reconciled. SQL input is limited to 200 MiB decompressed.

**After import** · Sign in as an administrator or manager. Open **Projects** for BOQ and project details, **Document register** for invoices, quotations, and purchase orders, or **Settings → Legacy imports** for the reconciliation summary. Archived project and document records are available through the archived filters. Imported records keep their source reference, amount and supported status/history, even where original invoice lines add up differently. An imported invoice marked Paid counts as settled using its recorded total. This does not generate a fictitious payment document. Unassigned records stay visible to managers.

The mapping covers companies, projects, project costs, jobs and parent relationships, job-document groups, quotations, POs, invoices and lines, invoice/quote approvals, evidence links, products, and stock records. Legacy account credentials and authorization assignments are excluded. Review the unmapped-table inventory and reassign access in **Projects → Assign staff** after provisioning users. Attachment transfers stay local and do not retrieve external URLs from the dump.

## Implemented workflows

- Dashboard with live PostgreSQL metrics, period filters, document activity, and approval notifications.
- Companies and projects, BOQ hierarchy and progress, scoped staff assignments, project financials, and imported accounting documents.
- Customer statements for administrators and managers show approved and recorded sales invoices, allocated payments, and legacy paid balances. Open a statement from the customer register or company detail. Filter by document date and use Print / PDF to save a copy.
- Commercial document list/search/filter/sort/pagination, draft forms, cross-document links, approvals, approval reversal/void, payment allocation, attachments, CSV export, and print-to-PDF.
- Product and warehouse setup, stock reports, receipts/issues, adjustments and transfers. Receiving and issue movements can link to recorded commercial documents.
- Chart of accounts, balanced journals, posting, general ledger, trial balance, financial statement summaries, and invoice receivables/payables. Journals are entered manually and can link to approved source documents. Verify ledger-posting rules before connecting automatic journal generation to commercial approvals.
- Administrator-only employee and department records, attendance, leave review, and manual payroll records. Payroll totals use reviewed inputs and do not calculate statutory deductions or transfer money.
- JWT-backed, revocable browser sessions with role and project scope checks, account provisioning, and business audit activity.

Live payment gateways, statutory deduction calculations, tax/e-invoice submission, and automated accounting posting are outside this implementation.

## Verification

- npm test runs the SQL export, legacy data mapping and accounting tests.
- npm run build type-checks and bundles the API and UI.
- npm run test:functional builds the app, starts a disposable PostgreSQL cluster and API on loopback, imports the synthetic phpMyAdmin fixture, runs the HTTP checks, and stops both services. Put PostgreSQL server tools on PATH or set PG_BIN to their directory. Run this gate after each module.
- npm run test:smoke runs the same HTTP checks against an already running disposable instance. Import test/fixtures/phpmyadmin-sample.sql using --source fixture and provide WEB_ORIGIN and the fixture administrator credentials.
