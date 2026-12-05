import React, { useEffect, useState } from 'react';
import { Image as ImageIcon, LoaderCircle, Music2, Send, Video, X } from 'lucide-react';
import { Avatar, IconButton } from '../common.jsx';
import { mediaUrl, POST_INTENTS, postMediaItems, request } from '../../lib/api.js';
import { useAuth, useToast } from '../../context/AppContext.jsx';

export function PostComposer({ onClose, onCreated, communityId = null, initialPost = null }) {
  const { token, user } = useAuth();
  const toast = useToast();
  const [caption, setCaption] = useState(initialPost?.text || '');
  const [intent, setIntent] = useState(initialPost?.intent || '');
  const [existingMedia, setExistingMedia] = useState(() => postMediaItems(initialPost));
  const [files, setFiles] = useState([]);
  const [musicFile, setMusicFile] = useState(null);
  const [musicTitle, setMusicTitle] = useState(initialPost?.musicTitle || '');
  const [musicRemoved, setMusicRemoved] = useState(false);
  const [previewUrls, setPreviewUrls] = useState([]);
  const [musicPreviewUrl, setMusicPreviewUrl] = useState('');
  const [mediaAspect, setMediaAspect] = useState(initialPost?.mediaAspect || 'original');
  const [mediaFilter, setMediaFilter] = useState(initialPost?.mediaFilter || 'none');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const urls = files.map(file => URL.createObjectURL(file));
    setPreviewUrls(urls);
    return () => urls.forEach(url => URL.revokeObjectURL(url));
  }, [files]);

  useEffect(() => {
    if (!musicFile) {
      setMusicPreviewUrl('');
      return undefined;
    }
    const url = URL.createObjectURL(musicFile);
    setMusicPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [musicFile]);

  function chooseFiles(event) {
    const selected = Array.from(event.target.files || []);
    event.target.value = '';
    if (!selected.length) return;
    if (existingMedia.length + files.length + selected.length > 10) {
      setError('A post can contain up to 10 photos or videos.');
      return;
    }
    const invalidFile = selected.find(file => {
      const isImage = file.type.startsWith('image/');
      const isVideo = file.type.startsWith('video/');
      return (!isImage && !isVideo) ||
        (isImage && file.size > 12 * 1024 * 1024) ||
        (isVideo && file.size > 50 * 1024 * 1024);
    });
    if (invalidFile) {
      setError(invalidFile.type.startsWith('image/') ? 'Photos must be 12 MB or smaller.' :
        invalidFile.type.startsWith('video/') ? 'Videos must be 50 MB or smaller.' :
          'Choose supported image or video files.');
      return;
    }
    setError('');
    setFiles(current => [...current, ...selected]);
  }

  function chooseMusic(event) {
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
    setMusicRemoved(false);
    setMusicTitle(selected.name.replace(/\.[^.]+$/, '').slice(0, 120));
  }

  async function submit(event) {
    event.preventDefault();
    if (!caption.trim() && !existingMedia.length && !files.length && !musicFile &&
      !(initialPost?.musicUrl && !musicRemoved)) {
      setError('Add a caption, photo/video, or audio to share.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const body = new FormData();
      body.append('text', caption.trim());
      body.append('intent', intent);
      body.append('mediaAspect', mediaAspect);
      body.append('mediaFilter', mediaFilter);
      if (communityId) body.append('communityId', communityId);
      if (initialPost) body.append('mediaKeep', JSON.stringify(existingMedia));
      files.forEach(file => body.append('media', file));
      if (musicFile) body.append('music', musicFile);
      body.append('musicTitle', musicTitle.trim());
      if (initialPost && musicRemoved && !musicFile) body.append('musicRemove', 'true');
      const result = await request(initialPost ? `/posts/${initialPost._id}` : '/posts', {
        method: initialPost ? 'PUT' : 'POST',
        body
      }, token);
      toast(initialPost ? 'Your post has been updated.' : 'Your post is live.', 'success');
      onCreated(result.post);
    } catch (submitError) {
      setError(submitError.message);
    } finally {
      setBusy(false);
    }
  }

  return <div className="modal-backdrop" onMouseDown={event => event.target === event.currentTarget && onClose()}>
    <section className="modal-card composer-modal" role="dialog" aria-modal="true" aria-labelledby="composer-title">
      <div className="modal-header"><h2 id="composer-title">{initialPost ? 'Edit your post' : 'Create a post'}</h2><IconButton label="Close" onClick={onClose}><X size={20} /></IconButton></div>
      <form onSubmit={submit}>
        <div className="composer-author"><Avatar user={user} /><div><b>{user.name}</b><span>{communityId ? 'Posting to this community' : 'Sharing with everyone'}</span></div></div>
        <textarea className="caption-input" value={caption} onChange={event => setCaption(event.target.value)}
          placeholder="What would you like to share?" maxLength={2200} autoFocus />
        <div className="post-intent-picker" role="group" aria-label="Add context to your post">
          <span>Post context</span>
          {POST_INTENTS.map(option => <button key={option.value} type="button"
            className={intent === option.value ? 'selected' : ''}
            aria-pressed={intent === option.value}
            onClick={() => setIntent(current => current === option.value ? '' : option.value)}>
            {option.label}
          </button>)}
        </div>
        {(existingMedia.length > 0 || files.length > 0) && <div className="upload-preview-grid">
          {existingMedia.map((item, index) => <div className={`upload-preview-item media-filter-${mediaFilter}`} key={`existing-${item.url}`}
            style={{ aspectRatio: mediaAspect === 'square' ? '1' : mediaAspect === 'portrait' ? '4 / 5' : undefined }}>
            {item.mediaType === 'video' ? <video src={mediaUrl(item.url)} controls /> : <img src={mediaUrl(item.url)} alt="Selected post preview" />}
            <IconButton label={`Remove media ${index + 1}`} className="remove-preview" type="button"
              onClick={() => setExistingMedia(current => current.filter((_, itemIndex) => itemIndex !== index))}><X size={17} /></IconButton>
          </div>)}
          {files.map((file, index) => <div className={`upload-preview-item media-filter-${mediaFilter}`} key={`${file.name}-${index}`}
            style={{ aspectRatio: mediaAspect === 'square' ? '1' : mediaAspect === 'portrait' ? '4 / 5' : undefined }}>
            {file.type.startsWith('video/')
              ? <video src={previewUrls[index]} controls />
              : <img src={previewUrls[index]} alt="Selected post preview" />}
            <IconButton label={`Remove new media ${index + 1}`} className="remove-preview" type="button"
              onClick={() => setFiles(current => current.filter((_, fileIndex) => fileIndex !== index))}><X size={17} /></IconButton>
          </div>)}
        </div>}
        {(existingMedia.length > 0 || files.length > 0) && <div className="media-adjustments">
          <div><b>Crop</b>{[
            ['original', 'Original'], ['square', 'Square'], ['portrait', 'Portrait']
          ].map(([value, label]) => <button key={value} type="button" className={mediaAspect === value ? 'selected' : ''}
            aria-pressed={mediaAspect === value} onClick={() => setMediaAspect(value)}>{label}</button>)}</div>
          <div><b>Filters</b><div className="filter-preset-list" role="group" aria-label="Photo filters">{[
            ['none', 'Natural'], ['warm', 'Warm'], ['mono', 'Mono'], ['bright', 'Bright']
          ].map(([value, label]) => <button key={value} type="button"
            className={`filter-preset ${mediaFilter === value ? 'selected' : ''}`}
            aria-pressed={mediaFilter === value} onClick={() => setMediaFilter(value)}>
            <span className={`filter-preset-swatch ${value}`} aria-hidden="true" />
            <span>{label}</span>
          </button>)}</div></div>
        </div>}
        {(musicPreviewUrl || (initialPost?.musicUrl && !musicRemoved && !musicFile)) && <div className="audio-upload-preview">
          <label htmlFor="post-music-title">Audio title</label>
          <input id="post-music-title" value={musicTitle} maxLength={120}
            onChange={event => setMusicTitle(event.target.value)} />
          <audio src={musicPreviewUrl || mediaUrl(initialPost.musicUrl)} controls preload="metadata" />
          <IconButton label="Remove audio" type="button" onClick={() => {
            setMusicFile(null);
            setMusicTitle('');
            setMusicRemoved(true);
          }}><X size={17} /></IconButton>
        </div>}
        <div className="composer-tools">
          <div className="media-picker">
            <label className="media-picker-button"><ImageIcon size={19} /><span>Photos</span>
              <input type="file" multiple accept="image/jpeg,image/png,image/webp,image/gif" onChange={chooseFiles} />
            </label>
            <label className="media-picker-button video-tool"><Video size={19} /><span>Videos</span>
              <input type="file" multiple accept="video/mp4,video/webm,video/quicktime" onChange={chooseFiles} />
            </label>
            <label className="media-picker-button audio-tool"><Music2 size={19} /><span>Audio</span>
              <input type="file" accept="audio/mpeg,audio/mp4,audio/aac,audio/wav,audio/x-wav,audio/ogg,audio/webm" onChange={chooseMusic} />
            </label>
          </div>
          <span className="character-count">{caption.length}/2200</span>
        </div>
        {(existingMedia.length > 0 || files.length > 0) && <p className="attached-file">
          <ImageIcon size={15} />{existingMedia.length + files.length} of 10 media items selected
        </p>}
        <p className="audio-rights-note">Only upload audio you have permission to share.</p>
        {error && <p className="form-error">{error}</p>}
        <button className="primary-button composer-submit" disabled={busy ||
          (!caption.trim() && !existingMedia.length && !files.length && !musicFile &&
            !(initialPost?.musicUrl && !musicRemoved))}>
          {busy ? <><LoaderCircle size={17} className="spin" /> {initialPost ? 'Saving…' : 'Sharing…'}</> :
            <><Send size={17} /> {initialPost ? 'Save changes' : 'Share post'}</>}
        </button>
      </form>
    </section>
  </div>;
}
