import { HttpClient } from "../core/http-client";
import { ApiKeyType } from "../core/getpronto-client";
import { Folder, FolderList } from "../types/folder";
import { APIResponse } from "../types/response";

export class FolderAPI {
  constructor(private httpClient: HttpClient, private keyType: ApiKeyType) {}

  private requireSecretKey(method: string): void {
    if (this.keyType === "public") {
      throw new Error(
        `folders.${method}() requires a secret API key. Public keys can only upload files.`
      );
    }
  }

  /** All folders (alphabetical) with their file counts. */
  async list(): Promise<APIResponse<FolderList>> {
    this.requireSecretKey("list");
    return this.httpClient.get<FolderList>("/folders");
  }

  /** Throws an APIError with status 409 if a folder with this name exists. */
  async create(name: string): Promise<APIResponse<Folder>> {
    this.requireSecretKey("create");
    const response = await this.httpClient.post<{ folder: Folder }>("/folders", {
      name,
    });
    return { ...response, data: response.data.folder };
  }

  async rename(
    id: string,
    name: string
  ): Promise<APIResponse<Pick<Folder, "id" | "name">>> {
    this.requireSecretKey("rename");
    const response = await this.httpClient.put<{
      folder: Pick<Folder, "id" | "name">;
    }>(`/folders/${encodeURIComponent(id)}`, { name });
    return { ...response, data: response.data.folder };
  }

  /** Deletes the folder only — its files are kept and become unfiled. */
  async delete(id: string): Promise<APIResponse<void>> {
    this.requireSecretKey("delete");
    return this.httpClient.delete<void>(`/folders/${encodeURIComponent(id)}`);
  }
}
