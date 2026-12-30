import type {
  AIAnalysisResult,
  CompressionMethod,
  CompressionResult,
  DriveStorageQuota,
  PinLockConfig,
  VaultItem,
} from "../types/vault";
import { decompressBlobIfNeeded } from "../utils/compressor";

const DRIVE_ABOUT_API = "https://www.googleapis.com/drive/v3/about";
const DRIVE_FILES_API = "https://www.googleapis.com/drive/v3/files";
const DRIVE_UPLOAD_API = "https://www.googleapis.com/upload/drive/v3/files";
const PIN_CONFIG_FILENAME = ".aegis_vault_pin_config.json";

export class DriveAuthError extends Error {
  constructor(message = "Google Drive session expired. Please sign in again.") {
    super(message);
    this.name = "DriveAuthError";
  }
}

interface RawDriveFile {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  createdTime?: string;
  modifiedTime?: string;
  appProperties?: Record<string, string>;
  description?: string;
}

interface VaultDescriptionPayload {
  summary?: string;
  keywords?: string[];
  originalName?: string;
}

function truncateUtf8(input: string, maxBytes: number): string {
  const encoder = new TextEncoder();
  const bytes = encoder.encode(input);
  if (bytes.length <= maxBytes) return input;
  let end = maxBytes;
  while (end > 0 && (bytes[end] & 0xc0) === 0x80) {
    end--;
  }
  return new TextDecoder().decode(bytes.slice(0, end));
}

function parseDescription(desc?: string): VaultDescriptionPayload {
  if (!desc) return {};
  try {
    const parsed = JSON.parse(desc) as VaultDescriptionPayload;
    if (parsed && typeof parsed === "object") {
      return parsed;
    }
    return {};
  } catch {
    return { summary: desc };
  }
}

function mapDriveFileToVaultItem(raw: RawDriveFile): VaultItem {
  const props = raw.appProperties || {};
  const desc = parseDescription(raw.description);

  const driveSize = Number(raw.size || props.vCompSize || 0);
  const originalSize = Number(props.vOrigSize || driveSize);
  const compressedSize = Number(props.vCompSize || driveSize);
  const savedBytes = Number(props.vSaved || Math.max(0, originalSize - compressedSize));
  const reductionPercent =
    originalSize > 0 ? Math.round((savedBytes / originalSize) * 1000) / 10 : 0;

  const methodRaw = props.vMethod as CompressionMethod | undefined;
  const compressionMethod: CompressionMethod =
    methodRaw === "webp" || methodRaw === "jpeg" || methodRaw === "gzip" || methodRaw === "raw"
      ? methodRaw
      : "raw";

  const originalName = desc.originalName || props.vOrigName || raw.name;
  const originalMimeType = props.vOrigMime || raw.mimeType || "application/octet-stream";

  return {
    id: raw.id,
    name: raw.name,
    originalName,
    originalMimeType,
    driveMimeType: raw.mimeType,
    originalSize,
    compressedSize,
    savedBytes,
    reductionPercent,
    compressionMethod,
    category: props.vCategory || "Documents",
    summary: desc.summary || "Stored privately in your Google Drive appDataFolder.",
    keywords: Array.isArray(desc.keywords) ? desc.keywords : [],
    isNote: props.vIsNote === "1",
    optimizationStatus:
      props.vOptStatus === "pending" ? "pending" : "done",
    createdTime: raw.createdTime || new Date().toISOString(),
    modifiedTime: raw.modifiedTime || raw.createdTime || new Date().toISOString(),
  };
}

async function handleDriveResponse(res: Response): Promise<Response> {
  if (res.status === 401) {
    throw new DriveAuthError();
  }
  if (!res.ok) {
    let errMessage = `Google Drive API error (${res.status})`;
    try {
      const data = (await res.json()) as { error?: { message?: string } };
      if (data?.error?.message) {
        errMessage = data.error.message;
      }
    } catch {
      // Ignore parse error
    }
    throw new Error(errMessage);
  }
  return res;
}

export async function getDriveStorageQuota(
  accessToken: string
): Promise<DriveStorageQuota> {
  const params = new URLSearchParams({ fields: "storageQuota" });
  const res = await handleDriveResponse(
    await fetch(`${DRIVE_ABOUT_API}?${params.toString()}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    })
  );

  const data = (await res.json()) as {
    storageQuota?: {
      limit?: string;
      usage?: string;
      usageInDrive?: string;
      usageInDriveTrash?: string;
    };
  };
  const q = data.storageQuota || {};
  const limit =
    q.limit !== undefined && q.limit !== "" && Number.isFinite(Number(q.limit))
      ? Number(q.limit)
      : null;
  const usage = Number(q.usage || 0) || 0;
  const usageInDrive = Number(q.usageInDrive || 0) || 0;
  const usageInDriveTrash = Number(q.usageInDriveTrash || 0) || 0;
  const freeBytes = limit !== null ? Math.max(0, limit - usage) : null;

  return {
    limit,
    usage,
    usageInDrive,
    usageInDriveTrash,
    freeBytes,
  };
}

export async function listVaultFiles(accessToken: string): Promise<VaultItem[]> {
  const params = new URLSearchParams({
    spaces: "appDataFolder",
    fields:
      "files(id,name,mimeType,size,createdTime,modifiedTime,appProperties,description)",
    orderBy: "modifiedTime desc",
    pageSize: "100",
  });

  const res = await handleDriveResponse(
    await fetch(`${DRIVE_FILES_API}?${params.toString()}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    })
  );

  const data = (await res.json()) as { files?: RawDriveFile[] };
  const files = Array.isArray(data.files) ? data.files : [];

  return files
    .filter((f) => f.name !== PIN_CONFIG_FILENAME)
    .map(mapDriveFileToVaultItem);
}

export async function uploadToVault(
  accessToken: string,
  compression: CompressionResult,
  analysis: AIAnalysisResult,
  isNote = false,
  onProgress?: (info: {
    loaded: number;
    total: number;
    percent: number;
    finalizing?: boolean;
  }) => void,
  optStatus: "pending" | "done" = "done"
): Promise<VaultItem> {
  const boundary = `aegis_vault_${crypto.randomUUID().replace(/-/g, "")}`;

  // Google Drive limits each appProperties key+value pair to 124 UTF-8 bytes
  const appProperties: Record<string, string> = {
    vOrigName: truncateUtf8(compression.originalFile.name, 95),
    vOrigMime: truncateUtf8(compression.originalFile.type || "application/octet-stream", 95),
    vOrigSize: String(compression.originalSize),
    vCompSize: String(compression.compressedSize),
    vSaved: String(compression.savedBytes),
    vMethod: compression.method,
    vCategory: truncateUtf8(analysis.category || "Documents", 48),
    vIsNote: isNote ? "1" : "0",
    vOptStatus: optStatus,
  };

  const descriptionPayload: VaultDescriptionPayload = {
    originalName: compression.originalFile.name,
    summary: analysis.summary,
    keywords: analysis.keywords,
  };

  const metadata = {
    name: compression.outputFileName,
    parents: ["appDataFolder"],
    mimeType: compression.outputMimeType,
    appProperties,
    description: JSON.stringify(descriptionPayload),
  };

  const metadataPart =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n`;

  const fileHeaderPart =
    `--${boundary}\r\n` +
    `Content-Type: ${compression.outputMimeType || "application/octet-stream"}\r\n\r\n`;

  const closingPart = `\r\n--${boundary}--`;

  const multipartBody = new Blob([
    metadataPart,
    fileHeaderPart,
    compression.compressedBlob,
    closingPart,
  ]);

  const params = new URLSearchParams({
    uploadType: "multipart",
    fields:
      "id,name,mimeType,size,createdTime,modifiedTime,appProperties,description",
  });

  const url = `${DRIVE_UPLOAD_API}?${params.toString()}`;

  return new Promise<VaultItem>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", url, true);
    // No artificial timeout: allow uploads to run as fast or as long as network requires
    xhr.timeout = 0;
    xhr.setRequestHeader("Authorization", `Bearer ${accessToken}`);
    xhr.setRequestHeader(
      "Content-Type",
      `multipart/related; boundary=${boundary}`
    );

    if (onProgress) {
      xhr.upload.onprogress = (evt) => {
        const total = evt.lengthComputable && evt.total > 0 ? evt.total : multipartBody.size;
        const loaded = Math.min(evt.loaded, total);
        const percent = total > 0 ? Math.min(98, Math.round((loaded / total) * 100)) : 0;
        onProgress({ loaded, total, percent, finalizing: false });
      };
      xhr.upload.onload = () => {
        onProgress({
          loaded: multipartBody.size,
          total: multipartBody.size,
          percent: 99,
          finalizing: true,
        });
      };
    }

    xhr.onload = () => {
      if (xhr.status === 401) {
        reject(new DriveAuthError());
        return;
      }
      if (xhr.status < 200 || xhr.status >= 300) {
        let errMessage = `Google Drive API error (${xhr.status})`;
        try {
          const data = JSON.parse(xhr.responseText) as {
            error?: { message?: string };
          };
          if (data?.error?.message) {
            errMessage = data.error.message;
          }
        } catch {
          // Ignore parse error
        }
        reject(new Error(errMessage));
        return;
      }

      try {
        const raw = JSON.parse(xhr.responseText) as RawDriveFile;
        if (onProgress) {
          onProgress({
            loaded: multipartBody.size,
            total: multipartBody.size,
            percent: 100,
            finalizing: false,
          });
        }
        resolve(mapDriveFileToVaultItem(raw));
      } catch {
        reject(new Error("Invalid response received from Google Drive upload."));
      }
    };

    xhr.onerror = () => {
      reject(new Error("Network error while uploading to Google Drive."));
    };

    xhr.onabort = () => {
      reject(new Error("Upload to Google Drive was cancelled."));
    };

    xhr.send(multipartBody);
  });
}

export async function replaceVaultFileWithOptimized(
  accessToken: string,
  fileId: string,
  payload: {
    originalName: string;
    originalMimeType: string;
    originalSize: number;
    compressedBlob: Blob;
    outputFileName: string;
    outputMimeType: string;
    compressedSize: number;
    savedBytes: number;
    method: CompressionMethod;
    analysis: AIAnalysisResult;
    isNote: boolean;
  }
): Promise<VaultItem> {
  const boundary = `aegis_opt_${crypto.randomUUID().replace(/-/g, "")}`;

  const appProperties: Record<string, string> = {
    vOrigName: truncateUtf8(payload.originalName, 95),
    vOrigMime: truncateUtf8(payload.originalMimeType || "application/octet-stream", 95),
    vOrigSize: String(payload.originalSize),
    vCompSize: String(payload.compressedSize),
    vSaved: String(payload.savedBytes),
    vMethod: payload.method,
    vCategory: truncateUtf8(payload.analysis.category || "Documents", 48),
    vIsNote: payload.isNote ? "1" : "0",
    vOptStatus: "done",
  };

  const descriptionPayload: VaultDescriptionPayload = {
    originalName: payload.originalName,
    summary: payload.analysis.summary,
    keywords: payload.analysis.keywords,
  };

  // Drive v3 PATCH must NOT include `parents`
  const metadata = {
    name: payload.outputFileName,
    mimeType: payload.outputMimeType,
    appProperties,
    description: JSON.stringify(descriptionPayload),
  };

  const multipartBody = new Blob([
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n`,
    `--${boundary}\r\nContent-Type: ${payload.outputMimeType || "application/octet-stream"}\r\n\r\n`,
    payload.compressedBlob,
    `\r\n--${boundary}--`,
  ]);

  const params = new URLSearchParams({
    uploadType: "multipart",
    fields:
      "id,name,mimeType,size,createdTime,modifiedTime,appProperties,description",
  });

  const url = `${DRIVE_UPLOAD_API}/${encodeURIComponent(fileId)}?${params.toString()}`;

  return new Promise<VaultItem>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PATCH", url, true);
    xhr.timeout = 0;
    xhr.setRequestHeader("Authorization", `Bearer ${accessToken}`);
    xhr.setRequestHeader(
      "Content-Type",
      `multipart/related; boundary=${boundary}`
    );

    xhr.onload = () => {
      if (xhr.status === 401) {
        reject(new DriveAuthError());
        return;
      }
      if (xhr.status < 200 || xhr.status >= 300) {
        let errMessage = `Google Drive optimize sync error (${xhr.status})`;
        try {
          const data = JSON.parse(xhr.responseText) as {
            error?: { message?: string };
          };
          if (data?.error?.message) errMessage = data.error.message;
        } catch {
          // Ignore parse error
        }
        reject(new Error(errMessage));
        return;
      }
      try {
        const raw = JSON.parse(xhr.responseText) as RawDriveFile;
        resolve(mapDriveFileToVaultItem(raw));
      } catch {
        reject(new Error("Invalid response received from Google Drive optimize sync."));
      }
    };

    xhr.onerror = () => {
      reject(new Error("Network error while syncing optimized file to Drive."));
    };

    xhr.send(multipartBody);
  });
}

export async function downloadVaultFileRaw(
  accessToken: string,
  fileId: string
): Promise<Blob> {
  const res = await handleDriveResponse(
    await fetch(`${DRIVE_FILES_API}/${encodeURIComponent(fileId)}?alt=media`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    })
  );
  return await res.blob();
}

export async function downloadAndDecompressVaultItem(
  accessToken: string,
  item: VaultItem
): Promise<Blob> {
  const rawBlob = await downloadVaultFileRaw(accessToken, item.id);
  return decompressBlobIfNeeded(
    rawBlob,
    item.compressionMethod,
    item.originalMimeType
  );
}

export async function updateVaultFileMetadata(
  accessToken: string,
  item: VaultItem,
  updates: {
    category: string;
    summary: string;
    keywords: string[];
  }
): Promise<VaultItem> {
  const descriptionPayload: VaultDescriptionPayload = {
    originalName: item.originalName,
    summary: updates.summary,
    keywords: updates.keywords,
  };

  const body = {
    appProperties: {
      vCategory: truncateUtf8(updates.category, 48),
    },
    description: JSON.stringify(descriptionPayload),
  };

  const params = new URLSearchParams({
    fields:
      "id,name,mimeType,size,createdTime,modifiedTime,appProperties,description",
  });

  const res = await handleDriveResponse(
    await fetch(`${DRIVE_FILES_API}/${encodeURIComponent(item.id)}?${params.toString()}`, {
      method: "PATCH",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    })
  );

  const raw = (await res.json()) as RawDriveFile;
  return mapDriveFileToVaultItem(raw);
}

export async function deleteVaultFile(
  accessToken: string,
  fileId: string
): Promise<void> {
  await handleDriveResponse(
    await fetch(`${DRIVE_FILES_API}/${encodeURIComponent(fileId)}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${accessToken}` },
    })
  );
}

async function findCloudPinConfigFileId(accessToken: string): Promise<string | null> {
  const params = new URLSearchParams({
    spaces: "appDataFolder",
    q: `name = '${PIN_CONFIG_FILENAME}'`,
    fields: "files(id,name)",
    pageSize: "5",
  });

  const res = await handleDriveResponse(
    await fetch(`${DRIVE_FILES_API}?${params.toString()}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    })
  );
  const data = (await res.json()) as { files?: Array<{ id: string }> };
  return data.files?.[0]?.id ?? null;
}

export async function loadCloudPinConfig(
  accessToken: string
): Promise<PinLockConfig | null> {
  const fileId = await findCloudPinConfigFileId(accessToken);
  if (!fileId) return null;
  const blob = await downloadVaultFileRaw(accessToken, fileId);
  try {
    const text = await blob.text();
    const parsed = JSON.parse(text) as PinLockConfig;
    if (typeof parsed.enabled === "boolean" && typeof parsed.hash === "string") {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export async function saveCloudPinConfig(
  accessToken: string,
  config: PinLockConfig
): Promise<void> {
  const existingId = await findCloudPinConfigFileId(accessToken);
  const contentBlob = new Blob([JSON.stringify(config)], {
    type: "application/json",
  });

  if (existingId) {
    await handleDriveResponse(
      await fetch(`${DRIVE_UPLOAD_API}/${encodeURIComponent(existingId)}?uploadType=media`, {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: contentBlob,
      })
    );
    return;
  }

  const boundary = `aegis_pin_${crypto.randomUUID().replace(/-/g, "")}`;
  const metadata = {
    name: PIN_CONFIG_FILENAME,
    parents: ["appDataFolder"],
    mimeType: "application/json",
  };
  const body = new Blob([
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n`,
    `--${boundary}\r\nContent-Type: application/json\r\n\r\n`,
    contentBlob,
    `\r\n--${boundary}--`,
  ]);

  await handleDriveResponse(
    await fetch(`${DRIVE_UPLOAD_API}?uploadType=multipart`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": `multipart/related; boundary=${boundary}`,
      },
      body,
    })
  );
}

export async function deleteCloudPinConfig(accessToken: string): Promise<void> {
  const existingId = await findCloudPinConfigFileId(accessToken);
  if (!existingId) return;
  await deleteVaultFile(accessToken, existingId);
}
