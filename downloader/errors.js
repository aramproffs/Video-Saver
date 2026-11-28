// [pattern, message, field]. The field names the box the error is shown at in the app
// (url, quality, subs, thumbnail, clip, speed, filename, folder); null means no single box.
// Order matters: network failures, and a missing format, also contain "not available".
const rules = [
  [/getaddrinfo|resolve host|name or service not known|network is unreachable|no route to host|timed out|connection (refused|reset|aborted)|actively refused|unable to connect to proxy|urlopen error|incompleteread|remote end closed/i, 'No network connection. Check your connection and try again.', null],
  [/requested format is not available|no video formats found/i, 'This quality is not available for this video. Choose another.', 'quality'],
  [/unable to (download|convert) (video )?subtitles|subtitles? .*(not available|could not)/i, 'Could not get the subtitles. Turn them off or choose another language.', 'subs'],
  [/unable to (download|convert|write) thumbnail|thumbnails? .*(could not|failed)/i, 'Could not save the thumbnail. Turn it off and try again.', 'thumbnail'],
  [/download.?sections|invalid (start|end) time|keyframes/i, 'Could not cut this clip. Check the start and end times.', 'clip'],
  [/file ?name too long|errno 36|path too long|invalid argument.*\.(part|mp4|mp3)/i, 'This file name is too long or not allowed. Use a shorter name.', 'filename'],
  [/private video|video is private|account is private/i, 'This video is private.', 'url'],
  [/confirm your age|age.restricted|inappropriate for some users/i, 'This video is age restricted and needs a signed-in account.', 'url'],
  [/ip address is blocked/i, 'TikTok is blocking this video on your network, or it does not exist.', 'url'],
  [/not a bot/i, 'YouTube is blocking requests right now. Try again later.', 'url'],
  [/http error 429|too many requests/i, 'Too many requests. Wait a minute and try again.', 'url'],
  [/unavailable|been removed|not available|does not exist|no longer|unable to find video/i, 'This video was removed or is unavailable.', 'url'],
  [/unsupported url|not a valid url/i, 'This link is not a supported video.', 'url'],
  [/no space left/i, 'Not enough disk space in the save folder.', 'folder'],
  [/permission denied|errno 13|access is denied/i, 'Cannot write to the save folder. Choose another folder.', 'folder'],
];

// Messages raised by the app itself, and the box they belong to.
const OWN = {
  'Could not change the speed of this file.': 'speed',
  'Video info is missing. Paste the link again.': 'url',
  'Only YouTube and TikTok links are supported.': 'url',
  'Live streams cannot be downloaded.': 'url',
  'This post has no video.': 'url',
  'This link does not point to a video.': 'url',
  'The save folder does not exist or cannot be written to. Choose another folder.': 'folder',
};
const fieldOf = (msg) => OWN[msg] ?? rules.find((r) => r[1] === msg)?.[2] ?? null;

// How the retry loop treats a message: wait for the network, give up at once, or retry.
const NETWORK = rules[0][1];
const PERMANENT = new Set([...rules.slice(1).map((r) => r[1]), ...Object.keys(OWN)].filter((m) => !/Too many requests|blocking requests/.test(m)));
const kindOf = (msg) => (msg === NETWORK ? 'network' : PERMANENT.has(msg) ? 'permanent' : 'transient');

// The ERROR lines decide first, so a warning (say, about subtitles) does not mislabel the real failure.
function friendlyError(stderr) {
  const errors = stderr.split(/\r?\n/).filter((l) => l.startsWith('ERROR:')).join('\n');
  const hit = rules.find(([re]) => re.test(errors)) || rules.find(([re]) => re.test(stderr));
  if (hit) return hit[1];
  const last = stderr.split(/\r?\n/).filter((l) => l.startsWith('ERROR:')).pop();
  return last ? `Download failed: ${last.replace(/^ERROR:\s*(\[[^\]]+\]\s*)?([\w-]+:\s)?/, '')}` : 'Download failed. Try again.';
}

module.exports = { friendlyError, kindOf, fieldOf };
