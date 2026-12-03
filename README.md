# DDL Review SDK

[日本語](README.ja.md) · [Open DDL Review](https://mk3008.github.io/ddl-review-sdk/)

Review tables, columns, and foreign keys from PostgreSQL or SQLite/D1 schema snapshots in your browser.

## Use the standalone viewer

Open a UTF-8 SQL file or edit the current SQL with **Show DDL** and **Apply**. The viewer processes the SQL in your browser.

- Open **Diagram scope** in the table menu to choose a schema, switch between all tables and a subsystem, or select a subsystem. Collapse the section to keep the current selection and make room for **Tables**, where you can search by local or physical name. The browser remembers whether each section is open.
- Select a table, column, or relationship to show its details. Use the diagram toolbar to collapse or expand columns for all tables in the current view. Use the control in a table header to change that table individually.
- Drag a table to reposition it or drag the canvas to pan. Touchscreens support pinch to zoom.
- The interface starts in English. The browser remembers your interface language, displayed name style, whether to show references outside the current scope, and desktop menu visibility.
- Reopen the same DDL snapshot in the same browser to restore dragged table positions. Each subsystem, schema filter, and **All** view has its own layout. **Reset table layout**, next to the zoom controls, restores automatic placement for the current view. The browser stores coordinates and a snapshot fingerprint. Open the SQL file again to use its saved layout.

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
| `comment` | Description. The table card shows one line. Click a truncated description to read the full text. Plain text comments are also supported. |
| `sample` | A JSON example value or an array of examples, shown in the details popover. |
| `subsystem` | Table grouping for the subsystem filter. |

The viewer reads `CREATE TABLE` column and table constraints, `ALTER TABLE … ADD CONSTRAINT`, `COMMENT ON TABLE/COLUMN`, and unconditional unique indexes over ordinary columns. It uses `public` for unqualified tables. Supply a snapshot of the applied schema. The viewer skips views and triggers and reports unsupported `ALTER TABLE` actions in Diagnostics.

Foreign-key nullability and uniqueness determine cardinality. Each end of a relationship uses crow’s foot notation. To also show numeric labels such as `0..1` and `0..N`, turn on **Cardinality captions** in Settings. This preference is off by default and is saved in the browser. Composite foreign keys appear as one relationship per constraint.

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

Supply `onSelectionChange(ref)` to receive the selected physical table, column, or foreign key. Clearing the selection reports `null`. Save the reference with the DDL revision it belongs to. `viewer.highlightEvidence(ref)` reveals a matching element, including a filtered or folded target, and returns `false` if the current diagram has no unique match. `parseSchema(sql, { dialect })` returns the viewer's tables, foreign keys, diagnostics, and original SQL statement locations without creating a viewer. Use `readTableReferences(sql)` to list the physical tables named by one SELECT statement, including its subqueries.

## Render a diagram in your own interface

Import the engine when your application supplies the table cards, controls, and interactions. It works in Node.js and browsers. The standalone viewer uses the same parser, card layout, and relationship routes.

```js
import { parseSchema, layoutDiagram } from 'ddl-review-sdk/engine';

const schema = parseSchema(ddlText, { dialect: 'sqlite' });
const diagram = layoutDiagram(schema);
for (const table of schema.tables.values()) {
  const { x, y, width, height } = diagram.nodes.get(table.id);
  drawTable(table, { x, y, width, height }); // implemented by the host
}
for (const edge of schema.edges) {
  const { d, labels } = diagram.route(edge.id);
  drawRelationship(edge, d, labels); // SVG path data and endpoint label coordinates
}
```

Pass `cards` as a map of table IDs to `{ columns, summaryHeight, external }` to lay out a subset, fold rows (`columns: []`), or account for a measured summary in pixels. `edgeIds` limits the displayed relationships. Restore saved coordinates with the `positions` map or call `diagram.moveTable(id, { x, y })` and read the affected routes again after a drag. The path starts at the referenced key and ends at the referencing key. Use `describeSelection` and `resolveEvidence` to convert between view-local IDs and physical table, column, or foreign-key references.

For direct browser imports, copy `dist-sdk/engine.js` and `dist-sdk/THIRD-PARTY-NOTICES.txt` from a build of the pinned commit. The engine module contains its runtime dependencies.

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
