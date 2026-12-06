import React, { useEffect, useState } from 'react';
import {
  ArrowLeft, Check, CheckCheck, Image as ImageIcon, LoaderCircle,
  MessageCircle, MessageSquare, Plus, Reply, Search, Send, Video, X
} from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { CONVERSATION_PROMPTS, mediaUrl, request, timeAgo } from '../lib/api.js';
import { useAuth } from '../context/AppContext.jsx';
import { useRealtime } from '../context/RealtimeContext.jsx';
import { Avatar, IconButton } from '../components/common.jsx';

function mergeMessages(current, incoming) {
  const merged = new Map(current.map(message => [message._id, message]));
  incoming.forEach(message => merged.set(message._id, message));
  return [...merged.values()].sort((first, second) =>
    new Date(first.createdAt) - new Date(second.createdAt) ||
    String(first._id).localeCompare(String(second._id)));
}

function getPresenceLabel(isOnline, lastActiveAt, username) {
  if (isOnline) return 'Active now';
  if (!lastActiveAt) return `@${username || 'member'}`;
  const elapsed = timeAgo(lastActiveAt);
  if (elapsed === 'just now') return 'Last active just now';
  return `Last active ${elapsed}${/^\d+[mhd]$/.test(elapsed) ? ' ago' : ''}`;
}

export function MessagesPage() {
  const { conversationId } = useParams();
  const { token, user } = useAuth();
  const { socket, presence } = useRealtime();
  const navigate = useNavigate();
  const [conversations, setConversations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [newMessageOpen, setNewMessageOpen] = useState(false);

  useEffect(() => {
    let active = true;
    async function loadConversations() {
      try {
        const result = await request('/conversations', {}, token);
        if (active) {
          setConversations(result.conversations);
          setError('');
        }
      } catch (loadError) {
        if (active) setError(loadError.message);
      } finally {
        if (active) setLoading(false);
      }
    }
    loadConversations();
    const refreshVisible = () => {
      if (!document.hidden) loadConversations();
    };
    const timer = window.setInterval(refreshVisible, 15000);
    document.addEventListener('visibilitychange', refreshVisible);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refreshVisible);
    };
  }, [token]);

  useEffect(() => {
    if (!socket) return undefined;
    const handleMessage = payload => {
      if (!payload?.conversationId || !payload.message) return;
      const isOwnMessage = String(payload.message.senderId?._id || payload.message.senderId) === user.id;
      if (!conversations.some(conversation => conversation._id === payload.conversationId)) {
        request('/conversations', {}, token)
          .then(result => setConversations(result.conversations))
          .catch(loadError => setError(loadError.message));
        return;
      }
      setConversations(current => current.map(conversation => {
        if (conversation._id !== payload.conversationId) return conversation;
        return {
          ...conversation,
          lastMessageText: payload.lastMessageText,
          lastMessageAt: payload.lastMessageAt,
          unreadCount: isOwnMessage
            ? conversation.unreadCount
            : conversationId === payload.conversationId
              ? 0
              : (conversation.unreadCount || 0) + 1
        };
      }).sort((first, second) =>
        new Date(second.lastMessageAt) - new Date(first.lastMessageAt)));
    };
    socket.on('messages:new', handleMessage);
    return () => socket.off('messages:new', handleMessage);
  }, [socket, conversations, conversationId, token, user.id]);

  async function startConversation(person) {
    try {
      const result = await request('/conversations', {
        method: 'POST',
        body: { userId: person._id }
      }, token);
      setNewMessageOpen(false);
      navigate(`/messages/${result.conversation._id}`);
    } catch (startError) {
      setError(startError.message);
    }
  }

  return <div className={`messages-page ${conversationId ? 'has-selected' : ''}`}>
    <aside className="conversation-sidebar">
      <div className="conversation-sidebar-heading">
        <div><h1>Messages</h1></div>
        <IconButton label="Start a new message" onClick={() => setNewMessageOpen(!newMessageOpen)}><Plus size={19} /></IconButton>
      </div>
      {newMessageOpen && <NewConversationPicker onSelect={startConversation} onClose={() => setNewMessageOpen(false)} />}
      {error && <p className="form-error conversation-error">{error}</p>}
      {loading && !conversations.length && <div className="conversation-skeleton" aria-label="Loading conversations">
        <span /><span /><span />
      </div>}
      {!loading && !conversations.length && <div className="conversation-empty-list"><MessageSquare size={22} /><p>Your conversations will show up here.</p><button onClick={() => setNewMessageOpen(true)}>Start a message</button></div>}
      <div className="conversation-list">
        {conversations.map(conversation => {
          const other = conversation.participants.find(participant => participant._id !== user.id);
          const currentPresence = other && presence[other._id];
          const isOnline = currentPresence?.isOnline ?? other?.isOnline;
          return <Link key={conversation._id} to={`/messages/${conversation._id}`}
            className={`conversation-list-item ${conversationId === conversation._id ? 'selected' : ''}`}>
            <span className="conversation-avatar"><Avatar user={other} />{isOnline && <i className="presence-dot" aria-label="Active now" />}</span>
            <span className="conversation-summary">
              <span className="conversation-name-row"><b>{other?.name || 'Common Ground member'}</b><small>{isOnline ? 'Active now' : timeAgo(conversation.lastMessageAt)}</small></span>
              <span className="conversation-preview">{conversation.lastMessageText || `Message @${other?.username || 'member'}`}</span>
            </span>
            {!!conversation.unreadCount && <span className="unread-dot" aria-label={`${conversation.unreadCount} unread messages`}>{conversation.unreadCount}</span>}
          </Link>;
        })}
      </div>
    </aside>
    <section className="conversation-stage">
      {conversationId
        ? <ChatPanel key={conversationId} conversationId={conversationId} onBack={() => navigate('/messages')} />
        : <div className="messages-welcome"><span><MessageSquare size={27} /></span><h2>Select a conversation</h2><p>Choose a conversation or start a new message.</p><button className="primary-button" onClick={() => setNewMessageOpen(true)}><Plus size={17} /> New message</button></div>}
    </section>
  </div>;
}

export function NewConversationPicker({ onSelect, onClose }) {
  const { token } = useAuth();
  const [query, setQuery] = useState('');
  const [people, setPeople] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [startingId, setStartingId] = useState('');

  async function search(event) {
    event.preventDefault();
    if (!query.trim()) return;
    setLoading(true);
    setError('');
    try {
      const result = await request(`/users/search?q=${encodeURIComponent(query.trim())}`, {}, token);
      setPeople(result.users);
    } catch (searchError) {
      setError(searchError.message);
    } finally {
      setLoading(false);
    }
  }

  async function choose(person) {
    setStartingId(person._id);
    await onSelect(person);
    setStartingId('');
  }

  return <div className="new-conversation-picker">
    <div className="new-conversation-title"><b>New message</b><IconButton label="Close" onClick={onClose}><X size={17} /></IconButton></div>
    <form onSubmit={search}><Search size={16} /><input value={query} onChange={event => setQuery(event.target.value)} placeholder="Find someone by name or username" aria-label="Find someone to message" /><button className="sr-only">Search</button></form>
    {error && <p className="form-error">{error}</p>}
    {loading && <p className="muted small-copy">Searching…</p>}
    <div className="new-message-results">{people.map(person =>
      <button key={person._id} onClick={() => choose(person)} disabled={Boolean(startingId)}>
        <Avatar user={person} size="small" /><span><b>{person.name}</b><small>@{person.username}</small></span>
        {startingId === person._id ? <LoaderCircle size={16} className="spin" /> : <MessageSquare size={16} />}
      </button>)}</div>
    {!loading && query && !people.length && !error && <p className="muted small-copy">No members found. Try another name.</p>}
  </div>;
}

export function ChatPanel({ conversationId, onBack }) {
  const { token, user } = useAuth();
  const { socket, connected, connectionError, presence } = useRealtime();
  const [conversation, setConversation] = useState(null);
  const [messages, setMessages] = useState([]);
  const [remoteTyping, setRemoteTyping] = useState({});
  const [text, setText] = useState('');
  const [file, setFile] = useState(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [replyTo, setReplyTo] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const messageEnd = React.useRef(null);
  const messagesRef = React.useRef([]);
  const composerRef = React.useRef(null);
  const typingTimer = React.useRef(null);
  const typingTimers = React.useRef(new Map());
  const typingActive = React.useRef(false);
  const lastTypingSent = React.useRef(0);
  messagesRef.current = messages;

  useEffect(() => {
    if (!file) {
      setPreviewUrl('');
      return undefined;
    }
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  useEffect(() => () => {
    typingTimers.current.forEach(timer => window.clearTimeout(timer));
    typingTimers.current.clear();
    window.clearTimeout(typingTimer.current);
  }, []);

  useEffect(() => {
    let active = true;
    async function loadMessages() {
      try {
        const latest = messagesRef.current[messagesRef.current.length - 1];
        const cursor = latest ? `?after=${encodeURIComponent(latest._id)}` : '';
        const result = await request(`/conversations/${conversationId}/messages${cursor}`, {}, token);
        if (active) {
          setConversation(result.conversation);
          const serverTyping = Object.fromEntries((result.conversation.typingUsers || [])
            .filter(item => new Date(item.expiresAt).getTime() > Date.now())
            .map(item => [String(item.userId?._id || item.userId), new Date(item.expiresAt).getTime()]));
          setRemoteTyping(current => ({ ...serverTyping, ...current }));
          Object.entries(serverTyping).forEach(([typingUserId, expiresAt]) => {
            if (typingTimers.current.has(typingUserId)) return;
            typingTimers.current.set(typingUserId, window.setTimeout(() => {
              typingTimers.current.delete(typingUserId);
              setRemoteTyping(current => ({ ...current, [typingUserId]: 0 }));
            }, Math.max(0, expiresAt - Date.now())));
          });
          setMessages(current => {
            const merged = mergeMessages(current, result.messages);
            if (result.lastOwnMessageId && merged.some(message => message._id === result.lastOwnMessageId)) {
              return merged.map(ownMessage => ownMessage._id === result.lastOwnMessageId ? {
                ...ownMessage,
                readBy: result.lastOwnMessageReadBy
              } : ownMessage);
            }
            return merged;
          });
          setError('');
        }
      } catch (loadError) {
        if (active) setError(loadError.message);
      } finally {
        if (active) setLoading(false);
      }
    }
    loadMessages();
    const refreshVisible = () => {
      if (!document.hidden) loadMessages();
    };
    const timer = window.setInterval(refreshVisible, connected ? 30000 : 5000);
    document.addEventListener('visibilitychange', refreshVisible);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refreshVisible);
    };
  }, [conversationId, token, connected]);

  useEffect(() => {
    if (!socket) return undefined;
    const joinConversation = () => {
      socket.emit('conversation:join', conversationId, () => {
        socket.emit('messages:read', conversationId);
      });
    };
    const handleMessage = payload => {
      if (payload?.conversationId !== conversationId || !payload.message) return;
      setMessages(current => mergeMessages(current, [payload.message]));
      const senderId = String(payload.message.senderId?._id || payload.message.senderId);
      if (senderId !== user.id) socket.emit('messages:read', conversationId);
    };
    const handleTyping = update => {
      if (update?.conversationId !== conversationId || !update.userId) return;
      const typingUserId = String(update.userId);
      window.clearTimeout(typingTimers.current.get(typingUserId));
      setRemoteTyping(current => ({
        ...current,
        [typingUserId]: update.typing ? Date.now() + 5000 : 0
      }));
      if (update.typing) {
        typingTimers.current.set(typingUserId, window.setTimeout(() => {
          typingTimers.current.delete(typingUserId);
          setRemoteTyping(current => ({ ...current, [typingUserId]: 0 }));
        }, 5000));
      } else {
        typingTimers.current.delete(typingUserId);
      }
    };
    const handleRead = update => {
      if (update?.conversationId !== conversationId || !update.readerId || update.readerId === user.id) return;
      setMessages(current => current.map(message => {
        if (String(message.senderId?._id || message.senderId) !== user.id) return message;
        const readBy = message.readBy || [];
        return readBy.some(reader => String(reader?._id || reader) === update.readerId)
          ? message
          : { ...message, readBy: [...readBy, update.readerId] };
      }));
    };

    socket.on('connect', joinConversation);
    socket.on('messages:new', handleMessage);
    socket.on('typing:update', handleTyping);
    socket.on('messages:read', handleRead);
    if (socket.connected) joinConversation();
    return () => {
      socket.off('connect', joinConversation);
      socket.off('messages:new', handleMessage);
      socket.off('typing:update', handleTyping);
      socket.off('messages:read', handleRead);
      socket.emit('typing:update', { conversationId, typing: false });
    };
  }, [socket, conversationId, user.id]);

  useEffect(() => {
    messageEnd.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages[messages.length - 1]?._id]);

  function setTypingState(typing) {
    request(`/conversations/${conversationId}/typing`, {
      method: 'PUT',
      body: { typing }
    }, token).catch(typingError => setError(typingError.message));
  }

  function stopTyping() {
    window.clearTimeout(typingTimer.current);
    if (typingActive.current) {
      typingActive.current = false;
      setTypingState(false);
    }
  }

  function updateText(value) {
    setText(value);
    if (!value.trim()) {
      stopTyping();
      return;
    }
    const now = Date.now();
    if (!typingActive.current || now - lastTypingSent.current > 2000) {
      typingActive.current = true;
      lastTypingSent.current = now;
      setTypingState(true);
    }
    window.clearTimeout(typingTimer.current);
    typingTimer.current = window.setTimeout(stopTyping, 1800);
  }

  function chooseFile(event) {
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

  async function send(event) {
    event.preventDefault();
    const value = text.trim();
    if ((!value && !file) || busy) return;
    setBusy(true);
    setError('');
    stopTyping();
    try {
      const body = new FormData();
      body.append('text', value);
      if (replyTo) body.append('replyToId', replyTo._id);
      if (file) body.append('media', file);
      const result = await request(`/conversations/${conversationId}/messages`, {
        method: 'POST',
        body
      }, token);
      setMessages(current => mergeMessages(current, [result.message]));
      setText('');
      setFile(null);
      setReplyTo(null);
    } catch (sendError) {
      setError(sendError.message);
    } finally {
      setBusy(false);
    }
  }

  const other = conversation?.participants.find(participant => participant._id !== user.id);
  const otherPresence = other && presence[other._id];
  const isOnline = otherPresence?.isOnline ?? other?.isOnline;
  const lastActiveAt = otherPresence?.lastActiveAt || other?.lastActiveAt;
  const presenceLabel = getPresenceLabel(isOnline, lastActiveAt, other?.username);
  const otherTyping = Object.entries(remoteTyping).some(([userId, expiresAt]) =>
    userId !== user.id && expiresAt > Date.now());
  const lastOwnMessageId = messages.slice().reverse()
    .find(message => message.senderId?._id === user.id)?._id;
  return <div className="chat-panel">
    <header className="chat-header">
      <button className="chat-back" onClick={onBack} aria-label="Back to messages"><ArrowLeft size={19} /></button>
      <span className="chat-avatar"><Avatar user={other} size="small" />{isOnline && <i className="presence-dot" aria-label="Active now" />}</span>
      <span><b>{other?.name || 'Conversation'}</b><small>{otherTyping
        ? <span className="typing-indicator">Typing<span>…</span></span>
        : other ? <span className={isOnline ? 'presence-active' : ''}>{presenceLabel}</span> : 'Private conversation'}</small></span>
      {other && <Link className="chat-profile-link" to={`/u/${other.username}`}>View profile</Link>}
    </header>
    {connectionError && <p className="chat-live-status" role="status">Live updates are reconnecting. Messages will continue refreshing automatically.</p>}
    <div className="chat-messages" aria-live="polite">
      {loading && !messages.length && <div className="chat-skeleton" aria-label="Loading messages">
        <span /><span /><span /><span />
      </div>}
      {!loading && !messages.length && <div className="chat-empty">
        <span><MessageCircle size={24} /></span>
        <b>Start a conversation</b>
        <p>Pick a prompt or write your own message.</p>
        <div className="conversation-prompts">
          {CONVERSATION_PROMPTS.map(prompt => <button key={prompt} type="button" onClick={() => {
            setText(prompt);
            composerRef.current?.focus();
          }}>{prompt}</button>)}
        </div>
      </div>}
      {messages.map(message => {
        const mine = message.senderId?._id === user.id;
        const seen = mine && message._id === lastOwnMessageId &&
          message.readBy?.some(readerId => String(readerId?._id || readerId) !== user.id);
        return <div id={`message-${message._id}`} key={message._id} className={`message-row ${mine ? 'mine' : ''}`}>
          {!mine && <Avatar user={message.senderId} size="tiny" />}
          <div className="message-bubble">
            {message.replyTo && <button className="message-reply-preview" onClick={() =>
              document.getElementById(`message-${message.replyTo._id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })}>
              <b>Replying to {message.replyTo.senderId?.name || 'a message'}</b>
              <span>{message.replyTo.text || (message.replyTo.mediaType === 'video' ? 'Video' : 'Photo')}</span>
            </button>}
            {message.mediaUrl && <div className="message-media">
              {message.mediaType === 'video'
                ? <video src={mediaUrl(message.mediaUrl)} controls preload="metadata" />
                : <img src={mediaUrl(message.mediaUrl)} alt="Message attachment" loading="lazy" />}
            </div>}
            {message.text && <p>{message.text}</p>}
            <div className="message-meta"><small>{timeAgo(message.createdAt)}</small>
              {mine && message._id === lastOwnMessageId && <span className={`message-read-state ${seen ? 'seen' : ''}`}>
                {seen ? <CheckCheck size={13} /> : <Check size={13} />}{seen ? 'Seen' : 'Sent'}
              </span>}
              <button onClick={() => { setReplyTo(message); composerRef.current?.focus(); }}
              aria-label="Reply to message"><Reply size={14} /></button></div>
          </div>
        </div>;
      })}
      <div ref={messageEnd} />
    </div>
    {error && <p className="form-error chat-error">{error}</p>}
    {replyTo && <div className="chat-replying-to">
      <span><b>Replying to {replyTo.senderId?.name || 'message'}</b><small>{replyTo.text || (replyTo.mediaType === 'video' ? 'Video' : 'Photo')}</small></span>
      <IconButton label="Cancel reply" onClick={() => setReplyTo(null)}><X size={16} /></IconButton>
    </div>}
    {previewUrl && <div className="chat-attachment-preview">
      {file.type.startsWith('video/') ? <video src={previewUrl} controls /> : <img src={previewUrl} alt="Message attachment preview" />}
      <IconButton label="Remove attachment" onClick={() => setFile(null)}><X size={16} /></IconButton>
    </div>}
    <form className="chat-compose" onSubmit={send}>
      <label className="chat-attach-button" aria-label="Attach a photo or video" title="Attach a photo or video">
        <ImageIcon size={19} /><input type="file" accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime" onChange={chooseFile} />
      </label>
      <textarea ref={composerRef} value={text} onChange={event => updateText(event.target.value)}
        onKeyDown={event => {
          if (event.key === 'Enter' && !event.shiftKey) {
            event.preventDefault();
            event.currentTarget.form?.requestSubmit();
          }
        }}
        placeholder="Write a message…" aria-label="Write a message" rows={1} maxLength={2000} />
      <button className="primary-button" type="submit" disabled={busy || (!text.trim() && !file)} aria-label="Send message">
        {busy ? <LoaderCircle size={17} className="spin" /> : <Send size={17} />}
      </button>
    </form>
  </div>;
}
