/**
 * @file databaseRules.rules.test.ts
 * @description Runtime tests of the Realtime Database security rules (`database.rules.json`),
 *              evaluated by the Firebase database emulator through `@firebase/rules-unit-testing`.
 *
 *              Run with `npm run test:rules` only (`firebase emulators:exec --only database`,
 *              `jest.rules.config.js`): the main suite ignores `*.rules.test.ts` because it has no
 *              emulator. The structural twin of this suite is `databaseRules.test.ts`; the
 *              reasoning behind each grant is in `database.rules.README.md` (ADR-017, ADR-018,
 *              ADR-019).
 *
 *              The writes below mirror the adapters: `createSharedSession` (multi-path update of
 *              `meta` + one path per member), `joinSharedSession`, `updateMidpoint`,
 *              `publishLocation` (the position first, then onDisconnect armed), `removeMember`,
 *              `leaveSession` and the owner's `endSession`.
 *
 *              [ADDED] `memberUids` index (ADR-019): `joinSharedSession` and `removeMember` write
 *              the member node and its `memberUids/<uid>` entry in one multi-path update; the
 *              midpoint is open to the owner and to an indexed member only, and `meta` is
 *              rewritten by its owner only. The two known gaps of the previous lot are now
 *              `assertFails`. [ADDED] `indexMember` writes the entry alone for a member already
 *              present, and is refused on a deleted session.
 *
 * @module services/infra/realtime/databaseRules.rules.test
 */

import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import rulesFile from '../../../../database.rules.json';

/** `demo-` project: the emulator runs fully offline, no real Firebase project involved. */
const PROJECT_ID = 'demo-mivro';

const SESSION_ID = 'session-1';
const OWNER_UID = 'owner-uid';
const GUEST_UID = 'guest-uid';
const STRANGER_UID = 'stranger-uid';
const OWNER_MEMBER_ID = 'member-owner';
const FRIEND_MEMBER_ID = 'member-friend';
const GUEST_MEMBER_ID = 'member-guest';

const CREATED_AT = 1_700_000_000_000;
const EXPIRES_AT = CREATED_AT + 24 * 60 * 60 * 1000;
const PARIS = { latitude: 48.8566, longitude: 2.3522 };
const LYON = { latitude: 45.764, longitude: 4.8357 };
const RADIUS_METERS = 1500;
const OUT_OF_RANGE_LATITUDE = 91;
const OUT_OF_RANGE_HEADING = 361;

/** RTDB server timestamp placeholder, as written by `serverTimestamp()`. */
const SERVER_TIMESTAMP = { '.sv': 'timestamp' };

const sessionPath = `sessions/${SESSION_ID}`;
const metaPath = `${sessionPath}/meta`;
const memberPath = (memberId: string): string => `${sessionPath}/members/${memberId}`;
const participantPath = (uid: string): string => `${sessionPath}/participants/${uid}`;
const memberUidPath = (uid: string): string => `${sessionPath}/memberUids/${uid}`;

const meta = {
  createdAt: CREATED_AT,
  expiresAt: EXPIRES_AT,
  ownerType: 'guest',
  status: 'open',
  ownerUid: OWNER_UID,
};

/**
 * Builds a member node as serialized by the adapter.
 *
 * @param uid - Uid stamped on the node
 * @param displayName - Member display name
 * @returns The member node
 */
const memberNode = (uid: string, displayName: string): Record<string, unknown> => ({
  uid,
  displayName,
  avatarId: 'avatar-1',
  startLocation: { ...PARIS, formattedAddress: 'Paris, France' },
});

/**
 * Builds a participant node as published by `publishLocation`.
 *
 * @param uid - Uid stamped on the node
 * @returns The participant node
 */
const participantNode = (uid: string): Record<string, unknown> => ({
  uid,
  ...LYON,
  speed: 0,
  heading: 90,
  isOnline: true,
  updatedAt: SERVER_TIMESTAMP,
});

/** Session as created by the owner, then joined by the guest who also publishes a position. */
const seededSession = {
  meta: { ...meta, midpoint: PARIS, midpointRadius: RADIUS_METERS },
  members: {
    [OWNER_MEMBER_ID]: memberNode(OWNER_UID, 'Owner'),
    [FRIEND_MEMBER_ID]: memberNode(OWNER_UID, 'Friend'),
    [GUEST_MEMBER_ID]: memberNode(GUEST_UID, 'Guest'),
  },
  // [ADDED] ADR-019: the guest joined through `joinSharedSession`, which indexed its uid. The
  // owner has no entry: its own grant does not need one.
  memberUids: { [GUEST_UID]: GUEST_MEMBER_ID },
  participants: {
    [GUEST_UID]: { ...participantNode(GUEST_UID), updatedAt: CREATED_AT },
  },
};

let testEnv: RulesTestEnvironment;

/**
 * Returns the database seen by a signed-in client.
 *
 * @param uid - Anonymous uid of the client
 * @returns The client's database handle
 */
const dbAs = (uid: string) => testEnv.authenticatedContext(uid).database();

/** Writes the seeded session with the rules disabled. */
const seed = async (): Promise<void> => {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    await context.database().ref(sessionPath).set(seededSession);
  });
};

beforeAll(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    database: { rules: JSON.stringify(rulesFile) },
  });
});

beforeEach(async () => {
  await testEnv.clearDatabase();
});

afterAll(async () => {
  await testEnv.cleanup();
});

describe('database.rules.json — outside a session', () => {
  it('refuses reads and writes from a client that is not signed in', async () => {
    await seed();
    const db = testEnv.unauthenticatedContext().database();

    await assertFails(db.ref(sessionPath).get());
    await assertFails(db.ref(memberPath('anyone')).set(memberNode('anyone', 'Anyone')));
  });

  it('refuses reading the root and writing outside `sessions`', async () => {
    const db = dbAs(STRANGER_UID);

    await assertFails(db.ref('/').get());
    await assertFails(db.ref('other/node').set(true));
  });

  it('lets any signed-in client read a session', async () => {
    await seed();

    await assertSucceeds(dbAs(STRANGER_UID).ref(sessionPath).get());
  });
});

describe('database.rules.json — session creation', () => {
  it('accepts the multi-path write of `createSharedSession`', async () => {
    await assertSucceeds(
      dbAs(OWNER_UID)
        .ref(sessionPath)
        .update({
          meta,
          [`members/${OWNER_MEMBER_ID}`]: memberNode(OWNER_UID, 'Owner'),
          [`members/${FRIEND_MEMBER_ID}`]: memberNode(OWNER_UID, 'Friend'),
        }),
    );
  });

  it('refuses writing the whole session node at once (no create grant at session level)', async () => {
    await assertFails(dbAs(OWNER_UID).ref(sessionPath).set({ meta }));
  });

  it('refuses a `meta.ownerUid` that is not the writer', async () => {
    await assertFails(
      dbAs(STRANGER_UID)
        .ref(metaPath)
        .set({ ...meta, ownerUid: OWNER_UID }),
    );
  });

  it('refuses a `meta` missing a required field', async () => {
    const { status: _status, ...withoutStatus } = meta;

    await assertFails(dbAs(OWNER_UID).ref(metaPath).set(withoutStatus));
  });

  it('refuses an unknown `ownerType` or `status`', async () => {
    const db = dbAs(OWNER_UID);

    await assertFails(db.ref(metaPath).set({ ...meta, ownerType: 'admin' }));
    await assertFails(db.ref(metaPath).set({ ...meta, status: 'paused' }));
  });

  // The session-level key is refused by `.write` (no rule grants it), before `$other` is reached;
  // the `meta` one is refused by its `$other` validation.
  it('refuses unknown keys under the session (no write grant) and under `meta` (`$other`)', async () => {
    const db = dbAs(OWNER_UID);

    await assertFails(db.ref(`${sessionPath}/extra`).set(true));
    await assertFails(db.ref(metaPath).set({ ...meta, extra: true }));
  });
});

describe('database.rules.json — meta after creation', () => {
  it.each([
    ['ownerUid', STRANGER_UID],
    ['createdAt', CREATED_AT + 1],
    ['expiresAt', EXPIRES_AT + 1],
    ['ownerType', 'account'],
    ['status', 'closed'],
  ])('keeps `meta.%s` immutable, even for the owner', async (field, value) => {
    await seed();

    await assertFails(
      dbAs(OWNER_UID)
        .ref(metaPath)
        .update({ [field]: value }),
    );
  });

  it('accepts the `updateMidpoint` write of a member', async () => {
    await seed();

    await assertSucceeds(
      dbAs(GUEST_UID).ref(metaPath).update({ midpoint: LYON, midpointRadius: RADIUS_METERS }),
    );
  });

  it('refuses a malformed midpoint or a negative radius', async () => {
    await seed();
    const db = dbAs(GUEST_UID);

    await assertFails(db.ref(metaPath).update({ midpoint: { latitude: LYON.latitude } }));
    await assertFails(
      db.ref(metaPath).update({ midpoint: { ...LYON, latitude: OUT_OF_RANGE_LATITUDE } }),
    );
    await assertFails(db.ref(metaPath).update({ midpoint: { ...LYON, altitude: 0 } }));
    await assertFails(db.ref(metaPath).update({ midpointRadius: -1 }));
  });

  // [MODIFIED] Former known gap, closed by the `memberUids` index (ADR-019).
  it('refuses the midpoint to a signed-in stranger', async () => {
    await seed();
    const db = dbAs(STRANGER_UID);

    await assertFails(db.ref(metaPath).update({ midpoint: LYON, midpointRadius: RADIUS_METERS }));
    await assertFails(db.ref(metaPath).update({ midpointRadius: RADIUS_METERS }));
  });

  // [ADDED] ADR-019 — the owner's grant does not depend on the index.
  it('accepts the `updateMidpoint` write of the owner', async () => {
    await seed();

    await assertSucceeds(
      dbAs(OWNER_UID).ref(metaPath).update({ midpoint: LYON, midpointRadius: RADIUS_METERS }),
    );
  });

  it('refuses the midpoint to a member whose uid is not indexed', async () => {
    await seed();
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await context
        .database()
        .ref(memberPath('member-unindexed'))
        .set(memberNode(STRANGER_UID, 'Unindexed'));
    });

    await assertFails(
      dbAs(STRANGER_UID).ref(metaPath).update({ midpoint: LYON, midpointRadius: RADIUS_METERS }),
    );
  });

  // The index entry alone is not enough: the member node it names must still carry the uid.
  it('refuses the midpoint to a member removed while its index entry remains', async () => {
    await seed();
    await assertSucceeds(dbAs(OWNER_UID).ref(memberPath(GUEST_MEMBER_ID)).remove());

    await assertFails(
      dbAs(GUEST_UID).ref(metaPath).update({ midpoint: LYON, midpointRadius: RADIUS_METERS }),
    );
  });

  it('refuses deleting `meta` alone, even for the owner', async () => {
    await seed();

    await assertFails(dbAs(OWNER_UID).ref(metaPath).remove());
  });
});

describe('database.rules.json — session deletion (`endSession`)', () => {
  it('lets the owner delete the whole session', async () => {
    await seed();

    await assertSucceeds(dbAs(OWNER_UID).ref(sessionPath).remove());
  });

  it('refuses the deletion to a member who is not the owner, and to a stranger', async () => {
    await seed();

    await assertFails(dbAs(GUEST_UID).ref(sessionPath).remove());
    await assertFails(dbAs(STRANGER_UID).ref(sessionPath).remove());
  });
});

describe('database.rules.json — members', () => {
  // [MODIFIED] ADR-019 — the member node and its index entry, in one multi-path update.
  it('accepts the `joinSharedSession` write, then the midpoint of the member it indexed', async () => {
    await seed();
    const db = dbAs(STRANGER_UID);

    await assertSucceeds(
      db.ref(sessionPath).update({
        'members/member-new': memberNode(STRANGER_UID, 'New'),
        [`memberUids/${STRANGER_UID}`]: 'member-new',
      }),
    );
    await assertSucceeds(
      db.ref(metaPath).update({ midpoint: LYON, midpointRadius: RADIUS_METERS }),
    );
  });

  it('refuses a new member node stamped with another uid', async () => {
    await seed();

    await assertFails(
      dbAs(STRANGER_UID).ref(memberPath('member-new')).update(memberNode(GUEST_UID, 'New')),
    );
  });

  it('lets a member edit its own node but never change its `uid`', async () => {
    await seed();
    const db = dbAs(GUEST_UID);

    await assertSucceeds(db.ref(memberPath(GUEST_MEMBER_ID)).update({ displayName: 'Renamed' }));
    await assertFails(db.ref(memberPath(GUEST_MEMBER_ID)).update({ uid: STRANGER_UID }));
  });

  it("refuses editing someone else's member node", async () => {
    await seed();

    await assertFails(
      dbAs(STRANGER_UID).ref(memberPath(GUEST_MEMBER_ID)).update({ displayName: 'Hijacked' }),
    );
  });

  // [MODIFIED] ADR-019 — the member node and the caller's index entry, in one update.
  it('lets a member leave (`removeMember`, guest cancelling its own join)', async () => {
    await seed();

    await assertSucceeds(
      dbAs(GUEST_UID)
        .ref(sessionPath)
        .update({ [`members/${GUEST_MEMBER_ID}`]: null, [`memberUids/${GUEST_UID}`]: null }),
    );
  });

  it("lets the owner remove another user's member node, and the nodes it stamped itself", async () => {
    await seed();
    const db = dbAs(OWNER_UID);

    // GUEST_MEMBER_ID carries the guest's uid: only the owner clause can grant this removal.
    await assertSucceeds(db.ref(memberPath(GUEST_MEMBER_ID)).remove());
    await assertSucceeds(db.ref(memberPath(FRIEND_MEMBER_ID)).remove());
  });

  it('refuses a member erasing its own `uid` (the node must keep it)', async () => {
    await seed();

    await assertFails(dbAs(GUEST_UID).ref(memberPath(GUEST_MEMBER_ID)).update({ uid: null }));
  });

  it('refuses the removal of a member to a stranger', async () => {
    await seed();

    await assertFails(dbAs(STRANGER_UID).ref(memberPath(GUEST_MEMBER_ID)).remove());
  });

  it('refuses a malformed member node', async () => {
    await seed();
    const db = dbAs(STRANGER_UID);
    const valid = memberNode(STRANGER_UID, 'New');
    const { uid: _uid, ...withoutUid } = valid;

    // Without `uid`, `.write` already refuses (`newData.uid === auth.uid`), before `.validate`.
    await assertFails(db.ref(memberPath('member-a')).set(withoutUid));
    await assertFails(db.ref(memberPath('member-b')).set({ ...valid, displayName: '' }));
    await assertFails(
      db
        .ref(memberPath('member-c'))
        .set({ ...valid, startLocation: { ...PARIS, formattedAddress: 'Paris', floor: 2 } }),
    );
    await assertFails(
      db.ref(memberPath('member-d')).set({
        ...valid,
        startLocation: { ...PARIS, latitude: OUT_OF_RANGE_LATITUDE, formattedAddress: 'Paris' },
      }),
    );
    await assertFails(db.ref(memberPath('member-e')).set({ ...valid, extra: true }));
  });
});

// [ADDED] ADR-019 — `memberUids/<uid>` = memberId, written with the member node at join time.
describe('database.rules.json — memberUids index', () => {
  it('refuses an index entry that names no member node', async () => {
    await seed();

    await assertFails(dbAs(STRANGER_UID).ref(memberUidPath(STRANGER_UID)).set('member-missing'));
  });

  it('refuses an index entry that names the member node of another uid', async () => {
    await seed();

    await assertFails(dbAs(STRANGER_UID).ref(memberUidPath(STRANGER_UID)).set(GUEST_MEMBER_ID));
  });

  it('refuses writing the index entry of another uid', async () => {
    await seed();

    // The value passes the .validate (member-guest carries GUEST_UID), so only the
    // `$uid === auth.uid` clause of the .write can refuse it.
    await assertFails(dbAs(STRANGER_UID).ref(memberUidPath(GUEST_UID)).set(GUEST_MEMBER_ID));
  });

  it('refuses a malformed index value', async () => {
    await seed();
    const db = dbAs(GUEST_UID);

    await assertFails(db.ref(memberUidPath(GUEST_UID)).set(''));
    await assertFails(db.ref(memberUidPath(GUEST_UID)).set(true));
    // A `/` would let the value reach a node below `members/<memberId>`.
    await assertFails(db.ref(memberUidPath(GUEST_UID)).set(`${GUEST_MEMBER_ID}/uid`));
  });

  it('lets the owner remove an index entry, and its member node with it', async () => {
    await seed();

    await assertSucceeds(
      dbAs(OWNER_UID)
        .ref(sessionPath)
        .update({ [`members/${GUEST_MEMBER_ID}`]: null, [`memberUids/${GUEST_UID}`]: null }),
    );
  });

  it('refuses the removal of an index entry to a stranger', async () => {
    await seed();

    await assertFails(dbAs(STRANGER_UID).ref(memberUidPath(GUEST_UID)).remove());
  });

  // [ADDED] `indexMember` — a guest who joined before the index existed re-joins: the entry is
  // written alone, then its midpoint update passes.
  it('accepts the entry alone for a member already present, then its midpoint', async () => {
    await seed();
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await context.database().ref(memberUidPath(GUEST_UID)).remove();
    });
    const db = dbAs(GUEST_UID);

    await assertSucceeds(
      db.ref(sessionPath).update({ [`memberUids/${GUEST_UID}`]: GUEST_MEMBER_ID }),
    );
    await assertSucceeds(
      db.ref(metaPath).update({ midpoint: LYON, midpointRadius: RADIUS_METERS }),
    );
  });

  // [ADDED] `indexMember` on a session deleted meanwhile: no orphan entry is left.
  it('refuses the entry alone on a deleted session', async () => {
    await seed();
    await assertSucceeds(dbAs(OWNER_UID).ref(sessionPath).remove());

    await assertFails(
      dbAs(GUEST_UID)
        .ref(sessionPath)
        .update({ [`memberUids/${GUEST_UID}`]: GUEST_MEMBER_ID }),
    );
  });
});

describe('database.rules.json — participants (live positions)', () => {
  // `publishLocation` writes the position first, then arms onDisconnect on the node it has just
  // created. The reverse order is refused (case below): every publish failed (J-072).
  it('accepts `publishLocation`: the position first, then onDisconnect armed', async () => {
    await seed();
    const ref = dbAs(STRANGER_UID).ref(participantPath(STRANGER_UID));

    await assertSucceeds(ref.update(participantNode(STRANGER_UID)));
    await assertSucceeds(ref.onDisconnect().update({ isOnline: false, uid: STRANGER_UID }));
  });

  it('refuses publishing a position stamped with another uid', async () => {
    await seed();

    await assertFails(
      dbAs(STRANGER_UID).ref(participantPath(STRANGER_UID)).update(participantNode(GUEST_UID)),
    );
  });

  it("refuses overwriting someone else's position", async () => {
    await seed();

    await assertFails(
      dbAs(STRANGER_UID)
        .ref(participantPath(GUEST_UID))
        .update({ ...LYON }),
    );
  });

  it('refuses out-of-range or unknown participant fields', async () => {
    await seed();
    const ref = dbAs(GUEST_UID).ref(participantPath(GUEST_UID));

    await assertFails(ref.update({ heading: OUT_OF_RANGE_HEADING }));
    await assertFails(ref.update({ speed: -1 }));
    await assertFails(ref.update({ isOnline: 'yes' }));
    await assertFails(ref.update({ altitude: 0 }));
  });

  it('lets a participant leave, and the owner remove any participant', async () => {
    await seed();

    await assertSucceeds(dbAs(GUEST_UID).ref(participantPath(GUEST_UID)).remove());
    await seed();
    await assertSucceeds(dbAs(OWNER_UID).ref(participantPath(GUEST_UID)).remove());
  });

  it('refuses the removal of a participant to a stranger', async () => {
    await seed();

    await assertFails(dbAs(STRANGER_UID).ref(participantPath(GUEST_UID)).remove());
  });

  it('refuses a participant erasing its own `uid` (the node must keep it)', async () => {
    await seed();

    await assertFails(dbAs(GUEST_UID).ref(participantPath(GUEST_UID)).update({ uid: null }));
  });

  // An armed onDisconnect merge is checked when armed, child by child, against the stored data:
  // on a node that does not exist yet, each child is seen without `uid`, so `.write`
  // (`newData.uid === auth.uid` for a new node) refuses it, even when the merge carries `uid`.
  // Found by this suite on 2026-12-03 (J-072): `publishLocation` armed it before its first write.
  it.each([
    ['without `uid`', { isOnline: false }],
    ['even carrying `uid`', { isOnline: false, uid: STRANGER_UID }],
  ])('refuses arming an onDisconnect merge %s on a new node', async (_label, deferred) => {
    await seed();

    await assertFails(
      dbAs(STRANGER_UID).ref(participantPath(STRANGER_UID)).onDisconnect().update(deferred),
    );
  });
});

// Client sequences listed by the TODO.md item "Tests des règles RTDB". Some of them are accepted
// by the rules on purpose and closed by the client instead; they are pinned here as known
// behavior (database.rules.README.md, "Risques restants").
describe('database.rules.json — documented sequences', () => {
  it('accepts the creation on an id where participants already exist without `meta`', async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await context
        .database()
        .ref(participantPath(GUEST_UID))
        .set({ ...participantNode(GUEST_UID), updatedAt: CREATED_AT });
    });

    await assertSucceeds(
      dbAs(OWNER_UID)
        .ref(sessionPath)
        .update({ meta, [`members/${OWNER_MEMBER_ID}`]: memberNode(OWNER_UID, 'Owner') }),
    );
  });

  it('refuses writing the whole node of an existing session, even for the owner', async () => {
    await seed();

    await assertFails(dbAs(OWNER_UID).ref(sessionPath).set(seededSession));
  });

  it('accepts a re-share with the same `meta`, refuses one with new dates', async () => {
    await seed();
    const db = dbAs(OWNER_UID);
    const reshare = (sharedMeta: typeof meta) =>
      db.ref(sessionPath).update({
        meta: sharedMeta,
        [`members/${OWNER_MEMBER_ID}`]: memberNode(OWNER_UID, 'Owner'),
      });

    await assertSucceeds(reshare(meta));
    await assertFails(reshare({ ...meta, createdAt: CREATED_AT + 1, expiresAt: EXPIRES_AT + 1 }));
  });

  // [MODIFIED] Former known gap, closed by ADR-019: writing `meta` replaces the whole node and
  // frozen fields accept an identical value, so an identical `meta` used to erase `midpoint` /
  // `midpointRadius`. An existing `meta` is now rewritten by its owner only, members included.
  it('refuses an identical `meta` rewrite to anyone but the owner', async () => {
    await seed();

    await assertFails(dbAs(STRANGER_UID).ref(sessionPath).update({ meta }));
    await assertFails(dbAs(GUEST_UID).ref(sessionPath).update({ meta }));
    await testEnv.withSecurityRulesDisabled(async (context) => {
      const stored = await context.database().ref(`${metaPath}/midpoint`).get();
      expect(stored.val()).toEqual(PARIS);
    });
  });

  it('lets another user re-create a session under an id its owner deleted', async () => {
    await seed();
    await assertSucceeds(dbAs(OWNER_UID).ref(sessionPath).remove());

    await assertSucceeds(
      dbAs(STRANGER_UID)
        .ref(sessionPath)
        .update({
          meta: { ...meta, ownerUid: STRANGER_UID },
          [`members/member-stranger`]: memberNode(STRANGER_UID, 'Stranger'),
        }),
    );
  });

  it("accepts a guest's GPS point after the session was deleted (orphan node, client-side stop)", async () => {
    await seed();
    await assertSucceeds(dbAs(OWNER_UID).ref(sessionPath).remove());

    await assertSucceeds(
      dbAs(GUEST_UID).ref(participantPath(GUEST_UID)).update(participantNode(GUEST_UID)),
    );
  });

  it('lets a guest remove its orphan member node on a deleted session', async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await context.database().ref(memberPath(GUEST_MEMBER_ID)).set(memberNode(GUEST_UID, 'Guest'));
    });

    // [MODIFIED] ADR-019 — the write of `removeMember`, index entry included (absent here).
    await assertSucceeds(
      dbAs(GUEST_UID)
        .ref(sessionPath)
        .update({ [`members/${GUEST_MEMBER_ID}`]: null, [`memberUids/${GUEST_UID}`]: null }),
    );
  });

  it('refuses a `meta` reduced to the midpoint on a deleted session', async () => {
    await assertFails(
      dbAs(GUEST_UID).ref(metaPath).update({ midpoint: LYON, midpointRadius: RADIUS_METERS }),
    );
  });
});
