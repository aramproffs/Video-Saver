import { VideoFiles, fileState } from './files.js';
import { get } from './settings.js';

// Android version of main/publish.js: moves the finished file (and its .jpg/.srt) from app storage
// to Downloads/Video Saver, or to the folder picked in the app. The history then keeps the
// readable path ("file") plus the content URI ("uri") used to open, rename or delete it.
export async function publish(result) {
  const r = await VideoFiles.publish({ path: result.file, folder: get().androidFolder?.uri || undefined });
  result.file = r.file;
  result.uri = r.uri;
  result.size = r.size;
  fileState.set(r.file, { exists: true, size: r.size });
}
