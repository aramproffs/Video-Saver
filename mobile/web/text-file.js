// Android version of downloader/text-file.js: small files in the work folder, through the VideoEngine plugin.
import { Capacitor } from '@capacitor/core';
import { VideoEngine } from './engine.js';

export const read = async (path) => (await VideoEngine.readText({ path })).text;
export const write = (path, text) => VideoEngine.writeText({ path, text });
export const remove = (path) => VideoEngine.removeFile({ path }).catch(() => {});
export async function readData(path, type) {
  const bytes = new Uint8Array(await (await fetch(`${Capacitor.convertFileSrc(`file://${path}`)}?${Date.now()}`)).arrayBuffer());
  return `data:${type};base64,${Buffer.from(bytes).toString('base64')}`;
}
export default { read, write, remove, readData };
