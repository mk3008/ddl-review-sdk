import type { DdlInput, DiagramEvidence } from './engine.js';
export type { DdlInput, DiagramEvidence, DdlSource, DdlMetadata, SchemaColumn, SchemaTable, SchemaEdge, SchemaModel } from './engine.js';
export { parseSchema, readTableReferences } from './engine.js';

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
