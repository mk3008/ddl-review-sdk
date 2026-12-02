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

export function parseSchema(sql: string, options?: Pick<DdlInput, 'dialect'>): {
  tables: Map<string, SchemaTable>;
  edges: SchemaEdge[];
  diagnostics: { key: string; source: DdlSource; values: unknown[] }[];
};

export interface ViewerOptions {
  /** Show the file picker. Defaults to true in standalone mode and false in embedded mode. */
  openFile?: boolean;
  /** Show the DDL editor. Defaults to true in standalone mode and false in embedded mode. */
  editDDL?: boolean;
  /** Title in the viewer header. */
  title?: string;
  /** Fill the host container and use its optional theme variables. */
  embedded?: boolean;
  /** Adds an accessible header action that calls the host's close handler. */
  onClose?: () => void;
  /** Reports a physical table, column, foreign key, or cleared selection. */
  onSelectionChange?: (selection: DiagramEvidence | null) => void;
}

export interface DdlReviewViewer {
  /** Loads a schema snapshot. Throws on a SQL parse error and retains the previous diagram. */
  setDDL(input: DdlInput): void;
  /** Reveals the corresponding element. Missing or ambiguous references return false. */
  highlightEvidence(ref: DiagramEvidence): boolean;
  destroy(): void;
}

export function createDdlReviewViewer(root: HTMLElement, options?: ViewerOptions): DdlReviewViewer;
