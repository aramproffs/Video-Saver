// Instagram photo posts (one photo or a carousel, which may hold videos) and profiles, from their web pages
// as a signed-out browser gets them: yt-dlp saves only a post's videos and lists no profiles. Video posts
// and reels stay with yt-dlp.
const http = require('./http');
const { valuesOf, firstLine } = require('./page-data');
const { dayOf } = require('./title');

const POST_HIDDEN = 'Instagram did not show this post. It may be private or removed, or Instagram is limiting requests: try again in a minute.';
const PROFILE_HIDDEN = 'Instagram did not show this profile. It may not exist, or Instagram is limiting requests: try again in a minute.';
const PRIVATE = 'This account is private, so its posts cannot be listed.';
const EMPTY = 'This account has no posts.';

const NOUN = { 1: 'Photo', 2: 'Video', 8: 'Photos' }; // by media_type, for untitled posts

// A photo post as slides: each item's largest image and, for a carousel's videos, the video file
// (videos[i], '' for a photo). null for a video post, which yt-dlp saves. A post the page does not
// show throws, marked `hidden` (yt-dlp may still read it signed in).
async function readPost(url) {
  const code = new URL(url).pathname.match(/\/(?:p|tv)\/([\w-]+)/)[1];
  const media = valuesOf(await http.page(`https://www.instagram.com/p/${code}/`), 'xig_polaris_media')
    .map((m) => m?.if_not_gated_logged_out)
    .find((m) => m?.code === code);
  if (!media) throw Object.assign(new Error(POST_HIDDEN), { hidden: true });
  if (media.media_type === 2) return null;
  const imageOf = (m) => m.image_versions2?.candidates?.[0]?.url || m.display_uri; // the first is the original
  const items = (media.carousel_media?.length ? media.carousel_media : [media]).filter(imageOf);
  const user = media.user || {};
  return {
    id: code,
    title: firstLine(media.caption?.text) || (user.username ? `${items.length > 1 ? 'Photos' : 'Photo'} by @${user.username}` : `Instagram post ${code}`),
    channel: user.full_name || user.username || '',
    user: user.username || '',
    day: dayOf(media.taken_at),
    site: 'Instagram',
    images: items.map((m) => [imageOf(m)]),
    videos: items.map((m) => m.video_versions?.[0]?.url || ''),
    sound: null,
  };
}

// A profile's latest posts as a list (Instagram shows signed-out visitors 12), named after the account,
// with its picture. Photo posts in it are saved as images (`photos`).
async function readProfile(url) {
  const handle = new URL(url).pathname.split('/')[1];
  const parts = valuesOf(await http.page(`https://www.instagram.com/${handle}/`), 'xig_user_by_username').filter(Boolean);
  const pk = parts.find((u) => u.username?.toLowerCase() === handle.toLowerCase())?.pk;
  const user = Object.assign({}, ...parts.filter((u) => pk && u.pk === pk)); // the profile and its posts come apart
  if (!user.username) throw new Error(PROFILE_HIDDEN);
  const timeline = user.polaris_ordered_timeline_connection;
  if (!timeline?.edges?.length) throw new Error(user.is_private ? PRIVATE : EMPTY);
  const entries = timeline.edges.map(({ node: n }) => ({
    id: n.code,
    url: `https://www.instagram.com/${n.product_type === 'clips' ? 'reel' : 'p'}/${n.code}/`,
    title: firstLine(n.caption?.text) || `${NOUN[n.media_type] || 'Post'} by @${user.username}`,
    duration: 0,
    thumbnail: n.display_uri || '',
  }));
  return {
    kind: 'playlist',
    platform: 'other',
    url,
    title: user.full_name || user.username,
    channel: `@${user.username}`,
    thumbnail: entries[0].thumbnail,
    avatar: user.profile_pic_url || '',
    entries,
    total: null,
    hasMore: false,
    latest: !!timeline.page_info?.has_next_page, // more posts than shown
    isChannel: false,
    photos: true,
    noun: 'post',
  };
}

module.exports = { readPost, readProfile };
