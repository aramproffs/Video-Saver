// Android version of main/network.js: with Settings > Only on Wi-Fi, a download starts and goes on only while the phone is on
// Wi-Fi. One that runs when it is lost stops where it is and goes on by itself later (main/jobs.js, downloader/retry.js).
import { VideoEngine } from '../engine.js';
import prefs from '../../../main/prefs.js';

let wifi = true;
const running = new Set();
const tell = () => held() && [...running].forEach((cb) => cb());
VideoEngine.addListener('network', (e) => ((wifi = e.wifi), tell()));
VideoEngine.network().then((r) => ((wifi = r.wifi !== false), tell()), () => {});

export const held = () => prefs.get().wifiOnly && !wifi;
export const online = () => navigator.onLine && !held();
export const waitsFor = () => (held() ? 'Waiting for Wi-Fi' : 'Waiting for connection');
export function onLost(cb) {
  running.add(cb);
  return () => running.delete(cb);
}
export const prefsChanged = tell; // the switch was turned on while something runs
export default { held, online, waitsFor, onLost, prefsChanged };
