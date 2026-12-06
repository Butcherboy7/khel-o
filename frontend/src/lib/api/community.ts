import { apiClient, call } from './client';
import { adSource, getDeviceId } from '@/lib/communityJoin';

/** Community page: weekly post, polls, members-only code, suggestions.
 *  No login needed: one phone is one id (see lib/communityJoin.ts).
 *  See backend app/api/v1/community.py. "Member" = tapped Join. */

export interface PollOption {
  label: string;
  votes: number;
  percent: number;
}

export interface CommunityPoll {
  id: string;
  question: string;
  options: PollOption[];
  total: number;
  closesAt: string | null;
  closed: boolean;
  myVote: number | null;
  hasCode: boolean;
  codeNote: string | null;
  /** Only present for people who tapped Join. */
  code: string | null;
}

export interface ClosedPoll {
  question: string;
  winner: string;
  votes: number;
}

export interface CommunityPost {
  id: string;
  headline: string;
  line: string | null;
  imageUrl: string | null;
  buttonLabel: string | null;
  buttonUrl: string | null;
  createdAt: string;
  pinned?: boolean;
}

export interface CommunitySettings {
  kicker: string;
  headline: string;
  line: string;
  joinLabel: string;
  tabs: ('week' | 'vote' | 'next' | 'photos')[];
  showMembersCode: boolean;
  showHappeningNow: boolean;
  showRecap: boolean;
  showMemberCount: boolean;
}

export const DEFAULT_SETTINGS: CommunitySettings = {
  kicker: 'KHEL-O Community · Hyderabad',
  headline: 'Be there when it drops.',
  line: 'Drops, challenges and café news land in our WhatsApp group first.',
  joinLabel: 'Join the community · free',
  tabs: ['week', 'vote', 'next', 'photos'],
  showMembersCode: true,
  showHappeningNow: true,
  showRecap: true,
  showMemberCount: true,
};

export interface ThisWeek {
  seen?: string | null;
  poll: CommunityPoll | null;
  closedPolls: ClosedPoll[];
  post: CommunityPost | null;
  earlierPosts?: CommunityPost[];
  photos?: { url: string; caption: string | null }[];
  heroUrl?: string | null;
  settings?: CommunitySettings;
  isMember: boolean;
  members: number;
  contributors: string[];
}

export async function getThisWeek(): Promise<ThisWeek> {
  return call(() => apiClient.get('/api/v1/community/this-week', { params: { deviceId: getDeviceId() } }));
}

export async function markSeen(seen: string): Promise<{ seen: string }> {
  return call(() => apiClient.post('/api/v1/community/seen', { seen }));
}

export async function markJoined(): Promise<{ isMember: boolean }> {
  return call(() => apiClient.post('/api/v1/community/joined'));
}

export async function voteInPoll(pollId: string, optionIndex: number): Promise<{ myVote: number }> {
  return call(() => apiClient.post(`/api/v1/community/polls/${pollId}/vote`, { optionIndex, deviceId: getDeviceId() }));
}

export async function removeVote(pollId: string): Promise<{ myVote: null }> {
  return call(() => apiClient.delete(`/api/v1/community/polls/${pollId}/vote`));
}

export interface ContributionBody {
  kind: 'cafe' | 'photos';
  title: string;
  detail?: string;
  showName: boolean;
  name?: string;
  contact?: string;
}

export async function sendContribution(body: ContributionBody): Promise<{ ok: boolean }> {
  return call(() => apiClient.post('/api/v1/community/contributions', { ...body, deviceId: getDeviceId() }));
}

/** An optional email and/or number, left after joining. Promotions only with the ticked box. */
export async function leaveContact(body: { email?: string; phone?: string; marketingOk: boolean }): Promise<{ ok: boolean }> {
  return call(() => apiClient.post('/api/v1/community/lead', { ...body, deviceId: getDeviceId(), source: adSource() }));
}
