import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

const require = createRequire(
  `${process.env.HOME}/projects/Qora/packages/svm-tests/package.json`
);

const { LiteSvm, Account, FailedTransactionMetadata } =
  require(require.resolve('litesvm').replace(/index\.js$/, 'internal.js'));

const {
  Keypair,
  PublicKey,
  SystemProgram,
  Transaction
} = require('@solana/web3.js');

const { buildInstruction, decodeAccount } =
  await import(`${process.env.HOME}/projects/Qora/packages/client/dist/index.js`);

const svm = new LiteSvm();
svm.setSigverify(true);
svm.setBlockhashCheck(true);
svm.warpToSlot(100n);

const client = Keypair.fromSeed(
  Buffer.from('proofpay-test-client-seed-00000000000000000000000000000000').subarray(0, 32)
);
const freelancer = Keypair.fromSeed(
  Buffer.from('proofpay-test-freelancer-seed-000000000000000000000000000000').subarray(0, 32)
);
const program = Keypair.fromSeed(
  Buffer.from('proofpay-test-program-seed-000000000000000000000000000000000').subarray(0, 32)
);

const bytes = key => key.toBytes();
const system = SystemProgram.programId;

const idl = JSON.parse(readFileSync(
  `${process.env.HOME}/projects/proofpay/program/build/program.idl.json`,
  'utf8'
));

svm.airdrop(bytes(client.publicKey), 20_000_000_000n);
svm.airdrop(bytes(freelancer.publicKey), 5_000_000_000n);

svm.addProgramFromFile(
  bytes(program.publicKey),
  `${process.env.HOME}/projects/proofpay/program/build/program.so`
);

assert(svm.getAccount(bytes(program.publicKey)).executable());

const nonce = 1n;
const nonceSeed = Buffer.alloc(8);
nonceSeed.writeBigUInt64LE(nonce);

const [agreement, bump] = PublicKey.findProgramAddressSync(
  [
    Buffer.from('proofpay'),
    bytes(client.publicKey),
    nonceSeed
  ],
  program.publicKey
);

function send(name, args, accounts, signers) {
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

  tx.sign(client, ...signers);

  const result = svm.sendLegacyTransaction(tx.serialize());

  if (result instanceof FailedTransactionMetadata) {
    throw new Error(result.toString());
  }

  assert(result.computeUnitsConsumed() > 0);
  console.log(`PASS ${name}: ${result.computeUnitsConsumed()} CU`);
  return result;
}

console.log('Program loaded:', program.publicKey.toBase58());

send('create_agreement', {
  freelancer: bytes(freelancer.publicKey),
  nonce,
  amount_1: 1_000_000_000n,
  amount_2: 1_000_000_000n,
  amount_3: 1_000_000_000n,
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
}, []);

const account = svm.getAccount(bytes(agreement));

assert(account, 'Agreement account was not created');
assert.equal(account.data().length, 270);
assert.deepEqual(
  Buffer.from(account.owner()),
  Buffer.from(bytes(program.publicKey))
);

const state = decodeAccount(idl, 'Agreement', account.data());

assert.deepEqual([...state.client], [...bytes(client.publicKey)]);
assert.deepEqual([...state.freelancer], [...bytes(freelancer.publicKey)]);
assert.equal(state.nonce, nonce);
assert.equal(state.funded_total, 3_000_000_000n);
assert.equal(state.remaining_balance, 3_000_000_000n);
assert.equal(state.milestone_1_submitted, false);
assert.equal(state.milestone_1_settled, false);

console.log('PASS agreement created and funded');
console.log('Agreement PDA:', agreement.toBase58());
console.log('Remaining escrow:', Number(state.remaining_balance) / 1e9, 'SOL');

const receipt = new Uint8Array(32).fill(7);

send('submit_delivery', {
  client: bytes(client.publicKey),
  nonce,
  milestone: 1,
  receipt,
  bump: BigInt(bump)
}, {
  freelancer: freelancer.publicKey,
  agreement
}, [freelancer]);

const submittedState = decodeAccount(
  idl,
  'Agreement',
  svm.getAccount(bytes(agreement)).data()
);

assert.equal(submittedState.milestone_1_submitted, true);
assert.deepEqual(
  [...submittedState.milestone_1_receipt],
  [...receipt]
);

console.log('PASS milestone 1 delivery submitted');

const wrongRecipientFreelancerBalanceBefore = svm.getBalance(bytes(freelancer.publicKey));

send('approve_milestone', {
  nonce,
  milestone: 1,
  bump: BigInt(bump)
}, {
  client: client.publicKey,
  agreement,
  freelancer: freelancer.publicKey
}, []);

const approvedState = decodeAccount(
  idl,
  'Agreement',
  svm.getAccount(bytes(agreement)).data()
);

assert.equal(approvedState.milestone_1_settled, true);
assert.equal(approvedState.remaining_balance, 2_000_000_000n);
assert.equal(
  svm.getBalance(bytes(freelancer.publicKey)) - wrongRecipientFreelancerBalanceBefore,
  1_000_000_000n
);

console.log('PASS milestone 1 approved and 1 SOL released');
console.log('Remaining escrow:', Number(approvedState.remaining_balance) / 1e9, 'SOL');

// Submit milestone 2
const receipt2 = new Uint8Array(32).fill(8);

send('submit_delivery', {
  client: bytes(client.publicKey),
  nonce,
  milestone: 2,
  receipt: receipt2,
  bump: BigInt(bump)
}, {
  freelancer: freelancer.publicKey,
  agreement
}, [freelancer]);

// Move beyond milestone 2 review deadline (225)
svm.warpToSlot(226n);

const balanceBeforeClaim = svm.getBalance(bytes(freelancer.publicKey));

send('claim_milestone', {
  client: bytes(client.publicKey),
  nonce,
  milestone: 2,
  bump: BigInt(bump)
}, {
  freelancer: freelancer.publicKey,
  agreement
}, []);

const claimedState = decodeAccount(
  idl,
  'Agreement',
  svm.getAccount(bytes(agreement)).data()
);

assert.equal(claimedState.milestone_2_settled, true);
assert.equal(claimedState.remaining_balance, 1_000_000_000n);
assert.equal(
  svm.getBalance(bytes(freelancer.publicKey)) - balanceBeforeClaim,
  1_000_000_000n
);

console.log('PASS milestone 2 claimed after review deadline');
console.log('Remaining escrow:', Number(claimedState.remaining_balance) / 1e9, 'SOL');

// Move beyond milestone 3 delivery deadline (250)
svm.warpToSlot(251n);

send('refund_milestone', {
  freelancer: bytes(freelancer.publicKey),
  nonce,
  milestone: 3,
  bump: BigInt(bump)
}, {
  client: client.publicKey,
  agreement
}, []);

const refundedState = decodeAccount(
  idl,
  'Agreement',
  svm.getAccount(bytes(agreement)).data()
);

assert.equal(refundedState.milestone_3_settled, true);
assert.equal(refundedState.remaining_balance, 0n);

console.log('PASS milestone 3 refunded to client');
console.log('Remaining escrow:', Number(refundedState.remaining_balance) / 1e9, 'SOL');

// Security test: duplicate approval must fail without changing state.
const beforeDuplicate = svm.getAccount(bytes(agreement));
const beforeData = Buffer.from(beforeDuplicate.data());
const beforeLamports = beforeDuplicate.lamports();

const encodedDuplicate = buildInstruction(
  idl,
  'approve_milestone',
  { nonce, milestone: 1, bump: BigInt(bump) },
  {
    client: bytes(client.publicKey),
    agreement: bytes(agreement),
    freelancer: bytes(freelancer.publicKey)
  }
);

const duplicateIx = {
  programId: program.publicKey,
  keys: encodedDuplicate.accounts.map(a => ({
    pubkey: new PublicKey(a.address),
    isSigner: a.isSigner,
    isWritable: a.isWritable
  })),
  data: Buffer.from(encodedDuplicate.data)
};

svm.expireBlockhash();

const duplicateTx = new Transaction({
  feePayer: client.publicKey,
  recentBlockhash: svm.latestBlockhash()
}).add(duplicateIx);

duplicateTx.sign(client);

const duplicateResult = svm.sendLegacyTransaction(
  duplicateTx.serialize()
);

assert(
  duplicateResult instanceof FailedTransactionMetadata,
  'Duplicate approval should have failed'
);

assert(duplicateResult.meta().computeUnitsConsumed() > 0);

const afterDuplicate = svm.getAccount(bytes(agreement));

assert.deepEqual(
  Buffer.from(afterDuplicate.data()),
  beforeData
);
assert.equal(afterDuplicate.lamports(), beforeLamports);

console.log('PASS duplicate settlement rejected');
console.log('PASS rejected transaction left escrow unchanged');

// Security test: an unrelated wallet cannot submit delivery.
const intruder = Keypair.fromSeed(
  Buffer.from('proofpay-test-intruder-seed-0000000000000000000000000000000').subarray(0, 32)
);

assert(!(svm.airdrop(bytes(intruder.publicKey), 2_000_000_000n)
  instanceof FailedTransactionMetadata));

const beforeUnauthorized = Buffer.from(
  svm.getAccount(bytes(agreement)).data()
);

const unauthorized = buildInstruction(
  idl,
  'submit_delivery',
  {
    client: bytes(client.publicKey),
    nonce,
    milestone: 1,
    receipt: new Uint8Array(32).fill(9),
    bump: BigInt(bump)
  },
  {
    freelancer: bytes(intruder.publicKey),
    agreement: bytes(agreement)
  }
);

const unauthorizedIx = {
  programId: program.publicKey,
  keys: unauthorized.accounts.map(a => ({
    pubkey: new PublicKey(a.address),
    isSigner: a.isSigner,
    isWritable: a.isWritable
  })),
  data: Buffer.from(unauthorized.data)
};

svm.expireBlockhash();

const unauthorizedTx = new Transaction({
  feePayer: client.publicKey,
  recentBlockhash: svm.latestBlockhash()
}).add(unauthorizedIx);

unauthorizedTx.sign(client, intruder);

const unauthorizedResult = svm.sendLegacyTransaction(
  unauthorizedTx.serialize()
);

assert(
  unauthorizedResult instanceof FailedTransactionMetadata,
  'Unauthorized submission should fail'
);

assert.deepEqual(
  Buffer.from(svm.getAccount(bytes(agreement)).data()),
  beforeUnauthorized
);

console.log('PASS unauthorized delivery submission rejected');
console.log('PASS agreement state unchanged');

// Security test: an intruder cannot approve a milestone.
const beforeUnauthorizedApproval = Buffer.from(
  svm.getAccount(bytes(agreement)).data()
);
const freelancerBeforeUnauthorizedApproval =
  svm.getBalance(bytes(freelancer.publicKey));

const badApproval = buildInstruction(
  idl,
  'approve_milestone',
  { nonce, milestone: 1, bump: BigInt(bump) },
  {
    client: bytes(intruder.publicKey),
    agreement: bytes(agreement),
    freelancer: bytes(freelancer.publicKey)
  }
);

const badApprovalIx = {
  programId: program.publicKey,
  keys: badApproval.accounts.map(a => ({
    pubkey: new PublicKey(a.address),
    isSigner: a.isSigner,
    isWritable: a.isWritable
  })),
  data: Buffer.from(badApproval.data)
};

svm.expireBlockhash();

const badApprovalTx = new Transaction({
  feePayer: client.publicKey,
  recentBlockhash: svm.latestBlockhash()
}).add(badApprovalIx);

badApprovalTx.sign(client, intruder);

const badApprovalResult = svm.sendLegacyTransaction(
  badApprovalTx.serialize()
);

assert(
  badApprovalResult instanceof FailedTransactionMetadata,
  'Unauthorized approval should fail'
);

assert.deepEqual(
  Buffer.from(svm.getAccount(bytes(agreement)).data()),
  beforeUnauthorizedApproval
);

assert.equal(
  svm.getBalance(bytes(freelancer.publicKey)),
  freelancerBeforeUnauthorizedApproval
);

console.log('PASS unauthorized milestone approval rejected');
console.log('PASS freelancer received no unauthorized payment');

// Security test: claim before review deadline must fail.
svm.warpToSlot(200n);

const beforeEarlyClaim = Buffer.from(
  svm.getAccount(bytes(agreement)).data()
);
const freelancerBeforeEarlyClaim =
  svm.getBalance(bytes(freelancer.publicKey));

const earlyClaim = buildInstruction(
  idl,
  'claim_milestone',
  {
    client: bytes(client.publicKey),
    nonce,
    milestone: 1,
    bump: BigInt(bump)
  },
  {
    freelancer: bytes(freelancer.publicKey),
    agreement: bytes(agreement)
  }
);

const earlyClaimIx = {
  programId: program.publicKey,
  keys: earlyClaim.accounts.map(a => ({
    pubkey: new PublicKey(a.address),
    isSigner: a.isSigner,
    isWritable: a.isWritable
  })),
  data: Buffer.from(earlyClaim.data)
};

svm.expireBlockhash();

const earlyClaimTx = new Transaction({
  feePayer: client.publicKey,
  recentBlockhash: svm.latestBlockhash()
}).add(earlyClaimIx);

earlyClaimTx.sign(client);

const earlyClaimResult = svm.sendLegacyTransaction(
  earlyClaimTx.serialize()
);

assert(
  earlyClaimResult instanceof FailedTransactionMetadata,
  'Early claim should fail'
);

assert.deepEqual(
  Buffer.from(svm.getAccount(bytes(agreement)).data()),
  beforeEarlyClaim
);

assert.equal(
  svm.getBalance(bytes(freelancer.publicKey)),
  freelancerBeforeEarlyClaim
);

console.log('PASS early milestone claim rejected');
console.log('PASS escrow unchanged before review deadline');


// Create a fresh agreement specifically for the late-delivery test.
const nonce2 = 2n;
const nonceSeed2 = Buffer.alloc(8);
nonceSeed2.writeBigUInt64LE(nonce2);

const [agreement2, bump2] = PublicKey.findProgramAddressSync(
  [
    Buffer.from('proofpay'),
    bytes(client.publicKey),
    nonceSeed2
  ],
  program.publicKey
);

send('create_agreement', {
  freelancer: bytes(freelancer.publicKey),
  nonce: nonce2,
  amount_1: 1_000_000_000n,
  amount_2: 1_000_000_000n,
  amount_3: 1_000_000_000n,
  deadline_1: 310n,
  deadline_2: 320n,
  deadline_3: 330n,
  review_deadline_1: 315n,
  review_deadline_2: 325n,
  review_deadline_3: 335n,
  bump: BigInt(bump2)
}, {
  client: client.publicKey,
  agreement: agreement2,
  system
}, []);

svm.warpToSlot(311n);

const lateDelivery = buildInstruction(
  idl,
  'submit_delivery',
  {
    client: bytes(client.publicKey),
    nonce: nonce2,
    milestone: 1,
    receipt: new Uint8Array(32).fill(10),
    bump: BigInt(bump2)
  },
  {
    freelancer: bytes(freelancer.publicKey),
    agreement: bytes(agreement2)
  }
);

const lateDeliveryIx = {
  programId: program.publicKey,
  keys: lateDelivery.accounts.map(a => ({
    pubkey: new PublicKey(a.address),
    isSigner: a.isSigner,
    isWritable: a.isWritable
  })),
  data: Buffer.from(lateDelivery.data)
};

svm.expireBlockhash();

const lateDeliveryTx = new Transaction({
  feePayer: client.publicKey,
  recentBlockhash: svm.latestBlockhash()
}).add(lateDeliveryIx);

lateDeliveryTx.sign(client, freelancer);

const lateResult = svm.sendLegacyTransaction(
  lateDeliveryTx.serialize()
);

assert(lateResult instanceof FailedTransactionMetadata);
assert.equal(
  decodeAccount(idl, 'Agreement', svm.getAccount(bytes(agreement2)).data())
    .milestone_1_submitted,
  false
);

console.log('PASS late delivery rejected after deadline');
console.log('PASS fresh agreement remained unchanged');

// Security test: insufficient actual escrow funds must reject payment.
const agreementAccountBefore = svm.getAccount(bytes(agreement2));
const originalData = Buffer.from(agreementAccountBefore.data());

const rentMinimum = svm.minimumBalanceForRentExemption(270n);

svm.setAccount(
  bytes(agreement2),
  new Account(
    rentMinimum,
    agreementAccountBefore.data(),
    agreementAccountBefore.owner(),
    false,
    agreementAccountBefore.rentEpoch()
  )
);

svm.warpToSlot(331n);

const refundAttempt = buildInstruction(
  idl,
  'refund_milestone',
  {
    freelancer: bytes(freelancer.publicKey),
    nonce: nonce2,
    milestone: 1,
    bump: BigInt(bump2)
  },
  {
    client: bytes(client.publicKey),
    agreement: bytes(agreement2)
  }
);

const refundIx = {
  programId: program.publicKey,
  keys: refundAttempt.accounts.map(a => ({
    pubkey: new PublicKey(a.address),
    isSigner: a.isSigner,
    isWritable: a.isWritable
  })),
  data: Buffer.from(refundAttempt.data)
};

svm.expireBlockhash();

const refundTx = new Transaction({
  feePayer: client.publicKey,
  recentBlockhash: svm.latestBlockhash()
}).add(refundIx);

refundTx.sign(client);

const refundResult = svm.sendLegacyTransaction(refundTx.serialize());

assert(
  refundResult instanceof FailedTransactionMetadata,
  'Refund with insufficient actual escrow funds should fail'
);

const afterFailedRefund = svm.getAccount(bytes(agreement2));

assert.deepEqual(
  Buffer.from(afterFailedRefund.data()),
  originalData
);

assert.equal(afterFailedRefund.lamports(), rentMinimum);

console.log('PASS insufficient actual escrow funds rejected');
console.log('PASS failed refund rolled back agreement state');


// Deadline boundary tests using a fresh agreement.
const nonce3 = 3n;
const nonceSeed3 = Buffer.alloc(8);
nonceSeed3.writeBigUInt64LE(nonce3);

const [agreement3, bump3] = PublicKey.findProgramAddressSync(
  [
    Buffer.from('proofpay'),
    bytes(client.publicKey),
    nonceSeed3
  ],
  program.publicKey
);

send('create_agreement', {
  freelancer: bytes(freelancer.publicKey),
  nonce: nonce3,
  amount_1: 1_000_000_000n,
  amount_2: 1_000_000_000n,
  amount_3: 1_000_000_000n,
  deadline_1: 400n,
  deadline_2: 420n,
  deadline_3: 430n,
  review_deadline_1: 415n,
  review_deadline_2: 425n,
  review_deadline_3: 435n,
  bump: BigInt(bump3)
}, {
  client: client.publicKey,
  agreement: agreement3,
  system: SystemProgram.programId
}, []);

console.log('PASS third boundary-test agreement created');

// Delivery exactly at its deadline must succeed.
svm.warpToSlot(400n);

send('submit_delivery', {
  client: bytes(client.publicKey),
  nonce: nonce3,
  milestone: 1,
  receipt: Buffer.alloc(32, 1),
  bump: BigInt(bump3)
}, {
  freelancer: freelancer.publicKey,
  agreement: agreement3
}, [freelancer]);

console.log('PASS delivery accepted exactly at deadline');

// Approval exactly at review deadline must succeed.
svm.warpToSlot(415n);

send('approve_milestone', {
  nonce: nonce3,
  milestone: 1,
  bump: BigInt(bump3)
}, {
  client: client.publicKey,
  agreement: agreement3,
  freelancer: freelancer.publicKey
}, []);

console.log('PASS approval accepted exactly at review deadline');

// Submit milestone 2 at its delivery deadline.
svm.warpToSlot(420n);

send('submit_delivery', {
  client: bytes(client.publicKey),
  nonce: nonce3,
  milestone: 2,
  receipt: Buffer.alloc(32, 2),
  bump: BigInt(bump3)
}, {
  freelancer: freelancer.publicKey,
  agreement: agreement3
}, [freelancer]);

// Claim exactly at review deadline must fail.
svm.warpToSlot(425n);

assert.throws(() => send('claim_milestone', {
  client: bytes(client.publicKey),
  nonce: nonce3,
  milestone: 2,
  bump: BigInt(bump3)
}, {
  freelancer: freelancer.publicKey,
  agreement: agreement3
}, []));

console.log('PASS claim rejected exactly at review deadline');

// Refund exactly at delivery deadline must fail.
svm.warpToSlot(430n);

assert.throws(() => send('refund_milestone', {
  freelancer: bytes(freelancer.publicKey),
  nonce: nonce3,
  milestone: 3,
  bump: BigInt(bump3)
}, {
  client: client.publicKey,
  agreement: agreement3
}, []));

console.log('PASS refund rejected exactly at delivery deadline');

// Duplicate delivery submission must be rejected.
const beforeDuplicateDelivery = Buffer.from(
  svm.getAccount(bytes(agreement3)).data()
);

assert.throws(() => send('submit_delivery', {
  client: bytes(client.publicKey),
  nonce: nonce3,
  milestone: 2,
  receipt: Buffer.alloc(32, 9),
  bump: BigInt(bump3)
}, {
  freelancer: freelancer.publicKey,
  agreement: agreement3
}, [freelancer]));

assert.deepEqual(
  Buffer.from(svm.getAccount(bytes(agreement3)).data()),
  beforeDuplicateDelivery
);

console.log('PASS duplicate delivery submission rejected');
console.log('PASS agreement unchanged after duplicate submission');

// Invalid milestone numbers must be rejected.
const beforeInvalidMilestones = Buffer.from(
  svm.getAccount(bytes(agreement3)).data()
);

for (const invalidMilestone of [0, 4]) {
  assert.throws(() => send('submit_delivery', {
    client: bytes(client.publicKey),
    nonce: nonce3,
    milestone: invalidMilestone,
    receipt: Buffer.alloc(32, 7),
    bump: BigInt(bump3)
  }, {
    freelancer: freelancer.publicKey,
    agreement: agreement3
  }, [freelancer]));
}

assert.deepEqual(
  Buffer.from(svm.getAccount(bytes(agreement3)).data()),
  beforeInvalidMilestones
);

console.log('PASS milestone 0 rejected');
console.log('PASS milestone 4 rejected');
console.log('PASS agreement unchanged after invalid milestone attempts');

// Freelancer must not be able to authorize a client refund.
const beforeUnauthorizedRefund = Buffer.from(
  svm.getAccount(bytes(agreement3)).data()
);

const unauthorizedRefund = buildInstruction(
  idl,
  'refund_milestone',
  {
    freelancer: bytes(freelancer.publicKey),
    nonce: nonce3,
    milestone: 3,
    bump: BigInt(bump3)
  },
  {
    client: bytes(freelancer.publicKey),
    agreement: bytes(agreement3)
  }
);

const unauthorizedRefundIx = {
  programId: program.publicKey,
  keys: unauthorizedRefund.accounts.map(a => ({
    pubkey: new PublicKey(a.address),
    isSigner: a.isSigner,
    isWritable: a.isWritable
  })),
  data: Buffer.from(unauthorizedRefund.data)
};

svm.expireBlockhash();

const unauthorizedRefundTx = new Transaction({
  feePayer: freelancer.publicKey,
  recentBlockhash: svm.latestBlockhash()
}).add(unauthorizedRefundIx);

unauthorizedRefundTx.sign(freelancer);

const unauthorizedRefundResult = svm.sendLegacyTransaction(
  unauthorizedRefundTx.serialize()
);

assert(unauthorizedRefundResult instanceof FailedTransactionMetadata);

assert.deepEqual(
  Buffer.from(svm.getAccount(bytes(agreement3)).data()),
  beforeUnauthorizedRefund
);

console.log('PASS unauthorized refund rejected');
console.log('PASS agreement unchanged after unauthorized refund');

// Wrong payment recipient must be rejected.
const nonce4 = 4n;
const nonceSeed4 = Buffer.alloc(8);
nonceSeed4.writeBigUInt64LE(nonce4);

const [agreement4, bump4] = PublicKey.findProgramAddressSync(
  [
    Buffer.from('proofpay'),
    bytes(client.publicKey),
    nonceSeed4
  ],
  program.publicKey
);

const outsider = Keypair.generate();
svm.airdrop(bytes(outsider.publicKey), 1_000_000_000n);

send('create_agreement', {
  freelancer: bytes(freelancer.publicKey),
  nonce: nonce4,
  amount_1: 1_000_000_000n,
  amount_2: 1_000_000_000n,
  amount_3: 1_000_000_000n,
  deadline_1: 500n,
  deadline_2: 520n,
  deadline_3: 530n,
  review_deadline_1: 515n,
  review_deadline_2: 525n,
  review_deadline_3: 535n,
  bump: BigInt(bump4)
}, {
  client: client.publicKey,
  agreement: agreement4,
  system: SystemProgram.programId
}, []);

send('submit_delivery', {
  client: bytes(client.publicKey),
  nonce: nonce4,
  milestone: 1,
  receipt: Buffer.alloc(32, 4),
  bump: BigInt(bump4)
}, {
  freelancer: freelancer.publicKey,
  agreement: agreement4
}, [freelancer]);

const beforeWrongRecipient = Buffer.from(
  svm.getAccount(bytes(agreement4)).data()
);
const wrongRecipientBalanceBefore = svm.getBalance(bytes(freelancer.publicKey));

assert.throws(() => send('approve_milestone', {
  nonce: nonce4,
  milestone: 1,
  bump: BigInt(bump4)
}, {
  client: client.publicKey,
  agreement: agreement4,
  freelancer: outsider.publicKey
}, []));

assert.deepEqual(
  Buffer.from(svm.getAccount(bytes(agreement4)).data()),
  beforeWrongRecipient
);

assert.equal(
  svm.getBalance(bytes(freelancer.publicKey)),
  wrongRecipientBalanceBefore
);

console.log('PASS wrong payment recipient rejected');
console.log('PASS agreement unchanged after wrong-recipient attempt');
console.log('PASS freelancer received no redirected payment');

// Wrong client address must not allow access to another agreement.
const beforeWrongClient = Buffer.from(
  svm.getAccount(bytes(agreement4)).data()
);

const wrongClientAttempt = buildInstruction(
  idl,
  'submit_delivery',
  {
    client: bytes(outsider.publicKey),
    nonce: nonce4,
    milestone: 2,
    receipt: Buffer.alloc(32, 8),
    bump: BigInt(bump4)
  },
  {
    freelancer: bytes(freelancer.publicKey),
    agreement: bytes(agreement4)
  }
);

const wrongClientIx = {
  programId: program.publicKey,
  keys: wrongClientAttempt.accounts.map(a => ({
    pubkey: new PublicKey(a.address),
    isSigner: a.isSigner,
    isWritable: a.isWritable
  })),
  data: Buffer.from(wrongClientAttempt.data)
};

svm.expireBlockhash();

const wrongClientTx = new Transaction({
  feePayer: freelancer.publicKey,
  recentBlockhash: svm.latestBlockhash()
}).add(wrongClientIx);

wrongClientTx.sign(freelancer);

const wrongClientResult = svm.sendLegacyTransaction(
  wrongClientTx.serialize()
);

assert(wrongClientResult instanceof FailedTransactionMetadata);

assert.deepEqual(
  Buffer.from(svm.getAccount(bytes(agreement4)).data()),
  beforeWrongClient
);

console.log('PASS wrong client PDA derivation rejected');
console.log('PASS agreement unchanged after wrong client attempt');

// Wrong nonce must not allow access to an existing agreement.
const beforeWrongNonce = Buffer.from(
  svm.getAccount(bytes(agreement4)).data()
);

const wrongNonceAttempt = buildInstruction(
  idl,
  'submit_delivery',
  {
    client: bytes(client.publicKey),
    nonce: 99n,
    milestone: 2,
    receipt: Buffer.alloc(32, 6),
    bump: BigInt(bump4)
  },
  {
    freelancer: bytes(freelancer.publicKey),
    agreement: bytes(agreement4)
  }
);

const wrongNonceIx = {
  programId: program.publicKey,
  keys: wrongNonceAttempt.accounts.map(a => ({
    pubkey: new PublicKey(a.address),
    isSigner: a.isSigner,
    isWritable: a.isWritable
  })),
  data: Buffer.from(wrongNonceAttempt.data)
};

svm.expireBlockhash();

const wrongNonceTx = new Transaction({
  feePayer: freelancer.publicKey,
  recentBlockhash: svm.latestBlockhash()
}).add(wrongNonceIx);

wrongNonceTx.sign(freelancer);

const wrongNonceResult = svm.sendLegacyTransaction(
  wrongNonceTx.serialize()
);

assert(wrongNonceResult instanceof FailedTransactionMetadata);

assert.deepEqual(
  Buffer.from(svm.getAccount(bytes(agreement4)).data()),
  beforeWrongNonce
);

console.log('PASS wrong nonce PDA derivation rejected');
console.log('PASS agreement unchanged after wrong nonce attempt');

// Invalid agreement creation must be rejected.
const invalidCreationCases = [
  {
    name: 'zero milestone amount',
    freelancer: freelancer.publicKey,
    amount_1: 0n,
    review_deadline_1: 515n
  },
  {
    name: 'client hiring themselves',
    freelancer: client.publicKey,
    amount_1: 1_000_000_000n,
    review_deadline_1: 515n
  },
  {
    name: 'review deadline before delivery',
    freelancer: freelancer.publicKey,
    amount_1: 1_000_000_000n,
    review_deadline_1: 499n
  }
];

for (const [index, invalidCase] of invalidCreationCases.entries()) {
  const invalidNonce = 10n + BigInt(index);
  const invalidNonceSeed = Buffer.alloc(8);
  invalidNonceSeed.writeBigUInt64LE(invalidNonce);

  const [invalidAgreement, invalidBump] =
    PublicKey.findProgramAddressSync(
      [
        Buffer.from('proofpay'),
        bytes(client.publicKey),
        invalidNonceSeed
      ],
      program.publicKey
    );

  assert.throws(() => send('create_agreement', {
    freelancer: bytes(invalidCase.freelancer),
    nonce: invalidNonce,
    amount_1: invalidCase.amount_1,
    amount_2: 1_000_000_000n,
    amount_3: 1_000_000_000n,
    deadline_1: 500n,
    deadline_2: 520n,
    deadline_3: 530n,
    review_deadline_1: invalidCase.review_deadline_1,
    review_deadline_2: 525n,
    review_deadline_3: 535n,
    bump: BigInt(invalidBump)
  }, {
    client: client.publicKey,
    agreement: invalidAgreement,
    system: SystemProgram.programId
  }, []));

  assert.equal(svm.getAccount(bytes(invalidAgreement)), null);

  console.log(`PASS ${invalidCase.name} rejected`);
}

console.log('PASS no invalid agreement accounts were created');

// Existing agreement PDA must not be initialized twice.
const beforeReinitialization = svm.getAccount(bytes(agreement4));
const originalAgreementData = Buffer.from(beforeReinitialization.data());
const originalAgreementLamports = beforeReinitialization.lamports();

assert.throws(() => send('create_agreement', {
  freelancer: bytes(freelancer.publicKey),
  nonce: nonce4,
  amount_1: 2_000_000_000n,
  amount_2: 2_000_000_000n,
  amount_3: 2_000_000_000n,
  deadline_1: 600n,
  deadline_2: 620n,
  deadline_3: 630n,
  review_deadline_1: 615n,
  review_deadline_2: 625n,
  review_deadline_3: 635n,
  bump: BigInt(bump4)
}, {
  client: client.publicKey,
  agreement: agreement4,
  system: SystemProgram.programId
}, []));

const afterReinitialization = svm.getAccount(bytes(agreement4));

assert.deepEqual(
  Buffer.from(afterReinitialization.data()),
  originalAgreementData
);

assert.equal(
  afterReinitialization.lamports(),
  originalAgreementLamports
);

console.log('PASS duplicate agreement initialization rejected');
console.log('PASS original agreement data and balance preserved');
