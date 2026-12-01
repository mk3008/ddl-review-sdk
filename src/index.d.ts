export interface DdlInput {
  sql: string;
  sourceName?: string;
  dialect?: 'postgresql' | 'sqlite';
}

export interface ViewerOptions {
  /** Show the file picker. Defaults to true in standalone mode and false in embedded mode. */
  openFile?: boolean;
  /** Show the DDL editor. Defaults to true in standalone mode and false in embedded mode. */
  editDDL?: boolean;
  /** Start in the Proposed view when loading a schema. Defaults to false (Current). */
  subsystemSuggestions?: boolean;
  /** Title in the viewer header. */
  title?: string;
  /** Fill the host container and use its optional theme variables. */
  embedded?: boolean;
  /** Adds an accessible header action that calls the host's close handler. */
  onClose?: () => void;
}

export interface DdlReviewViewer {
  /** Loads a schema snapshot. Throws on a SQL parse error and retains the previous diagram. */
  setDDL(input: DdlInput): void;
  destroy(): void;
}

export function createDdlReviewViewer(root: HTMLElement, options?: ViewerOptions): DdlReviewViewer;
