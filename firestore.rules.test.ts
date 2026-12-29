/**
 * Security Assertion Spec for FUN AI Firestore Rules (Dirty Dozen TDD).
 * Run with @firebase/rules-unit-testing against the Firestore Emulator when testing locally.
 */
export interface DirtyDozenCase {
  id: number;
  name: string;
  actor: { uid: string; emailVerified: boolean };
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_CASES: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Cross-user profile read',
    actor: { uid: 'userB', emailVerified: true },
    operation: 'get',
    path: 'users/userA',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Unverified email write',
    actor: { uid: 'userA', emailVerified: false },
    operation: 'create',
    path: 'users/userA',
    payload: { uid: 'userA', displayName: 'Test', email: 'test@example.com', photoURL: '' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Shadow field on user profile',
    actor: { uid: 'userA', emailVerified: true },
    operation: 'create',
    path: 'users/userA',
    payload: { uid: 'userA', displayName: 'Test', email: 'test@example.com', photoURL: '', isAdmin: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Identity spoofing on conversation',
    actor: { uid: 'userA', emailVerified: true },
    operation: 'create',
    path: 'users/userA/conversations/conv1',
    payload: { userId: 'userB', title: 'Spoof', mode: 'chat', personality: 'friendly', lastMessagePreview: '', messageCount: 0 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Oversized conversation ID',
    actor: { uid: 'userA', emailVerified: true },
    operation: 'create',
    path: `users/userA/conversations/${'a'.repeat(150)}`,
    payload: { userId: 'userA', title: 'Big ID', mode: 'chat', personality: 'friendly', lastMessagePreview: '', messageCount: 0 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Spoofed timestamp on memory',
    actor: { uid: 'userA', emailVerified: true },
    operation: 'create',
    path: 'users/userA/memories/mem1',
    payload: { userId: 'userA', category: 'fact', content: 'Likes coffee', source: 'user', sensitive: false, createdAt: '2020-01-01T00:00:00Z' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Orphaned message without parent conversation',
    actor: { uid: 'userA', emailVerified: true },
    operation: 'create',
    path: 'users/userA/conversations/nonexistent/messages/msg1',
    payload: { userId: 'userA', conversationId: 'nonexistent', role: 'user', content: 'Hi', mode: 'chat', model: 'gemini-helium' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Cross-user list scraping on memories',
    actor: { uid: 'userB', emailVerified: true },
    operation: 'list',
    path: 'users/userA/memories',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Value poisoning on conversation title update',
    actor: { uid: 'userA', emailVerified: true },
    operation: 'update',
    path: 'users/userA/conversations/conv1',
    payload: { title: 'x'.repeat(500) },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Immutable owner mutation on message update',
    actor: { uid: 'userA', emailVerified: true },
    operation: 'update',
    path: 'users/userA/conversations/conv1/messages/msg1',
    payload: { userId: 'userB', content: 'Hacked' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Oversized memory content',
    actor: { uid: 'userA', emailVerified: true },
    operation: 'create',
    path: 'users/userA/memories/mem2',
    payload: { userId: 'userA', category: 'fact', content: 'z'.repeat(600), source: 'user', sensitive: false },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Unbounded sources array on message',
    actor: { uid: 'userA', emailVerified: true },
    operation: 'create',
    path: 'users/userA/conversations/conv1/messages/msg2',
    payload: {
      userId: 'userA',
      conversationId: 'conv1',
      role: 'assistant',
      content: 'Grounded',
      mode: 'search',
      model: 'gemini-helium',
      sources: Array.from({ length: 25 }, (_, i) => ({ url: `https://example.com/${i}`, title: `Source ${i}` })),
    },
    expected: 'PERMISSION_DENIED',
  },
];
