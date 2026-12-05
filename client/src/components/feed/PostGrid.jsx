import React from 'react';
import { Heart, Image as ImageIcon, MessageCircle, Video } from 'lucide-react';
import { Link } from 'react-router-dom';
import { mediaUrl, postMediaItems } from '../../lib/api.js';
import { PostMediaImage } from '../common.jsx';

export function PostGrid({ posts }) {
  return <div className="post-grid">
    {posts.map(post => {
      const media = postMediaItems(post);
      const cover = media[0];
      return <Link
        key={post._id}
        to={`/posts/${post._id}`}
        className="post-grid-item"
        aria-label={`Open post by ${post.authorId?.name || 'Common Ground member'}`}
      >
        {cover?.mediaType === 'video'
          ? <video src={mediaUrl(cover.url)} muted playsInline preload="metadata" />
          : cover
            ? <PostMediaImage src={mediaUrl(cover.url)} alt="" />
            : <span className="post-grid-text">{post.text || 'Shared a post'}</span>}
        {media.length > 1 && <span className="post-grid-media-count"><ImageIcon size={16} /><span>{media.length}</span></span>}
        {cover?.mediaType === 'video' && <span className="post-grid-video-icon"><Video size={18} fill="currentColor" /></span>}
        <span className="post-grid-overlay">
          <span><Heart size={17} fill="currentColor" />{post.likes?.length || 0}</span>
          <span><MessageCircle size={17} fill="currentColor" />{post.commentCount || 0}</span>
        </span>
      </Link>;
    })}
  </div>;
}
