// Steps ffmpeg does during or after a download, as their stage is named at the end of a progress line ("3 of 12:
// Sharpening"): stopped, they start over, so there is no Pause meanwhile, only Cancel (progress.js, and Android's
// notification: mobile/web/background.js).
export const NO_PAUSE = /(Downloading clip|Converting|Changing speed|Removing sound|Removing music|Sharpening|Adding details|Splitting into chapters|Setting the volume|Making the GIF|Adding subtitles|Cropping|Joining)$/;
