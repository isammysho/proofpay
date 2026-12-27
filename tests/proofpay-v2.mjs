import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

const require = createRequire(
  `${process.env.HOME}/projects/Qora/packages/svm-tests/package.json`
);

const { LiteSvm, FailedTransactionMetadata } =
  require(require.resolve('litesvm').replace(/index\.js$/, 'internal.js'));

const {
  Keypair,
  PublicKey,
  SystemProgram,
  Transaction
} = require('@solana/web3.js');

const { buildInstruction, decodeAccount } =
  await import(`${process.env.HOME}/projects/Qora/packages/client/dist/index.js`);

const root = `${process.env.HOME}/projects/proofpay`;
const idl = JSON.parse(
  readFileSync(`${root}/program-v2/build/program.idl.json`, 'utf8')
);

const svm = new LiteSvm();
svm.setSigverify(true);
svm.setBlockhashCheck(true);
svm.warpToSlot(100n);

const client = Keypair.fromSeed(
  Buffer.from('proofpay-v2-client-seed-0000000000000000000000000000000').subarray(0, 32)
);
const freelancer = Keypair.fromSeed(
  Buffer.from('proofpay-v2-freelancer-seed-000000000000000000000000000000').subarray(0, 32)
);
const arbitrator = Keypair.fromSeed(
  Buffer.from('proofpay-v2-arbitrator-seed-000000000000000000000000000000').subarray(0, 32)
);
const intruder = Keypair.fromSeed(
  Buffer.from('proofpay-v2-intruder-seed-0000000000000000000000000000000').subarray(0, 32)
);
const program = Keypair.fromSeed(
  Buffer.from('proofpay-v2-program-seed-00000000000000000000000000000000').subarray(0, 32)
);

const bytes = key => key.toBytes();
const system = SystemProgram.programId;
const nonce = 1n;
const amount = 1_000_000_000n;

svm.airdrop(bytes(client.publicKey), 20_000_000_000n);
svm.airdrop(bytes(freelancer.publicKey), 5_000_000_000n);
svm.airdrop(bytes(arbitrator.publicKey), 2_000_000_000n);
svm.airdrop(bytes(intruder.publicKey), 2_000_000_000n);

svm.addProgramFromFile(
  bytes(program.publicKey),
  `${root}/program-v2/build/program.so`
);

assert(svm.getAccount(bytes(program.publicKey)).executable());

const nonceSeed = Buffer.alloc(8);
nonceSeed.writeBigUInt64LE(nonce);

const [agreement, bump] = PublicKey.findProgramAddressSync(
  [
    Buffer.from('proofpay-v2'),
    bytes(client.publicKey),
    nonceSeed
  ],
  program.publicKey
);

function buildTx(name, args, accounts, extraSigners = []) {
  const encoded = buildInstruction(
    idl,
    name,
    args,
    Object.fromEntries(
      Object.entries(accounts).map(([key, value]) => [
        key,
        value.toBytes()
      ])
    )
  );

  const ix = {
    programId: program.publicKey,
    keys: encoded.accounts.map(account => ({
      pubkey: new PublicKey(account.address),
      isSigner: account.isSigner,
      isWritable: account.isWritable
    })),
    data: Buffer.from(encoded.data)
  };

  svm.expireBlockhash();

  const tx = new Transaction({
    feePayer: client.publicKey,
    recentBlockhash: svm.latestBlockhash()
  }).add(ix);

  tx.sign(client, ...extraSigners);
  return tx;
}

function send(name, args, accounts, extraSigners = []) {
  const tx = buildTx(name, args, accounts, extraSigners);
  const result = svm.sendLegacyTransaction(tx.serialize());

  if (result instanceof FailedTransactionMetadata) {
    throw new Error(`${name} failed: ${result.toString()}`);
  }

  assert(result.computeUnitsConsumed() > 0);
  console.log(`PASS ${name}: ${result.computeUnitsConsumed()} CU`);
  return result;
}

function expectFail(name, args, accounts, extraSigners = []) {
  const instructionName = name.split(' ')[0];
  const tx = buildTx(instructionName, args, accounts, extraSigners);
  const result = svm.sendLegacyTransaction(tx.serialize());

  assert(
    result instanceof FailedTransactionMetadata,
    `${name} should have failed`
  );

  console.log(`PASS ${name} rejected as expected`);
}

function state() {
  const account = svm.getAccount(bytes(agreement));
  assert(account, 'V2 agreement account missing');
  assert.equal(account.data().length, 506);
  return decodeAccount(idl, 'AgreementV2', account.data());
}

function baseArgs(milestone) {
  return {
    client: bytes(client.publicKey),
    nonce,
    milestone,
    bump: BigInt(bump)
  };
}

console.log('V2 program:', program.publicKey.toBase58());
console.log('V2 agreement:', agreement.toBase58());

// 0. Reject milestone total overflow before creating an agreement.
const overflowNonce = 99n;
const overflowSeed = Buffer.alloc(8);
overflowSeed.writeBigUInt64LE(overflowNonce);

const [overflowAgreement] = PublicKey.findProgramAddressSync(
  [
    Buffer.from('proofpay-v2'),
    bytes(client.publicKey),
    overflowSeed
  ],
  program.publicKey
);

expectFail('create_agreement_v2 overflow', {
  freelancer: bytes(freelancer.publicKey),
  arbitrator: bytes(arbitrator.publicKey),
  nonce: overflowNonce,
  amount_1: 18_446_744_073_709_551_615n,
  amount_2: 1n,
  amount_3: 1n,
  deadline_1: 150n,
  deadline_2: 200n,
  deadline_3: 250n,
  review_deadline_1: 175n,
  review_deadline_2: 225n,
  review_deadline_3: 275n,
  bump: BigInt(PublicKey.findProgramAddressSync(
    [
      Buffer.from('proofpay-v2'),
      bytes(client.publicKey),
      overflowSeed
    ],
    program.publicKey
  )[1])
}, {
  client: client.publicKey,
  agreement: overflowAgreement,
  system
});

assert.equal(
  svm.getAccount(bytes(overflowAgreement)),
  null,
  'Overflow attempt must not create an agreement account'
);

console.log('PASS overflow rejected without creating an agreement');

// 1. Create and fund V2 agreement.
send('create_agreement_v2', {
  freelancer: bytes(freelancer.publicKey),
  arbitrator: bytes(arbitrator.publicKey),
  nonce,
  amount_1: amount,
  amount_2: amount,
  amount_3: amount,
  deadline_1: 150n,
  deadline_2: 200n,
  deadline_3: 250n,
  review_deadline_1: 175n,
  review_deadline_2: 225n,
  review_deadline_3: 275n,
  bump: BigInt(bump)
}, {
  client: client.publicKey,
  agreement,
  system
});

let accountState = state();

assert.deepEqual([...accountState.client], [...bytes(client.publicKey)]);
assert.deepEqual([...accountState.freelancer], [...bytes(freelancer.publicKey)]);
assert.deepEqual([...accountState.arbitrator], [...bytes(arbitrator.publicKey)]);
assert.equal(accountState.funded_total, 3_000_000_000n);
assert.equal(accountState.remaining_balance, 3_000_000_000n);

console.log('PASS V2 agreement created, allocated and funded');

// 2. Submit milestone 1 delivery.
const receipt1 = new Uint8Array(32).fill(11);

send('submit_delivery_v2', {
  ...baseArgs(1),
  receipt: receipt1
}, {
  freelancer: freelancer.publicKey,
  agreement
}, [freelancer]);

accountState = state();
assert.equal(accountState.milestone_1_submitted, true);
assert.deepEqual([...accountState.milestone_1_receipt], [...receipt1]);

console.log('PASS milestone 1 delivery recorded');

// 3. Unauthorized wallet cannot open a dispute.
expectFail('open_dispute_v2 unauthorized', baseArgs(1), {
  party: intruder.publicKey,
  agreement
}, [intruder]);

// 4. Client opens dispute.
send('open_dispute_v2', baseArgs(1), {
  party: client.publicKey,
  agreement
});

accountState = state();
assert.equal(accountState.milestone_1_disputed, true);

console.log('PASS client opened milestone 1 dispute');

// 5. Freelancer submits evidence.
const freelancerEvidence = new Uint8Array(32).fill(22);

send('submit_evidence_v2', {
  ...baseArgs(1),
  evidence_hash: freelancerEvidence
}, {
  party: freelancer.publicKey,
  agreement
}, [freelancer]);

accountState = state();
assert.equal(accountState.milestone_1_freelancer_evidence_submitted, true);
assert.deepEqual(
  [...accountState.milestone_1_freelancer_evidence],
  [...freelancerEvidence]
);

// 6. Client submits evidence.
const clientEvidence = new Uint8Array(32).fill(33);

send('submit_evidence_v2', {
  ...baseArgs(1),
  evidence_hash: clientEvidence
}, {
  party: client.publicKey,
  agreement
});

accountState = state();
assert.equal(accountState.milestone_1_client_evidence_submitted, true);
assert.deepEqual(
  [...accountState.milestone_1_client_evidence],
  [...clientEvidence]
);

console.log('PASS both parties submitted dispute evidence');

// 7. Normal approval must be blocked during active dispute.
const freelancerBalanceBeforeBlockedApproval =
  svm.getBalance(bytes(freelancer.publicKey));

expectFail('approve_milestone_v2 during dispute', {
  nonce,
  milestone: 1,
  bump: BigInt(bump)
}, {
  client: client.publicKey,
  agreement,
  freelancer: freelancer.publicKey
});

assert.equal(
  svm.getBalance(bytes(freelancer.publicKey)),
  freelancerBalanceBeforeBlockedApproval
);
assert.equal(state().milestone_1_disputed, true);

console.log('PASS disputed milestone cannot be normally approved');

// 8. Wrong arbitrator cannot resolve.
expectFail('resolve_dispute_v2 wrong arbitrator', {
  ...baseArgs(1),
  outcome: 1
}, {
  arbitrator: intruder.publicKey,
  agreement,
  recipient: freelancer.publicKey
}, [intruder]);

// 9. Correct arbitrator resolves in freelancer's favour.
const freelancerBalanceBeforeResolution =
  svm.getBalance(bytes(freelancer.publicKey));

send('resolve_dispute_v2', {
  ...baseArgs(1),
  outcome: 1
}, {
  arbitrator: arbitrator.publicKey,
  agreement,
  recipient: freelancer.publicKey
}, [arbitrator]);

accountState = state();

assert.equal(accountState.milestone_1_settled, true);
assert.equal(accountState.milestone_1_disputed, false);
assert.equal(accountState.milestone_1_resolution, 1n);
assert.equal(accountState.remaining_balance, 2_000_000_000n);
assert.equal(
  svm.getBalance(bytes(freelancer.publicKey)) - freelancerBalanceBeforeResolution,
  amount
);

console.log('PASS arbitrator resolved dispute and released 1 SOL');

// 10. Duplicate resolution must fail.
expectFail('resolve_dispute_v2 duplicate', {
  ...baseArgs(1),
  outcome: 1
}, {
  arbitrator: arbitrator.publicKey,
  agreement,
  recipient: freelancer.publicKey
}, [arbitrator]);

// 11. Submit milestone 2 and approve normally.
const receipt2 = new Uint8Array(32).fill(44);

send('submit_delivery_v2', {
  ...baseArgs(2),
  receipt: receipt2
}, {
  freelancer: freelancer.publicKey,
  agreement
}, [freelancer]);

const freelancerBalanceBeforeApproval =
  svm.getBalance(bytes(freelancer.publicKey));

send('approve_milestone_v2', {
  nonce,
  milestone: 2,
  bump: BigInt(bump)
}, {
  client: client.publicKey,
  agreement,
  freelancer: freelancer.publicKey
});

accountState = state();

assert.equal(accountState.milestone_2_settled, true);
assert.equal(accountState.remaining_balance, 1_000_000_000n);
assert.equal(
  svm.getBalance(bytes(freelancer.publicKey)) - freelancerBalanceBeforeApproval,
  amount
);

console.log('PASS undisputed milestone 2 approved and paid');

// Reject refund when the supplied freelancer does not match the agreement.
expectFail('refund_milestone_v2 wrong freelancer', {
  freelancer: bytes(intruder.publicKey),
  nonce,
  milestone: 3,
  bump: BigInt(bump)
}, {
  client: client.publicKey,
  agreement
});

console.log('PASS incorrect freelancer cannot trigger a refund');

// 12. Refund milestone 3 after its delivery deadline.
svm.warpToSlot(251n);

const clientBalanceBeforeRefund =
  svm.getBalance(bytes(client.publicKey));

send('refund_milestone_v2', {
  freelancer: bytes(freelancer.publicKey),
  nonce,
  milestone: 3,
  bump: BigInt(bump)
}, {
  client: client.publicKey,
  agreement
});

accountState = state();

assert.equal(accountState.milestone_3_settled, true);
assert.equal(accountState.remaining_balance, 0n);
assert.equal(
  svm.getBalance(bytes(client.publicKey)) - clientBalanceBeforeRefund + 5_000n,
  amount
);

console.log('PASS expired milestone 3 refunded to client');

// 13. Duplicate refund must fail.
expectFail('refund_milestone_v2 duplicate', {
  freelancer: bytes(freelancer.publicKey),
  nonce,
  milestone: 3,
  bump: BigInt(bump)
}, {
  client: client.publicKey,
  agreement
});


// ============================================================
// ADDITIONAL SECURITY AND EDGE-CASE TESTS
// Independent agreement: nonce 2
// ============================================================

console.log('\nSTARTING ADDITIONAL V2 SECURITY TESTS');

const nonce2 = 2n;
const nonceSeed2 = Buffer.alloc(8);
nonceSeed2.writeBigUInt64LE(nonce2);

const [agreement2, bump2] = PublicKey.findProgramAddressSync(
  [
    Buffer.from('proofpay-v2'),
    bytes(client.publicKey),
    nonceSeed2
  ],
  program.publicKey
);

function args2(milestone) {
  return {
    client: bytes(client.publicKey),
    nonce: nonce2,
    milestone,
    bump: BigInt(bump2)
  };
}

function state2() {
  const account = svm.getAccount(bytes(agreement2));
  assert(account, 'Second V2 agreement account missing');
  assert.equal(account.data().length, 506);
  return decodeAccount(idl, 'AgreementV2', account.data());
}

// 14. Create a second independent agreement.
send('create_agreement_v2', {
  freelancer: bytes(freelancer.publicKey),
  arbitrator: bytes(arbitrator.publicKey),
  nonce: nonce2,
  amount_1: amount,
  amount_2: amount,
  amount_3: amount,
  deadline_1: 400n,
  deadline_2: 500n,
  deadline_3: 600n,
  review_deadline_1: 450n,
  review_deadline_2: 550n,
  review_deadline_3: 650n,
  bump: BigInt(bump2)
}, {
  client: client.publicKey,
  agreement: agreement2,
  system
});

assert.equal(state2().remaining_balance, 3_000_000_000n);
console.log('PASS second independent agreement created and funded');

// 15. Cannot dispute a milestone before delivery submission.
expectFail('open_dispute_v2 before delivery', args2(3), {
  party: client.publicKey,
  agreement: agreement2
});

// 16. Submit milestones 1 and 2.
send('submit_delivery_v2', {
  ...args2(1),
  receipt: new Uint8Array(32).fill(51)
}, {
  freelancer: freelancer.publicKey,
  agreement: agreement2
}, [freelancer]);

send('submit_delivery_v2', {
  ...args2(2),
  receipt: new Uint8Array(32).fill(52)
}, {
  freelancer: freelancer.publicKey,
  agreement: agreement2
}, [freelancer]);

console.log('PASS two deliveries submitted on second agreement');

// 17. Freelancer can also open a dispute.
send('open_dispute_v2', args2(1), {
  party: freelancer.publicKey,
  agreement: agreement2
}, [freelancer]);

assert.equal(state2().milestone_1_disputed, true);
console.log('PASS freelancer can open a dispute');

// 18. Intruder cannot submit evidence.
expectFail('submit_evidence_v2 unauthorized', {
  ...args2(1),
  evidence_hash: new Uint8Array(32).fill(61)
}, {
  party: intruder.publicKey,
  agreement: agreement2
}, [intruder]);

// 19. Evidence cannot be submitted twice by the same party.
const clientEvidence2 = new Uint8Array(32).fill(62);

send('submit_evidence_v2', {
  ...args2(1),
  evidence_hash: clientEvidence2
}, {
  party: client.publicKey,
  agreement: agreement2
});

expectFail('submit_evidence_v2 duplicate', {
  ...args2(1),
  evidence_hash: new Uint8Array(32).fill(63)
}, {
  party: client.publicKey,
  agreement: agreement2
});

assert.equal(state2().milestone_1_client_evidence_submitted, true);
assert.deepEqual(
  [...state2().milestone_1_client_evidence],
  [...clientEvidence2]
);
console.log('PASS duplicate evidence rejected without overwriting original');

// 20. Invalid arbitration outcome must fail.
expectFail('resolve_dispute_v2 invalid outcome', {
  ...args2(1),
  outcome: 3
}, {
  arbitrator: arbitrator.publicKey,
  agreement: agreement2,
  recipient: client.publicKey
}, [arbitrator]);

// 21. Outcome 1 cannot pay the client.
expectFail('resolve_dispute_v2 wrong recipient', {
  ...args2(1),
  outcome: 1
}, {
  arbitrator: arbitrator.publicKey,
  agreement: agreement2,
  recipient: client.publicKey
}, [arbitrator]);

// 22. Outcome 2 must pay the client.
const clientBalanceBeforeResolution2 =
  svm.getBalance(bytes(client.publicKey));

send('resolve_dispute_v2', {
  ...args2(1),
  outcome: 2
}, {
  arbitrator: arbitrator.publicKey,
  agreement: agreement2,
  recipient: client.publicKey
}, [arbitrator]);

let stateAfterResolution2 = state2();

assert.equal(stateAfterResolution2.milestone_1_settled, true);
assert.equal(stateAfterResolution2.milestone_1_disputed, false);
assert.equal(stateAfterResolution2.milestone_1_resolution, 2n);
assert.equal(stateAfterResolution2.remaining_balance, 2_000_000_000n);

assert.equal(
  svm.getBalance(bytes(client.publicKey)) - clientBalanceBeforeResolution2 + 10_000n,
  amount
);

console.log('PASS arbitrator resolved dispute in client favour and refunded 1 SOL');

// 23. A dispute on milestone 1 must not block milestone 2.
assert.equal(state2().milestone_2_disputed, false);

svm.warpToSlot(551n);

const freelancerBalanceBeforeClaim =
  svm.getBalance(bytes(freelancer.publicKey));

send('claim_milestone_v2', {
  ...args2(2)
}, {
  freelancer: freelancer.publicKey,
  agreement: agreement2
});

const stateAfterClaim = state2();

assert.equal(stateAfterClaim.milestone_2_settled, true);
assert.equal(stateAfterClaim.remaining_balance, 1_000_000_000n);

assert.equal(
  svm.getBalance(bytes(freelancer.publicKey)) - freelancerBalanceBeforeClaim,
  amount
);

console.log('PASS milestone 2 claim succeeds independently of milestone 1 dispute');

// 24. A settled milestone cannot be disputed again.
expectFail('open_dispute_v2 after settlement', args2(2), {
  party: client.publicKey,
  agreement: agreement2
});


// 25. A dispute cannot be opened after the review deadline.
const nonce3 = 3n;
const nonceSeed3 = Buffer.alloc(8);
nonceSeed3.writeBigUInt64LE(nonce3);

const [agreement3, bump3] = PublicKey.findProgramAddressSync(
  [
    Buffer.from('proofpay-v2'),
    bytes(client.publicKey),
    nonceSeed3
  ],
  program.publicKey
);

function args3(milestone) {
  return {
    client: bytes(client.publicKey),
    nonce: nonce3,
    milestone,
    bump: BigInt(bump3)
  };
}

function state3() {
  const account = svm.getAccount(bytes(agreement3));
  assert(account, 'Third V2 agreement account missing');
  assert.equal(account.data().length, 506);
  return decodeAccount(idl, 'AgreementV2', account.data());
}

send('create_agreement_v2', {
  freelancer: bytes(freelancer.publicKey),
  arbitrator: bytes(arbitrator.publicKey),
  nonce: nonce3,
  amount_1: amount,
  amount_2: amount,
  amount_3: amount,
  deadline_1: 700n,
  deadline_2: 800n,
  deadline_3: 900n,
  review_deadline_1: 750n,
  review_deadline_2: 850n,
  review_deadline_3: 950n,
  bump: BigInt(bump3)
}, {
  client: client.publicKey,
  agreement: agreement3,
  system
});

send('submit_delivery_v2', {
  ...args3(1),
  receipt: new Uint8Array(32).fill(71)
}, {
  freelancer: freelancer.publicKey,
  agreement: agreement3
}, [freelancer]);

assert.equal(state3().milestone_1_submitted, true);
console.log('PASS third agreement created and milestone 1 delivered');

svm.warpToSlot(751n);

expectFail('open_dispute_v2 after review deadline', args3(1), {
  party: client.publicKey,
  agreement: agreement3
});

assert.equal(state3().milestone_1_disputed, false);
console.log('PASS late dispute rejected without freezing milestone');

const freelancerBalanceBeforeLateClaim =
  svm.getBalance(bytes(freelancer.publicKey));

send('claim_milestone_v2', {
  ...args3(1)
}, {
  freelancer: freelancer.publicKey,
  agreement: agreement3
});

assert.equal(state3().milestone_1_settled, true);
assert.equal(state3().remaining_balance, 2_000_000_000n);

assert.equal(
  svm.getBalance(bytes(freelancer.publicKey)) - freelancerBalanceBeforeLateClaim,
  amount
);

console.log('PASS freelancer can claim after review deadline when no dispute exists');

console.log('\nALL INITIAL AND ADDITIONAL PROOFPAY V2 TESTS PASSED');
