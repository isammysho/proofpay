# PROOFPAY

### Deadline-Aware Milestone Escrow on Solana

**A three-milestone SOL escrow protocol written in Qora.**

PROOFPAY is an experimental Solana smart contract that implements milestone-based payment agreements between clients and freelancers.

It introduces predefined delivery deadlines, review periods and permission-controlled settlement paths into a single on-chain agreement. Rather than relying on either party to manually enforce payment conditions, PROOFPAY uses program instructions and stored agreement state to determine when milestone funds can be released, claimed or refunded.

Each agreement supports three independently tracked milestones. The client deposits the full agreement amount into a Program Derived Address (PDA) at creation. The program subsequently enforces the conditions governing each milestone's settlement.

**Built with Qora. Compiled to Solana bytecode. Deployed and tested on Solana Devnet.**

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
14. [Devnet Deployment](#14-devnet-deployment)
15. [Transaction Evidence](#15-transaction-evidence)
16. [Limitations and Future Work](#16-limitations-and-future-work)
17. [License](#17-license)

---

## 1. Protocol Overview

PROOFPAY provides a program-enforced escrow mechanism for agreements that divide a payment into three milestones.

When creating an agreement, the client defines:

- The freelancer's Solana address.
- Three individual milestone amounts.
- A delivery deadline for each milestone.
- A review deadline for each milestone.

The full amount is transferred into the agreement PDA during creation.

The freelancer can submit a 32-byte receipt hash for each milestone before its delivery deadline. Once submitted, the milestone enters a state in which the client can approve payment during the review period.

If the client does not approve before the review deadline expires, the freelancer becomes eligible to claim the milestone payment.

If the freelancer fails to submit a milestone before its delivery deadline, the client becomes eligible to refund that milestone after the deadline.

Each milestone maintains its own submission and settlement state. Consequently, one milestone's outcome does not automatically determine the outcome of the other two.

### Protocol objectives

1. **Conditional payment release:** Funds are released only through permitted settlement instructions.
2. **Deadline enforcement:** Delivery and review periods are enforced using Solana slot values.
3. **Participant authorization:** Only the appropriate client or freelancer can execute their respective actions.
4. **Independent milestone settlement:** Each milestone is tracked and settled separately.
5. **Transparent accounting:** The agreement maintains its original funding amount and remaining escrow balance.

## 2. A Practical Example

Imagine a client hires a developer to build a website for 3 SOL.

Instead of sending all 3 SOL directly to the developer, the client creates a PROOFPAY agreement with three milestones.

| Milestone | Work | Payment |
|---|---|---:|
| 1 | Website design | 1 SOL |
| 2 | Frontend development | 1 SOL |
| 3 | Final delivery | 1 SOL |
| **Total** | **3 milestones** | **3 SOL** |

The client deposits the entire 3 SOL into the agreement's on-chain escrow account.

### Milestone 1: Client approval

The developer completes the website design and submits a delivery receipt hash for milestone 1.

The client reviews the work and approves it before the review deadline.

PROOFPAY releases 1 SOL to the developer.

### Milestone 2: Freelancer claim

The developer completes the frontend development and submits the delivery receipt hash.

However, the client does not approve the milestone before its review deadline.

Once the review deadline expires, the developer becomes eligible to claim the 1 SOL payment directly through the program.

### Milestone 3: Client refund

The developer never submits the final delivery before the milestone's delivery deadline.

Once that deadline passes, the client becomes eligible to reclaim the remaining 1 SOL.

### Final outcome

The agreement has three independently settled milestones:

- Milestone 1: Approved and paid to the developer.
- Milestone 2: Claimed by the developer after review expiry.
- Milestone 3: Refunded to the client after missed delivery.

The three outcomes demonstrate the settlement paths supported by PROOFPAY: client approval, freelancer claim after review expiry, and client refund after delivery expiry.

## 3. Problem Statement

Milestone-based freelance agreements introduce a coordination problem between payment and delivery.

Clients want assurance that payment corresponds to completed work. Freelancers want assurance that completed work cannot remain unpaid indefinitely because a client delays approval.

Traditional arrangements can leave important conditions dependent on manual enforcement, centralized platforms or informal agreements.

PROOFPAY addresses three specific payment risks:

- **Payment uncertainty:** The client deposits funds into an on-chain escrow account before work progresses.
- **Delayed approval:** A review deadline establishes when the freelancer becomes eligible to claim a submitted milestone.
- **Missed delivery deadlines:** A delivery deadline establishes when the client becomes eligible to refund an unsubmitted milestone.

The objective is to encode these conditions into verifiable program logic rather than relying entirely on trust between participants.

## 4. Design and Approach

PROOFPAY uses a stateful Solana program to manage agreement funding and milestone settlement.

Its design is based on four principles.

### Upfront escrow funding

The client deposits the combined value of all three milestones when creating the agreement. The program records the funded amount and remaining balance.

### Explicit participant permissions

The client controls agreement creation, milestone approval and eligible refunds. The freelancer controls delivery submission and eligible claims.

### Independent milestone state

Each milestone has its own submission flag, settlement flag, receipt hash, amount, delivery deadline and review deadline.

### Deadline-dependent settlement

The program evaluates the current Solana slot against the relevant deadline before permitting an instruction to settle a milestone.

These rules provide three explicit settlement paths: client approval, freelancer claim after review expiry, and client refund after delivery expiry.

## 5. Core Features

| Feature | Implementation |
|---|---|
| Three-milestone agreements | Three independently tracked milestones |
| SOL escrow | Agreement PDA funded at creation |
| Delivery commitments | 32-byte receipt hashes |
| Review periods | Per-milestone review deadlines |
| Deadline enforcement | Slot-based instruction validation |
| Client approval | Releases submitted milestone funds |
| Freelancer claim | Releases eligible unapproved milestone funds |
| Client refund | Returns eligible unsubmitted milestone funds |
| State protection | Submission and settlement flags |
| Balance accounting | Original funding and remaining balance |
| Program events | Agreement, submission and settlement events |

## 6. System Architecture

PROOFPAY consists of the client, freelancer, Qora program, agreement PDA and Solana's account and transaction runtime.

### Architecture diagram

```mermaid
flowchart TD
    CLIENT[Client]
    FREELANCER[Freelancer]
    PROGRAM[PROOFPAY Qora Program]
    PDA[Agreement PDA]
    STATE[Milestone State and Escrow Accounting]
    SYSTEM[Solana System Program]
    EVENTS[Program Events]

    CLIENT -->|Create agreement and fund escrow| PROGRAM
    FREELANCER -->|Submit receipt hash| PROGRAM
    CLIENT -->|Approve milestone| PROGRAM
    FREELANCER -->|Claim after review expiry| PROGRAM
    CLIENT -->|Refund after delivery expiry| PROGRAM

    PROGRAM -->|Derive and validate agreement| PDA
    PDA --> STATE

    PROGRAM -->|Transfer SOL on settlement| SYSTEM
    SYSTEM -->|Pay freelancer| FREELANCER
    SYSTEM -->|Refund client| CLIENT

    PROGRAM -->|Emit lifecycle events| EVENTS
```

### Component responsibilities

**Client**

Creates and funds agreements, approves submitted milestones within their review periods, and receives eligible refunds for milestones that were not submitted before their delivery deadlines.

**Freelancer**

Submits delivery receipt hashes and claims payment for submitted milestones whose review periods have expired without approval.

**PROOFPAY Program**

Validates signers, account relationships, milestone indices, submission state, settlement state, deadlines and escrow balances before executing transfers.

**Agreement PDA**

Stores the agreement participants, nonce, milestone amounts, deadlines, receipt hashes, submission flags, settlement flags and escrow accounting.

**Solana System Program**

Processes the SOL transfers initiated by the PROOFPAY program.

**Program Events**

Provide on-chain records of agreement creation, delivery submission and milestone settlement.

## 7. Milestone Lifecycle

Each milestone follows a defined state transition.

### 1. Agreement creation

The client creates an agreement and deposits the total value of all three milestones into the agreement PDA.

### 2. Delivery submission

The freelancer submits a 32-byte receipt hash for a milestone before its delivery deadline.

### 3. Settlement eligibility

After submission, the milestone can follow either of two paths:

- The client approves it before or at the review deadline.
- If approval does not occur by the review deadline, the freelancer can claim it after the deadline.

If no delivery is submitted by the delivery deadline, the client can refund the milestone after that deadline.

### Settlement rules

| Condition | Permitted action | Recipient |
|---|---|---|
| Delivery submitted and within review period | Approve | Freelancer |
| Delivery submitted and review deadline expired | Claim | Freelancer |
| Delivery not submitted and delivery deadline expired | Refund | Client |

A milestone cannot be settled more than once.

**Important:** Settlement is not automatic. A participant must submit the relevant transaction after the program's conditions are satisfied.

## 8. Program Instructions

The PROOFPAY program exposes five primary instructions.

### `create_agreement`

Creates a new agreement PDA and funds it with the combined value of all three milestones.

Validates:

- Freelancer and client are different addresses.
- All milestone amounts are greater than zero.
- Delivery deadlines are sequential and in the future.
- Each review deadline occurs after its corresponding delivery deadline.

Initializes milestone state, receipt hashes and escrow accounting.

### `submit_delivery`

Allows the freelancer to submit a 32-byte receipt hash for a milestone.

Validates:

- The signer is the stored freelancer.
- The milestone index is valid.
- The milestone has not already been submitted.
- The milestone has not already been settled.
- The delivery deadline has not passed.

### `approve_milestone`

Allows the client to approve a submitted milestone and release its payment to the freelancer.

Validates:

- The signer is the stored client.
- The recipient matches the stored freelancer.
- The milestone has been submitted.
- The milestone has not already been settled.
- The review deadline has not passed.
- The escrow has sufficient remaining balance.

### `claim_milestone`

Allows the freelancer to claim payment for a submitted milestone after its review deadline expires without client approval.

Validates:

- The signer and recipient correspond to the stored freelancer.
- The milestone has been submitted.
- The milestone has not already been settled.
- The review deadline has expired.
- The escrow has sufficient remaining balance.

### `refund_milestone`

Allows the client to recover the payment assigned to a milestone that was not submitted before its delivery deadline.

Validates:

- The signer and recipient correspond to the stored client.
- The milestone has not been submitted.
- The milestone has not already been settled.
- The delivery deadline has expired.
- The escrow has sufficient remaining balance.

## 9. On-Chain Account Model

PROOFPAY uses a Program Derived Address to store and manage each agreement.

### Agreement PDA derivation

The agreement PDA is derived using:

```text
seeds = [
    "proofpay",
    client_public_key,
    nonce
]
```

The nonce allows a client to create multiple agreements without deriving the same PDA for every agreement.

### Stored agreement data

| Field | Purpose |
|---|---|
| `client` | Client public key |
| `freelancer` | Freelancer public key |
| `nonce` | Agreement identifier |
| `milestone_1_amount` | First milestone payment |
| `milestone_2_amount` | Second milestone payment |
| `milestone_3_amount` | Third milestone payment |
| `milestone_delivery_deadlines` | Delivery deadline values |
| `milestone_review_deadlines` | Review deadline values |
| `milestone_receipts` | Three 32-byte receipt hashes |
| `milestone_submitted` | Submission status for each milestone |
| `milestone_settled` | Settlement status for each milestone |
| `funded_total` | Original escrow funding amount |
| `remaining_balance` | Unsettled escrow balance |

The account stores the agreement's lifecycle state and accounting information. The PDA also acts as the escrow account holding the deposited SOL.

## 10. Security and State Validation

PROOFPAY applies instruction-level checks to protect agreement state and control settlement.

### Signer authorization

Each instruction checks that the required participant signed the transaction.

### PDA validation

Agreement accounts are derived from the expected seeds and checked against the stored client and freelancer relationships.

### Recipient validation

Settlement instructions validate that the destination account matches the participant entitled to receive the funds.

### Deadline enforcement

The program uses Solana slot values to enforce delivery and review deadlines.

- Delivery submission is permitted at or before the delivery deadline.
- Client approval is permitted at or before the review deadline.
- Freelancer claim is permitted only after the review deadline.
- Client refund is permitted only after the delivery deadline.

### Duplicate action prevention

Submission and settlement flags prevent repeated delivery submissions and multiple settlements of the same milestone.

### Escrow balance validation

The program checks the remaining balance before settlement and preserves the PDA's required rent balance when transferring SOL.

### Atomic execution

Solana transaction execution ensures that a failed instruction does not leave a partially applied state change.

**Security scope:** These checks are implemented in the program and exercised through local and Devnet tests. PROOFPAY has not undergone an independent security audit.

## 11. Technology Stack

| Technology | Purpose |
|---|---|
| Qora | Smart contract language |
| Solana | Blockchain execution environment |
| Solana Devnet | Deployment and live testing |
| Solana Program Derived Addresses | Agreement and escrow account derivation |
| SOL | Escrow asset and milestone payments |
| TypeScript | Generated client and test tooling |
| Node.js | Test execution |
| `@solana/kit` | Solana client operations |
| LiteSVM | Local Solana program testing |
| Git and GitHub | Source control and project hosting |

## 12. Development Setup

PROOFPAY uses Qora's SDK as a local workspace dependency. The Qora repository must therefore be cloned beside the PROOFPAY repository.

### Prerequisites

- Node.js
- pnpm 10.15.1
- Git
- Rust and the required Solana/Qora build toolchain for compiling the program
- Qora CLI for program development and deployment

### 1. Clone Qora

```bash
mkdir -p ~/projects
cd ~/projects

git clone https://github.com/Qorasdk/Qora.git
cd Qora

git checkout dfff1f8990c43aa5e6f7bba6b267710089791b9f

pnpm install --frozen-lockfile
pnpm build
```

### 2. Clone PROOFPAY

```bash
cd ~/projects

git clone https://github.com/isammysho/proofpay.git
cd proofpay
```

### 3. Install client dependencies

```bash
cd client
pnpm install
pnpm build
```

The client workspace references the local Qora SDK at `../../Qora/packages/sdk`.

### 4. Run local tests

From the PROOFPAY repository:

```bash
cd ~/projects/proofpay
node tests/proofpay.mjs
```

### 5. Run Devnet integration tests

```bash
node tests/devnet.mjs
```

The Devnet test creates fresh participant wallets. Fund the displayed client and freelancer addresses with Devnet SOL when prompted.

Never fund these test wallets with real SOL.

## 13. Testing

PROOFPAY uses local program execution and live Devnet transactions to test its behavior.

### Local testing

The local test harness uses the compiled Solana program and generated Qora client.

The test coverage includes:

- Program loading and account initialization.
- Agreement creation and escrow funding.
- Delivery submission.
- Client approval and freelancer claim.
- Client refund after missed delivery.
- Duplicate settlement rejection.
- Unauthorized instruction rejection.
- Invalid milestone rejection.
- Invalid recipient rejection.
- Incorrect PDA and nonce rejection.
- Deadline boundary validation.
- Insufficient escrow balance handling.
- State preservation when transactions fail.

### Live Devnet integration testing

The Devnet integration test exercises the deployed program using real Solana transactions.

The successful integration run covered:

1. Agreement creation.
2. First milestone submission.
3. First milestone approval.
4. Second milestone submission.
5. Freelancer claim after review deadline expiry.
6. Client refund after delivery deadline expiry.

The final agreement state was independently fetched and checked.

| Final state field | Verified value |
|---|---|
| Milestone 1 submitted | `true` |
| Milestone 2 submitted | `true` |
| Milestone 3 submitted | `false` |
| Milestone 1 settled | `true` |
| Milestone 2 settled | `true` |
| Milestone 3 settled | `true` |
| Original funded amount | `30,000,000` lamports |
| Remaining balance | `0` lamports |

This confirms that all three settlement paths were exercised against the deployed Devnet program.

## 14. Devnet Deployment

PROOFPAY is deployed on Solana Devnet.

### Deployment details

| Property | Value |
|---|---|
| Network | Solana Devnet |
| Program | PROOFPAY |
| Program ID | `8k9jMACTRtkSQgerzGdozNPn5HMiNbDFqc1zqGa5w8Gb` |
| ELF size | 110,776 bytes |
| Deployment status | Passed |
| On-chain verification | Passed |

### Program address

```text
8k9jMACTRtkSQgerzGdozNPn5HMiNbDFqc1zqGa5w8Gb
```

[View PROOFPAY on Solana Explorer](https://explorer.solana.com/address/8k9jMACTRtkSQgerzGdozNPn5HMiNbDFqc1zqGa5w8Gb?cluster=devnet)

### Deployment verification

The deployment verification process checked:

- The executable program account.
- The ProgramData account layout.
- The deployed ELF bytes.
- The expected ELF hash.
- The remaining program-data padding.

The deployment report recorded a successful verification.

## 15. Transaction Evidence

The following transactions were produced during the successful Devnet integration test.

| Operation | Transaction signature |
|---|---|
| Create agreement | `27UWhaMDicbkSSgAjwQwTYu161Ff6xDt8bEVFwqiUTWyhxhnY2NK5DhwPwBr76nzXPdumsENsnQ5CT9QjumkN4cz` |
| Submit milestone 1 | `4qKRMG2yK3w2xTAFmYVXUopd9ZAY9yqXXaz6D2mqT7vwu4LcZ5hKwkqfbWoR8Z7ngBWr4eFYUvaMDHik1zsmpk2c` |
| Approve milestone 1 | `4gwo6iWubEp6ubErke2iZCZYzN8nKMR4Ssrg6usk1dttWeCRYy5GN2tWfPhHwNG6PXPUe7T8Gbh89QHkh7u6uDqC` |
| Submit milestone 2 | `4Jjx5TQehx8x6bFAf12ym8mfHfwZXQs8Q6YUnLFJ3BEcaXA4aN7YfSLNDGsmydExbnuW1SR2WZCDWrh9afnVB5cN` |
| Claim milestone 2 | `2RQDPTNpBKpTYydh3fA6RKrdzMJWWwNY5nfrqx4jdzXHAiqsf9nZuojeenGYq1xBmw4TDaMC9pjVU3HpT6EYDZry` |
| Refund milestone 3 | `4pHjFg27R2dTZUADu8VU76ysdRVsCYKB5LdEaAbRUpKropJxtWoNRkiAtz6asviV1ZTByQr5B3GMsw3oxoYYE9RZ` |

[View the agreement creation transaction](https://explorer.solana.com/tx/27UWhaMDicbkSSgAjwQwTYu161Ff6xDt8bEVFwqiUTWyhxhnY2NK5DhwPwBr76nzXPdumsENsnQ5CT9QjumkN4cz?cluster=devnet)

[View the milestone approval transaction](https://explorer.solana.com/tx/4gwo6iWubEp6ubErke2iZCZYzN8nKMR4Ssrg6usk1dttWeCRYy5GN2tWfPhHwNG6PXPUe7T8Gbh89QHkh7u6uDqC?cluster=devnet)

[View the freelancer claim transaction](https://explorer.solana.com/tx/2RQDPTNpBKpTYydh3fA6RKrdzMJWWwNY5nfrqx4jdzXHAiqsf9nZuojeenGYq1xBmw4TDaMC9pjVU3HpT6EYDZry?cluster=devnet)

[View the client refund transaction](https://explorer.solana.com/tx/4pHjFg27R2dTZUADu8VU76ysdRVsCYKB5LdEaAbRUpKropJxtWoNRkiAtz6asviV1ZTByQr5B3GMsw3oxoYYE9RZ?cluster=devnet)

## 16. Limitations and Future Work

PROOFPAY demonstrates a working milestone escrow mechanism, but it is an experimental implementation rather than a complete freelance marketplace.

Current limitations include:

- Agreements support exactly three milestones.
- The entire agreement amount must be deposited upfront.
- Receipt hashes are stored on-chain, but the underlying delivery evidence remains off-chain.
- The program does not evaluate the quality or correctness of submitted work.
- The program does not provide arbitration or dispute resolution.
- Deadlines are based on Solana slots rather than wall-clock timestamps.
- The implementation has not undergone an independent security audit.
- The current implementation is deployed on Devnet, not Mainnet.

### Future improvements

Potential improvements include:

- Support for a variable number of milestones.
- Partial funding and additional deposits.
- A user-facing interface for creating and managing agreements.
- Off-chain delivery evidence storage and verification tools.
- Optional dispute resolution mechanisms.
- More extensive fuzzing and security testing.
- Independent security review before any production deployment.

## 17. License

PROOFPAY is released under the Apache License 2.0.

See [LICENSE](LICENSE) for the full license text.

---

**PROOFPAY**

*Making milestone payments enforceable through on-chain program logic.*
