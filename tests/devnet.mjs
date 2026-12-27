import { createRequire } from 'node:module';
import { Client } from '../client/dist/index.js';

const sdkRequire = createRequire(
  new URL('../../Qora/packages/sdk/package.json', import.meta.url)
);
const kit = sdkRequire('@solana/kit');

const {
  generateKeyPairSigner,
  address
} = kit;

const PROGRAM_ID = address(
  '8k9jMACTRtkSQgerzGdozNPn5HMiNbDFqc1zqGa5w8Gb'
);

const RPC_URL = 'https://api.devnet.solana.com';
const client = new Client(PROGRAM_ID, RPC_URL);

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function confirmSignature(signature, label) {
  for (let i = 0; i < 90; i++) {
    const result = await client.rpc
      .getSignatureStatuses([signature], {
        searchTransactionHistory: true
      })
      .send();

    const status = result.value[0];

    if (status?.err) {
      throw new Error(`${label} failed: ${JSON.stringify(status.err)}`);
    }

    if (
      status?.confirmationStatus === 'confirmed' ||
      status?.confirmationStatus === 'finalized'
    ) {
      console.log(`PASS ${label}: ${signature}`);
      return signature;
    }

    await sleep(1000);
  }

  throw new Error(`${label}: confirmation timed out`);
}

async function fundWallet(signer, label) {
  console.log(`${label} wallet: ${signer.address}`);
  console.log(`Fund this address with at least 0.1 SOL using a Devnet faucet.`);
  console.log(`Waiting for ${label} balance...`);

  while (true) {
    const balance = await client.rpc
      .getBalance(signer.address, { commitment: 'confirmed' })
      .send();

    if (balance.value >= 100_000_000n) {
      console.log(`${label} funded: ${balance.value} lamports`);
      return;
    }

    await sleep(3000);
  }
}

async function waitForSlot(target) {
  console.log(`Waiting for slot ${target}...`);

  while (true) {
    const slot = await client.rpc.getSlot({ commitment: 'confirmed' }).send();

    if (slot > target) {
      console.log(`Reached slot ${slot}`);
      return;
    }

    await sleep(1000);
  }
}

async function execute(name, args, accounts, payer, label) {
  const derived = await client[`derive_${name}`](args, accounts);

  const instruction = client[`instruction_${name}`](
    derived.args,
    derived.accounts
  );

  const transaction = await client.build([instruction], payer);
  const signature = await client.submit(transaction);

  await confirmSignature(signature, label);
  return { signature, ...derived };
}

async function main() {
  console.log('PROOFPAY DEVNET INTEGRATION TEST');
  console.log('Program:', PROGRAM_ID);

  const payer = await generateKeyPairSigner();
  const freelancer = await generateKeyPairSigner();

  console.log('Funding fresh test wallets...');

  await fundWallet(payer, 'Client');
  await fundWallet(freelancer, 'Freelancer');

  const currentSlot = await client.rpc
    .getSlot({ commitment: 'confirmed' })
    .send();

  const nonce = BigInt(Date.now());

  const deadlines = {
    delivery1: currentSlot + 300n,
    review1: currentSlot + 400n,
    delivery2: currentSlot + 500n,
    review2: currentSlot + 600n,
    delivery3: currentSlot + 700n,
    review3: currentSlot + 800n
  };

  const amount = 10_000_000n;

  console.log('Creating agreement...');

  const created = await execute(
    'create_agreement',
    {
      freelancer: freelancer.address,
      nonce,
      amount_1: amount,
      amount_2: amount,
      amount_3: amount,
      deadline_1: deadlines.delivery1,
      deadline_2: deadlines.delivery2,
      deadline_3: deadlines.delivery3,
      review_deadline_1: deadlines.review1,
      review_deadline_2: deadlines.review2,
      review_deadline_3: deadlines.review3,
    },
    { client: payer },
    payer,
    'Create agreement'
  );

  const agreement = created.accounts.agreement;

  console.log('Agreement PDA:', agreement);
  console.log('Agreement funded with 0.03 SOL');

  console.log('Submitting milestone 1...');

  await execute(
    'submit_delivery',
    {
      client: payer.address,
      nonce,
      milestone: 1n,
      receipt: new Uint8Array(32).fill(1),
    },
    {
      freelancer,
      agreement
    },
    freelancer,
    'Submit milestone 1'
  );

  await execute(
    'approve_milestone',
    {
      nonce,
      milestone: 1n,
    },
    {
      client: payer,
      agreement,
      freelancer: freelancer.address
    },
    payer,
    'Approve milestone 1'
  );

  console.log('Submitting milestone 2...');

  await execute(
    'submit_delivery',
    {
      client: payer.address,
      nonce,
      milestone: 2n,
      receipt: new Uint8Array(32).fill(2),
    },
    {
      freelancer,
      agreement
    },
    freelancer,
    'Submit milestone 2'
  );

  await waitForSlot(deadlines.review2 + 1n);

  await execute(
    'claim_milestone',
    {
      client: payer.address,
      nonce,
      milestone: 2n,
    },
    {
      freelancer,
      agreement
    },
    freelancer,
    'Claim milestone 2'
  );

  await waitForSlot(deadlines.delivery3 + 1n);

  await execute(
    'refund_milestone',
    {
      freelancer: freelancer.address,
      nonce,
      milestone: 3n,
    },
    {
      client: payer,
      agreement
    },
    payer,
    'Refund milestone 3'
  );

  const finalState = await client.fetch_Agreement(agreement);

  console.log('\nALL DEVNET TESTS PASSED');
  console.log('Agreement:', agreement);
  console.log('Client:', payer.address);
  console.log('Freelancer:', freelancer.address);
  console.log('Remaining balance:', finalState.remaining_balance.toString());
  console.log('Settled milestones:', finalState.settled);
}

main().catch(error => {
  console.error('\nDEVNET TEST FAILED');
  console.error(error);
  process.exitCode = 1;
});
