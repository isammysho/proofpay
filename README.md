# PROOFPAY

**Milestone-based SOL escrow on Solana, written in Qora.**

PROOFPAY is an experimental Solana program that allows a client to fund a three-milestone agreement, a freelancer to submit delivery receipts, and funds to be released according to approval, review-expiry, and delivery-deadline rules.

## Deployed program

| Field | Value |
|---|---|
| Network | Solana Devnet |
| Program ID | `8k9jMACTRtkSQgerzGdozNPn5HMiNbDFqc1zqGa5w8Gb` |
| Deployment status | Deployed and verified on Devnet |
| Program binary | `program/build/program.so` |

- [View program on Solana Explorer](https://explorer.solana.com/address/8k9jMACTRtkSQgerzGdozNPn5HMiNbDFqc1zqGa5w8Gb?cluster=devnet)
- [View deployment transaction](https://explorer.solana.com/tx/4fGUisUispBt2WbU7qFK5wud4JUEwGi6VidLtt5Hn4svG9qArc6N5SQvqjrhszx65TmHakWGMghuyV1yrriuQKUm?cluster=devnet)

## How it works

1. **Create agreement:** The client specifies the freelancer, three milestone amounts, delivery deadlines, and review deadlines. All milestone funds are deposited into the agreement PDA upfront.
2. **Submit delivery:** The freelancer submits a 32-byte receipt hash for a milestone before its delivery deadline.
3. **Approve milestone:** The client can approve a submitted milestone before its review deadline. The corresponding SOL is transferred to the freelancer.
4. **Claim milestone:** If the client does not approve before the review deadline, the freelancer can claim the submitted milestone.
5. **Refund milestone:** If the freelancer does not submit before the delivery deadline, the client can reclaim that milestone's funds.

The program tracks each milestone independently and prevents duplicate settlement.

## Instructions

- `create_agreement`
- `submit_delivery`
- `approve_milestone`
- `claim_milestone`
- `refund_milestone`

The program emits events for agreement creation, delivery submission, and milestone settlement.

**Deadline units:** Deadlines are Solana slot numbers, not Unix timestamps.

## Repository structure

```text
program/
  proofpay.qora
  build/
    program.so
    program.idl.json
    program.manifest.json

client/
  index.ts
  program.idl.json

tests/
  proofpay.mjs
  devnet.mjs
  rust-client/

reports/
  devnet-integration.md
