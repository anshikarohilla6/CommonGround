import React, { useEffect, useState } from 'react';
import { Camera, Flag, LoaderCircle, LockKeyhole, Pencil } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { request } from '../lib/api.js';
import { useAuth, useToast } from '../context/AppContext.jsx';
import { Avatar, ErrorState, FeedSkeleton, IconButton } from '../components/common.jsx';
import { BlockButton, FollowButton, MessageProfileButton } from '../components/RelationshipButtons.jsx';
import { ReportDialog } from '../components/feed/PostInteractions.jsx';
import { PostGrid } from '../components/feed/PostGrid.jsx';

export function ProfilePage() {
  const { username } = useParams();
  const { token, user } = useAuth();
  const [profile, setProfile] = useState(null);
  const [posts, setPosts] = useState([]);
  const [error, setError] = useState('');
  const [tab, setTab] = useState('posts');
  const [reportOpen, setReportOpen] = useState(false);

  useEffect(() => {
    setProfile(null);
    request(`/users/${username}`, {}, token)
      .then(result => { setProfile(result.user); setPosts(result.posts); })
      .catch(loadError => setError(loadError.message));
  }, [username, token]);

  if (error) return <ErrorState message={error} />;
  if (!profile) return <FeedSkeleton />;
  async function handleBlockChange(result) {
    if (result.blocked) {
      setProfile({ _id: profile._id, isBlocked: true, isSelf: false });
      setPosts([]);
      return;
    }
    try {
      const restored = await request(`/users/${username}`, {}, token);
      setProfile(restored.user);
      setPosts(restored.posts);
    } catch (loadError) {
      setError(loadError.message);
    }
  }

  if (profile.isBlocked) return <div className="empty-card blocked-profile">
    <h1>Account unavailable</h1>
    <p>This account’s profile details are hidden.</p>
    <BlockButton person={profile} onChange={handleBlockChange} />
  </div>;

  return <div className="profile-page">
    <section className="profile-cover">
      <div className="cover-art"><span>MAKE ROOM FOR GOOD THINGS</span></div>
      <div className="profile-main">
        <Avatar user={profile} size="profile" />
        <div className="profile-heading">
          <div><h1>{profile.name}</h1><span>@{profile.username}{profile.isPrivate && <LockKeyhole size={13} aria-label="Private account" />}</span></div>
          <div className="profile-actions">
            {profile.isSelf
              ? <Link className="secondary-button" to="/settings/profile"><Pencil size={16} /> Edit profile</Link>
              : <><MessageProfileButton person={profile} /><FollowButton person={profile} onChange={result => setProfile(current => ({
                ...current, isFollowing: result.following, followRequested: result.requested,
                isContentVisible: !current.isPrivate || result.following,
                followersCount: result.followersCount
              }))} /></>}
            {!profile.isSelf && <IconButton label="Report user" onClick={() => setReportOpen(true)}><Flag size={19} /></IconButton>}
            {!profile.isSelf && <BlockButton person={profile} onChange={handleBlockChange} />}
          </div>
        </div>
        <p className="profile-bio">{profile.bio || 'A new voice on Common Ground.'}</p>
        {!!profile.interests?.length && <div className="interest-tags">{profile.interests.map(interest => <span key={interest}>{interest}</span>)}</div>}
        <div className="profile-stats">
          <span><b>{posts.length}</b> posts</span>
          <Link to={`/u/${username}/followers`}><b>{profile.followersCount}</b> followers</Link>
          <Link to={`/u/${username}/following`}><b>{profile.followingCount}</b> following</Link>
        </div>
      </div>
    </section>
    <div className="profile-tabs"><button className={tab === 'posts' ? 'selected' : ''} onClick={() => setTab('posts')}>Posts</button><button className={tab === 'about' ? 'selected' : ''} onClick={() => setTab('about')}>About</button></div>
    {tab === 'posts' && <div className="profile-feed">
      {profile.isPrivate && !profile.isContentVisible && <div className="empty-card private-profile-card">
        <span className="empty-icon"><LockKeyhole size={23} /></span><h2>This account is private</h2>
        <p>Follow this member to see their posts and statuses.</p>
      </div>}
      {profile.isContentVisible !== false && !posts.length && <div className="empty-card"><h2>No posts yet</h2><p>When {profile.isSelf ? 'you share something' : `${profile.name} shares something`}, it will show up here.</p></div>}
      {profile.isContentVisible !== false && posts.length > 0 && <PostGrid posts={posts} />}
    </div>}
    {tab === 'about' && <div className="about-card"><p className="eyebrow">ABOUT {profile.name.split(' ')[0].toUpperCase()}</p><h2>A little more about this person</h2><p>{profile.bio || 'No bio added yet.'}</p><div className="interest-tags">{(profile.interests || []).map(interest => <span key={interest}>{interest}</span>)}</div></div>}
    {reportOpen && <ReportDialog targetType="user" targetId={profile._id} onClose={() => setReportOpen(false)} />}
  </div>;
}

export function RelationshipPage() {
  const { username, relationship } = useParams();
  const { token } = useAuth();
  const [users, setUsers] = useState([]);
  const [error, setError] = useState('');
  useEffect(() => {
    request(`/users/${username}/${relationship}`, {}, token).then(result => setUsers(result.users)).catch(loadError => setError(loadError.message));
  }, [username, relationship, token]);
  const title = relationship === 'followers' ? 'Followers' : 'Following';
  return <div className="content-page"><div className="page-intro"><div><p className="eyebrow">@{username}</p><h1>{title}</h1></div></div>
    {error && <ErrorState message={error} />}
    <div className="people-list">{users.map(person => <div className="person-card" key={person._id}>
      <Link to={`/u/${person.username}`}><Avatar user={person} size="large" /></Link>
      <div className="person-info"><Link to={`/u/${person.username}`}><b>{person.name}</b></Link><small>@{person.username}</small><p>{person.bio}</p></div>
      <FollowButton person={person} />
    </div>)}</div>
    {!users.length && !error && <div className="empty-card"><p>No {title.toLowerCase()} to show yet.</p></div>}
  </div>;
}

export function ProfileSettingsPage() {
  const { token, user, setUser } = useAuth();
  const toast = useToast();
  const [name, setName] = useState(user.name);
  const [bio, setBio] = useState(user.bio || '');
  const [interests, setInterests] = useState((user.interests || []).join(', '));
  const [isPrivate, setIsPrivate] = useState(Boolean(user.isPrivate));
  const [busy, setBusy] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [error, setError] = useState('');
  const [blockedAccounts, setBlockedAccounts] = useState([]);
  const [blockedError, setBlockedError] = useState('');

  useEffect(() => {
    request('/users/blocked', {}, token)
      .then(result => setBlockedAccounts(result.users))
      .catch(loadError => setBlockedError(loadError.message));
  }, [token]);

  async function save(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const result = await request('/users/me', {
        method: 'PUT',
        body: {
          name,
          bio,
          isPrivate,
          interests: interests.split(',').map(value => value.trim()).filter(Boolean)
        }
      }, token);
      setUser(result.user);
      toast('Your profile has been updated.', 'success');
    } catch (saveError) {
      setError(saveError.message);
    } finally {
      setBusy(false);
    }
  }

  async function uploadAvatar(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError('Choose an image for your profile photo.');
      return;
    }
    const data = new FormData();
    data.append('media', file);
    setPhotoBusy(true);
    setError('');
    try {
      const result = await request('/users/me/avatar', { method: 'POST', body: data }, token);
      setUser(result.user);
      toast('Profile photo updated.', 'success');
    } catch (uploadError) {
      setError(uploadError.message);
    } finally {
      setPhotoBusy(false);
      event.target.value = '';
    }
  }

  return <div className="content-page settings-page">
    <div className="page-intro"><div><p className="eyebrow">MAKE IT YOURS</p><h1>Profile settings</h1><p>Tell your circle a little about who you are.</p></div></div>
    <form className="settings-card" onSubmit={save}>
      <div className="settings-avatar">
        <Avatar user={user} size="profile" />
        <div><h2>Profile photo</h2><p>JPG, PNG, GIF or WEBP · up to 12 MB</p>
          <label className="secondary-button upload-avatar-button">{photoBusy ? <LoaderCircle size={16} className="spin" /> : <Camera size={16} />} Change photo
            <input type="file" accept="image/jpeg,image/png,image/webp,image/gif" onChange={uploadAvatar} />
          </label>
        </div>
      </div>
      <label className="field-label">Display name<input value={name} onChange={event => setName(event.target.value)} maxLength={80} required /></label>
      <label className="field-label">Username<input value={`@${user.username}`} readOnly /></label>
      <label className="field-label">Bio<textarea value={bio} onChange={event => setBio(event.target.value)} maxLength={300} placeholder="What should people know about you?" /><small>{bio.length}/300</small></label>
      <label className="field-label">Interests <span className="label-hint">Separate with commas</span>
        <input value={interests} onChange={event => setInterests(event.target.value)} placeholder="Photography, books, gardening" />
      </label>
      <label className="privacy-setting">
        <input type="checkbox" checked={isPrivate} onChange={event => setIsPrivate(event.target.checked)} />
        <span><b><LockKeyhole size={16} /> Private account</b><small>New followers need your approval before they can see your posts and statuses.</small></span>
      </label>
      {error && <p className="form-error">{error}</p>}
      <div className="settings-footer"><span className="muted">@{user.username}</span><button className="primary-button" disabled={busy}>{busy ? 'Saving…' : 'Save changes'}</button></div>
    </form>
    <section className="settings-card blocked-accounts-card">
      <h2>Blocked accounts</h2>
      <p>Account details are hidden. Unblock an account here if you change your mind.</p>
      {blockedError && <p className="form-error">{blockedError}</p>}
      {!blockedAccounts.length && !blockedError && <p className="muted">No blocked accounts.</p>}
      {blockedAccounts.map(account => <div className="blocked-account-row" key={account._id}>
        <span>Blocked account</span>
        <BlockButton person={account} onChange={() =>
          setBlockedAccounts(current => current.filter(item => item._id !== account._id))} />
      </div>)}
    </section>
  </div>;
}
