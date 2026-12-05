import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ChevronLeft, ChevronRight, Eye, Heart, Image as ImageIcon, LoaderCircle,
  MessageCircle, Music2, Plus, Send, Trash2, X
} from 'lucide-react';
import { Avatar, IconButton } from '../common.jsx';
import { mediaUrl, request, timeAgo } from '../../lib/api.js';
import { useAuth } from '../../context/AppContext.jsx';

export function StoryTray() {
  const { token, user } = useAuth();
  const [stories, setStories] = useState([]);
  const [composerOpen, setComposerOpen] = useState(false);
  const [viewing, setViewing] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    async function loadStories() {
      try {
        const result = await request('/stories', {}, token);
        if (active) {
          setStories(result.stories);
          setError('');
        }
      } catch (loadError) {
        if (active) setError(loadError.message);
      }
    }
    loadStories();
    const timer = window.setInterval(loadStories, 60000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [token]);

  const groups = useMemo(() => {
    const grouped = new Map();
    stories.forEach(story => {
      const authorId = story.authorId?._id;
      if (!authorId) return;
      if (!grouped.has(authorId)) grouped.set(authorId, { author: story.authorId, stories: [] });
      grouped.get(authorId).stories.push(story);
    });
    return [...grouped.values()].sort((first, second) =>
      String(first.author._id) === user.id ? -1 : String(second.author._id) === user.id ? 1 : 0);
  }, [stories, user.id]);

  const ownGroup = groups.find(group => String(group.author._id) === user.id);
  const markSeen = useCallback(id => setStories(current => current.map(story =>
    story._id === id ? { ...story, viewedByMe: true } : story)), []);
  const updateStory = useCallback((id, updates) => setStories(current => current.map(story =>
    story._id === id ? { ...story, ...updates } : story)), []);

  function removeStory(id) {
    setStories(current => current.filter(story => story._id !== id));
  }

  return <section className="story-tray" aria-label="Statuses">
    <div className="story-own-wrap">
      <button className={`story-entry add-story ${ownGroup?.stories.some(story => !story.viewedByMe) ? 'has-unseen' : ''}`}
        onClick={() => ownGroup ? setViewing(ownGroup) : setComposerOpen(true)}>
        <span className="story-avatar-wrap">
          <Avatar user={user} size="large" />
          {!ownGroup && <span className="story-add-icon"><Plus size={14} /></span>}
        </span>
        <small>{ownGroup ? 'Your status' : 'Add status'}</small>
      </button>
      {ownGroup && <button className="story-add-more" onClick={() => setComposerOpen(true)} aria-label="Add another status"><Plus size={14} /></button>}
    </div>
    {groups.filter(group => group.author._id !== user.id).map(group => <button key={group.author._id}
      className={`story-entry ${group.stories.some(story => !story.viewedByMe) ? 'has-unseen' : ''}`}
      onClick={() => setViewing(group)}>
      <span className="story-avatar-wrap"><Avatar user={group.author} size="large" /></span>
      <small>{group.author.name?.split(' ')[0] || 'Member'}</small>
    </button>)}
    {error && <span className="story-load-error" role="status">{error}</span>}
    {composerOpen && <StoryComposer token={token} onClose={() => setComposerOpen(false)} onCreated={story => {
      setStories(current => [...current.filter(item => item.authorId?._id !== user.id), story]);
      setComposerOpen(false);
    }} />}
    {viewing && <StoryViewer key={viewing.author._id} group={viewing} token={token} user={user} onClose={() => setViewing(null)}
      onDeleted={removeStory} onSeen={markSeen} onChanged={updateStory} />}
  </section>;
}

export function StoryComposer({ token, onClose, onCreated }) {
  const [text, setText] = useState('');
  const [file, setFile] = useState(null);
  const [musicFile, setMusicFile] = useState(null);
  const [musicTitle, setMusicTitle] = useState('');
  const [previewUrl, setPreviewUrl] = useState('');
  const [musicPreviewUrl, setMusicPreviewUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!file) {
      setPreviewUrl('');
      return undefined;
    }
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  useEffect(() => {
    if (!musicFile) {
      setMusicPreviewUrl('');
      return undefined;
    }
    const url = URL.createObjectURL(musicFile);
    setMusicPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [musicFile]);

  function selectFile(event) {
    const selected = event.target.files?.[0];
    event.target.value = '';
    if (!selected) return;
    const image = selected.type.startsWith('image/');
    const video = selected.type.startsWith('video/');
    if ((!image && !video) || (image && selected.size > 12 * 1024 * 1024) ||
      (video && selected.size > 50 * 1024 * 1024)) {
      setError(image ? 'Photos must be 12 MB or smaller.' :
        video ? 'Videos must be 50 MB or smaller.' : 'Choose a supported image or video.');
      return;
    }
    setError('');
    setFile(selected);
  }

  function selectMusic(event) {
    const selected = event.target.files?.[0];
    event.target.value = '';
    if (!selected) return;
    if (!selected.type.startsWith('audio/') || selected.size > 20 * 1024 * 1024) {
      setError(selected.size > 20 * 1024 * 1024
        ? 'Audio must be 20 MB or smaller.'
        : 'Choose a supported audio file.');
      return;
    }
    setError('');
    setMusicFile(selected);
    setMusicTitle(selected.name.replace(/\.[^.]+$/, '').slice(0, 120));
  }

  async function submit(event) {
    event.preventDefault();
    if (!text.trim() && !file && !musicFile) {
      setError('Write a status or add media/audio.');
      return;
    }
    const body = new FormData();
    body.append('text', text.trim());
    if (file) body.append('media', file);
    if (musicFile) body.append('music', musicFile);
    body.append('musicTitle', musicTitle.trim());
    setBusy(true);
    setError('');
    try {
      const result = await request('/stories', { method: 'POST', body }, token);
      onCreated(result.story);
    } catch (submitError) {
      setError(submitError.message);
    } finally {
      setBusy(false);
    }
  }

  return <div className="modal-backdrop" onMouseDown={event => event.target === event.currentTarget && onClose()}>
    <section className="modal-card story-composer" role="dialog" aria-modal="true" aria-labelledby="story-title">
      <div className="modal-header"><h2 id="story-title">Share a status</h2><IconButton label="Close" onClick={onClose}><X size={20} /></IconButton></div>
      <form onSubmit={submit}>
        <textarea className="caption-input story-caption-input" value={text} onChange={event => setText(event.target.value)}
          placeholder="A little moment from your day…" maxLength={300} autoFocus />
        {previewUrl && <div className="story-upload-preview">
          {file.type.startsWith('video/') ? <video src={previewUrl} controls /> : <img src={previewUrl} alt="Status preview" />}
          <IconButton label="Remove selected media" className="remove-preview" type="button" onClick={() => setFile(null)}><X size={18} /></IconButton>
        </div>}
        {musicPreviewUrl && <div className="audio-upload-preview">
          <label htmlFor="story-music-title">Audio title</label>
          <input id="story-music-title" value={musicTitle} maxLength={120}
            onChange={event => setMusicTitle(event.target.value)} />
          <audio src={musicPreviewUrl} controls preload="metadata" />
          <IconButton label="Remove audio" type="button" onClick={() => {
            setMusicFile(null);
            setMusicTitle('');
          }}><X size={17} /></IconButton>
        </div>}
        <div className="composer-tools">
          <label className="media-picker-button"><ImageIcon size={18} /><span>Photo/video</span>
            <input type="file" accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime" onChange={selectFile} />
          </label>
          <label className="media-picker-button audio-tool"><Music2 size={18} /><span>Add audio</span>
            <input type="file" accept="audio/mpeg,audio/mp4,audio/aac,audio/wav,audio/x-wav,audio/ogg,audio/webm" onChange={selectMusic} />
          </label>
          <span className="character-count">{text.length}/300</span>
        </div>
        <p className="audio-rights-note">Only upload audio you have permission to share.</p>
        {error && <p className="form-error">{error}</p>}
        <button className="primary-button composer-submit" disabled={busy || (!text.trim() && !file && !musicFile)}>
          {busy ? <><LoaderCircle size={17} className="spin" /> Sharing…</> : <><Send size={17} /> Share for 24 hours</>}
        </button>
      </form>
    </section>
  </div>;
}

export function StoryViewer({ group, token, user, onClose, onDeleted, onSeen, onChanged }) {
  const [index, setIndex] = useState(() => Math.max(0, group.stories.findIndex(story => !story.viewedByMe)));
  const [error, setError] = useState('');
  const [comments, setComments] = useState([]);
  const [commentText, setCommentText] = useState('');
  const [commentsLoading, setCommentsLoading] = useState(false);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [commentBusy, setCommentBusy] = useState(false);
  const [likeBusy, setLikeBusy] = useState(false);
  const [failedMediaUrl, setFailedMediaUrl] = useState('');
  const [storyOverrides, setStoryOverrides] = useState({});
  const baseStory = group.stories[index];
  const story = baseStory ? { ...baseStory, ...storyOverrides[baseStory._id] } : null;
  const storyMediaUrl = story?.mediaUrl ? mediaUrl(story.mediaUrl) : '';
  const ownStory = String(group.author._id) === user.id;

  function updateCurrentStory(id, updates) {
    setStoryOverrides(current => ({
      ...current,
      [id]: { ...current[id], ...updates }
    }));
    onChanged(id, updates);
  }

  useEffect(() => {
    if (!story || ownStory) return;
    request(`/stories/${story._id}/view`, { method: 'POST' }, token)
      .then(() => onSeen(story._id))
      .catch(viewError => setError(viewError.message));
  }, [story?._id, ownStory, onSeen, token]);

  useEffect(() => {
    if (!story || !commentsOpen) {
      setCommentsLoading(false);
      return undefined;
    }
    let active = true;
    setComments([]);
    setCommentsLoading(true);
    request(`/stories/${story?._id}/comments`, {}, token)
      .then(result => {
        if (active) {
          setComments(result.comments);
          updateCurrentStory(story._id, { commentCount: result.commentCount });
        }
      })
      .catch(loadError => { if (active) setError(loadError.message); })
      .finally(() => { if (active) setCommentsLoading(false); });
    return () => { active = false; };
  }, [story?._id, token, onChanged, commentsOpen]);

  useEffect(() => setFailedMediaUrl(''), [story?._id, storyMediaUrl]);

  if (!story) return null;

  function move(direction) {
    const nextIndex = index + direction;
    if (nextIndex < 0) return;
    if (nextIndex >= group.stories.length) {
      onClose();
      return;
    }
    setIndex(nextIndex);
    setError('');
  }

  async function deleteCurrent() {
    try {
      await request(`/stories/${story._id}`, { method: 'DELETE' }, token);
      onDeleted(story._id);
      if (group.stories.length === 1) onClose();
      else move(1);
    } catch (deleteError) {
      setError(deleteError.message);
    }
  }

  async function toggleLike() {
    if (likeBusy) return;
    const likedByMe = Boolean(story.likedByMe);
    const likeCount = Number(story.likeCount) || 0;
    setLikeBusy(true);
    setError('');
    updateCurrentStory(story._id, {
      likedByMe: !likedByMe,
      likeCount: Math.max(0, likeCount + (likedByMe ? -1 : 1))
    });
    try {
      const result = await request(`/stories/${story._id}/like`, { method: 'POST' }, token);
      updateCurrentStory(story._id, result);
    } catch (likeError) {
      updateCurrentStory(story._id, { likedByMe, likeCount });
      setError(likeError.message);
    } finally {
      setLikeBusy(false);
    }
  }

  async function submitComment(event) {
    event.preventDefault();
    const body = commentText.trim();
    if (!body || commentBusy) return;
    setCommentBusy(true);
    try {
      const result = await request(`/stories/${story._id}/comments`, {
        method: 'POST',
        body: { body }
      }, token);
      setComments(current => [...current, result.comment]);
      setCommentText('');
      updateCurrentStory(story._id, { commentCount: result.commentCount });
    } catch (commentError) {
      setError(commentError.message);
    } finally {
      setCommentBusy(false);
    }
  }

  return <div className="modal-backdrop story-backdrop" onMouseDown={event => event.target === event.currentTarget && onClose()}>
    <section className="story-viewer" role="dialog" aria-modal="true" aria-label={`${group.author.name}'s status`}>
      <div className="story-progress">{group.stories.map((item, itemIndex) =>
        <span key={item._id} className={itemIndex <= index ? 'complete' : ''} />)}</div>
      <header className="story-viewer-header">
        <Avatar user={group.author} size="small" /><span><b>{group.author.name}</b><small>{timeAgo(story.createdAt)}</small></span>
        {ownStory && <small className="story-view-count"><Eye size={14} /> {story.viewerCount || 0}</small>}
        {ownStory && <IconButton label="Delete status" onClick={deleteCurrent}><Trash2 size={17} /></IconButton>}
        <IconButton label="Close status" onClick={onClose}><X size={19} /></IconButton>
      </header>
      <div className={`story-viewer-content ${story.mediaType === 'video' ? 'is-video' : ''}`}>
        {storyMediaUrl && (failedMediaUrl === storyMediaUrl
          ? <span className="story-media-fallback" role="status">This status media couldn’t be loaded.</span>
          : story.mediaType === 'video'
            ? <video src={storyMediaUrl} controls autoPlay onError={() => setFailedMediaUrl(storyMediaUrl)} />
            : <img src={storyMediaUrl} alt={`${group.author.name}'s status`}
              onError={() => setFailedMediaUrl(storyMediaUrl)} />)}
        {story.text && <p>{story.text}</p>}
      </div>
      {story.musicUrl && <div className="story-audio-player">
        <Music2 size={16} /><span>{story.musicTitle || 'Audio'}</span>
        <audio src={mediaUrl(story.musicUrl)} controls preload="none" />
      </div>}
      <div className={`story-engagement ${commentsOpen ? 'is-comments-open' : ''}`}>
        <div className="story-engagement-actions">
          <button type="button" className="story-comments-toggle"
            aria-controls="story-comments-list" aria-expanded={commentsOpen}
            onClick={() => setCommentsOpen(open => !open)}>
            <MessageCircle size={18} />
            <span>{story.commentCount || 0} {story.commentCount === 1 ? 'comment' : 'comments'}</span>
          </button>
        </div>
        {commentsOpen && <div id="story-comments-list" className="story-comments" aria-live="polite">
          {commentsLoading
            ? <div className="story-comment-skeleton"><i /><i /></div>
            : comments.map(comment => <p key={comment._id}><b>{comment.authorId?.name || 'Member'}</b> {comment.body}</p>)}
          {!commentsLoading && !comments.length && <small>Be the first to comment.</small>}
        </div>}
        <form className="story-comment-form" onSubmit={submitComment}>
          <input value={commentText} onChange={event => setCommentText(event.target.value)}
            placeholder="Reply to story…" maxLength={500} aria-label="Comment on status" />
          <button type="submit" disabled={!commentText.trim() || commentBusy} aria-label="Send comment">
            {commentBusy ? <LoaderCircle size={16} className="spin" /> : <Send size={16} />}
          </button>
          <button type="button" className={`story-like-button ${story.likedByMe ? 'is-liked' : ''}`}
            aria-label={story.likedByMe ? 'Unlike story' : 'Like story'}
            aria-pressed={Boolean(story.likedByMe)} disabled={likeBusy} onClick={toggleLike}>
            <Heart size={21} fill={story.likedByMe ? 'currentColor' : 'none'} />
            <span>{story.likeCount || 0}</span>
          </button>
        </form>
      </div>
      <button className="story-nav story-nav-prev" onClick={() => move(-1)} aria-label="Previous status"><ChevronLeft size={24} /></button>
      <button className="story-nav story-nav-next" onClick={() => move(1)} aria-label="Next status"><ChevronRight size={24} /></button>
      {error && <p className="form-error story-viewer-error">{error}</p>}
    </section>
  </div>;
}
