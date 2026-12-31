import path from 'node:path';

// Where the local server keeps its database, photos and reports. Kept apart from localDb.ts so the
// serverless functions can use the paths without loading node:sqlite or Express.
export const DATA_DIR = path.join(process.cwd(), 'data');
export const UPLOADS_IMAGES_DIR = path.join(DATA_DIR, 'uploads', 'inspection-images');
export const UPLOADS_REPORTS_DIR = path.join(DATA_DIR, 'uploads', 'reports');
export const SQLITE_DB_PATH = path.join(DATA_DIR, 'lm_scanner.sqlite');
