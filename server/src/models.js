import mongoose from 'mongoose';

const { Schema, model } = mongoose;

const userSchema = new Schema({
  name: { type: String, required: true, trim: true },
  nameLower: { type: String, default: '', index: true },
  username: {
    type: String,
    required: true,
    unique: true,
    lowercase: true,
    match: /^[a-z0-9_]{3,24}$/
  },
  email: { type: String, required: true, unique: true, lowercase: true },
  passwordHash: { type: String, default: '' },
  googleId: { type: String, unique: true, sparse: true },
  passwordResetTokenHash: { type: String, default: null },
  passwordResetExpires: { type: Date, default: null },
  passwordChangedAt: { type: Date, default: null },
  role: { type: String, enum: ['user', 'moderator'], default: 'user' },
  bio: { type: String, maxlength: 300, default: '' },
  interests: { type: [String], default: [] },
  avatarUrl: { type: String, default: '' },
  lastActiveAt: { type: Date, default: null },
  isPrivate: { type: Boolean, default: false },
  followers: [{ type: Schema.Types.ObjectId, ref: 'User' }],
  following: [{ type: Schema.Types.ObjectId, ref: 'User' }],
  blocked: [{ type: Schema.Types.ObjectId, ref: 'User' }]
}, { timestamps: true });

userSchema.pre('validate', function normalizeSearchName() {
  this.nameLower = this.name?.trim().toLowerCase() || '';
});

userSchema.index({ isPrivate: 1 });

const communitySchema = new Schema({
  name: { type: String, required: true, unique: true, trim: true, maxlength: 60 },
  slug: { type: String, required: true, unique: true },
  description: { type: String, required: true, maxlength: 500 },
  rules: { type: String, maxlength: 2000, default: '' },
  ownerId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  members: [{
    userId: { type: Schema.Types.ObjectId, ref: 'User' },
    role: { type: String, enum: ['member', 'moderator', 'owner'], default: 'member' }
  }]
}, { timestamps: true });

communitySchema.index({ name: 'text', description: 'text' }, { weights: { name: 5, description: 1 } });

const mediaItemSchema = new Schema({
  url: { type: String, required: true },
  mediaType: { type: String, enum: ['image', 'video'], required: true }
}, { _id: false });

const postSchema = new Schema({
  authorId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  communityId: { type: Schema.Types.ObjectId, ref: 'Community', default: null, index: true },
  text: { type: String, trim: true, maxlength: 2200, default: '' },
  intent: { type: String, enum: ['', 'question', 'celebration', 'support', 'sharing'], default: '' },
  mediaUrl: { type: String, default: '' },
  mediaType: { type: String, enum: ['image', 'video', ''], default: '' },
  media: { type: [mediaItemSchema], default: [] },
  mediaAspect: { type: String, enum: ['original', 'square', 'portrait'], default: 'original' },
  mediaFilter: { type: String, enum: ['none', 'warm', 'mono', 'bright'], default: 'none' },
  musicUrl: { type: String, default: '' },
  musicTitle: { type: String, maxlength: 120, default: '' },
  visibility: { type: String, enum: ['public', 'community'], default: 'public' },
  likes: [{ type: Schema.Types.ObjectId, ref: 'User' }],
  bookmarkedBy: [{ type: Schema.Types.ObjectId, ref: 'User' }]
}, { timestamps: true });

postSchema.pre('validate', function validatePost(next) {
  if (!this.text?.trim() && !this.mediaUrl && !this.media?.length && !this.musicUrl) {
    this.invalidate('text', 'A post needs a caption or media.');
  }
  next();
});

postSchema.index({ text: 'text' });

const followRequestSchema = new Schema({
  fromUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  toUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  status: { type: String, enum: ['pending', 'accepted', 'declined'], default: 'pending' }
}, { timestamps: true });

followRequestSchema.index({ fromUserId: 1, toUserId: 1 }, { unique: true });
followRequestSchema.index({ toUserId: 1, status: 1, createdAt: -1 });

const storySchema = new Schema({
  authorId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  text: { type: String, trim: true, maxlength: 300, default: '' },
  mediaUrl: { type: String, default: '' },
  mediaType: { type: String, enum: ['image', 'video', ''], default: '' },
  musicUrl: { type: String, default: '' },
  musicTitle: { type: String, maxlength: 120, default: '' },
  likes: [{ type: Schema.Types.ObjectId, ref: 'User' }],
  viewers: [{ type: Schema.Types.ObjectId, ref: 'User' }],
  expiresAt: { type: Date, required: true, index: { expires: 0 } }
}, { timestamps: true });

const commentSchema = new Schema({
  postId: { type: Schema.Types.ObjectId, ref: 'Post', required: true, index: true },
  authorId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  body: { type: String, required: true, maxlength: 1000 },
  parentCommentId: { type: Schema.Types.ObjectId, ref: 'Comment', default: null }
}, { timestamps: true });

const storyCommentSchema = new Schema({
  storyId: { type: Schema.Types.ObjectId, ref: 'Story', required: true },
  authorId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  body: { type: String, required: true, maxlength: 500 },
  expiresAt: { type: Date, required: true, index: { expires: 0 } }
}, { timestamps: true });

const notificationSchema = new Schema({
  recipientId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  actorId: { type: Schema.Types.ObjectId, ref: 'User' },
  type: { type: String, enum: ['like', 'comment', 'follow', 'follow_request', 'follow_accepted', 'message', 'community', 'story_like', 'story_comment'] },
  entityId: Schema.Types.ObjectId,
  readAt: Date
}, { timestamps: true });

const reportSchema = new Schema({
  reporterId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  targetType: { type: String, enum: ['post', 'user'], required: true },
  targetId: { type: Schema.Types.ObjectId, required: true },
  reason: { type: String, required: true, maxlength: 500 },
  status: { type: String, enum: ['open', 'reviewed', 'resolved'], default: 'open' },
  moderatorNote: String
}, { timestamps: true });

const conversationSchema = new Schema({
  participants: [{ type: Schema.Types.ObjectId, ref: 'User', required: true }],
  participantKey: { type: String, required: true, unique: true },
  hiddenFor: [{ type: Schema.Types.ObjectId, ref: 'User' }],
  lastMessageText: { type: String, default: '' },
  lastMessageAt: { type: Date, default: Date.now },
  typingUsers: [{
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    expiresAt: { type: Date, required: true }
  }]
}, { timestamps: true });

const messageSchema = new Schema({
  conversationId: { type: Schema.Types.ObjectId, ref: 'Conversation', required: true, index: true },
  senderId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  text: { type: String, trim: true, maxlength: 2000, default: '' },
  mediaUrl: { type: String, default: '' },
  mediaType: { type: String, enum: ['image', 'video', 'audio', ''], default: '' },
  editedAt: { type: Date, default: null },
  reactions: [{
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    emoji: { type: String, required: true }
  }],
  replyTo: { type: Schema.Types.ObjectId, ref: 'Message', default: null },
  readBy: [{ type: Schema.Types.ObjectId, ref: 'User' }]
}, { timestamps: true });

conversationSchema.index({ participants: 1, lastMessageAt: -1 });
messageSchema.index({ conversationId: 1, createdAt: 1, _id: 1 });
messageSchema.index({ conversationId: 1, senderId: 1, readBy: 1 });
storySchema.index({ authorId: 1, expiresAt: 1 });
storyCommentSchema.index({ storyId: 1, createdAt: -1 });

export const User = model('User', userSchema);
export const Community = model('Community', communitySchema);
export const Post = model('Post', postSchema);
export const Comment = model('Comment', commentSchema);
export const StoryComment = model('StoryComment', storyCommentSchema);
export const FollowRequest = model('FollowRequest', followRequestSchema);
export const Story = model('Story', storySchema);
export const Notification = model('Notification', notificationSchema);
export const Report = model('Report', reportSchema);
export const Conversation = model('Conversation', conversationSchema);
export const Message = model('Message', messageSchema);
