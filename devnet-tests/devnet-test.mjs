import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(
  `${process.env.HOME}/projects/Qora/packages/svm-tests/package.json`
);

const {
  Connection,
  Keypair,
  PublicKey,
  SystemProgram,
  Transaction,
  TransactionInstruction
} = require('@solana/web3.js');

const { buildInstruction, decodeAccount } =
  await import(`${process.env.HOME}/projects/Qora/packages/client/dist/index.js`);

const ROOT = `${process.env.HOME}/projects/proofpay`;
const PROGRAM_ID = new PublicKey(
  'BjxrZRbu6RQJjGbRyJya9nHjyCYSFHHjYPfWEYvzEV4v'
);

const connection = new Connection(
  'https://api.devnet.solana.com',
  'confirmed'
);

const idl = JSON.parse(
  readFileSync(`${ROOT}/program-v2/build/program.idl.json`, 'utf8')
);

function loadWallet(name) {
  const secret = JSON.parse(
    readFileSync(`${ROOT}/devnet-tests/wallets/${name}.json`, 'utf8')
  );
  return Keypair.fromSecretKey(Uint8Array.from(secret));
}

const client = loadWallet('client');
const freelancer = loadWallet('freelancer');
const arbitrator = loadWallet('arbitrator');

const results = {
  network: 'Solana Devnet',
  programId: PROGRAM_ID.toBase58(),
  tests: [],
  startedAt: new Date().toISOString()
};

function saveResults() {
  writeFileSync(
    `${ROOT}/devnet-tests/results.json`,
    JSON.stringify(results, null, 2)
  );
}

function record(name, signature, status = 'PASS') {
  results.tests.push({
    name,
    status,
    signature: signature ?? null
  });
  saveResults();

  console.log(`\n${status}: ${name}`);
  if (signature) console.log(`Signature: ${signature}`);
}

function u64le(value) {
  const buffer = Buffer.alloc(8);
  buffer.writeBigUInt64LE(BigInt(value));
  return buffer;
}

function deriveAgreement(owner, nonce) {
  return PublicKey.findProgramAddressSync(
    [
      Buffer.from('proofpay-v2'),
      owner.publicKey.toBuffer(),
      u64le(nonce)
    ],
    PROGRAM_ID
  );
}

async function sendInstruction(
  name,
  args,
  accounts,
  feePayer,
  additionalSigners = []
) {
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

  const instruction = new TransactionInstruction({
    programId: PROGRAM_ID,
    keys: encoded.accounts.map(account => ({
      pubkey: new PublicKey(account.address),
      isSigner: account.isSigner,
      isWritable: account.isWritable
    })),
    data: Buffer.from(encoded.data)
  });

  const transaction = new Transaction().add(instruction);
  transaction.feePayer = feePayer.publicKey;

  const latest = await connection.getLatestBlockhash('confirmed');
  transaction.recentBlockhash = latest.blockhash;

  const signers = [
    ...new Map(
      [feePayer, ...additionalSigners].map(signer => [
        signer.publicKey.toBase58(),
        signer
      ])
    ).values()
  ];

  transaction.sign(...signers);

  const signature = await connection.sendRawTransaction(
    transaction.serialize(),
    { preflightCommitment: 'confirmed' }
  );

  const confirmation = await connection.confirmTransaction(
    {
      signature,
      blockhash: latest.blockhash,
      lastValidBlockHeight: latest.lastValidBlockHeight
    },
    'confirmed'
  );

  if (confirmation.value.err) {
    throw new Error(
      `${name} failed: ${JSON.stringify(confirmation.value.err)}`
    );
  }

  return signature;
}

async function waitUntilSlot(target) {
  console.log(`Waiting for slot ${target}...`);

  while ((await connection.getSlot('confirmed')) <= target) {
    await new Promise(resolve => setTimeout(resolve, 700));
  }
}

async function verifyAccount(pda, expected = {}) {
  const account = await connection.getAccountInfo(pda, 'confirmed');

  assert.ok(account, 'Agreement account does not exist');
  assert.equal(
    account.owner.toBase58(),
    PROGRAM_ID.toBase58(),
    'Agreement has incorrect owner'
  );

  const decoded = decodeAccount(idl, 'AgreementV2', account.data);

  for (const [field, value] of Object.entries(expected)) {
    if (typeof decoded[field] === 'bigint') {
      assert.equal(decoded[field], BigInt(value), `Unexpected ${field}`);
    } else {
      assert.equal(decoded[field], value, `Unexpected ${field}`);
    }
  }

  console.log('On-chain account state verified:', expected);
  return decoded;
}

async function createAgreement(nonce, deadlines) {
  const [agreement, bump] = deriveAgreement(client, nonce);
  const amount = 100_000n;

  const signature = await sendInstruction(
    'create_agreement_v2',
    {
      freelancer: freelancer.publicKey.toBytes(),
      arbitrator: arbitrator.publicKey.toBytes(),
      nonce,
      amount_1: amount,
      amount_2: amount,
      amount_3: amount,
      deadline_1: BigInt(deadlines[0]),
      deadline_2: BigInt(deadlines[1]),
      deadline_3: BigInt(deadlines[2]),
      review_deadline_1: BigInt(deadlines[3]),
      review_deadline_2: BigInt(deadlines[4]),
      review_deadline_3: BigInt(deadlines[5]),
      bump
    },
    {
      client: client.publicKey,
      agreement,
      system: SystemProgram.programId
    },
    client
  );

  record('Create funded V2 agreement', signature);

  await verifyAccount(agreement, {
    milestone_1_submitted: false,
    milestone_2_submitted: false,
    milestone_3_submitted: false
  });

  return { agreement, bump, nonce };
}

async function submitDelivery(ctx, milestone) {
  const receipt = Buffer.alloc(32, milestone + 10);

  const signature = await sendInstruction(
    'submit_delivery_v2',
    {
      client: client.publicKey.toBytes(),
      nonce: ctx.nonce,
      milestone,
      receipt,
      bump: ctx.bump
    },
    {
      freelancer: freelancer.publicKey,
      agreement: ctx.agreement
    },
    freelancer
  );

  record(`Submit delivery for milestone ${milestone}`, signature);
}

async function rejectDuplicateDelivery(ctx) {
  let rejected = false;

  try {
    await sendInstruction(
      'submit_delivery_v2',
      {
        client: client.publicKey.toBytes(),
        nonce: ctx.nonce,
        milestone: 1,
        receipt: Buffer.alloc(32, 99),
        bump: ctx.bump
      },
      {
        freelancer: freelancer.publicKey,
        agreement: ctx.agreement
      },
      freelancer
    );
  } catch (error) {
    rejected = true;
    record(
      'Reject duplicate milestone delivery',
      null,
      'PASS'
    );
    console.log('Expected rejection:', error.message);
  }

  assert.ok(rejected, 'Duplicate delivery was incorrectly accepted');
}

async function openDispute(ctx) {
  const signature = await sendInstruction(
    'open_dispute_v2',
    {
      client: client.publicKey.toBytes(),
      nonce: ctx.nonce,
      milestone: 1,
      bump: ctx.bump
    },
    {
      party: client.publicKey,
      agreement: ctx.agreement
    },
    client
  );

  record('Open milestone 1 dispute', signature);
}

async function submitEvidence(ctx, party, signer, marker) {
  const signature = await sendInstruction(
    'submit_evidence_v2',
    {
      client: client.publicKey.toBytes(),
      nonce: ctx.nonce,
      milestone: 1,
      evidence_hash: Buffer.alloc(32, marker),
      bump: ctx.bump
    },
    {
      party: party.publicKey,
      agreement: ctx.agreement
    },
    signer
  );

  record(
    `Submit dispute evidence (${signer === client ? 'client' : 'freelancer'})`,
    signature
  );
}

async function resolveDispute(ctx) {
  const signature = await sendInstruction(
    'resolve_dispute_v2',
    {
      client: client.publicKey.toBytes(),
      nonce: ctx.nonce,
      milestone: 1,
      outcome: 1,
      bump: ctx.bump
    },
    {
      arbitrator: arbitrator.publicKey,
      agreement: ctx.agreement,
      recipient: freelancer.publicKey
    },
    arbitrator
  );

  record('Arbitrator resolves dispute in freelancer favour', signature);

  await verifyAccount(ctx.agreement, {
    milestone_1_settled: true,
    milestone_1_resolution: 1
  });
}

async function approveMilestone(ctx, milestone) {
  const signature = await sendInstruction(
    'approve_milestone_v2',
    {
      nonce: ctx.nonce,
      milestone,
      bump: ctx.bump
    },
    {
      client: client.publicKey,
      agreement: ctx.agreement,
      freelancer: freelancer.publicKey
    },
    client
  );

  record(`Client approves milestone ${milestone}`, signature);
}

async function claimMilestone(ctx, milestone) {
  const signature = await sendInstruction(
    'claim_milestone_v2',
    {
      client: client.publicKey.toBytes(),
      nonce: ctx.nonce,
      milestone,
      bump: ctx.bump
    },
    {
      freelancer: freelancer.publicKey,
      agreement: ctx.agreement
    },
    client
  );

  record(`Freelancer claims milestone ${milestone}`, signature);
}

async function refundMilestone(ctx, milestone) {
  const signature = await sendInstruction(
    'refund_milestone_v2',
    {
      freelancer: freelancer.publicKey.toBytes(),
      nonce: ctx.nonce,
      milestone,
      bump: ctx.bump
    },
    {
      client: client.publicKey,
      agreement: ctx.agreement
    },
    client
  );

  record(`Client refunds expired milestone ${milestone}`, signature);
}

async function main() {
  mkdirSync(`${ROOT}/devnet-tests`, { recursive: true });

  console.log('\nPROOFPAY V2 DEVNET INTEGRATION TEST');
  console.log('Program:', PROGRAM_ID.toBase58());
  console.log('Client:', client.publicKey.toBase58());
  console.log('Freelancer:', freelancer.publicKey.toBase58());
  console.log('Arbitrator:', arbitrator.publicKey.toBase58());

  const program = await connection.getAccountInfo(PROGRAM_ID);
  assert.ok(program?.executable, 'V2 program is not executable');

  const balances = await Promise.all([
    connection.getBalance(client.publicKey),
    connection.getBalance(freelancer.publicKey),
    connection.getBalance(arbitrator.publicKey)
  ]);

  console.log('\nWallet balances (SOL):', balances.map(x => x / 1e9));

  assert.ok(balances[0] > 10_000_000, 'Client needs more Devnet SOL');
  assert.ok(balances[1] > 2_000_000, 'Freelancer needs more Devnet SOL');
  assert.ok(balances[2] > 2_000_000, 'Arbitrator needs more Devnet SOL');

  const start = await connection.getSlot('confirmed');
  const nonce = BigInt(Date.now());

  const first = await createAgreement(nonce, [
    start + 300,
    start + 500,
    start + 700,
    start + 450,
    start + 650,
    start + 850
  ]);

  await submitDelivery(first, 1);
  await rejectDuplicateDelivery(first);
  await openDispute(first);
  await submitEvidence(first, client, client, 21);
  await submitEvidence(first, freelancer, freelancer, 22);
  await resolveDispute(first);

  await submitDelivery(first, 2);
  await approveMilestone(first, 2);

  await submitDelivery(first, 3);
  await waitUntilSlot(start + 850);
  await claimMilestone(first, 3);

  await verifyAccount(first.agreement, {
    milestone_1_settled: true,
    milestone_2_settled: true,
    milestone_3_settled: true,
    remaining_balance: 0n
  });

  const refundStart = await connection.getSlot('confirmed');
  const refundNonce = nonce + 1n;

  const second = await createAgreement(refundNonce, [
    refundStart + 200,
    refundStart + 400,
    refundStart + 600,
    refundStart + 350,
    refundStart + 550,
    refundStart + 750
  ]);

  await waitUntilSlot(refundStart + 200);
  await refundMilestone(second, 1);

  await verifyAccount(second.agreement, {
    milestone_1_settled: true,
    remaining_balance: 200000n
  });

  results.finishedAt = new Date().toISOString();
  results.result = 'ALL DEVNET TESTS PASSED';
  saveResults();

  console.log('\n====================================');
  console.log('ALL PROOFPAY V2 DEVNET TESTS PASSED');
  console.log('====================================');
  console.log(`Results saved to ${ROOT}/devnet-tests/results.json`);
}

main().catch(error => {
  results.result = 'FAILED';
  results.error = error.stack ?? error.message;
  saveResults();

  console.error('\nDEVNET TEST FAILED:');
  console.error(error);
  process.exitCode = 1;
});
