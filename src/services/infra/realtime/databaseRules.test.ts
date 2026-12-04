/**
 * @file databaseRules.test.ts
 * @description Structural tests of the Realtime Database security rules (`database.rules.json`).
 *
 *              These tests pin the shape of the rules, not their runtime evaluation. The runtime
 *              twin is `databaseRules.rules.test.ts`, run on the Firebase emulator by
 *              `npm run test:rules` only, outside `npm run check` (ADR-018). The reasoning behind
 *              each grant is in `database.rules.README.md`.
 *
 *              [MODIFIED] Anonymous Auth: reads and writes require a signed-in client
 *              (`auth != null`), the session level only grants the owner's deletion, member and
 *              participant nodes carry an immutable `uid`, and `meta.ownerUid` is immutable and
 *              equal to `auth.uid` at creation. Rule expressions are split on their top-level
 *              `&&` / `||` so that each test names the clause it guards.
 *
 *              [ADDED] `memberUids` index (ADR-019): once created, `meta` is written by its
 *              owner only; `midpoint` and `midpointRadius` stay open to the owner and to an
 *              indexed member, whose `memberUids/<uid>` entry names a member node stamped with
 *              that uid.
 *
 * @module services/infra/realtime/databaseRules.test
 */

import rulesFile from '../../../../database.rules.json';

const root = rulesFile.rules;
const session = root.sessions.$sessionId;
const member = session.members.$memberId;
const memberUid = session.memberUids.$uid;
const participant = session.participants.$participantId;

/** Validation that makes a field immutable once written. */
const IMMUTABLE_CLAUSE = '(!data.exists() || data.val() === newData.val())';
/** Clause that reserves a rule to a signed-in client. */
const SIGNED_IN = 'auth != null';

/**
 * Removes the parentheses wrapping a whole expression, if any.
 *
 * @param expr - Rule expression
 * @returns The expression without its outer parentheses
 */
const unwrap = (expr: string): string => {
  const trimmed = expr.trim();
  if (!trimmed.startsWith('(') || !trimmed.endsWith(')')) {
    return trimmed;
  }
  let depth = 0;
  for (let i = 0; i < trimmed.length; i += 1) {
    if (trimmed[i] === '(') depth += 1;
    if (trimmed[i] === ')') depth -= 1;
    // The first parenthesis closes before the end: it does not wrap the whole expression.
    if (depth === 0 && i < trimmed.length - 1) return trimmed;
  }
  return unwrap(trimmed.slice(1, -1));
};

/**
 * Splits a rule expression on a top-level boolean operator (outside parentheses and quotes).
 *
 * @param expr - Rule expression
 * @param operator - `&&` or `||`
 * @returns The operands, trimmed
 */
const splitTopLevel = (expr: string, operator: '&&' | '||'): string[] => {
  const parts: string[] = [];
  let depth = 0;
  let quoted = false;
  let start = 0;
  for (let i = 0; i < expr.length; i += 1) {
    const char = expr[i];
    if (char === "'") quoted = !quoted;
    if (quoted) continue;
    if (char === '(' || char === '[') depth += 1;
    if (char === ')' || char === ']') depth -= 1;
    if (depth === 0 && expr.startsWith(operator, i)) {
      parts.push(expr.slice(start, i).trim());
      start = i + operator.length;
      i += operator.length - 1;
    }
  }
  parts.push(expr.slice(start).trim());
  return parts;
};

/** A node of the rules tree. */
type RuleNode = { readonly [key: string]: unknown };

/**
 * Type guard for a node of the rules tree.
 *
 * @param value - Any value of the rules file
 * @returns True for a non-array object
 */
const isRuleNode = (value: unknown): value is RuleNode =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * Collects every occurrence of a rule key in the tree, with its path.
 *
 * @param node - Node to walk
 * @param ruleKey - `.read` or `.write`
 * @param path - Path of the node
 * @returns Pairs [path, rule value]
 */
const collectRules = (
  node: unknown,
  ruleKey: '.read' | '.write',
  path = 'rules',
): Array<[string, unknown]> => {
  if (!isRuleNode(node)) {
    return [];
  }
  const own: Array<[string, unknown]> = ruleKey in node ? [[path, node[ruleKey]]] : [];
  return Object.entries(node)
    .filter(([key]) => !key.startsWith('.'))
    .reduce((acc, [key, child]) => acc.concat(collectRules(child, ruleKey, `${path}/${key}`)), own);
};

/** Meta fields whose `.validate` carries the immutability clause, derived from the rules. */
const immutableMetaFields = Object.entries(session.meta)
  .filter(
    ([, rule]) =>
      typeof rule === 'object' &&
      '.validate' in rule &&
      typeof rule['.validate'] === 'string' &&
      rule['.validate'].includes(IMMUTABLE_CLAUSE),
  )
  .map(([field]) => field)
  .sort();

/**
 * Extracts the children listed by a `newData.hasChildren([...])` rule.
 *
 * @param rule - `.validate` rule of a node
 * @returns The required children, in the order of the rule; empty if the rule lists none
 */
const requiredChildren = (rule: string): string[] => {
  const list = /hasChildren\(\[([^\]]*)\]\)/.exec(rule)?.[1] ?? '';
  return Array.from(list.matchAll(/'([^']+)'/g)).flatMap(([, child]) =>
    child === undefined ? [] : [child],
  );
};

/** Meta fields that the `.write` rule of meta requires to still exist after any write. */
const requiredMetaFields = requiredChildren(session.meta['.write']).sort();

/** Expression reaching the current session node from the root. */
const SESSION = "root.child('sessions').child($sessionId)";
/** Clause that matches the session owner. */
const IS_OWNER = `${SESSION}.child('meta/ownerUid').val() === auth.uid`;

describe('database.rules.json', () => {
  it('keeps the root closed', () => {
    expect(root['.read']).toBe(false);
    expect(root['.write']).toBe(false);
  });

  describe('signed-in clients only (Anonymous Auth)', () => {
    it('grants reads only at the session level, to a signed-in client', () => {
      expect(collectRules(root, '.read')).toEqual([
        ['rules', false],
        ['rules/sessions/$sessionId', SIGNED_IN],
      ]);
    });

    it('never grants an unconditional write anymore', () => {
      const writes = collectRules(root, '.write');

      expect(writes.length).toBeGreaterThan(1);
      expect(writes.filter(([, rule]) => rule === true)).toEqual([]);
    });

    it('requires a signed-in client as the first clause of every write grant', () => {
      const grants = collectRules(root, '.write').filter(([path]) => path !== 'rules');

      expect(grants.map(([path]) => path).sort()).toEqual(
        [
          'rules/sessions/$sessionId',
          'rules/sessions/$sessionId/memberUids/$uid',
          'rules/sessions/$sessionId/members/$memberId',
          'rules/sessions/$sessionId/meta',
          'rules/sessions/$sessionId/meta/midpoint',
          'rules/sessions/$sessionId/meta/midpointRadius',
          'rules/sessions/$sessionId/participants/$participantId',
        ].sort(),
      );
      for (const [, rule] of grants) {
        expect(typeof rule).toBe('string');
        expect(splitTopLevel(String(rule), '&&')[0]).toBe(SIGNED_IN);
      }
    });
  });

  describe('sessions/$sessionId', () => {
    it('grants a session-level write only to delete the session', () => {
      // `!newData.exists()` as a top-level clause: the session level never grants a creation nor
      // an update (those go through the meta, members and participants rules).
      expect(splitTopLevel(session['.write'], '&&')).toEqual([
        SIGNED_IN,
        '!newData.exists()',
        "(!data.exists() || data.child('meta/ownerUid').val() === auth.uid)",
      ]);
    });

    it('reserves the deletion to the owner, or accepts it once the session is already gone', () => {
      const [, , ownership] = splitTopLevel(session['.write'], '&&');

      // Deliberate deviation: deleting a session that no longer exists is a no-op accepted for
      // anyone signed in (the end-of-session flow stays idempotent).
      expect(splitTopLevel(unwrap(ownership ?? ''), '||')).toEqual([
        '!data.exists()',
        "data.child('meta/ownerUid').val() === auth.uid",
      ]);
    });

    it('rejects any node besides meta, members, memberUids and participants', () => {
      expect(session.$other['.validate']).toBe(false);
      expect(Object.keys(session).sort()).toEqual(
        ['$other', '.read', '.write', 'memberUids', 'members', 'meta', 'participants'].sort(),
      );
    });
  });

  describe('meta', () => {
    // [FIXED] "Immuabilité de `meta` contournable": meta had `.write: true`, and `.validate` rules
    // are not evaluated on a deletion, so a client could delete `meta/expiresAt` then write it
    // again with a later value (`!data.exists()` holds on the second write), extending the session
    // at will. The `.write` rule denies any write that would leave one lifecycle field missing.
    it('grants a meta write only if its lifecycle fields and ownerUid remain', () => {
      expect(splitTopLevel(session.meta['.write'], '&&')).toEqual([
        SIGNED_IN,
        "newData.hasChildren(['createdAt', 'expiresAt', 'ownerType', 'status', 'ownerUid'])",
        "(!data.exists() || data.child('ownerUid').val() === auth.uid)",
      ]);
      expect(session.meta.createdAt['.validate']).toContain(IMMUTABLE_CLAUSE);
      expect(session.meta.expiresAt['.validate']).toContain(IMMUTABLE_CLAUSE);
      expect(session.meta.ownerType['.validate']).toContain(IMMUTABLE_CLAUSE);
      expect(session.meta.status['.validate']).toContain(IMMUTABLE_CLAUSE);
      expect(session.meta.$other['.validate']).toBe(false);
    });

    it('requires on write exactly the meta fields that are immutable', () => {
      expect(requiredMetaFields).toEqual(immutableMetaFields);
      expect(requiredMetaFields).toContain('ownerUid');
    });

    it('keeps ownerUid an immutable string, equal to auth.uid when first written', () => {
      expect(splitTopLevel(session.meta.ownerUid['.validate'], '&&')).toEqual([
        'newData.isString()',
        IMMUTABLE_CLAUSE,
        '(data.exists() || newData.val() === auth.uid)',
      ]);
    });

    it('leaves the midpoint as the only mutable part of meta', () => {
      const fields = Object.keys(session.meta).filter(
        (key) => !key.startsWith('.') && !key.startsWith('$'),
      );
      const mutable = fields.filter((field) => !immutableMetaFields.includes(field)).sort();

      expect(mutable).toEqual(['midpoint', 'midpointRadius']);
      expect(session.meta.midpoint.$other['.validate']).toBe(false);
    });

    // [ADDED] "Forme de `meta/midpoint`": the child rules only validate the children that are
    // written, so `{ latitude }` alone used to be accepted and left a midpoint without longitude.
    describe('midpoint shape', () => {
      const midpointRule = session.meta.midpoint['.validate'];

      /**
       * Evaluates the `newData.hasChildren([...])` rule of `meta/midpoint` against a payload.
       *
       * @param payload - Value written at `meta/midpoint`
       * @returns true if every required child is present
       */
      const acceptsMidpoint = (payload: Record<string, number>): boolean =>
        requiredChildren(midpointRule).every((child) => child in payload);

      it('requires both latitude and longitude', () => {
        expect(midpointRule).toBe("newData.hasChildren(['latitude', 'longitude'])");
        expect(requiredChildren(midpointRule)).toEqual(['latitude', 'longitude']);
      });

      it('rejects a midpoint with latitude only, or longitude only', () => {
        expect(acceptsMidpoint({ latitude: 48.85 })).toBe(false);
        expect(acceptsMidpoint({ longitude: 2.34 })).toBe(false);
        expect(acceptsMidpoint({})).toBe(false);
      });

      it('accepts a midpoint with both coordinates', () => {
        expect(acceptsMidpoint({ latitude: 48.85, longitude: 2.34 })).toBe(true);
      });

      it('still accepts the payload written by updateMidpoint', () => {
        // Same shape as pinned in FirebaseSessionShareService.test.ts › updateMidpoint.
        const updateMidpointPayload = {
          midpoint: { latitude: 48.85, longitude: 2.34 },
          midpointRadius: 1234,
        };
        const writtenFields = Object.keys(updateMidpointPayload).sort();
        const mutableFields = Object.keys(session.meta)
          .filter((key) => !key.startsWith('.') && !key.startsWith('$'))
          .filter((field) => !immutableMetaFields.includes(field))
          .sort();

        expect(writtenFields).toEqual(mutableFields);
        expect(acceptsMidpoint(updateMidpointPayload.midpoint)).toBe(true);
        // Each coordinate still has its own range rule.
        expect(session.meta.midpoint.latitude['.validate']).toContain('newData.isNumber()');
        expect(session.meta.midpoint.longitude['.validate']).toContain('newData.isNumber()');
      });
    });
  });

  // [ADDED] `memberUids` index (ADR-019).
  describe('meta ownership and the midpoint grant', () => {
    it('reserves the rewrite of an existing meta to its owner', () => {
      const [, , ownership] = splitTopLevel(session.meta['.write'], '&&');

      // Without this clause, any signed-in client that read the session could rewrite `meta` with
      // identical frozen fields and erase `midpoint` / `midpointRadius`.
      expect(splitTopLevel(unwrap(ownership ?? ''), '||')).toEqual([
        '!data.exists()',
        "data.child('ownerUid').val() === auth.uid",
      ]);
    });

    it('grants the same write on midpoint and midpointRadius', () => {
      expect(session.meta.midpoint['.write']).toBe(session.meta.midpointRadius['.write']);
    });

    it('opens the midpoint to the owner or an indexed member, on an existing meta only', () => {
      const [signedIn, metaExists, grant, ...rest] = splitTopLevel(
        session.meta.midpoint['.write'],
        '&&',
      );

      expect(signedIn).toBe(SIGNED_IN);
      // A midpoint written on a deleted session would recreate a `meta` reduced to it.
      expect(metaExists).toBe(`${SESSION}.child('meta/ownerUid').exists()`);
      expect(rest).toEqual([]);
      const [owner, indexedMember, ...others] = splitTopLevel(unwrap(grant ?? ''), '||');
      expect(owner).toBe(IS_OWNER);
      expect(others).toEqual([]);
      // The index entry alone is not enough: the member node it names must carry the same uid,
      // so a member removed without its index entry can no longer move the midpoint.
      expect(splitTopLevel(unwrap(indexedMember ?? ''), '&&')).toEqual([
        `${SESSION}.child('memberUids').child(auth.uid).isString()`,
        `${SESSION}.child('members').child(${SESSION}.child('memberUids').child(auth.uid).val()).child('uid').val() === auth.uid`,
      ]);
    });
  });

  describe('memberUids/$uid', () => {
    it('is written by its own uid, or removed by the owner', () => {
      const [signedIn, grant, ...rest] = splitTopLevel(memberUid['.write'], '&&');

      expect(signedIn).toBe(SIGNED_IN);
      expect(rest).toEqual([]);
      expect(splitTopLevel(unwrap(grant ?? ''), '||')).toEqual([
        '$uid === auth.uid',
        `(!newData.exists() && ${IS_OWNER})`,
      ]);
    });

    it('names a member node stamped with the same uid', () => {
      expect(splitTopLevel(memberUid['.validate'], '&&')).toEqual([
        'newData.isString()',
        'newData.val().length > 0',
        // A `/` would let the value reach a node below `members/<memberId>`.
        "!newData.val().contains('/')",
        "newData.parent().parent().child('members').child(newData.val()).child('uid').val() === $uid",
      ]);
    });
  });

  describe.each([
    ['members/$memberId', member],
    ['participants/$participantId', participant],
  ])('%s', (_label, node) => {
    it('requires a uid on every write', () => {
      expect(node['.validate']).toBe("newData.hasChild('uid')");
    });

    it('keeps the uid an immutable string', () => {
      expect(splitTopLevel(node.uid['.validate'], '&&')).toEqual([
        'newData.isString()',
        IMMUTABLE_CLAUSE,
      ]);
    });

    it('grants a write to the node uid, to a new node of its own uid, or a removal to the owner', () => {
      const [signedIn, grant, ...rest] = splitTopLevel(node['.write'], '&&');

      expect(signedIn).toBe(SIGNED_IN);
      expect(rest).toEqual([]);
      expect(splitTopLevel(unwrap(grant ?? ''), '||')).toEqual([
        "(data.exists() && data.child('uid').val() === auth.uid)",
        // Deliberate deviation: removing an absent node (`!newData.exists()`) is a no-op accepted
        // for anyone signed in, so that best-effort cleanups never fail.
        "(!data.exists() && (!newData.exists() || newData.child('uid').val() === auth.uid))",
        "(!newData.exists() && root.child('sessions').child($sessionId).child('meta/ownerUid').val() === auth.uid)",
      ]);
    });

    it('limits the owner branch to a removal', () => {
      const [, grant] = splitTopLevel(node['.write'], '&&');
      const ownerBranches = splitTopLevel(unwrap(grant ?? ''), '||').filter((branch) =>
        branch.includes('meta/ownerUid'),
      );

      // Without `!newData.exists()` as a top-level clause, the owner could create or rewrite a
      // node under any uid (including another client's).
      expect(ownerBranches).toHaveLength(1);
      expect(splitTopLevel(unwrap(ownerBranches[0] ?? ''), '&&')).toEqual([
        '!newData.exists()',
        "root.child('sessions').child($sessionId).child('meta/ownerUid').val() === auth.uid",
      ]);
    });

    it('rejects unknown fields', () => {
      expect(node.$other['.validate']).toBe(false);
    });
  });

  it('applies the same write grant to members and participants', () => {
    expect(member['.write']).toBe(participant['.write']);
  });

  it('rejects unknown fields in a member start location', () => {
    expect(member.startLocation.$other['.validate']).toBe(false);
  });

  // ─── Self-checks of the expression helpers ────────────────
  describe('expression helpers', () => {
    it('splits on top-level operators only, ignoring parentheses and quotes', () => {
      expect(splitTopLevel("a && (b && c) && d('x && y')", '&&')).toEqual([
        'a',
        '(b && c)',
        "d('x && y')",
      ]);
    });

    it('unwraps only parentheses that wrap the whole expression', () => {
      expect(unwrap('((a || b))')).toBe('a || b');
      expect(unwrap('(a) || (b)')).toBe('(a) || (b)');
    });
  });
});
