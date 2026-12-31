import { XrpcClient, XrpcError } from './xrpc'
import {
  nextSaveRevision,
  stampSaveRead,
  type ContentResponse,
} from './save-read'
import type { DID } from '$lib/types/atproto'
import type {
  Bookmark,
  GetSavedResponse,
  LikesFilter,
  DenyAppealInput,
  DenyAppealOutput,
  ListAppealsOutput,
  ListAppealsParams,
  AppealCommunityContentLabelInput,
  AppealCommunityContentLabelOutput,
  CreateReportInput,
  CreateReportOutput,
  AtUri,
  GetSubjectStateOutput,
  GetSubjectStateParams,
  LabelContentInput,
  ModerationMutationResult,
  ModerationReason,
  ServerTarget,
  ServerBanPreview,
  RemoveContentInput,
  CommunityBanAccountInput,
  CommunityUnbanAccountInput,
  CommunityRemoveModeratorInput,
  CommunityResignModeratorInput,
  CommunityRosterMutationOutput,
  CommunityInvitationInput,
  CommunityInvitationOutput,
  CommunityListInvitationsOutput,
  ListViewerInvitationsOutput,
  CommunityInvitationAnswerInput,
  DeclineInvitationOutput,
  ListBansOutput,
  ListBansParams,
  ListReportsOutput,
  ListReportsParams,
  DismissReportsInput,
  DismissReportsOutput,
  LabelCommunityContentInput,
  RetractCommunityContentLabelInput,
  DenyCommunityAppealInput,
  DenyCommunityAppealOutput,
  CommunityContentMutationOutput,
  CommunityModerationState,
  CommunityRemoveCommentInput,
  CommunityRemovePostInput,
  CommunityRestoreCommentInput,
  CommunityRestorePostInput,
  GetCommunityStateParams,
  RestoreContentInput,
  RetractContentLabelInput,
  BlockCommunityInput,
  GetBlockedCommunitiesParams,
  GetBlockedCommunitiesResponse,
  BlockUserInput,
  GetBlockedUsersParams,
  GetBlockedUsersResponse,
  CommunityViewDetailed,
  CreateCommentInput,
  CreateCommentOutput,
  CreateCommunityInput,
  CreateCommunityResponse,
  UpdateCommunityInput,
  UpdateCommunityOutput,
  CreatePostInput,
  CreatePostOutput,
  CreateVoteInput,
  CreateVoteOutput,
  DeleteVoteInput,
  FeedResponse,
  GetActorCommentsParams,
  GetActorCommentsResponse,
  GetActorLikesParams,
  GetActorLikesResponse,
  GetActorPostsParams,
  GetActorPostsResponse,
  GetCommentsParams,
  GetFirstSignInOutput,
  GetCommentsResponse,
  GetCommunityFeedParams,
  GetCommunityParams,
  GetPostsParams,
  GetPostsResponse,
  GetDiscoverParams,
  GetProfileParams,
  GetTimelineParams,
  ListCommunitiesParams,
  ListCommunitiesResponse,
  SearchParams,
  ContentSearchParams,
  SearchCommentsResponse,
  SearchActorsResponse,
  SearchCommunitiesResponse,
  PostViewUnion,
  ProfileViewDetailed,
  ResolveHandleParams,
  ResolveHandleOutput,
  SearchCommunitiesParams,
  SubmitReportInput,
  SubmitReportOutput,
  SubscribeCommunityInput,
  SubscribeCommunityOutput,
  UnsubscribeCommunityInput,
  UpdateProfileInput,
  UpdateProfileOutput,
  GetBlueskyProfileImportOutput,
  ImportBlueskyProfileInput,
  ImportBlueskyProfileOutput,
  UpdateCommentInput,
  UpdateCommentOutput,
  ListActionsParams,
  ListActionsOutput,
  ListAdminActionsParams,
  ListAdminActionsOutput,
  ViewerAuthority,
  CreationAllowance,
  CheckHandleAvailabilityParams,
  HandleAvailability,
  ActorRoles,
  GetActorRolesParams,
  CommunityModeratorsOutput,
  GetModeratorsParams,
  UploadImageOutput,
  NotificationPreferences,
  PutNotificationPreferencesInput,
  UnreadNotificationCount,
  ListNotificationsResponse,
} from './types'

const UPLOAD_IMAGE_TIMEOUT_MS = 120_000

export const NSID = {
  getDiscover: 'social.coves.feed.getDiscover',
  getTimeline: 'social.coves.feed.getTimeline',
  getCommunityFeed: 'social.coves.communityFeed.getCommunity',
  getComments: 'social.coves.community.comment.getComments',
  createComment: 'social.coves.community.comment.create',
  updateComment: 'social.coves.community.comment.update',
  deleteComment: 'social.coves.community.comment.delete',
  createVote: 'social.coves.feed.vote.create',
  deleteVote: 'social.coves.feed.vote.delete',
  getProfile: 'social.coves.actor.getProfile',
  getViewerAuthority: 'social.coves.actor.getViewerAuthority',
  updateProfile: 'social.coves.actor.updateProfile',
  getBlueskyProfileImport: 'social.coves.actor.getBlueskyProfileImport',
  importBlueskyProfile: 'social.coves.actor.importBlueskyProfile',
  requestEmailVerification: 'social.coves.actor.requestEmailVerification',
  confirmEmailVerification: 'social.coves.actor.confirmEmailVerification',
  getFirstSignIn: 'social.coves.actor.getFirstSignIn',
  dismissFirstSignIn: 'social.coves.actor.dismissFirstSignIn',
  dismissBlueskyProfileImport: 'social.coves.actor.dismissBlueskyProfileImport',
  getActorPosts: 'social.coves.actor.getPosts',
  getActorComments: 'social.coves.actor.getComments',
  getActorLikes: 'social.coves.actor.getLikes',
  getSaved: 'social.coves.actor.getSaved',
  createBookmark: 'social.coves.feed.bookmark.create',
  deleteBookmark: 'social.coves.feed.bookmark.delete',
  blockUser: 'social.coves.actor.blockUser',
  unblockUser: 'social.coves.actor.unblockUser',
  getBlockedUsers: 'social.coves.actor.getBlockedUsers',
  getCommunity: 'social.coves.community.get',
  getActorRoles: 'social.coves.community.getActorRoles',
  getModerators: 'social.coves.community.getModerators',
  resolveHandle: 'com.atproto.identity.resolveHandle',
  listCommunities: 'social.coves.community.list',
  searchPosts: 'social.coves.feed.searchPosts',
  searchComments: 'social.coves.feed.searchComments',
  searchActors: 'social.coves.actor.searchActors',
  searchCommunities: 'social.coves.community.search',
  createCommunity: 'social.coves.community.create',
  getCreationAllowance: 'social.coves.community.getCreationAllowance',
  checkHandleAvailability: 'social.coves.actor.checkHandleAvailability',
  updateCommunity: 'social.coves.community.update',
  subscribe: 'social.coves.community.subscribe',
  unsubscribe: 'social.coves.community.unsubscribe',
  blockCommunity: 'social.coves.community.blockCommunity',
  unblockCommunity: 'social.coves.community.unblockCommunity',
  getBlockedCommunities: 'social.coves.community.getBlockedCommunities',
  createPost: 'social.coves.community.post.create',
  uploadImage: 'social.coves.media.uploadImage',
  deletePost: 'social.coves.community.post.delete',
  getPost: 'social.coves.community.post.get',
  submitReport: 'social.coves.admin.submitReport',
  getSubjectState: 'social.coves.moderation.getSubjectState',
  removeContent: 'social.coves.moderation.removeContent',
  restoreContent: 'social.coves.moderation.restoreContent',
  labelContent: 'social.coves.moderation.labelContent',
  createReport: 'com.atproto.moderation.createReport',
  retractContentLabel: 'social.coves.moderation.retractContentLabel',
  getCommunityState: 'social.coves.moderation.getCommunityState',
  removeComment: 'social.coves.community.removeComment',
  restoreComment: 'social.coves.community.restoreComment',
  removePost: 'social.coves.community.removePost',
  restorePost: 'social.coves.community.restorePost',
  banAccount: 'social.coves.community.banAccount',
  unbanAccount: 'social.coves.community.unbanAccount',
  removeModerator: 'social.coves.community.removeModerator',
  resignModerator: 'social.coves.community.resignModerator',
  inviteModerator: 'social.coves.community.inviteModerator',
  offerOwnership: 'social.coves.community.offerOwnership',
  listInvitations: 'social.coves.community.listInvitations',
  listViewerInvitations: 'social.coves.community.listViewerInvitations',
  acceptInvitation: 'social.coves.community.acceptInvitation',
  declineInvitation: 'social.coves.community.declineInvitation',
  listBans: 'social.coves.community.listBans',
  listReports: 'social.coves.community.listReports',
  dismissReports: 'social.coves.community.dismissReports',
  labelCommunityContent: 'social.coves.community.labelContent',
  retractCommunityContentLabel: 'social.coves.community.retractContentLabel',
  denyCommunityAppeal: 'social.coves.community.denyAppeal',
  appealCommunityContentLabel: 'social.coves.community.appealContentLabel',
  listAppeals: 'social.coves.moderation.listAppeals',
  denyAppeal: 'social.coves.moderation.denyAppeal',
  listActions: 'social.coves.moderation.listActions',
  listAdminActions: 'social.coves.moderation.listAdminActions',
  listServerBans: 'social.coves.moderation.listServerBans',
  previewServerBan: 'social.coves.moderation.previewServerBan',
  banServer: 'social.coves.moderation.banServer',
  unbanServer: 'social.coves.moderation.unbanServer',
  getNotificationPreferences: 'social.coves.notification.getPreferences',
  putNotificationPreferences: 'social.coves.notification.putPreferences',
  getUnreadNotificationCount: 'social.coves.notification.getUnreadCount',
  listNotifications: 'social.coves.notification.listNotifications',
  updateNotificationsSeen: 'social.coves.notification.updateSeen',
} as const

/**
 * Copies the response's `reqId` onto each item, so an item keeps the request
 * that served it after pages are merged into one list.
 */
function withItemRequestIds(response: FeedResponse): FeedResponse {
  const { reqId } = response
  if (reqId === undefined) return response
  return {
    ...response,
    feed: response.feed.map((item) => ({ ...item, reqId })),
  }
}

export function isBookmarkPath(path: string): boolean {
  return (
    path === `xrpc/${NSID.getSaved}` ||
    path === `xrpc/${NSID.createBookmark}` ||
    path === `xrpc/${NSID.deleteBookmark}`
  )
}

// These reads can carry private viewer.saved and viewer.saveVersion fields.
const contentMethods = [
  NSID.getDiscover,
  NSID.getTimeline,
  NSID.getCommunityFeed,
  NSID.getPost,
  NSID.getComments,
  NSID.getActorPosts,
  NSID.getActorComments,
  NSID.getActorLikes,
  NSID.searchPosts,
  NSID.searchComments,
] as const
const contentPaths = new Set(contentMethods.map((method) => `xrpc/${method}`))

export function isContentPath(path: string): boolean {
  return contentPaths.has(path)
}

export class CovesClient {
  private xrpc: XrpcClient
  private readonly saveSession?: () => string | undefined

  constructor(options: {
    fetchFn: typeof fetch
    baseUrl: string
    saveSession?: () => string | undefined
  }) {
    this.xrpc = new XrpcClient(options)
    this.saveSession = options.saveSession
  }

  private async content<R extends ContentResponse>(
    nsid: (typeof contentMethods)[number],
    params: unknown,
  ): Promise<R> {
    const session = this.saveSession?.()
    const read = session && { session, revision: nextSaveRevision() }
    const result: R = await this.xrpc.query(nsid, params)
    if (read) stampSaveRead(result, read)
    return result
  }

  // Feed
  async getDiscover(params?: GetDiscoverParams): Promise<FeedResponse> {
    return withItemRequestIds(await this.content(NSID.getDiscover, params))
  }

  async getTimeline(params?: GetTimelineParams): Promise<FeedResponse> {
    return withItemRequestIds(await this.content(NSID.getTimeline, params))
  }

  async getCommunityFeed(
    params: GetCommunityFeedParams,
  ): Promise<FeedResponse> {
    return withItemRequestIds(await this.content(NSID.getCommunityFeed, params))
  }

  // Identity
  resolveHandle(params: ResolveHandleParams): Promise<ResolveHandleOutput> {
    return this.xrpc.query(NSID.resolveHandle, params)
  }

  // Comments
  getComments(params: GetCommentsParams): Promise<GetCommentsResponse> {
    return this.content(NSID.getComments, params)
  }

  createComment(input: CreateCommentInput): Promise<CreateCommentOutput> {
    return this.xrpc.procedure(NSID.createComment, input)
  }

  updateComment(input: UpdateCommentInput): Promise<UpdateCommentOutput> {
    return this.xrpc.procedure(NSID.updateComment, input)
  }

  deleteComment(input: { uri: AtUri }): Promise<void> {
    return this.xrpc.procedure(NSID.deleteComment, input)
  }

  // Votes
  createVote(input: CreateVoteInput): Promise<CreateVoteOutput> {
    return this.xrpc.procedure(NSID.createVote, input)
  }

  deleteVote(input: DeleteVoteInput): Promise<void> {
    return this.xrpc.procedure(NSID.deleteVote, input)
  }

  // Actor
  getProfile(params: GetProfileParams): Promise<ProfileViewDetailed> {
    return this.xrpc.query(NSID.getProfile, params)
  }

  getViewerAuthority(): Promise<ViewerAuthority> {
    return this.xrpc.query(NSID.getViewerAuthority)
  }

  getActorRoles(params: GetActorRolesParams): Promise<ActorRoles> {
    return this.xrpc.query(NSID.getActorRoles, params)
  }

  getModerators(
    params: GetModeratorsParams,
  ): Promise<CommunityModeratorsOutput> {
    return this.xrpc.query(NSID.getModerators, params)
  }

  getBlueskyProfileImport(): Promise<GetBlueskyProfileImportOutput> {
    return this.xrpc.query(NSID.getBlueskyProfileImport)
  }

  importBlueskyProfile(
    input: ImportBlueskyProfileInput,
  ): Promise<ImportBlueskyProfileOutput> {
    return this.xrpc.procedure(NSID.importBlueskyProfile, input)
  }

  async requestEmailVerification(): Promise<void> {
    await this.xrpc.procedure(NSID.requestEmailVerification)
  }

  async confirmEmailVerification(code: string): Promise<void> {
    await this.xrpc.procedure(NSID.confirmEmailVerification, { code })
  }

  getFirstSignIn(): Promise<GetFirstSignInOutput> {
    return this.xrpc.query(NSID.getFirstSignIn)
  }

  async dismissFirstSignIn(): Promise<void> {
    await this.xrpc.procedure(NSID.dismissFirstSignIn)
  }

  updateProfile(input: UpdateProfileInput): Promise<UpdateProfileOutput> {
    return this.xrpc.procedure(NSID.updateProfile, input)
  }

  getActorPosts(params: GetActorPostsParams): Promise<GetActorPostsResponse> {
    return this.content(NSID.getActorPosts, params)
  }

  getActorComments(
    params: GetActorCommentsParams,
  ): Promise<GetActorCommentsResponse> {
    return this.content(NSID.getActorComments, params)
  }

  getActorLikes(params: GetActorLikesParams): Promise<GetActorLikesResponse> {
    return this.content(NSID.getActorLikes, params)
  }

  getSaved({
    filter,
    cursor,
    limit,
  }: {
    filter?: LikesFilter
    cursor?: string
    limit?: number
  } = {}): Promise<GetSavedResponse> {
    return this.xrpc.query(NSID.getSaved, { filter, cursor, limit })
  }

  createBookmark({ subject }: { subject: AtUri }): Promise<Bookmark> {
    return this.writeBookmark(NSID.createBookmark, { subject })
  }

  deleteBookmark({ subject, saveVersion }: Bookmark): Promise<Bookmark> {
    return this.writeBookmark(NSID.deleteBookmark, { subject, saveVersion })
  }

  private async writeBookmark(
    nsid: typeof NSID.createBookmark | typeof NSID.deleteBookmark,
    input: { subject: AtUri; saveVersion?: string },
  ): Promise<Bookmark> {
    let result: Bookmark
    try {
      result = await this.xrpc.procedure(nsid, input)
    } catch (error) {
      // A lost response cannot tell us whether the provider committed the write.
      if (
        error instanceof XrpcError &&
        error.status !== 408 &&
        ((error.status >= 400 && error.status < 500) ||
          error.errorName === 'TemporarilyUnavailable' ||
          error.errorName === 'OutcomeUnknown')
      )
        throw error
      throw new XrpcError(
        error instanceof XrpcError ? error.status : 0,
        'OutcomeUnknown',
        'Bookmark write unconfirmed',
        undefined,
        nsid,
      )
    }
    if (
      result?.subject !== input.subject ||
      typeof result.saveVersion !== 'string' ||
      !result.saveVersion ||
      result.saveVersion.length > 4096 ||
      (nsid === NSID.deleteBookmark && result.saveVersion !== input.saveVersion)
    ) {
      throw new XrpcError(
        200,
        'OutcomeUnknown',
        'Invalid bookmark confirmation',
        undefined,
        nsid,
      )
    }
    return result
  }

  blockUser(input: BlockUserInput): Promise<void> {
    return this.xrpc.procedure(NSID.blockUser, input)
  }

  getBlockedUsers(
    params?: GetBlockedUsersParams,
  ): Promise<GetBlockedUsersResponse> {
    return this.xrpc.query(NSID.getBlockedUsers, params)
  }

  unblockUser(input: BlockUserInput): Promise<void> {
    return this.xrpc.procedure(NSID.unblockUser, input)
  }

  // Community
  getCommunity(params: GetCommunityParams): Promise<CommunityViewDetailed> {
    return this.xrpc.query(NSID.getCommunity, params)
  }

  listCommunities(
    params?: ListCommunitiesParams,
  ): Promise<ListCommunitiesResponse> {
    return this.xrpc.query(NSID.listCommunities, params)
  }

  searchPosts(params: ContentSearchParams): Promise<FeedResponse> {
    return this.content(NSID.searchPosts, params)
  }

  searchComments(params: ContentSearchParams): Promise<SearchCommentsResponse> {
    return this.content(NSID.searchComments, params)
  }

  searchActors(params: SearchParams): Promise<SearchActorsResponse> {
    return this.xrpc.query(NSID.searchActors, params)
  }

  searchCommunities(
    params: SearchCommunitiesParams,
  ): Promise<SearchCommunitiesResponse> {
    return this.xrpc.query(NSID.searchCommunities, params)
  }

  createCommunity(
    input: CreateCommunityInput,
  ): Promise<CreateCommunityResponse> {
    return this.xrpc.procedure(NSID.createCommunity, input)
  }

  getCreationAllowance(): Promise<CreationAllowance> {
    return this.xrpc.query(NSID.getCreationAllowance)
  }

  checkHandleAvailability(
    params: CheckHandleAvailabilityParams,
  ): Promise<HandleAvailability> {
    return this.xrpc.query(NSID.checkHandleAvailability, params)
  }

  updateCommunity(input: UpdateCommunityInput): Promise<UpdateCommunityOutput> {
    return this.xrpc.procedure(NSID.updateCommunity, input)
  }

  subscribe(input: SubscribeCommunityInput): Promise<SubscribeCommunityOutput> {
    return this.xrpc.procedure(NSID.subscribe, input)
  }

  unsubscribe(input: UnsubscribeCommunityInput): Promise<void> {
    return this.xrpc.procedure(NSID.unsubscribe, input)
  }

  blockCommunity(input: BlockCommunityInput): Promise<void> {
    return this.xrpc.procedure(NSID.blockCommunity, input)
  }

  unblockCommunity(input: BlockCommunityInput): Promise<void> {
    return this.xrpc.procedure(NSID.unblockCommunity, input)
  }

  getBlockedCommunities(
    params?: GetBlockedCommunitiesParams,
  ): Promise<GetBlockedCommunitiesResponse> {
    return this.xrpc.query(NSID.getBlockedCommunities, params)
  }

  // Posts
  createPost(input: CreatePostInput): Promise<CreatePostOutput> {
    return this.xrpc.procedure(NSID.createPost, input)
  }

  // Media
  /** Uploads raw image bytes; gives up after 120 s or when `signal` aborts. */
  uploadImage(
    file: Blob,
    contentType: string,
    options?: { signal?: AbortSignal },
  ): Promise<UploadImageOutput> {
    return this.xrpc.procedureRaw(NSID.uploadImage, file, contentType, {
      signal: options?.signal,
      timeoutMs: UPLOAD_IMAGE_TIMEOUT_MS,
    })
  }

  deletePost(input: { uri: AtUri }): Promise<void> {
    return this.xrpc.procedure(NSID.deletePost, input)
  }

  // The wired endpoint is batch (1–25 URIs); `posts` mirrors `uris` order 1:1.
  getPosts(params: GetPostsParams): Promise<GetPostsResponse> {
    return this.content(NSID.getPost, params)
  }

  // Single-URI convenience wrapper over the batch endpoint.
  // Contract: 1 URI in ⇒ exactly 1 element out. A short/empty array (or a
  // non-array `posts`) is a backend contract violation, not a "removed" post,
  // so we throw rather than silently returning undefined.
  async getPost(uri: AtUri): Promise<PostViewUnion> {
    const { posts } = await this.getPosts({ uris: [uri] })
    if (!Array.isArray(posts)) {
      throw new Error(
        `getPost(${uri}): batch endpoint returned a non-array posts field, expected exactly 1`,
      )
    }
    if (posts.length === 0) {
      throw new Error(
        `getPost(${uri}): batch endpoint returned 0 posts, expected exactly 1`,
      )
    }
    return posts[0]
  }

  // Moderation
  // Submits a report for admin review. Requires authentication; the backend
  // rate-limits this endpoint to 10 reports per minute per user.
  submitReport(input: SubmitReportInput): Promise<SubmitReportOutput> {
    return this.xrpc.procedure(NSID.submitReport, input)
  }

  getSubjectState(
    params: GetSubjectStateParams,
  ): Promise<GetSubjectStateOutput> {
    return this.xrpc.query(NSID.getSubjectState, params)
  }

  restoreContent(
    input: RestoreContentInput,
  ): Promise<ModerationMutationResult> {
    return this.xrpc.procedure(NSID.restoreContent, input)
  }

  removeContent(input: RemoveContentInput): Promise<ModerationMutationResult> {
    return this.xrpc.procedure(NSID.removeContent, input)
  }

  getCommunityState(
    params: GetCommunityStateParams,
  ): Promise<CommunityModerationState> {
    return this.xrpc.query(NSID.getCommunityState, params)
  }

  removeComment(
    input: CommunityRemoveCommentInput,
  ): Promise<CommunityContentMutationOutput> {
    return this.xrpc.procedure(NSID.removeComment, input)
  }

  restoreComment(
    input: CommunityRestoreCommentInput,
  ): Promise<CommunityContentMutationOutput> {
    return this.xrpc.procedure(NSID.restoreComment, input)
  }

  removePost(
    input: CommunityRemovePostInput,
  ): Promise<CommunityContentMutationOutput> {
    return this.xrpc.procedure(NSID.removePost, input)
  }

  restorePost(
    input: CommunityRestorePostInput,
  ): Promise<CommunityContentMutationOutput> {
    return this.xrpc.procedure(NSID.restorePost, input)
  }

  banAccount(
    input: CommunityBanAccountInput,
  ): Promise<CommunityContentMutationOutput> {
    return this.xrpc.procedure(NSID.banAccount, input)
  }

  unbanAccount(
    input: CommunityUnbanAccountInput,
  ): Promise<CommunityContentMutationOutput> {
    return this.xrpc.procedure(NSID.unbanAccount, input)
  }

  removeModerator(
    input: CommunityRemoveModeratorInput,
  ): Promise<CommunityRosterMutationOutput> {
    return this.xrpc.procedure(NSID.removeModerator, input)
  }

  resignModerator(
    input: CommunityResignModeratorInput,
  ): Promise<CommunityRosterMutationOutput> {
    return this.xrpc.procedure(NSID.resignModerator, input)
  }

  inviteModerator(
    input: CommunityInvitationInput,
  ): Promise<CommunityInvitationOutput> {
    return this.xrpc.procedure(NSID.inviteModerator, input)
  }

  offerOwnership(
    input: CommunityInvitationInput,
  ): Promise<CommunityInvitationOutput> {
    return this.xrpc.procedure(NSID.offerOwnership, input)
  }

  listInvitations(params: {
    community: DID
  }): Promise<CommunityListInvitationsOutput> {
    return this.xrpc.query(NSID.listInvitations, params)
  }

  listViewerInvitations(): Promise<ListViewerInvitationsOutput> {
    return this.xrpc.query(NSID.listViewerInvitations)
  }

  acceptInvitation(
    input: CommunityInvitationAnswerInput,
  ): Promise<CommunityRosterMutationOutput> {
    return this.xrpc.procedure(NSID.acceptInvitation, input)
  }

  declineInvitation(
    input: CommunityInvitationAnswerInput,
  ): Promise<DeclineInvitationOutput> {
    return this.xrpc.procedure(NSID.declineInvitation, input)
  }

  listBans(params: ListBansParams): Promise<ListBansOutput> {
    return this.xrpc.query(NSID.listBans, params)
  }

  listReports(params: ListReportsParams): Promise<ListReportsOutput> {
    return this.xrpc.query(NSID.listReports, params)
  }

  dismissReports(input: DismissReportsInput): Promise<DismissReportsOutput> {
    return this.xrpc.procedure(NSID.dismissReports, input)
  }

  labelCommunityContent(
    input: LabelCommunityContentInput,
  ): Promise<CommunityContentMutationOutput> {
    return this.xrpc.procedure(NSID.labelCommunityContent, input)
  }

  retractCommunityContentLabel(
    input: RetractCommunityContentLabelInput,
  ): Promise<CommunityContentMutationOutput> {
    return this.xrpc.procedure(NSID.retractCommunityContentLabel, input)
  }

  denyCommunityAppeal(
    input: DenyCommunityAppealInput,
  ): Promise<DenyCommunityAppealOutput> {
    return this.xrpc.procedure(NSID.denyCommunityAppeal, input)
  }

  appealCommunityContentLabel(
    input: AppealCommunityContentLabelInput,
  ): Promise<AppealCommunityContentLabelOutput> {
    return this.xrpc.procedure(NSID.appealCommunityContentLabel, input)
  }

  createReport(input: CreateReportInput): Promise<CreateReportOutput> {
    return this.xrpc.procedure(NSID.createReport, input)
  }

  labelContent(input: LabelContentInput): Promise<ModerationMutationResult> {
    return this.xrpc.procedure(NSID.labelContent, input)
  }

  listAppeals(params?: ListAppealsParams): Promise<ListAppealsOutput> {
    return this.xrpc.query(NSID.listAppeals, params)
  }

  denyAppeal(input: DenyAppealInput): Promise<DenyAppealOutput> {
    return this.xrpc.procedure(NSID.denyAppeal, input)
  }

  retractContentLabel(
    input: RetractContentLabelInput,
  ): Promise<ModerationMutationResult> {
    return this.xrpc.procedure(NSID.retractContentLabel, input)
  }

  listActions(params: ListActionsParams): Promise<ListActionsOutput> {
    return this.xrpc.query(NSID.listActions, params)
  }

  listAdminActions(
    params: ListAdminActionsParams,
  ): Promise<ListAdminActionsOutput> {
    return this.xrpc.query(NSID.listAdminActions, params)
  }

  listServerBans(): Promise<{ bans: ServerTarget[] }> {
    return this.xrpc.query(NSID.listServerBans)
  }

  previewServerBan(
    params:
      { hostname: string; actor?: never } | { actor: string; hostname?: never },
  ): Promise<ServerBanPreview> {
    return this.xrpc.query(NSID.previewServerBan, params)
  }

  banServer(
    input: ServerTarget & { reason: ModerationReason },
  ): Promise<{ outcome: 'applied' | 'unchanged' }> {
    return this.xrpc.procedure(NSID.banServer, input)
  }

  unbanServer(
    input: ServerTarget,
  ): Promise<{ outcome: 'applied' | 'unchanged' }> {
    return this.xrpc.procedure(NSID.unbanServer, input)
  }

  // Notifications
  getNotificationPreferences(): Promise<NotificationPreferences> {
    return this.xrpc.query(NSID.getNotificationPreferences)
  }

  // Changes only the switches present in `input`; returns the full stored set.
  putNotificationPreferences(
    input: PutNotificationPreferencesInput,
  ): Promise<NotificationPreferences> {
    return this.xrpc.procedure(NSID.putNotificationPreferences, input)
  }

  getUnreadNotificationCount(): Promise<UnreadNotificationCount> {
    return this.xrpc.query(NSID.getUnreadNotificationCount)
  }

  listNotifications(params: {
    limit?: number
    cursor?: string
  }): Promise<ListNotificationsResponse> {
    return this.xrpc.query(NSID.listNotifications, params)
  }

  updateNotificationsSeen(input: { seenAt: string }): Promise<unknown> {
    return this.xrpc.procedure(NSID.updateNotificationsSeen, input)
  }
}
