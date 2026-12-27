import { showToast } from '../components/toast.js';

// "Copy details" next to a failure, for a report on GitHub: the app, the system, the download engine, the site and the
// error, without the link, file names or folders (downloader/errors.js detailOf leaves them out of the engine's words).
// report: { site, error, detail }. None for a missing connection, which nobody can fix from a report.
export const canReport = (report) => !!report?.error && !/^(No network connection|This address could not)/.test(report.error);

const system = () => (/Android [\d.]+/.exec(navigator.userAgent) || [/Win/i.test(navigator.platform) ? 'Windows' : /Mac/i.test(navigator.platform) ? 'macOS' : 'Linux'])[0];

export async function copyDetails({ site, error, detail }) {
  const [app, engine] = await Promise.all([window.api.appVersion(), window.api.engineVersion()].map((p) => p.catch(() => 'unknown')));
  const lines = [`Media Saver ${app} (${system()})`, `Download engine: yt-dlp ${engine}`, `Site: ${site || 'unknown'}`, `Error: ${error}`, detail && `Engine message: ${detail}`];
  const ok = await navigator.clipboard.writeText(lines.filter(Boolean).join('\n')).then(() => true, () => false);
  showToast(ok ? 'Details copied, without your link or folders. Paste them into your report.' : 'The details could not be copied. Try again.');
}
