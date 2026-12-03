/**
 * @file databaseRules.rules.test.ts
 * @description Runtime tests of the Realtime Database security rules (`database.rules.json`),
 *              evaluated by the Firebase database emulator through `@firebase/rules-unit-testing`.
 *
 *              Run with `npm run test:rules` only (`firebase emulators:exec --only database`,
 *              `jest.rules.config.js`): the main suite ignores `*.rules.test.ts` because it has no
 *              emulator. The structural twin of this suite is `databaseRules.test.ts`; the
 *              reasoning behind each grant is in `database.rules.README.md` (ADR-017, ADR-018).
 *
 *              The writes below mirror the adapters: `createSharedSession` (multi-path update of
 *              `meta` + one path per member), `joinSharedSession`, `updateMidpoint`,
 *              `publishLocation` (the position first, then onDisconnect armed), `removeMember`,
 *              `leaveSession` and the owner's `endSession`.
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

  // Known gap (TODO.md, "Index `memberUids`"): any signed-in client that knows the session id
  // can still move the midpoint. This test pins today's behavior; the `memberUids` lot turns it
  // into `assertFails`.
  it('still lets a signed-in stranger update the midpoint (known gap, `memberUids` lot)', async () => {
    await seed();

    await assertSucceeds(
      dbAs(STRANGER_UID).ref(metaPath).update({ midpoint: LYON, midpointRadius: RADIUS_METERS }),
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
  it('accepts the `joinSharedSession` write of a member node stamped with its own uid', async () => {
    await seed();

    await assertSucceeds(
      dbAs(STRANGER_UID).ref(memberPath('member-new')).update(memberNode(STRANGER_UID, 'New')),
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

  it('lets a member leave (`removeMember`, guest cancelling its own join)', async () => {
    await seed();

    await assertSucceeds(dbAs(GUEST_UID).ref(memberPath(GUEST_MEMBER_ID)).remove());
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

  // Known gap, extension of the open midpoint (`memberUids` lot): writing `meta` replaces the whole
  // node, and frozen fields accept an identical value. Any signed-in client that read the session
  // can therefore rewrite `meta` as is and erase `midpoint` / `midpointRadius`.
  it('lets a signed-in stranger rewrite an identical `meta` and erase the midpoint', async () => {
    await seed();

    await assertSucceeds(dbAs(STRANGER_UID).ref(sessionPath).update({ meta }));
    await testEnv.withSecurityRulesDisabled(async (context) => {
      const stored = await context.database().ref(`${metaPath}/midpoint`).get();
      expect(stored.exists()).toBe(false);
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

    await assertSucceeds(dbAs(GUEST_UID).ref(memberPath(GUEST_MEMBER_ID)).remove());
  });

  it('refuses a `meta` reduced to the midpoint on a deleted session', async () => {
    await assertFails(
      dbAs(GUEST_UID).ref(metaPath).update({ midpoint: LYON, midpointRadius: RADIUS_METERS }),
    );
  });
});
