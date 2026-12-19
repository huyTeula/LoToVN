# Security Specification — Lô Tô Phố Hội (Firestore)

## 1. Data Invariants
1. **No PII stored**: Room and player documents store only session display names, preset avatar IDs, room configuration, flat ticket cells, and called numbers. Emails, phones, and plaintext passwords are never stored (optional room passwords are stored only as a SHA-256 hex hash).
2. **Room code format**: Document IDs in `/rooms/{roomCode}` must match `^[A-Z0-9]{4,10}$` and equal `data.code`.
3. **Host ownership**: On room creation, `data.hostId == request.auth.uid`, and `code`, `hostId`, `hostName`, `createdAt`, `isPublic`, `hasPassword`, `passwordHash`, `maxPlayers`, `callSpeed`, `callMode`, and `kickOnFalseKinh` are immutable afterwards.
4. **Master Gate on players**: A document in `/rooms/{roomCode}/players/{playerId}` can only be created or read when its parent `/rooms/{roomCode}` exists.
5. **Identity integrity on players**: Non-bot players must have `playerId == request.auth.uid` and `data.userId == request.auth.uid`. Bot players (`isBot == true`) may only be created, updated, or deleted by the room host.
6. **Public list boundary**: `allow list` on `/rooms` enforces `resource.data.isPublic == true`. Private rooms cannot be enumerated.
7. **Terminal state locking**: When `status == 'finished'`, players cannot join/eliminate/call numbers. Only the room host can reset a finished room back to `'waiting'` for a new round.
8. **Strict timestamps**: `createdAt`, `joinedAt`, and `updatedAt` must equal `request.time`.

## 2. The "Dirty Dozen" Attack Payloads (All Must Fail with PERMISSION_DENIED)
1. **Shadow field on room create**: `{ ...validRoom, isAdmin: true }` → rejected by `hasOnly`.
2. **Spoofed hostId on room create**: `{ ...validRoom, hostId: "other_uid" }` → rejected by `data.hostId == request.auth.uid`.
3. **Invalid room code ID poisoning**: `/rooms/bad-code-with-100-chars-and-symbols!!!` → rejected by `isValidRoomCode`.
4. **Client-forged createdAt timestamp**: `{ ...validRoom, createdAt: "2020-01-01T00:00:00Z" }` → rejected by `createdAt == request.time`.
5. **List private rooms query**: `getDocs(collection(db, "rooms"))` without `where("isPublic", "==", true)` → rejected by `allow list`.
6. **Oversized calledNumbers array**: `{ ...validRoom, calledNumbers: [1..95] }` → rejected by `size() <= 90`.
7. **Non-host calling a number**: update `calledNumbers` where `request.auth.uid != existing().hostId` → rejected by `isHost`.
8. **Non-host closing/deleting a room**: `deleteDoc(doc(db, "rooms", code))` by a regular player → rejected by `isHost`.
9. **Player spoofing another player doc**: create `/rooms/ABC12/players/other_uid` with `isBot: false` → rejected by `playerId == request.auth.uid`.
10. **Player creating a fake bot**: create `/rooms/ABC12/players/bot_1` with `isBot: true` as non-host → rejected by host check.
11. **Mutating finished match calledNumbers**: update `calledNumbers` while `existing().status == 'finished'` → rejected by terminal state lock.
12. **Unauthenticated write**: create/update/delete room or player with `request.auth == null` → rejected by `isSignedIn()`.
