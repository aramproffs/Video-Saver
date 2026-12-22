// Facebook photos and photo posts, from their web pages as a signed-out browser gets them: yt-dlp saves
// only videos. A photo link (photo.php?fbid=, /photo/?fbid=, /<page>/photos/...) gives that photo; a post
// gives the photos Facebook lists in it (the first 5 of a bigger set: `more` are left). Videos stay with
// yt-dlp.
const http = require('./http');
const { walk, valuesOf, firstLine } = require('./page-data');
const { dayOf } = require('./title');

const PHOTO_HIDDEN = 'Facebook did not show this photo. It may be private or removed, or Facebook is limiting requests: try again in a minute.';
const POST_HIDDEN = 'Facebook did not show this post. It may be private or removed, or Facebook is limiting requests: try again in a minute.';
const NO_MEDIA = 'This post has no photos or videos.';

const largest = (...images) => images.filter((i) => i?.uri).sort((a, b) => (b.width || 0) - (a.width || 0))[0];

// The first value f finds in o, searched depth first.
function first(o, f) {
  if (!o || typeof o !== 'object') return undefined;
  const hit = f(o);
  if (hit) return hit;
  for (const v of Object.values(o)) {
    const found = first(v, f);
    if (found) return found;
  }
  return undefined;
}

// The page splits a photo into records with its id: the image, the caption, the owner.
async function readPhoto(url) {
  const u = new URL(url);
  const id = u.searchParams.get('fbid') || u.pathname.match(/\/photos\/(?:[^/]+\/)?(\d+)\/?$/)?.[1];
  let image = null, text = '', owner = '';
  walk(await http.page(url), `"${id}"`, (o) => {
    if (o.id !== id) return;
    image = largest(image, o.image, o.viewer_image, o.photo_image);
    text ||= o.message?.text || '';
    owner ||= o.owner?.name || '';
  });
  if (!image) throw new Error(PHOTO_HIDDEN);
  return { id, title: firstLine(text) || (owner ? `Photo by ${owner}` : `Facebook photo ${id}`), channel: owner, user: '', site: 'Facebook', images: [[image.uri]], videos: [], sound: null };
}

// A post's photos, from its story (node_v2; the page's other posts are elsewhere). A video post gives its
// video's own link (/reel/, /videos/: { link }), which yt-dlp reads (it fails on the post's); null for
// anything else, which yt-dlp tries. A post the page does not show, or shows with no photo or video (text,
// a link), throws, marked `hidden`: yt-dlp still tries it, and when it fails too, this is the reason.
async function readPost(url) {
  const story = valuesOf(await http.page(url), 'node_v2').find((n) => n?.post_id && n.attachments);
  if (!story) throw Object.assign(new Error(POST_HIDDEN), { hidden: true });
  const sets = story.attachments.map((a) => a.styles?.attachment).filter(Boolean);
  const media = sets.flatMap((s) => (s.all_subattachments ? s.all_subattachments.nodes.map((n) => n.media) : [s.media]));
  const imageOf = (m) => largest(m.viewer_image, m.image, m.photo_image); // a one-photo post links only its photo_image
  const photos = media.filter((m) => m?.__typename === 'Photo' && imageOf(m));
  if (media.length === 1 && media[0]?.__typename === 'Video' && media[0].permalink_url) return { link: media[0].permalink_url };
  if (!media.some((m) => ['Photo', 'Video'].includes(m?.__typename))) throw Object.assign(new Error(NO_MEDIA), { hidden: true });
  if (!photos.length || photos.length < media.length) return null;
  const total = sets.reduce((n, s) => n + (s.all_subattachments?.count || 1), 0);
  const owner = first(story, (o) => o.actors?.[0]?.name) || '';
  return {
    id: story.post_id,
    title: firstLine(first(story, (o) => o.message?.text)) || (owner ? `Photos by ${owner}` : `Facebook post ${story.post_id}`),
    channel: owner,
    user: '',
    day: dayOf(first(story, (o) => o.creation_time)),
    site: 'Facebook',
    images: photos.map((m) => [imageOf(m).uri]),
    videos: [],
    sound: null,
    more: Math.max(0, total - photos.length),
  };
}

module.exports = { readPhoto, readPost };
