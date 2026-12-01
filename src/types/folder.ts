export interface Folder {
  id: string;
  name: string;
  createdAt: string;
}

export interface FolderWithCount extends Folder {
  fileCount: number;
}

export interface FolderList {
  folders: FolderWithCount[];
  /** Files that aren't in any folder. */
  unfiledCount: number;
  totalCount: number;
}

export interface MoveFilesResult {
  /** How many of the given files were moved (files that aren't yours are skipped). */
  count: number;
}
