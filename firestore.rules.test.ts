/**
 * Security test specification for /analysisRecords/{recordId} rules.
 * Mirrors the "Dirty Dozen" adversarial payloads defined in security_spec.md.
 */

export const DIRTY_DOZEN_CASES = [
  {
    name: '1. Unauthenticated list/get',
    auth: null,
    operation: 'list',
    path: '/analysisRecords',
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '2. Unverified email write',
    auth: { uid: 'userA', email_verified: false },
    operation: 'create',
    path: '/analysisRecords/REC-2001',
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '3. Cross-tenant ownerId spoofing',
    auth: { uid: 'userA', email_verified: true },
    operation: 'create',
    path: '/analysisRecords/REC-2002',
    payload: { id: 'REC-2002', ownerId: 'userB' },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '4. Shadow/ghost field injection (isAdmin)',
    auth: { uid: 'userA', email_verified: true },
    operation: 'create',
    path: '/analysisRecords/REC-2003',
    payload: { id: 'REC-2003', ownerId: 'userA', isAdmin: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '5. Document ID mismatch',
    auth: { uid: 'userA', email_verified: true },
    operation: 'create',
    path: '/analysisRecords/REC-2004',
    payload: { id: 'REC-9999', ownerId: 'userA' },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '6. Oversized document ID (>128 chars)',
    auth: { uid: 'userA', email_verified: true },
    operation: 'create',
    path: `/analysisRecords/${'x'.repeat(200)}`,
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '7. Client-forged timestamp on create',
    auth: { uid: 'userA', email_verified: true },
    operation: 'create',
    path: '/analysisRecords/REC-2005',
    payload: { id: 'REC-2005', ownerId: 'userA', createdAt: '2020-01-01T00:00:00Z' },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '8. Unscoped list query without ownerId filter',
    auth: { uid: 'userA', email_verified: true },
    operation: 'list',
    path: '/analysisRecords',
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '9. Immutable ownerId mutation on update',
    auth: { uid: 'userA', email_verified: true },
    operation: 'update',
    path: '/analysisRecords/REC-2001',
    payload: { ownerId: 'userB' },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '10. Immutable createdAt mutation on update',
    auth: { uid: 'userA', email_verified: true },
    operation: 'update',
    path: '/analysisRecords/REC-2001',
    payload: { createdAt: 'request.time' },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '11. Oversized excerpt (>20000 chars) / token array (>50)',
    auth: { uid: 'userA', email_verified: true },
    operation: 'create',
    path: '/analysisRecords/REC-2006',
    payload: { excerpt: 'z'.repeat(20001) },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '12. Invalid confidence string type on update',
    auth: { uid: 'userA', email_verified: true },
    operation: 'update',
    path: '/analysisRecords/REC-2001',
    payload: { confidence: 'high' },
    expected: 'PERMISSION_DENIED',
  },
] as const;
