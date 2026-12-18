export interface WorkerEnv {
  ASSETS: Fetcher;
  DB: D1Database;
  VAULTS_BUCKET?: R2Bucket;
  SESSION_COOKIE_KEY?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  TEMPORARY_CONTENT_ENCRYPTION_KEY?: string;
  MAILJET_API_KEY?: string;
  MAILJET_API_SECRET?: string;
  MAILJET_SENDER_EMAIL?: string;
  [key: string]: unknown;
}
