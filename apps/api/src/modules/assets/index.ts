export interface ObjectStorageUploadInput {
  key: string;
  body: Buffer;
  contentType: string;
}

/**
 * Private object storage boundary (AWS S3) and authorized media access.
 * Never store large binaries in MongoDB or expose permanent public URLs.
 */
export interface ObjectStorageProvider {
  putObject(input: ObjectStorageUploadInput): Promise<{ key: string }>;
  getSignedReadUrl(key: string, expiresInSeconds: number): Promise<string>;
}
