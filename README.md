# PROOFPAY

### Deadline-Aware Milestone Escrow on Solana

**A three-milestone SOL escrow protocol written in Qora.**

PROOFPAY is an experimental Solana smart contract that implements milestone-based payment agreements between clients and freelancers.

The protocol uses predefined delivery deadlines, review periods and permission-controlled settlement paths to manage escrowed SOL. Each agreement supports three independently tracked milestones, with funds deposited into a Program Derived Address (PDA) during creation.

Built with Qora, compiled to Solana bytecode, and deployed on Solana Devnet.

---

## Table of Contents

1. [Protocol Overview](#1-protocol-overview)
2. [A Practical Example](#2-a-practical-example)
3. [Problem Statement](#3-problem-statement)
4. [Design and Approach](#4-design-and-approach)
5. [Core Features](#5-core-features)
6. [System Architecture](#6-system-architecture)
7. [Milestone Lifecycle](#7-milestone-lifecycle)
8. [Program Instructions](#8-program-instructions)
9. [On-Chain Account Model](#9-on-chain-account-model)
10. [Security and State Validation](#10-security-and-state-validation)
11. [Technology Stack](#11-technology-stack)
12. [Development Setup](#12-development-setup)
13. [Testing](#13-testing)
14. [V1 Devnet Deployment](#14-v1-devnet-deployment)
15. [V1 Transaction Evidence](#15-v1-transaction-evidence)
16. [V1 Limitations and Future Work](#16-v1-limitations-and-future-work)
17. [License](#17-license)
18. [PROOFPAY V2](#18-proofpay-v2)
19. [V2 Program Instructions](#19-v2-program-instructions)
20. [V2 Dispute Resolution](#20-v2-dispute-resolution)
21. [V2 Deployment and Verification](#21-v2-deployment-and-verification)
22. [V2 Devnet Integration Tests](#22-v2-devnet-integration-tests)
23. [V2 Security and Limitations](#23-v2-security-and-limitations)
24. [Repository Structure](#24-repository-structure)

---

## 1. Protocol Overview

PROOFPAY provides a program-enforced escrow mechanism for agreements that divide payments into three milestones.

When creating an agreement, the client defines:

- The freelancer's Solana address.
- Three milestone payment amounts.
- A delivery deadline for each milestone.
- A review deadline for each milestone.

The client deposits the full agreement amount into the agreement PDA.

The freelancer submits a 32-byte delivery receipt hash for each completed milestone. The client can approve a submitted milestone during its review period.

If the client does not approve before the review deadline expires, the freelancer becomes eligible to claim the payment.

If the freelancer fails to submit a milestone before its delivery deadline, the client becomes eligible to refund that milestone after the deadline.

Each milestone maintains independent submission and settlement state.

### Protocol objectives

1. Conditional payment release.
2. Deadline-based settlement.
3. Participant authorization.
4. Independent milestone tracking.
5. Transparent escrow accounting.

## 2. A Practical Example

Imagine a client hires a developer to build a website for 3 SOL.

The agreement divides the payment into three milestones.

| Milestone | Work | Payment |
|---|---|---:|
| 1 | Website design | 1 SOL |
| 2 | Frontend development | 1 SOL |
| 3 | Final delivery | 1 SOL |
| **Total** | **3 milestones** | **3 SOL** |

The client deposits the full 3 SOL into the escrow PDA.

Possible settlement outcomes:

- **Client approval:** The freelancer submits work and the client approves it. The payment is released.
- **Freelancer claim:** The freelancer submits work, but the client fails to approve before the review deadline. The freelancer can claim payment after expiry.
- **Client refund:** The freelancer fails to submit work before the delivery deadline. The client can recover the milestone payment after expiry.

These settlement paths allow each milestone to be handled independently.

## 3. Problem Statement

Milestone-based freelance agreements create a coordination problem between payment and delivery.

Clients want assurance that payment corresponds to completed work. Freelancers want assurance that completed work cannot remain unpaid indefinitely because a client delays approval.

Traditional arrangements can leave these conditions dependent on manual enforcement, centralized platforms or informal agreements.

PROOFPAY addresses three risks:

- **Payment uncertainty:** Funds are deposited into an on-chain escrow account.
- **Delayed approval:** Review deadlines establish when a freelancer can claim payment.
- **Missed delivery:** Delivery deadlines establish when a client can recover unearned milestone funds.

The objective is to encode these conditions into verifiable program logic.

## 4. Design and Approach

PROOFPAY uses a stateful Solana program to manage agreement funding and milestone settlement.

Its design follows four principles.

### Upfront escrow funding

The client deposits the combined value of all three milestones when creating an agreement.

### Explicit participant permissions

The program validates the participant authorized to perform each action.

### Independent milestone state

Each milestone maintains its own amount, deadlines, receipt hash, submission status and settlement status.

### Deadline-dependent settlement

The program evaluates the current Solana slot against the relevant deadline before permitting settlement.

## 5. Core Features

| Feature | Implementation |
|---|---|
| Three-milestone agreements | Independent milestone tracking |
| SOL escrow | PDA-funded agreements |
| Delivery commitments | 32-byte receipt hashes |
| Review periods | Per-milestone deadlines |
| Deadline enforcement | Solana slot validation |
| Client approval | Releases milestone payment |
| Freelancer claim | Claim after review expiry |
| Client refund | Refund after missed delivery |
| State protection | Submission and settlement flags |
| Balance accounting | Original and remaining escrow balance |
| Program events | Agreement and settlement events |

## 6. System Architecture

PROOFPAY consists of the client, freelancer, Qora program, agreement PDA and Solana runtime.

### Architecture

```mermaid
flowchart TD
    CLIENT[Client]
    FREELANCER[Freelancer]
    PROGRAM[PROOFPAY Program]
    PDA[Agreement PDA]
    STATE[Milestone State and Escrow]
    SYSTEM[Solana System Program]

    CLIENT -->|Create and fund agreement| PROGRAM
    FREELANCER -->|Submit delivery| PROGRAM
    CLIENT -->|Approve milestone| PROGRAM
    FREELANCER -->|Claim payment| PROGRAM
    CLIENT -->|Refund eligible milestone| PROGRAM

    PROGRAM --> PDA
    PDA --> STATE
    PROGRAM -->|Settlement transfers| SYSTEM
    SYSTEM --> FREELANCER
    SYSTEM --> CLIENT
```

### Component responsibilities

- **Client:** Creates and funds agreements, approves milestones and receives eligible refunds.
- **Freelancer:** Submits delivery receipts and claims eligible milestone payments.
- **Program:** Validates signers, account relationships, deadlines and settlement conditions.
- **Agreement PDA:** Stores participants, milestone data and escrow accounting.
- **Solana System Program:** Processes SOL transfers.

## 7. Milestone Lifecycle

Each milestone follows a defined lifecycle.

1. **Agreement creation:** The client creates and funds an agreement.
2. **Delivery submission:** The freelancer submits a receipt hash before the delivery deadline.
3. **Review:** The client can approve the submitted milestone.
4. **Claim:** If the review deadline expires without approval, the freelancer can claim payment.
5. **Refund:** If delivery was never submitted before its deadline, the client can recover the milestone payment after expiry.

### Settlement rules

| Condition | Permitted action | Recipient |
|---|---|---|
| Submitted and within review period | Approve | Freelancer |
| Submitted and review expired | Claim | Freelancer |
| Not submitted and delivery expired | Refund | Client |

Settlement is not automatic. A participant must submit the relevant transaction.

## 8. Program Instructions

V1 exposes five primary instructions.

### `create_agreement`

Creates an agreement PDA and funds it with the combined value of all three milestones.

Validates participant addresses, milestone amounts, deadline ordering and funding requirements.

### `submit_delivery`

Allows the freelancer to submit a 32-byte receipt hash.

Validates freelancer authorization, milestone index, submission state and delivery deadline.

### `approve_milestone`

Allows the client to approve a submitted milestone and release payment.

Validates client authorization, recipient address, submission state, settlement state and review deadline.

### `claim_milestone`

Allows the freelancer to claim payment after the review deadline expires without approval.

### `refund_milestone`

Allows the client to recover funds for a milestone that was not submitted before its delivery deadline.

## 9. On-Chain Account Model

PROOFPAY uses a Program Derived Address to store each agreement and hold escrowed SOL.

### V1 PDA derivation

```text
seeds = [
    "proofpay",
    client_public_key,
    nonce
]
```

The nonce allows a client to create multiple agreements.

### Stored agreement data

| Field | Purpose |
|---|---|
| `client` | Client public key |
| `freelancer` | Freelancer public key |
| `nonce` | Agreement identifier |
| Milestone amounts | Three payment amounts |
| Delivery deadlines | Delivery deadline values |
| Review deadlines | Review deadline values |
| Receipt hashes | Delivery receipt hashes |
| Submission flags | Milestone submission state |
| Settlement flags | Milestone settlement state |
| `funded_total` | Original escrow funding |
| `remaining_balance` | Unsettled escrow balance |

## 10. Security and State Validation

PROOFPAY implements instruction-level checks to protect agreement state and control settlement.

### Signer authorization

Instructions validate that the required participant signed the transaction.

### PDA validation

Agreement accounts are checked against the expected derivation seeds and stored participant relationships.

### Recipient validation

Settlement instructions validate the destination account against the participant entitled to receive funds.

### Deadline enforcement

The program uses Solana slot values to enforce delivery and review deadlines.

### Duplicate action prevention

Submission and settlement flags prevent repeated delivery submissions and multiple settlements of the same milestone.

### Escrow balance validation

The program checks the available balance before settlement and accounts for the PDA's required rent reserve.

### Atomic execution

Solana transaction execution prevents partially applied state changes when an instruction fails.

**Security scope:** These protections are implemented in program logic and exercised through testing. PROOFPAY has not undergone an independent security audit.

## 11. Technology Stack

| Technology | Purpose |
|---|---|
| Qora | Smart contract language |
| Solana | Blockchain execution environment |
| Solana Devnet | Deployment and testing |
| Program Derived Addresses | Agreement and escrow accounts |
| SOL | Escrow asset |
| Node.js | Test execution |
| `@solana/kit` | Solana client operations |
| `@solana/web3.js` | Devnet integration testing |
| LiteSVM | Local program testing |
| Git and GitHub | Source control |

## 12. Development Setup

PROOFPAY uses Qora tooling and its generated client libraries.

### Prerequisites

- Node.js
- pnpm
- Rust and the required Solana/Qora build toolchain
- Qora CLI
- Git

### Clone the repositories

```bash
mkdir -p ~/projects
cd ~/projects

git clone https://github.com/Qorasdk/Qora.git
git clone https://github.com/isammysho/proofpay.git
```

### Build the Qora project

```bash
cd ~/projects/Qora
pnpm install --frozen-lockfile
pnpm build
```

### Build PROOFPAY V2

```bash
cd ~/projects/Qora

cargo run -p qora-cli -- build \
  ~/projects/proofpay/program-v2/proofpay.qora
```

### Run V2 local tests

```bash
cd ~/projects/proofpay
```

The local test suite is located in:

`tests/proofpay-v2.mjs`

The Devnet integration test is located in:

`devnet-tests/devnet-test.mjs`

The Devnet test requires the appropriate local Qora client SDK, Solana dependencies and separately funded test wallets.

Never publish wallet keypairs, seed phrases or private keys.

## 13. Testing

PROOFPAY uses local program execution and live Devnet transactions.

### Local testing

The test suites cover:

- Agreement creation and escrow funding.
- Delivery submission.
- Client approval.
- Freelancer claims.
- Client refunds.
- Duplicate action rejection.
- Unauthorized instruction rejection.
- Invalid milestone and recipient rejection.
- Incorrect PDA and nonce rejection.
- Deadline boundary validation.
- Insufficient escrow balance handling.
- State preservation when transactions fail.

### Qora acceptance testing

The Qora acceptance suite completed successfully, including 63 actual SBF transactions.

### V2 Devnet integration testing

The deployed V2 program was tested with separate client, freelancer and arbitrator wallets.

The integration test verifies actual transactions and fetches on-chain agreement state after settlement.

The full V2 results are documented in Section 22.

## 14. V1 Devnet Deployment

V1 is deployed on Solana Devnet.

| Property | Value |
|---|---|
| Network | Solana Devnet |
| Program ID | `8k9jMACTRtkSQgerzGdozNPn5HMiNbDFqc1zqGa5w8Gb` |
| Deployment status | Passed |
| On-chain verification | Passed |

**V1 Program Explorer:**

https://explorer.solana.com/address/8k9jMACTRtkSQgerzGdozNPn5HMiNbDFqc1zqGa5w8Gb?cluster=devnet

The deployment verification process checked the executable program account, ProgramData account and deployed program data.

## 15. V1 Transaction Evidence

The following transactions were recorded during the original V1 Devnet integration testing.

| Operation | Transaction signature |
|---|---|
| Create agreement | `27UWhaMDicbkSSgAjwQwTYu161Ff6xDt8bEVFwqiUTWyhxhnY2NK5DhwPwBr76nzXPdumsENsnQ5CT9QjumkN4cz` |
| Submit milestone 1 | `4qKRMG2yK3w2xTAFmYVXUopd9ZAY9yqXXaz6D2mqT7vwu4LcZ5hKwkqfbWoR8Z7ngBWr4eFYUvaMDHik1zsmpk2c` |
| Approve milestone 1 | `4gwo6iWubEp6ubErke2iZCZYzN8nKMR4Ssrg6usk1dttWeCRYy5GN2tWfPhHwNG6PXPUe7T8Gbh89QHkh7u6uDqC` |
| Submit milestone 2 | `4Jjx5TQehx8x6bFAf12ym8mfHfwZXQs8Q6YUnLFJ3BEcaXA4aN7YfSLNDGsmydExbnuW1SR2WZCDWrh9afnVB5cN` |
| Claim milestone 2 | `2RQDPTNpBKpTYydh3fA6RKrdzMJWWwNY5nfrqx4jdzXHAiqsf9nZuojeenGYq1xBmw4TDaMC9pjVU3HpT6EYDZry` |
| Refund milestone 3 | `4pHjFg27R2dTZUADu8VU76ysdRVsCYKB5LdEaAbRUpKropJxtWoNRkiAtz6asviV1ZTByQr5B3GMsw3oxoYYE9RZ` |

These signatures are retained from the original V1 documentation.

## 16. V1 Limitations and Future Work

V1 demonstrates a working milestone escrow mechanism but has limitations.

- Agreements support exactly three milestones.
- The full agreement amount must be deposited upfront.
- Delivery evidence is represented by receipt hashes.
- The program does not evaluate the quality of submitted work.
- V1 does not include arbitration or dispute resolution.
- Deadlines are based on Solana slots.
- The implementation has not undergone an independent security audit.
- The program is deployed on Devnet, not Mainnet.

Potential improvements include variable milestone counts, partial funding, user-facing interfaces, off-chain evidence verification and independent security review.

V2 addresses some of these limitations by introducing dispute resolution and evidence submission.

## 17. License

PROOFPAY is released under the Apache License 2.0.

See [LICENSE](LICENSE) for the full license text.

---

## 18. PROOFPAY V2

PROOFPAY V2 extends the original milestone escrow protocol with dispute resolution, evidence submission and arbitrator-controlled settlement.

V2 is a separate Solana program deployment. It does not replace V1, and existing V1 agreements are not automatically migrated.

### Version comparison

| Property | V1 | V2 |
|---|---|---|
| Program ID | `8k9jMACTRtkSQgerzGdozNPn5HMiNbDFqc1zqGa5w8Gb` | `BjxrZRbu6RQJjGbRyJya9nHjyCYSFHHjYPfWEYvzEV4v` |
| PDA seed prefix | `proofpay` | `proofpay-v2` |
| Milestones | 3 | 3 |
| Arbitrator | No | Yes |
| Dispute resolution | No | Yes |
| Evidence hashes | Delivery receipts | Delivery and dispute evidence |
| Network | Devnet | Devnet |

**V1 Explorer:**

https://explorer.solana.com/address/8k9jMACTRtkSQgerzGdozNPn5HMiNbDFqc1zqGa5w8Gb?cluster=devnet

**V2 Explorer:**

https://explorer.solana.com/address/BjxrZRbu6RQJjGbRyJya9nHjyCYSFHHjYPfWEYvzEV4v?cluster=devnet

## 19. V2 Program Instructions

V2 implements eight instructions.

| Instruction | Purpose |
|---|---|
| `create_agreement_v2` | Creates and funds an agreement with client, freelancer and arbitrator roles. |
| `submit_delivery_v2` | Submits a 32-byte delivery receipt hash. |
| `open_dispute_v2` | Allows either agreement participant to dispute an eligible milestone. |
| `submit_evidence_v2` | Records separate client and freelancer evidence hashes. |
| `resolve_dispute_v2` | Allows the designated arbitrator to resolve a dispute. |
| `approve_milestone_v2` | Allows client approval during the review period. |
| `claim_milestone_v2` | Allows the freelancer to claim after review expiry. |
| `refund_milestone_v2` | Allows the client to recover funds for eligible undelivered milestones. |

### Settlement conditions

- Client approval transfers the milestone payment to the freelancer.
- Freelancer claim becomes available after the review deadline expires, provided the milestone is not disputed or settled.
- Client refund becomes available after the delivery deadline expires if no delivery was submitted.
- Disputed milestones require arbitrator resolution.
- A settled milestone cannot be settled again.

## 20. V2 Dispute Resolution

V2 introduces a designated arbitrator as a third agreement participant.

The dispute lifecycle is:

1. Freelancer submits a delivery receipt.
2. Client or freelancer opens a dispute.
3. Both parties can independently submit evidence hashes.
4. The arbitrator reviews the dispute outside the program.
5. The arbitrator submits a resolution instruction.
6. The program transfers the milestone funds to the selected recipient.

### Resolution outcomes

| Outcome | Recipient |
|---|---|
| `1` | Freelancer |
| `2` | Client |

The program validates the arbitrator, resolution outcome and recipient before settling the milestone.

Evidence hashes are stored on-chain. The underlying evidence documents remain off-chain.

## 21. V2 Deployment and Verification

V2 is deployed on Solana Devnet.

| Property | Value |
|---|---|
| Network | Solana Devnet |
| Program ID | `BjxrZRbu6RQJjGbRyJya9nHjyCYSFHHjYPfWEYvzEV4v` |
| ProgramData account | `4fhp6BK7hodjavurfbvdW5Z9U72LaQH3hXU1HEvpTfm3` |
| Deployment slot | `537806632` |
| Executable status | Verified |

**Deployment transaction:**

`2iuXpagUjKGfjaaNESi8jdpcq3uqdEHz5S3Y4uzekKRfRe1MLiS3fScFLJcr5Vyx432GUkfPqN4mqHvqZ3WrEMxD`

**V2 Program Explorer:**

https://explorer.solana.com/address/BjxrZRbu6RQJjGbRyJya9nHjyCYSFHHjYPfWEYvzEV4v?cluster=devnet

## 22. V2 Devnet Integration Tests

V2 was tested against its deployed Devnet program using three separate wallets representing the client, freelancer and arbitrator.

### Test results

| Test | Result |
|---|---|
| Create funded agreement | Passed |
| Submit milestone delivery | Passed |
| Reject duplicate delivery | Passed |
| Open milestone dispute | Passed |
| Submit client evidence | Passed |
| Submit freelancer evidence | Passed |
| Resolve dispute in freelancer's favour | Passed |
| Client approves milestone | Passed |
| Freelancer claims after review expiry | Passed |
| Client refunds after delivery expiry | Passed |
| Verify settled milestone states | Passed |
| Verify remaining escrow balance | Passed |

The primary agreement exercised three different settlement paths:

- Milestone 1: Arbitrator resolution.
- Milestone 2: Client approval.
- Milestone 3: Freelancer claim after review expiry.

The final on-chain account state confirmed that all three milestones were settled and the remaining escrow balance was zero.

A second agreement independently tested the expired-delivery refund path.

The duplicate-delivery rejection was confirmed through transaction simulation before submission. It therefore has no confirmed on-chain transaction signature.

### Selected Devnet transaction evidence

| Operation | Transaction signature |
|---|---|
| Create agreement | `5pWULztvrCb2RXoi6f5GuvJqsfN8BhNNsKLPGbGD3udtusCaZ9Houjtrjpp4CoreMdVUzMmNt3X5WZSiU4dbRtUR` |
| Submit milestone 1 | `2rA1GJ4wv3sWUukvk3toprQQGmzF5b8jEM1XjUcK3ZKDbMybnSvS6Fj14AboF5om9wu22r8UfKw3UKTrHTj8WtAK` |
| Open dispute | `4ybXffRYtZmyhSybt3obBV4EmwRaXNrmMueifkJGxuNfm892eRN8pfAMj2gMZ6CeJrMVhEWHdroczF4Lr5AaaUNi` |
| Submit client evidence | `4tpjUFQsQy13455j4TMHizsPxumk6WnwpC3GXYz9rQih3cq763DUTpXwgfR7JPXzR5WdxW83RCVdwXudUi54tYKm` |
| Submit freelancer evidence | `3TeBP5eBHPdk1vQpQRrjvHUkFfPNFVHZe8BEX9wdwzhwetx6s6ywHTY1J3Jd9ycHCZysJMq6bYebAYv8ukJjoyTN` |
| Resolve dispute | `2zZXhmZ76bPFjuMo5pPX9dmATGdJziLAE5rG9QoS8qtuCGTeQgu2eddyi7rgb5Xd9ajLYNNaqPkJSgUzuZwf9Zcz` |
| Approve milestone 2 | `36WBabD6V2LbWLxv1QufMxrLEErnBF6964ADFRcw43KLbZX52RAKkUm4ph3nEhuyh6TBnb55zFGUijgVmiqKaA29` |
| Claim milestone 3 | `3mYupgSsybTuwB42vonwdfz4kCfKKHHpdfGFp6bUtyYcheeJ9xFEC9dkT9dsn5GpdANq8TKxH2K5k2UoCuYjFdnT` |
| Refund second agreement | `3Jx9KREN1mCXZpRiZiPqmcRvSqWmi9JymAmz918bXPE4SaeukENWwtyKQDQdXbaJzxamqXUY3kh1L9ejnz4t1qwv` |

The complete test records are stored in:

`devnet-tests/results.json`

### Reproducing the integration test

Test script:

`devnet-tests/devnet-test.mjs`

Requirements:

- Node.js
- Qora client SDK
- `@solana/web3.js`
- Three separately funded Devnet wallets
- Access to the deployed V2 program

Run:

```bash
node devnet-tests/devnet-test.mjs
```

Test wallet keypairs are excluded from the public repository.

## 23. V2 Security and Limitations

V2 implements additional protections:

- Separate client, freelancer and arbitrator authorization.
- Account relationship and recipient validation.
- Milestone submission and settlement checks.
- Dispute-state checks preventing ordinary settlement during an active dispute.
- Validation of arbitrator resolution outcomes.
- Overflow protection for agreement funding.
- Escrow balance validation before settlement.

### Known limitations

- Evidence documents remain off-chain; only their hashes are stored.
- Arbitrator decisions are not independently evaluated by the program.
- An unresolved dispute can remain locked if the designated arbitrator becomes unavailable.
- Agreements support exactly three milestones.
- The entire agreement must be funded upfront.
- The implementation has not undergone an independent security audit.
- V2 is deployed on Devnet and is not presented as production-audited software.

## 24. Repository Structure

The repository preserves the original V1 implementation and maintains V2 source code, build artifacts and integration tests.

```text
proofpay/
├── program/
│   └── proofpay-v1.qora
├── program-v2/
│   ├── proofpay.qora
│   └── build/
│       ├── program.idl.json
│       ├── program.manifest.json
│       └── program.so
├── tests/
│   └── proofpay-v2.mjs
├── devnet-tests/
│   ├── devnet-test.mjs
│   └── results.json
├── README.md
└── LICENSE
```

V1 and V2 have separate program deployments and PDA seed prefixes. The V2 source retains the original V1 instructions alongside the V2 instruction set, while the deployed V2 program uses its own program address and V2 PDA namespace.

---

**PROOFPAY**

*Making milestone payments enforceable through on-chain program logic.*