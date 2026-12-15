import Link from 'next/link'
import { useQuery } from '@apollo/client/react'
import { TOP_TERRITORIES } from '@/fragments/subs'
import { useMe } from './me'
import { numWithUnits } from '@/lib/format'
import TerritoryHeader from './territory-header'
import { useBranding } from './territory-branding'
import styles from './item.module.css'

export default function FeedSidebar ({ sub }) {
  return sub ? <TerritoryHeader key={sub.name} sub={sub} show menuPositionMethod='fixed' /> : <TopTerritories />
}

function TopTerritories () {
  const { data, error } = useQuery(TOP_TERRITORIES, {
    fetchPolicy: 'cache-and-network',
    nextFetchPolicy: 'cache-first'
  })
  const { me } = useMe()
  const branding = useBranding()
  const prefix = branding ? process.env.NEXT_PUBLIC_URL : ''
  const territories = data?.topSubs?.subs.filter(sub => !sub.nsfw || me?.privates?.nsfwMode).slice(0, 10)

  return (
    <div className='flex flex-col gap-4'>
      <nav aria-label='top territories' aria-busy={!territories && !error}>
        <h2 className='mb-2 text-xs font-medium text-muted' title='ranked by sats stacked in the past day'>top territories</h2>
        {!territories
          ? (error ? <div className='small text-muted'>couldn't load territories</div> : <TopTerritoriesSkeleton />)
          : territories.length === 0
            ? <div className='small text-muted'>no territory activity in the past day</div>
            : (
              <ol className='m-0 list-none p-0'>
                {territories.map(territory => (
                  <li key={territory.name} className={`${styles.hunk} flex items-baseline justify-between gap-x-2 py-0.5`}>
                    <Link
                      href={branding?.subName === territory.name ? '/' : `${prefix}/~${territory.name}`}
                      className='min-w-0 truncate text-sm text-muted hover:text-reset'
                      title={territory.name}
                    >
                      {territory.name}
                    </Link>
                    {territory.optional.stacked !== null && (
                      <div className={`${styles.other} mb-0 shrink-0 whitespace-nowrap tabular-nums`}>{numWithUnits(territory.optional.stacked)}</div>
                    )}
                  </li>
                ))}
              </ol>
              )}
        <Link href={`${prefix}/top/territories/day`} className='mt-2 inline-block text-xs font-medium text-muted hover:text-reset'>
          all territories
        </Link>
      </nav>
    </div>
  )
}

function TopTerritoriesSkeleton () {
  return (
    <div aria-hidden='true'>
      {Array.from({ length: 10 }, (_, i) => (
        <div key={i} className={`${styles.skeleton} ${styles.hunk} flex items-baseline justify-between gap-x-2 py-0.5`}>
          <div className={`${styles.name} clouds`} />
          <div className={`${styles.other} mb-0`}>
            <span className={`${styles.otherItem} ${styles.otherItemLonger} clouds`} />
          </div>
        </div>
      ))}
    </div>
  )
}
