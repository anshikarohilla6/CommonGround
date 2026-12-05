const API = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';
export const API_ORIGIN = new URL(API).origin;
export const GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID || '';

export const POST_INTENTS = [
  { value: 'question', label: 'Question' },
  { value: 'celebration', label: 'Celebration' },
  { value: 'support', label: 'Looking for support' },
  { value: 'sharing', label: 'Just sharing' }
];
export const POST_INTENT_LABELS = Object.fromEntries(POST_INTENTS.map(intent => [intent.value, intent.label]));
export const CONVERSATION_PROMPTS = [
  'What is something good from your week?',
  'What are you curious about lately?',
  'Anything you would like a hand with?'
];

export async function request(path, options = {}, token) {
  const headers = { ...options.headers };
  let body = options.body;
  if (body && !(body instanceof FormData) && typeof body !== 'string') {
    body = JSON.stringify(body);
    headers['Content-Type'] = 'application/json';
  } else if (body && !(body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
  }
  if (token) headers.Authorization = `Bearer ${token}`;

  const response = await fetch(`${API}${path}`, { ...options, body, headers });
  const payload = response.status === 204 ? null : await response.json();
  if (!response.ok) throw new Error(payload?.message || 'Something went wrong. Please try again.');
  return payload;
}

export function mediaUrl(url) {
  if (typeof url !== 'string' || !url) return '';
  if (url.startsWith('/')) return `${API_ORIGIN}${url}`;

  try {
    const parsedUrl = new URL(url);
    if (parsedUrl.hostname === 'localhost' || parsedUrl.hostname === '127.0.0.1') {
      const apiOrigin = new URL(API_ORIGIN);
      parsedUrl.protocol = apiOrigin.protocol;
      parsedUrl.host = apiOrigin.host;
      return parsedUrl.href;
    }
  } catch {
    return url;
  }
  return url;
}

export function postMediaItems(post) {
  if (Array.isArray(post?.media) && post.media.length) return post.media;
  return post?.mediaUrl ? [{ url: post.mediaUrl, mediaType: post.mediaType }] : [];
}

export function timeAgo(value) {
  const date = new Date(value);
  const seconds = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000));
  if (seconds < 60) return 'just now';
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h`;
  if (seconds < 604800) return `${Math.floor(seconds / 86400)}d`;
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}
