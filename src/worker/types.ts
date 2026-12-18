export interface WorkerEnv {
  ASSETS: Fetcher;
  VAULTS_BUCKET?: R2Bucket;
  MONGODB_ATLAS_USERNAME?: string;
  MONGODB_ATLAS_PASSWORD?: string;
  MONGODB_ATLAS_CLUSTER_URL?: string;
  MONGODB_ATLAS_DB_NAME?: string;
  MONGODB_ATLAS_APP_NAME?: string;
  SESSION_COOKIE_KEY?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  TEMPORARY_CONTENT_ENCRYPTION_KEY?: string;
  MAILJET_API_KEY?: string;
  MAILJET_API_SECRET?: string;
  MAILJET_SENDER_EMAIL?: string;
  [key: string]: unknown;
}
