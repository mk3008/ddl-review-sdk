# DDL Review SDK

[日本語](README.ja.md) · [Open DDL Review](https://mk3008.github.io/ddl-review-sdk/)

Review tables, columns, and foreign keys from PostgreSQL or SQLite/D1 schema snapshots in your browser.

## Use the standalone viewer

Open a UTF-8 SQL file or edit the current SQL with **Show DDL** and **Apply**. The viewer processes the SQL in your browser.

- Use the table menu to filter by schema, subsystem, or table name. Search matches both local and physical names.
- Select a table, column, or relationship to show its details. Collapse columns with the control in each table header.
- Drag a table to reposition it or drag the canvas to pan. Touchscreens support pinch to zoom.
- The interface starts in English. The browser remembers your interface language, displayed name style, whether to show references outside the current scope, and desktop menu visibility.
- Reopen the same DDL snapshot in the same browser to restore dragged table positions. Each subsystem, schema filter, and **All** view has its own layout. **Reset table layout**, next to the zoom controls, restores automatic placement for the current view. The browser stores coordinates and a snapshot fingerprint. Open the SQL file again to use its saved layout.

### Review subsystem suggestions

Choose a subsystem in the table menu. With **Preview suggestions** off, **Current** shows the membership declared in the DDL. Switch it on to see **Proposed** for the same subsystem. The preview is read-only.

The example opens on **受注** (Orders), which has one member in Current. In Proposed, **受注明細** (Order lines) joins it. Select the order lines table to see the foreign key behind that suggestion. [Open the example](https://mk3008.github.io/ddl-review-sdk/?example=subsystems).

In the Sales example, all four tables belong to **販売** (Sales) in Current. Turn on **Preview suggestions** to see two proposed groups within Sales. **受注** (Orders) and **請求** (Invoices) each group a header with its lines. Select either group in the subsystem menu to inspect its two tables. [Open the Sales split example](https://mk3008.github.io/ddl-review-sdk/?example=split).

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

The viewer starts in **Current**. Pass `subsystemSuggestions: true` to `createDdlReviewViewer` to start each snapshot in **Proposed**.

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
