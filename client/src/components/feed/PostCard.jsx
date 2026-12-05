import React, { useEffect, useState } from 'react';
import {
  Bookmark, ChevronLeft, ChevronRight, Flag, Heart, MessageCircle, MoreHorizontal,
  Music2, Pencil, Send, Trash2
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { mediaUrl, postMediaItems, POST_INTENT_LABELS, request, timeAgo } from '../../lib/api.js';
import { useAuth, useToast } from '../../context/AppContext.jsx';
import { Avatar, IconButton, PostMediaImage } from '../common.jsx';
import { Comments, ReportDialog } from './PostInteractions.jsx';
import { PostComposer } from './PostComposer.jsx';

export function PostCard({ post: initialPost, onChanged, showCommunity = true }) {
  const { token, user } = useAuth();
  const toast = useToast();
  const [post, setPost] = useState(initialPost);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [doubleTapHeartIndex, setDoubleTapHeartIndex] = useState(-1);
  const [mediaIndex, setMediaIndex] = useState(0);
  const mediaGalleryRef = React.useRef(null);
  const doubleTapTimer = React.useRef(null);
  const lastTouchTapAt = React.useRef(0);
  const lastTouchTapIndex = React.useRef(-1);
  const lastTouchLikeAt = React.useRef(0);
  const lastTouchStart = React.useRef(null);
  const mine = post.authorId?._id === user.id || post.authorId?.id === user.id;
  const liked = post.likedByMe ?? post.likes?.some(id => String(id) === user.id);
  const saved = post.savedByMe ?? post.bookmarkedBy?.some(id => String(id) === user.id);
  const intentLabel = POST_INTENT_LABELS[post.intent];
  const mediaItems = postMediaItems(post);

  useEffect(() => setPost(initialPost), [initialPost]);
  useEffect(() => () => window.clearTimeout(doubleTapTimer.current), []);
  useEffect(() => {
    setMediaIndex(current => Math.min(current, Math.max(mediaItems.length - 1, 0)));
  }, [mediaItems.length]);

  async function toggleAction(action) {
    setBusy(true);
    try {
      const result = await request(`/posts/${post._id}/${action}`, { method: 'POST' }, token);
      setPost(result.post);
      if (onChanged) onChanged(result.post);
    } catch (error) {
      toast(error.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  function likeFromDoubleTap(event, index) {
    if (!liked && !busy) toggleAction('like');
    setDoubleTapHeartIndex(index);
    window.clearTimeout(doubleTapTimer.current);
    doubleTapTimer.current = window.setTimeout(() => setDoubleTapHeartIndex(-1), 700);
  }

  function handleMediaPointerDown(event, index) {
    if (event.pointerType === 'touch') {
      lastTouchStart.current = { x: event.clientX, y: event.clientY, index };
    }
  }

  function isVideoControlTap(event) {
    if (!(event.target instanceof HTMLVideoElement) || !event.target.controls) return false;
    const bounds = event.target.getBoundingClientRect();
    return event.clientY >= bounds.bottom - 48;
  }

  function handleMediaPointerUp(event, index) {
    if (event.pointerType !== 'touch' || isVideoControlTap(event)) return;
    const touchStart = lastTouchStart.current;
    lastTouchStart.current = null;
    if (!touchStart || touchStart.index !== index ||
      Math.abs(event.clientX - touchStart.x) > 12 || Math.abs(event.clientY - touchStart.y) > 12) return;
    const now = Date.now();
    if (lastTouchTapIndex.current === index && now - lastTouchTapAt.current < 350) {
      lastTouchTapAt.current = 0;
      lastTouchTapIndex.current = -1;
      lastTouchLikeAt.current = now;
      likeFromDoubleTap(event, index);
    } else {
      lastTouchTapAt.current = now;
      lastTouchTapIndex.current = index;
    }
  }

  function handleMediaDoubleClick(event, index) {
    if (isVideoControlTap(event) || Date.now() - lastTouchLikeAt.current < 500) return;
    likeFromDoubleTap(event, index);
  }

  function handleMediaScroll() {
    const gallery = mediaGalleryRef.current;
    if (!gallery || !gallery.clientWidth) return;
    const nextIndex = Math.min(mediaItems.length - 1, Math.round(gallery.scrollLeft / gallery.clientWidth));
    setMediaIndex(current => current === nextIndex ? current : nextIndex);
  }

  function goToMedia(index) {
    const nextIndex = Math.max(0, Math.min(index, mediaItems.length - 1));
    const gallery = mediaGalleryRef.current;
    if (gallery) gallery.scrollTo({ left: nextIndex * gallery.clientWidth, behavior: 'smooth' });
    setMediaIndex(nextIndex);
  }

  async function deletePost() {
    if (!window.confirm('Delete this post? This cannot be undone.')) return;
    try {
      await request(`/posts/${post._id}`, { method: 'DELETE' }, token);
      toast('Post deleted.', 'success');
      if (onChanged) onChanged(null, post._id);
    } catch (error) {
      toast(error.message, 'error');
    }
  }

  async function sharePost() {
    const link = `${window.location.origin}/posts/${post._id}`;
    try {
      await navigator.clipboard.writeText(link);
      toast('Post link copied.', 'success');
    } catch {
      toast(link, 'info');
    }
  }

  return <article className="post-card">
    <div className="post-card-head">
      <Link to={`/u/${post.authorId?.username}`} className="post-author">
        <Avatar user={post.authorId} />
        <span><b>{post.authorId?.name || 'Common Ground member'}</b><small>@{post.authorId?.username} · {timeAgo(post.createdAt)}</small></span>
      </Link>
      {showCommunity && post.communityId && <Link to={`/communities/${post.communityId._id}`} className="post-community">c/{post.communityId.slug}</Link>}
      <div className="post-menu-wrap">
        <IconButton label="Post options" onClick={() => setMenuOpen(!menuOpen)}><MoreHorizontal size={21} /></IconButton>
        {menuOpen && <div className="post-menu">
          {(mine || user.role === 'moderator') && <button onClick={() => { setEditing(true); setMenuOpen(false); }}><Pencil size={15} /> Edit post</button>}
          {(mine || user.role === 'moderator') && <button className="danger-option" onClick={deletePost}><Trash2 size={15} /> Delete post</button>}
          {!mine && <button onClick={() => { setReportOpen(true); setMenuOpen(false); }}><Flag size={15} /> Report post</button>}
        </div>}
      </div>
    </div>
    {intentLabel && <span className={`post-intent post-intent-${post.intent}`}>{intentLabel}</span>}
    {post.text && <p className="post-caption">{post.text}</p>}
    {post.musicUrl && <div className="post-music-player">
      <Music2 size={17} /><span>{post.musicTitle || 'Audio'}</span>
      <audio src={mediaUrl(post.musicUrl)} controls preload="none" />
    </div>}
    {!!mediaItems.length && <div className="post-media-carousel" role="group" aria-roledescription="carousel" aria-label="Post media">
      <div
        ref={mediaGalleryRef}
        className={`post-media-gallery media-count-${mediaItems.length === 1 ? 1 : 'multiple'} media-aspect-${post.mediaAspect || 'original'}`}
        onScroll={handleMediaScroll}
      >
        {mediaItems.map((item, index) => <div
          key={`${item.url}-${index}`}
          className={`post-media-item media-filter-${post.mediaFilter || 'none'}`}
          role="group"
          aria-roledescription="slide"
          aria-label={`${index + 1} of ${mediaItems.length}`}
          onPointerDown={event => handleMediaPointerDown(event, index)}
          onPointerUp={event => handleMediaPointerUp(event, index)}
          onPointerCancel={() => { lastTouchStart.current = null; }}
          onDoubleClick={event => handleMediaDoubleClick(event, index)}
        >
          {item.mediaType === 'video'
            ? <video src={mediaUrl(item.url)} controls preload="metadata" />
            : <PostMediaImage src={mediaUrl(item.url)} alt={post.text ? `Post by ${post.authorId?.name}` : 'Shared photo'} />}
          {doubleTapHeartIndex === index && <span className="double-tap-heart" aria-hidden="true"><Heart size={68} fill="currentColor" /></span>}
        </div>)}
      </div>
      {mediaItems.length > 1 && <>
        <span className="post-media-count" aria-live="polite">{mediaIndex + 1} / {mediaItems.length}</span>
        <IconButton
          label="Previous photo"
          className="post-media-arrow post-media-arrow-prev"
          onClick={() => goToMedia(mediaIndex - 1)}
          disabled={mediaIndex === 0}
        ><ChevronLeft size={20} /></IconButton>
        <IconButton
          label="Next photo"
          className="post-media-arrow post-media-arrow-next"
          onClick={() => goToMedia(mediaIndex + 1)}
          disabled={mediaIndex === mediaItems.length - 1}
        ><ChevronRight size={20} /></IconButton>
        <div className="post-media-dots" role="group" aria-label="Choose a photo">
          {mediaItems.map((item, index) => <button
            key={`${item.url}-indicator`}
            type="button"
            className={index === mediaIndex ? 'active' : ''}
            aria-label={`Show photo ${index + 1}`}
            aria-current={index === mediaIndex ? 'true' : undefined}
            onClick={() => goToMedia(index)}
          />)}
        </div>
      </>}
    </div>}
    <div className="post-actions">
      <button className={liked ? 'is-liked' : ''} onClick={() => toggleAction('like')} disabled={busy}>
        <Heart size={20} fill={liked ? 'currentColor' : 'none'} /><span>{post.likes?.length || 0}</span><span className="action-word">Like</span>
      </button>
      <button className={commentsOpen ? 'is-active' : ''} onClick={() => setCommentsOpen(!commentsOpen)}>
        <MessageCircle size={20} /><span>{post.commentCount || 0}</span><span className="action-word">Comment</span>
      </button>
      <button className={saved ? 'is-saved' : ''} onClick={() => toggleAction('bookmark')} disabled={busy}>
        <Bookmark size={19} fill={saved ? 'currentColor' : 'none'} /><span className="action-word">{saved ? 'Saved' : 'Save'}</span>
      </button>
      <button className="share-action" onClick={sharePost}><Send size={19} /><span className="action-word">Share</span></button>
    </div>
    {commentsOpen && <Comments post={post} onCountChange={count => setPost(current => ({ ...current, commentCount: count }))} />}
    {reportOpen && <ReportDialog targetType="post" targetId={post._id} onClose={() => setReportOpen(false)} />}
    {editing && <PostComposer initialPost={post} onClose={() => setEditing(false)} onCreated={updated => {
      setPost(updated);
      setEditing(false);
      if (onChanged) onChanged(updated);
    }} />}
  </article>;
}
