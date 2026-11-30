export interface DdlInput {
  sql: string;
  sourceName?: string;
}

export interface ViewerOptions {
  /** Defaults to true. Set false when the host supplies the DDL. */
  openFile?: boolean;
}

export interface DdlReviewViewer {
  /** Loads a schema snapshot. Throws on a SQL parse error and retains the previous diagram. */
  setDDL(input: DdlInput): void;
  destroy(): void;
}

export function createDdlReviewViewer(root: HTMLElement, options?: ViewerOptions): DdlReviewViewer;
