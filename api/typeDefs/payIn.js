import { gql } from 'graphql-tag'

export default gql`

extend type Query {
  payIn(id: Int!): PayIn
  satistics(cursor: String, walletId: ID): Satistics
  failedPayIns: [PayIn!]!
  pendingExternalSendTransactions: [ExternalTransaction!]!
  zapFeed: [ZapFeedEvent!]!
}

type ZapFeedEvent {
  id: ID!
  type: PayInType!
  sats: Int!
  paidAt: Date!
}

extend type Mutation {
  retryPayIn(payInId: Int!, sendProtocolId: Int): PayIn!
  cancelPayInBolt11(hash: String!, hmac: String, userCancel: Boolean): PayIn
}

type Satistics {
  txs: [WalletActivityItem!]!
  cursor: String
}

enum CustodialTokenType {
  CREDITS
  SATS
}

enum PayInType {
  BUY_CREDITS
  ITEM_CREATE
  ITEM_UPDATE
  ZAP
  DOWN_ZAP
  BOOST
  DONATE
  POLL_VOTE
  INVITE_GIFT
  TERRITORY_CREATE
  TERRITORY_UPDATE
  TERRITORY_BILLING
  TERRITORY_UNARCHIVE
  PROXY_PAYMENT
  REWARDS
  WITHDRAWAL
  AUTO_WITHDRAWAL
  MEDIA_UPLOAD
  BOUNTY_PAYMENT
  DEFUNCT_TERRITORY_DAILY_PAYOUT
}

enum PayInState {
  PENDING_INVOICE_CREATION
  PENDING_INVOICE_WRAP
  PENDING_WITHDRAWAL
  WITHDRAWAL_PAID
  WITHDRAWAL_FAILED
  PENDING
  PENDING_HELD
  HELD
  PAID
  FAILED
  FORWARDING
  FORWARDED
  FAILED_FORWARD
  CANCELLED
}

enum PayInFailureReason {
  INVOICE_CREATION_FAILED
  INVOICE_WRAPPING_FAILED_HIGH_PREDICTED_FEE
  INVOICE_WRAPPING_FAILED_HIGH_PREDICTED_EXPIRY
  INVOICE_WRAPPING_FAILED_UNKNOWN
  INVOICE_FORWARDING_CLTV_DELTA_TOO_LOW
  INVOICE_FORWARDING_FAILED
  HELD_INVOICE_UNEXPECTED_ERROR
  HELD_INVOICE_SETTLED_TOO_SLOW
  WITHDRAWAL_FAILED
  USER_CANCELLED
  SYSTEM_CANCELLED
  INVOICE_EXPIRED
  EXECUTION_FAILED
  UNKNOWN_FAILURE
}

type PayInBolt11Lud18 {
  id: Int!
  name: String
  identifier: String
  email: String
  pubkey: String
}

type PayInBolt11NostrNote {
  id: Int!
  note: JSONObject!
}

type PayInBolt11Comment {
  id: Int!
  comment: String!
}

type PayInBolt11 {
  id: Int!
  payInId: Int!
  hash: String!
  preimage: String
  hmac: String
  bolt11: String!
  description: String @deprecated(reason: "Compatibility shim; always null")
  expiresAt: Date!
  confirmedAt: Date
  cancelledAt: Date
  msatsRequested: BigInt!
  msatsReceived: BigInt
  lud18Data: PayInBolt11Lud18
  nostrNote: PayInBolt11NostrNote
  comment: PayInBolt11Comment
}

enum PayInWalletRole {
  SEND
  RECEIVE
}

type PayInWalletInfo {
  walletId: ID!
  walletName: String!
  protocolId: Int!
  protocolName: String!
  role: PayInWalletRole!
}

type PayInCustodialToken {
  id: Int!
  payInId: Int!
  mtokens: BigInt!
  mtokensAfter: BigInt
  custodialTokenType: CustodialTokenType!
}

type RefundCustodialToken {
  id: Int!
  payInId: Int!
  mtokens: BigInt!
  mtokensAfter: BigInt
  custodialTokenType: CustodialTokenType!
}

union PayInResult = Item | ItemAct | PollVote | Sub

type PayInPessimisticEnv {
  id: Int!
  payInId: Int!
  args: JSONObject
  error: String
  result: JSONObject
}

type PayIn {
  id: Int!
  createdAt: Date!
  updatedAt: Date!
  mcost: BigInt!
  isSend: Boolean!
  payInBolt11Public: PayInBolt11Public
  payOutBolt11Public: PayOutBolt11Public
  payInType: PayInType!
  payInState: PayInState!
  payInStateChangedAt: Date!
  genesisId: Int
  successorId: Int
  "Beneficiaries attributed to the logged-in viewer."
  beneficiaries: [PayIn!]!
  payerPrivates: PayerPrivates
  payeePrivates: PayeePrivates
  payOutCustodialTokens: [PayOutCustodialToken!]
  item: Item
  walletInfo: PayInWalletInfo
}

type PayOutBolt11Public {
  msats: BigInt!
}

type PayInBolt11Public {
  msats: BigInt!
}

type PayerPrivates {
  userId: Int!
  payInFailureReason: PayInFailureReason
  retryCount: Int
  payInBolt11: PayInBolt11
  payInCustodialTokens: [PayInCustodialToken!]
  refundCustodialTokens: [RefundCustodialToken!]
  result: PayInResult
  pessimisticEnv: PayInPessimisticEnv
  invite: Invite
  sub: Sub
}

type PayeePrivates {
  payOutBolt11: PayOutBolt11
}

enum PayOutType {
  TERRITORY_REVENUE
  REWARDS_POOL
  ROUTING_FEE
  ROUTING_FEE_REFUND
  PROXY_PAYMENT
  ZAP
  BOUNTY_PAYMENT
  REWARD
  INVITE_GIFT
  WITHDRAWAL
  SYSTEM_REVENUE
  BUY_CREDITS
  INVOICE_OVERPAY_SPILLOVER
  DEFUNCT_REFERRAL_ACT
  DEFUNCT_DELAYED_TERRITORY_REVENUE
}

enum WithdrawlStatus {
  INSUFFICIENT_BALANCE
  INVALID_PAYMENT
  PATHFINDING_TIMEOUT
  ROUTE_NOT_FOUND
  CONFIRMED
  UNKNOWN_FAILURE
}

type PayOutBolt11 {
  id: Int!
  userId: Int
  payOutType: PayOutType!
  status: WithdrawlStatus
  msats: BigInt!
  payInId: Int!
  hash: String
  preimage: String
  bolt11: String
  description: String @deprecated(reason: "Compatibility shim; always null")
  expiresAt: Date!
}

type PayOutCustodialToken {
  id: Int!
  payInId: Int!
  mtokens: BigInt!
  privates: PayOutCustodialTokenPrivates
  sometimesPrivates: PayOutCustodialTokenSometimesPrivates
  custodialTokenType: CustodialTokenType!
  payOutType: PayOutType!
  payIn: PayIn!
  sub: Sub
}

type PayOutCustodialTokenPrivates {
  mtokensAfter: BigInt
}

type PayOutCustodialTokenSometimesPrivates {
  user: User
  userId: Int
}
`
