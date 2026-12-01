# DDL Review SDK

[日本語](README.ja.md) · [Open DDL Review](https://mk3008.github.io/ddl-review-sdk/)

Review tables, columns, and foreign keys from PostgreSQL or SQLite/D1 schema snapshots in your browser.

## Use the standalone viewer

Open a UTF-8 SQL file or edit the current SQL with **Show DDL** and **Apply**. The viewer processes the SQL in your browser.

- Use the table menu to filter by schema, subsystem, or table name. Search matches both local and physical names. Select **Subsystems** or **Tables** to fold that list. The browser remembers which lists are open.
- Select a table, column, or relationship to show its details. Collapse columns with the control in each table header.
- Drag a table to reposition it or drag the canvas to pan. Touchscreens support pinch to zoom.
- The interface starts in English. The browser remembers your interface language, displayed name style, whether to show references outside the current scope, and desktop menu visibility.
- Reopen the same DDL snapshot in the same browser to restore dragged table positions. Each subsystem, schema filter, and **All** view has its own layout. **Reset table layout**, next to the zoom controls, restores automatic placement for the current view. The browser stores coordinates and a snapshot fingerprint. Open the SQL file again to use its saved layout.

### Review subsystem suggestions

The table menu lists the subsystems declared in the DDL. Turn on **Subsystem proposals** above the list to see the proposed subsystems. Select a subsystem to see its tables, then select a table header to inspect the evidence. The preview is read-only. [Open the split, move, and merge example](https://mk3008.github.io/ddl-review-sdk/?example=proposals).

| Badge | What to look for in the example |
| --- | --- |
| New | Sales (販売) splits into Orders (受注) and Invoices (請求). Both proposed subsystems are new. |
| Changed | Receiving (入荷) gains the receipt lines from Stock (在庫), so both are marked. Shipping (出荷) absorbs the Shipping details subsystem (出荷明細管理) and is also marked. |
| Unchanged | Products (商品) keeps the same tables. |

### Review subsystem proposals from the command line

From a checkout with Node.js 24 or later, run the bundled Sales example:

```sh
npm ci
npm exec --offline -- ddl-review propose src/subsystem-split-example.sql
```

Replace the example path with your schema file. The CLI uses the same proposal rules as the viewer and leaves the DDL unchanged. Add `--json` to get each proposed group's status and tables, plus the current and proposed membership and supporting foreign keys for each table. The CLI writes diagnostics to standard error.

For a SQLite or D1 schema, you can also read DDL from standard input:

```sh
npm exec --offline -- ddl-review propose - --dialect sqlite --json < schema.sql
```

## DDL comments

```sql
COMMENT ON TABLE booking.rooms IS
  '{"localName":"Room","comment":"A room available for booking.","sample":"Room 12","subsystem":"Booking"}';

COMMENT ON COLUMN booking.rooms.id IS
  '{"localName":"Room ID","comment":"Identifies a room.","sample":12}';
```

| Field | Purpose |
| --- | --- |
| `localName` | Table or column display name. The viewer uses the physical name if this field is missing. |
| `comment` | Description. The table card shows an expandable overview for longer text. Plain text comments are also supported. |
| `sample` | A JSON example value or an array of examples, shown in the details popover. |
| `subsystem` | Table grouping for the subsystem filter. |

The viewer reads `CREATE TABLE` column and table constraints, `ALTER TABLE … ADD CONSTRAINT`, `COMMENT ON TABLE/COLUMN`, and unconditional unique indexes over ordinary columns. It uses `public` for unqualified tables. Supply a snapshot of the applied schema. The viewer skips views and triggers and reports unsupported `ALTER TABLE` actions in Diagnostics.

Foreign-key nullability and uniqueness determine cardinality. Composite foreign keys appear as one relationship per constraint.

## Embed the viewer

Build the SDK from a pinned commit and use the package created by `npm pack`. The host loads the SQL and passes it to the viewer.

```js
import { createDdlReviewViewer } from 'ddl-review-sdk';
import 'ddl-review-sdk/style.css';

const viewer = createDdlReviewViewer(document.querySelector('#schema'), {
  embedded: true,
  title: 'ER',
});
viewer.setDDL({ sql: ddlText, sourceName: fileName, dialect: 'sqlite' });
```

Set `dialect: 'sqlite'` for SQLite/D1 snapshots. Embedded mode fills the host container and hides the file picker and editor by default. Use `openFile` and `editDDL` to control those features, `onClose` to provide a return action, and `--ddl-header-background` and `--ddl-header-color` to theme the header. Call `viewer.destroy()` when removing the view.

**Subsystem proposals** starts off. Pass `subsystemSuggestions: true` to `createDdlReviewViewer` to open each snapshot with its proposed subsystems visible.

## Development

Use Node.js 24 or later.

```sh
npm ci
npm run dev
npm test
npm run build
npx playwright install chromium
npm run test:e2e
```

The build places the standalone site in `dist/` and the embeddable module and styles in `dist-sdk/`. Compare two builds with `node scripts/benchmark.mjs baseline/dist-sdk candidate/dist-sdk`. Use `MOBILE=1` to emulate a mobile viewport with CPU throttling.

## License

[MIT](LICENSE)
