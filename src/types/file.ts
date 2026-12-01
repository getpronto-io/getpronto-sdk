export interface ResolvedFile {
  body: Blob | Buffer;
  filename: string;
  mimeType: string;
  size: number;
}

export interface PresignResponse {
  uploadUrl: string;
  pendingUploadId: string;
  expiresIn: number;
}

export interface FileMetadata {
  id: string;
  name: string;
  secureUrl: string;
  secureThumbnailUrl: string;
  rawUrl: string;
  type: string;
  rawType: string;
  size: string;
  rawSize: number;
  updated: string;
  rawUpdated: string;
  folderId: string | null;
  /** Absent for non-image files and for rows uploaded before dimensions were stored. */
  width?: number;
  height?: number;
}

export interface ListFilesOptions {
  page?: number;
  /** 1–100, default 20. */
  pageSize?: number;
  /** Folder name. */
  folder?: string;
  /** Matches against the filename. */
  search?: string;
  /** Default "date". */
  sortBy?: "name" | "size" | "date";
  /** Default "desc". */
  sortOrder?: "asc" | "desc";
  type?: "image" | "video" | "json" | "file";
}
