import { gql } from 'graphql-tag'
import { LIMIT } from '@/lib/cursor'

export default gql`
  extend type Query {
    sub(name: String): Sub
    subLatestPost(name: String!): String
    subs(subNames: [String!]): [Sub!]!
    activeSubs: [Sub!]!
    # An explicit null limit returns the complete ranking.
    topSubs(cursor: String, when: String, from: String, to: String, by: String, limit: Limit = ${LIMIT}): Subs
    userSubs(name: String!, cursor: String, when: String, from: String, to: String, by: String, limit: Limit! = ${LIMIT}): Subs
    mySubscribedSubs(cursor: String): Subs
    subSuggestions(q: String!, limit: Limit! = 5): [Sub!]!
  }

  type Subs {
    cursor: String
    subs: [Sub!]!
  }

  extend type Mutation {
    upsertSub(oldName: String, name: String!, desc: String, baseCost: Int!,
      replyCost: Int!,
      postsSatsFilter: Int,
      postTypes: [String!]!,
      billingType: String!, billingAutoRenew: Boolean!,
      sendProtocolId: Int,
      nsfw: Boolean!,
      allowlistOnly: Boolean!, allowlist: [String!]!): PayIn!
    paySub(name: String!, sendProtocolId: Int): PayIn!
    toggleMuteSub(name: String!): Boolean!
    toggleSubSubscription(name: String!): Boolean!
    transferTerritory(subName: String!, userName: String!): Sub
    unarchiveTerritory(name: String!, desc: String, baseCost: Int!,
      replyCost: Int!, postsSatsFilter: Int,
      postTypes: [String!]!,
      billingType: String!, billingAutoRenew: Boolean!,
      sendProtocolId: Int,
      nsfw: Boolean!,
      allowlistOnly: Boolean!, allowlist: [String!]!): PayIn!
    upsertSubBranding(subName: String!, branding: SubBrandingInput!): Sub!
  }

  type Sub {
    name: String!
    createdAt: Date!
    userId: Int!
    user: User!
    desc: String
    lexicalState: String
    html: String
    updatedAt: Date!
    postTypes: [String!]!
    allowFreebies: Boolean!
    billingCost: Int!
    billingType: String!
    billingAutoRenew: Boolean!
    rankingType: String!
    billedLastAt: Date!
    billPaidUntil: Date
    baseCost: Int!
    replyCost: Int!
    postsSatsFilter: Int!
    status: String!
    meMuteSub: Boolean!
    nsfw: Boolean!
    allowlistOnly: Boolean!
    nitems(when: String, from: String, to: String): Int!
    meSubscription: Boolean!

    # owner only fields
    domain: Domain
    branding: SubBranding
    allowlist: [String!]

    optional: SubOptional!
  }

  type SubOptional {
    """
    conditionally private
    """
    stacked(when: String, from: String, to: String): Int
    spent(when: String, from: String, to: String): Int
    revenue(when: String, from: String, to: String): Int
  }

  type SubBranding {
    subName: String!

    # theme
    primaryColor: String
    secondaryColor: String
    linkColor: String
    logoId: Int

    # seo
    title: String
    tagline: String
    faviconId: Int
  }

  input SubBrandingInput {
    primaryColor: String
    secondaryColor: String
    linkColor: String
    logoId: Int
    title: String
    tagline: String
    faviconId: Int
  }
`
