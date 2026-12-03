export interface DdlInput {
  sql: string;
  sourceName?: string;
  dialect?: 'postgresql' | 'sqlite';
}

export type DiagramEvidence =
  | { type: 'table'; table: string }
  | { type: 'column'; table: string; column: string }
  | { type: 'foreignKey'; table: string; columns: string[]; targetTable: string; targetColumns: string[] };

export interface DdlSource { number: number; line: number; text: string }
export interface DdlMetadata { localName?: string; comment?: string; subsystem?: string; sample?: unknown }
export interface SchemaColumn {
  name: string;
  type: string;
  nullable: boolean;
  primary: boolean;
  foreign: boolean;
  meta: DdlMetadata;
  source: DdlSource;
  commentSource?: DdlSource;
}
export interface SchemaTable {
  id: string;
  name: string;
  displayName: string;
  schema: string;
  columns: Map<string, SchemaColumn>;
  primaryKey: string[];
  unique: string[][];
  meta: DdlMetadata;
  source: DdlSource;
  sources: DdlSource[];
  commentSource?: DdlSource;
  uniquenessIncomplete?: boolean;
}
export interface SchemaEdge {
  id: string;
  from: string;
  to: string;
  fromColumns: string[];
  toColumns: string[];
  fromMultiplicity: string;
  toMultiplicity: string;
  source: DdlSource;
}

/** Collects physical SELECT sources as qualified name components, excluding CTE names. */
export function readTableReferences(sql: string): string[][];

export interface SchemaModel {
  tables: Map<string, SchemaTable>;
  edges: SchemaEdge[];
  diagnostics: { key: string; source: DdlSource; values: unknown[] }[];
}

export function parseSchema(sql: string, options?: Pick<DdlInput, 'dialect'>): SchemaModel;

export interface DiagramPosition { x: number; y: number }
export interface DiagramNode extends DiagramPosition {
  width: number;
  height: number;
  /** Space reserved to the right and above the node for self-references. */
  loopSpace: number;
  loopHeadroom: number;
}
export interface DiagramCard {
  /** Physical column names in display order. Pass [] for a folded table. */
  columns?: readonly string[];
  /** Measured height reserved between the header and the first column, in pixels. */
  summaryHeight?: number;
  external?: boolean;
}
export interface DiagramLayoutOptions {
  /** Only the tables in this map are displayed. Defaults to every table and column. */
  cards?: ReadonlyMap<string, DiagramCard>;
  edgeIds?: ReadonlySet<string>;
  positions?: ReadonlyMap<string, DiagramPosition>;
}
export interface DiagramLayout {
  readonly nodes: ReadonlyMap<string, Readonly<DiagramNode>>;
  /** Size of the initial automatic layout, before position overrides. */
  readonly width: number;
  readonly height: number;
  /** Returns false for unknown nodes or non-finite coordinates. */
  moveTable(id: string, position: DiagramPosition): boolean;
  /** Label positions run from the referenced key to the referencing key, like the path. */
  route(edgeId: string): { d: string; labels: [[number, number], [number, number]] } | null;
}

export function layoutDiagram(model: SchemaModel, options?: DiagramLayoutOptions): DiagramLayout;

export function describeSelection(model: SchemaModel, selected: { id: string; column?: string } | null,
  edgeId: string | null): DiagramEvidence | null;

export function resolveEvidence(model: SchemaModel, ref: DiagramEvidence | null):
  { id: string; column?: string } | { edge: SchemaEdge } | null;
