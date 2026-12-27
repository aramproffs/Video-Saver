// [pattern, message, field]. The field names the box the error is shown at in the app
// (url, quality, subs, thumbnail, clip, speed, mute, music, version, filename, folder); null means no single box.
// Order matters: network failures, a missing format and a region block also contain "not available",
// and YouTube's bot check also says "sign in".
const UPDATE = 'Could not read this link. The site may have changed: update the download engine and try again.';
const REFUSED = 'The site refused this download. Try again, or update the download engine.'; // links expire: a new try gets new ones
const SLOW = 'This site is not answering. Check your connection, or try again later.';
const DOWN = 'This site has a problem right now. Try again later.'; // HTTP 503 says "Service Unavailable", which is not about the video
const NETWORK = 'No network connection. Check your connection and try again.';
const NO_ADDRESS = 'This address could not be reached. Check the link and your connection.'; // the same words with and without a network
const BROKEN = 'The connection to this site broke off. Try again.';
const IN_USE = 'Another app is using this file. Close it, then try again.';
const rules = [
  [/certificate.?verify.?failed/i, "This site's security certificate could not be checked, so nothing was loaded from it.", 'url'], // these four come as "urlopen error" too
  [/getaddrinfo|resolve host|name or service not known|connection refused|actively refused/i, NO_ADDRESS, 'url'],
  [/forcibly closed|connection (was )?(reset|aborted)|winerror 1005[2-4]|incompleteread|remote end closed|bytes read, \d+ more expected|eof occurred/i, BROKEN, null],
  [/timed out|winerror 10060/i, SLOW, null],
  [/network is unreachable|unreachable (network|host)|no route to host|unable to connect to proxy|urlopen error/i, NETWORK, null],
  [/http error 429|too many requests/i, 'Too many requests. Wait a minute and try again.', 'url'], // also of subtitles
  // (yt-dlp's "No video formats found!" is no quality problem: it asks to report it, so it reads as UPDATE below.)
  [/requested format is not available/i, 'This quality is not available for this video. Choose another.', 'quality'],
  [/unable to (download|convert) (video )?subtitles|subtitles? .*(not available|could not)/i, 'Could not get the subtitles. Turn them off or choose another language.', 'subs'],
  [/unable to (download|convert|write) thumbnail|thumbnails? .*(could not|failed)/i, 'Could not save the thumbnail. Turn it off and try again.', 'thumbnail'],
  [/download.?sections|invalid (start|end) time|keyframes/i, 'Could not cut this clip. Check the start and end times.', 'clip'],
  [/file ?name too long|errno 36|path too long|invalid argument.*\.(part|ytdl|mp4|mp3|m4a|webm|jpe?g|png|webp|image|srt|vtt)/i, 'This file name is too long or not allowed. Use a shorter name.', 'filename'],
  [/http error 5\d\d/i, DOWN, 'url'],
  [/private video|video is private|account is private/i, 'This video is private. If you can watch it while signed in, add cookies in Settings.', 'url'],
  [/confirm your age|age.restricted|inappropriate for some users/i, 'This video is age restricted. Add cookies from a signed-in account in Settings.', 'url'],
  [/ip address is blocked/i, 'TikTok is blocking this video on your network, or it does not exist.', 'url'],
  [/not a bot/i, 'YouTube is blocking requests right now. Try again later, or add cookies in Settings.', 'url'],
  [/log ?in (is )?required|requires? (a )?(log ?in|sign.?in|account)|log ?in ?to|http error 401|sign in to|need to (log|sign) in|logged.?in|account credentials|members.only|registered users|authentication/i, 'This video needs a signed-in account. Add cookies in Settings, then try again.', 'url'],
  [/available in your (country|region)|geo.?restrict|blocked it in your country|not available from your location|in your region/i, 'This video is blocked in your country or region.', 'url'],
  [/unsupported url|not a valid url/i, 'This link is not supported. Paste a link to a video, sound, post, playlist or profile.', 'url'],
  [/cloudflare/i, 'This site blocks downloads with a bot check (Cloudflare) right now. Try again later.', 'url'],
  [/does not have an? [\w ]+ tab/i, 'This channel does not have that tab. Paste the channel link itself, or a link to one of its playlists.', 'url'],
  [/this video is protected by a password|--video-password/i, 'This video is protected by a password, so it cannot be downloaded.', 'url'],
  [/\bdrm\b/i, 'This video is copy protected (DRM), so it cannot be downloaded.', 'url'],
  [/looks truncated|incomplete youtube id/i, 'This link is incomplete. Copy it again.', 'url'],
  [/unable to download video data: http error (403|404|410|416)|did not get any data blocks|downloaded file is empty/i, REFUSED, 'url'],
  [/winerror 32\b|used by another process/i, IN_USE, null],
  [/unable to extract|report this issue|latest version|no working app info|nsig|signature extraction|http error 403/i, UPDATE, 'url'],
  [/unavailable|been removed|not available|does not exist|no longer|unable to find video|unable to download (web ?page|json metadata|api page).*http error (404|410)/i, 'This video was removed or is unavailable.', 'url'],
  [/unable to obtain file audio codec/i, 'This video has no sound to save as MP3.', 'thumbnail'],
  [/no space left/i, 'Not enough disk space in the save folder.', 'folder'],
  [/permission denied|errno 13|access is denied/i, 'Cannot write to the save folder. Choose another folder.', 'folder'],
];

const COOKIE_SITES = /^\[(youtube|tiktok|instagram|facebook|twitter)/i;
const NO_SIGN_IN = 'This video needs a signed-in account. Add its site under Sign-in cookies in Settings, then try again.';

// Messages raised by the app itself, and the box they belong to.
const OWN = {
  [NO_SIGN_IN]: 'url',
  'Could not change the speed of this file.': 'speed',
  'Could not remove the sound from this file.': 'mute',
  'Could not remove the music from this file.': 'music',
  'This video has no sound to remove the music from.': 'music',
  'Could not sharpen this file.': 'version',
  'Video info is missing. Paste the link again.': 'url',
  'Nothing was recorded. The stream may have ended.': 'url',
  'This video has no subtitles in the languages you chose.': 'thumbnail',
  'This link is a playlist, channel or profile. Load it by itself to choose its videos.': 'url',
  'This is a live stream. Load it by itself to record it.': 'url',
  'These files could not be joined.': null,
  'A file to join was moved or deleted.': null,
  'This post has no video.': 'url',
  'This video has no thumbnail to download.': 'thumbnail',
  'Could not sharpen this thumbnail.': 'thumbQuality',
  'This photo post has none of the slides you chose.': null,
  'This is a photo post, which has no subtitles.': null,
  // ffmpeg steps that fail the same way each time: not tried again
  'Could not make the slideshow file.': null,
  'Could not cut this video into its chapters.': null,
  'The parts could not be put together.': null,
  'Could not write the details of this MP3.': null,
  'Could not save the images.': null,
  'Could not save the profile picture.': null,
  'Could not save the banner.': null,
  'This link does not point to a video.': 'url',
  'The save folder does not exist or cannot be written to. Choose another folder.': 'folder',
  'This story could not be loaded. If it is private, add cookies in Settings. It may also have expired (stories last 24 hours).': 'url',
  'This story could not be loaded with your cookies. It may have expired (stories last 24 hours), or the sign-in is out of date: import cookies again in Settings.': 'url',
  'TikTok listed no videos here. The account may be private or empty, or TikTok is limiting requests. Try again in a minute.': 'url',
  'This playlist is empty or private.': 'url',
  'This page lists playlists, not videos. Open one of them and paste its link.': 'url',
  'This channel has no videos.': 'url',
  'Choose a save folder first.': 'folder', // Android 7 to 9
  'The save folder is no longer available. Choose another folder.': 'folder',
  'This slideshow has no sound.': 'url',
  'This channel has no banner.': 'url',
  'This channel has no profile picture.': 'url',
  'TikTok lists no videos using this sound, so it cannot be downloaded.': 'url',
  'Instagram did not show this post. It may be private or removed, or Instagram is limiting requests: try again in a minute.': 'url',
  'Instagram did not show this profile. It may not exist, or Instagram is limiting requests: try again in a minute.': 'url',
  'This account is private, so its posts cannot be listed.': 'url',
  'This account has no posts.': 'url',
  'Facebook did not show this photo. It may be private or removed, or Facebook is limiting requests: try again in a minute.': 'url',
  'Facebook did not show this post. It may be private or removed, or Facebook is limiting requests: try again in a minute.': 'url',
  'This post has no photos or videos.': 'url',
  // Files on this device (local-file.js)
  'This file was moved or deleted. Choose it again with Files.': 'url',
  'This file is not a video, picture or sound Media Saver can read.': 'url',
  'This video has no sound to save as MP3.': 'thumbnail',
  'There is no sound in this part.': 'clip',
  'There is no sound in these parts.': 'clip',
  'This file has no picture to save.': 'thumbnail',
  'Could not save this file.': null,
  'Select at least one image to download.': null,
  'yt-dlp is missing. Reinstall the app.': null,
  'There is not enough disk space for the download engine. Free some space and try again.': null,
};
const fieldOf = (msg) => OWN[msg] ?? rules.find((r) => r[1] === msg)?.[2] ?? null;

// How the retry loop treats a message: wait for the network, give up at once, or retry.
const OFF = [NETWORK, NO_ADDRESS, BROKEN, SLOW];
const PERMANENT = new Set([...rules.map((r) => r[1]), ...Object.keys(OWN)].filter((m) => ![...OFF, REFUSED, DOWN, IN_USE].includes(m) && !/Too many requests|blocking requests/.test(m)));
const NOT_YET = /^(Premieres? |This live event |.*not currently live)/i; // nothing a few seconds change ("Premieres in 3 hours.")
const kindOf = (msg) => (OFF.includes(msg) ? 'network' : PERMANENT.has(msg) || NOT_YET.test(msg) ? 'permanent' : 'transient');

// Errors an engine update may fix: the app offers "Update engine and retry" for them.
const needsUpdate = (msg) => msg === UPDATE || msg === REFUSED;

// The message for an ffmpeg (or model) step that failed: its own, or a full disk's.
const stepError = (output, message) => (/no space left on device|ENOSPC|disk full/i.test(output) ? 'Not enough disk space in the save folder.' : message);

// The ERROR lines decide first, so a warning (say, about subtitles) does not mislabel the real failure.
// For a site that is not in the sign-in list from the start (cookies.js), by yt-dlp's "[site]" tag, the advice is to add it.
function friendlyError(stderr) {
  const errors = stderr.split(/\r?\n/).filter((l) => l.startsWith('ERROR:')).join('\n');
  const hit = rules.find(([re]) => re.test(errors)) || rules.find(([re]) => re.test(stderr));
  const site = errors.match(/^ERROR: (\[[^\]]+\])/m)?.[1];
  if (hit) return /cookies.* in Settings/.test(hit[1]) && site && !COOKIE_SITES.test(site) ? NO_SIGN_IN : hit[1];
  // Any other ERROR line, without yt-dlp's "[site] <id>:" prefix (ids may be @handles), as a sentence.
  // No "Download failed" in front: it also shows when a link is only being read.
  const last = stderr.split(/\r?\n/).filter((l) => l.startsWith('ERROR:')).pop();
  // Nor its internals ("(caused by ...)") and advice for the command line ("use the --video-password option").
  const text = last?.replace(/^ERROR:\s*(\[[^\]]+\]\s*)?([@\w.-]+:\s)?/, '').replace(/\s*\(caused by .*$/, '').replace(/[,;.]?\s*(please )?(use|try|pass|see|add|set)\b[^.;]*\s--?[a-z][\w-]*[^.;]*/i, '').trim();
  return text ? `${text[0].toUpperCase()}${text.slice(1)}${/[.!?]$/.test(text) ? '' : '.'}` : 'Download failed. Try again.';
}

// The engine's own words for a report ("Copy details", renderer/lib/failure-details.js), without links, ids and folders.
function detailOf(stderr) {
  const last = stderr.split(/\r?\n/).filter((l) => l.startsWith('ERROR:')).pop() || '';
  return last
    .replace(/^ERROR:\s*/, '')
    .replace(/\b(?:https?|file):\/\/[^\s'"<>)]+/gi, '[link]')
    .replace(/(?:[A-Za-z]:[\\/]|\\\\|\/(?:Users|home|storage|data|sdcard|private|var|tmp|Volumes|mnt|media)\/)[^'"\r\n;]*/g, '[path]')
    .replace(/^(\[[^\]]+\]\s*)[@\w.%-]+:\s/, '$1[id]: ')
    .slice(0, 500)
    .trim();
}
const engineError = (stderr) => Object.assign(new Error(friendlyError(stderr)), { detail: detailOf(stderr) });

module.exports = { SLOW, engineError, detailOf, friendlyError, kindOf, fieldOf, needsUpdate, stepError };
