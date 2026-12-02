import { useRouter } from 'next/router'
import { Form, Select, DatePicker } from './form'
import { ITEM_SORTS, SUB_SORTS, USER_SORTS, WHENS } from '@/lib/constants'
import { whenToFrom } from '@/lib/time'
import { usePrefix } from './territory-domains'

export default function TopHeader ({ sub, cat }) {
  const router = useRouter()
  const prefix = usePrefix(sub)

  const top = async values => {
    const { what, when, ...query } = values

    if (what === 'cowboys') {
      await router.push({
        pathname: `/top/${what}`
      })
      return
    }

    if (typeof query.by !== 'undefined') {
      if (query.by === '' ||
          (what === 'stackers' && (query.by === 'stacked' || !USER_SORTS.includes(query.by))) ||
          (what === 'territories' && (query.by === 'stacked' || !SUB_SORTS.includes(query.by))) ||
          (['posts', 'comments'].includes(what) && (query.by === 'sats' || !ITEM_SORTS.includes(query.by)))) {
        delete query.by
      }
    }
    if (when !== 'custom') { delete query.from; delete query.to }
    if (query.from && !query.to) return

    await router.push({
      pathname: `${prefix}/top/${what}/${when || 'day'}`,
      query
    })
  }

  const what = cat
  const by = router.query.by || (what === 'stackers' ? 'value' : what === 'territories' ? 'stacking' : 'sats')
  const when = router.query.when || ''

  return (
    <div className='flex'>
      <Form
        className='me-auto'
        initial={{ what, by, when, from: '', to: '' }}
        onSubmit={top}
      >
        <div className='text-muted font-semibold my-1 flex items-center flex-wrap gap-x-2'>
          <div className='text-muted font-semibold mb-2 flex flex-wrap items-center gap-x-1.5 gap-y-2'>
            <Select
              groupClassName='mb-0'
              onChange={(formik, e) => top({ ...formik?.values, what: e.target.value })}
              name='what'
              overrideValue={what}
              items={router?.query?.sub ? ['posts', 'comments'] : ['posts', 'comments', 'stackers', 'cowboys', 'territories']}
            />
            {cat !== 'cowboys' &&
              <>
                <div className='flex items-center gap-1.5'>
                  by
                  <Select
                    groupClassName='mb-0'
                    onChange={(formik, e) => top({ ...formik?.values, by: e.target.value })}
                    name='by'
                    overrideValue={by}
                    items={sortItemsForCategory(cat)}
                  />
                </div>
                <div className='flex items-center gap-1.5'>
                  for
                  <Select
                    groupClassName='mb-0'
                    onChange={(formik, e) => {
                      const range = e.target.value === 'custom' ? { from: whenToFrom(when), to: Date.now() } : {}
                      top({ ...formik?.values, when: e.target.value, ...range })
                    }}
                    name='when'
                    overrideValue={when}
                    items={WHENS}
                  />
                </div>
              </>}

          </div>
          {when === 'custom' &&
            <DatePicker
              fromName='from'
              toName='to'
              className='p-0 px-2'
              onChange={(formik, [from, to], e) => {
                top({ ...formik?.values, from: from.getTime(), to: to.getTime() })
              }}
              from={router.query.from}
              to={router.query.to}
              when={when}
            />}
        </div>
      </Form>
    </div>
  )
}

function sortItemsForCategory (cat) {
  switch (cat) {
    case 'stackers':
      return USER_SORTS
    case 'territories':
      return SUB_SORTS
    default:
      return ITEM_SORTS
  }
}
