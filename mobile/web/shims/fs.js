import { fileState, workFiles } from '../host/files.js';

// Node "fs" for the shared code in the WebView. Saved files are content URIs on Android, so
// existsSync/statSync answer from the file state the host keeps fresh (host/files.js refresh and
// publish). Each download writes into the app's own work folder; clean-up there is done natively
// (VideoFiles.cleanWork), so the rest are no-ops: no step may count on a file being gone or renamed. The folder
// lists only unfinished downloads' partial files, so a new
// download of the same name does not continue them (downloader/filename.js).
export const existsSync = (p) => fileState.get(p)?.exists ?? false;
export const statSync = (p) => ({ size: fileState.get(p)?.size ?? 0 });
export const readdirSync = () => workFiles.list();
export const rmSync = () => {};
export const mkdirSync = () => {};
export const accessSync = () => {};
export const writeFileSync = () => {};
export const renameSync = () => {};
export const constants = { W_OK: 2 };
export default { existsSync, statSync, readdirSync, rmSync, mkdirSync, accessSync, writeFileSync, renameSync, constants };
