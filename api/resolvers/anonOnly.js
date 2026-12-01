import { GqlInputError } from '@/lib/error'

export function newlyAddedSubNames (oldSubNames, nextSubNames) {
  const prev = oldSubNames ?? []
  return (nextSubNames ?? prev).filter(n => !prev.includes(n))
}

/**
 * Resolve all territory names that apply to a new post or comment, and
 * enforce Sub.anonOnly by rejecting non-anonymous (logged-in) submissions
 * so user identity is never leaked through Item.userId or PayIn records.
 */
export async function enforceAnonOnly ({ models, item, me }) {
  if (!me) return

  let subNames = Array.isArray(item.subNames) ? item.subNames.filter(Boolean) : []

  if (item.parentId && subNames.length === 0) {
    const parent = await models.item.findUnique({
      where: { id: parseInt(item.parentId, 10) },
      select: {
        subNames: true,
        root: { select: { subNames: true } }
      }
    })
    subNames = (parent?.subNames?.length ? parent.subNames : parent?.root?.subNames) || []
  }

  if (subNames.length === 0) return

  const anonSubs = await models.sub.findMany({
    where: {
      name: { in: subNames },
      anonOnly: true
    },
    select: { name: true }
  })

  if (anonSubs.length > 0) {
    const names = anonSubs.map(s => `~${s.name}`).join(', ')
    throw new GqlInputError(`${names} only allows anonymous posts and comments`)
  }
}
