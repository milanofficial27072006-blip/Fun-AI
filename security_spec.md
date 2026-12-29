# FUN AI — Security Specification (Payload-First TDD)

## 1. Data Invariants
1. **Strict Owner Isolation (PII & Private Data)**: Every document under `/users/{userId}/...` belongs solely to the authenticated, email-verified user whose `request.auth.uid == userId`. No user can read, list, create, update, or delete another user's profile, settings, conversations, messages, or memories.
2. **Master Gate Sync**: Every subcollection document (`settings`, `conversations`, `messages`, `memories`) verifies that its parent `/users/{userId}` document exists (and for `messages`, its parent conversation exists) and that the caller owns `userId`.
3. **Immutable Ownership & Timestamps**: `uid`, `userId`, `conversationId`, and `createdAt` cannot be modified after creation. All `createdAt` and `updatedAt` fields must equal `request.time`.
4. **No Shadow Fields or Oversized Strings**: Every `create` verifies exact required and allowed keys via `hasAll` and `hasOnly`. Every `update` verifies exact mutable fields via `affectedKeys().hasOnly(...)` AND re-runs `isValid[Entity](incoming())`. Every string is strictly bounded.
5. **No Binary Blobs in Firestore**: `attachments` stores metadata only (filename, mimeType, size bytes) capped at 5 items. Never base64 file payloads.
6. **Path ID Hardening**: All document IDs (`userId`, `settingId`, `conversationId`, `messageId`, `memoryId`) must match `^[a-zA-Z0-9_\-]+$` with length `<= 128`.

## 2. Dirty Dozen Adversarial Payloads (Must All Return `PERMISSION_DENIED`)
1. **Cross-user profile read**: User B attempts `get /users/userA`.
2. **Unverified email write**: User with `email_verified: false` attempts `create /users/userA`.
3. **Shadow field on user profile**: User A creates `/users/userA` with extra key `isAdmin: true`.
4. **Identity spoofing on conversation**: User A creates `/users/userA/conversations/conv1` with `userId: "userB"`.
5. **Oversized conversation ID**: User A creates `/users/userA/conversations/<150-char-id>`.
6. **Spoofed timestamp on memory**: User A creates `/users/userA/memories/mem1` with client-supplied `createdAt: 2020-01-01`.
7. **Orphaned message**: User A creates `/users/userA/conversations/nonexistent/messages/msg1`.
8. **Cross-user list scraping**: User B attempts `list /users/userA/memories`.
9. **Value poisoning on update**: User A updates conversation `title` with a 500-character string or boolean.
10. **Immutable owner mutation**: User A updates message changing `userId` or `conversationId`.
11. **Oversized memory array/content**: User A creates memory with `content` > 500 chars.
12. **Unbounded sources array**: User A creates assistant message with 25 items in `sources` (max is 20).

## 3. Test Runner
See `firestore.rules.test.ts` for the conceptual security assertion specification verifying all 12 adversarial payloads are rejected.
