import { VideoFiles, fileState } from './files.js';
import { get } from './settings.js';

// Android version of main/publish.js: moves the finished file (and its .srt, when one was asked for) from app storage
// to Downloads/Media Saver, or to the folder picked in the app. The history then keeps the
// readable path ("file") plus the content URI ("uri") used to open, rename or delete it.
// A folder of slideshow images goes into a subfolder; "uri" is its first image, "uris" all of them.
export async function publish(result) {
  const r = await VideoFiles.publish({ path: result.file, srt: !!result.srt, folder: get().androidFolder?.uri || undefined });
  result.file = r.file;
  result.uri = r.uri;
  result.uris = r.uris;
  result.size = r.size;
  fileState.set(r.file, { exists: true, size: r.size });
}
