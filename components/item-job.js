import { string } from 'yup'
import { buttonClasses } from '@/components/ui/button'
import SearchHighlight from './search-highlight'
import styles from './item.module.css'
import Link from 'next/link'
import { timeSince } from '@/lib/time'
import EmailIcon from '@/svgs/mail-open-line.svg'
import Share, { CopyLinkDropdownItem } from './share'
import Badges from './badge'
import { MEDIA_URL } from '@/lib/constants'
import Badge from '@/components/ui/badge'
import SubPreviewCard from './sub-preview-card'
import { numWithUnits } from '@/lib/format'
import { PayInInfo, InfoDropdownItem } from './item-info'
import Boost from './boost-button'
import ActionDropdown from './action-dropdown'
import { MenuGroup } from '@/components/ui/menu'
import DontLikeThisDropdownItem from './dont-link-this'
import BookmarkDropdownItem from './bookmark'
import SubscribeDropdownItem from './subscribe'
import MuteDropdownItem from './mute'
import { useMe } from './me'
import classNames from 'classnames'

function CompanyImage ({ item }) {
  return (
    <Link href={`/items/${item.id}`}>
      <img
        src={item.uploadId ? `${MEDIA_URL}/${item.uploadId}` : '/jobs-default.png'} width='42' height='42' className={styles.companyImage}
      />
    </Link>
  )
}

export default function ItemJob ({ item, toc, rank, full, children, ...props }) {
  const { me } = useMe()
  const isEmail = string().email().isValidSync(item.url)

  return (
    <>
      {rank
        ? (
          <div className={classNames(styles.rank, 'pb-2 self-center')}>
            {rank}
          </div>)
        : <div />}
      <div className={styles.item}>
        {item.mine
          ? (
            <div className={styles.jobBoostGroup}>
              <Boost item={item} />
              <CompanyImage item={item} />
            </div>)
          : <CompanyImage item={item} />}
        <div className={classNames(styles.hunk, 'self-center mb-0')}>
          <div className={classNames(styles.main, 'flex-wrap inline')}>
            <Link href={`/items/${item.id}`} aria-current={full ? 'page' : undefined} className={classNames(styles.title, 'me-2')}>
              {item.searchTitle
                ? <SearchHighlight text={item.searchTitle} />
                : (
                  <>{item.title}</>)}
            </Link>
          </div>
          <div className={styles.other}>
            <span>
              {numWithUnits(item.sats + item.boost + item.cost)}
            </span>
            <span> \ </span>
            {item.company &&
              <>
                {item.company}
              </>}
            {(item.location || item.remote) &&
              <>
                <span> \ </span>
                {`${item.location || ''}${item.location && item.remote ? ' or ' : ''}${item.remote ? 'Remote' : ''}`}
              </>}
            <wbr />
            <span> \ </span>
            <span>
              <Link href={`/${item.user.name}`} className='inline-flex items-center'>
                @{item.user.name}<Badges badgeClassName='fill-muted' height={12} width={12} user={item.user} />
              </Link>
              <span> </span>
              <Link href={`/items/${item.id}`} title={item.createdAt} className='text-reset' suppressHydrationWarning>
                {timeSince(new Date(item.createdAt))}
              </Link>
            </span>
            {item.subNames?.map(subName => (
              <SubPreviewCard key={subName} sub={subName}>
                <Link href={`/~${subName}`}>
                  {' '}<Badge className='-mt-px'>{subName}</Badge>
                </Link>
              </SubPreviewCard>
            ))}
            {item.status === 'STOPPED' &&
              <>{' '}<Badge variant='info' className='-mt-px'>stopped</Badge></>}
            {item.mine && !item.deletedAt &&
              (
                <>
                  <wbr />
                  <span> \ </span>
                  <Link href={`/items/${item.id}/edit`} className='text-reset font-semibold'>
                    edit
                  </Link>
                  <PayInInfo item={item} {...props} />
                </>)}
            <ActionDropdown>
              <MenuGroup>
                <CopyLinkDropdownItem item={item} />
                <InfoDropdownItem item={item} />
              </MenuGroup>
              <MenuGroup>
                {me && <BookmarkDropdownItem item={item} />}
                {me && <SubscribeDropdownItem item={item} />}
              </MenuGroup>
              <MenuGroup>
                {me && !item.mine &&
                  <DontLikeThisDropdownItem item={item} />}
                {me && !item.mine &&
                  <MuteDropdownItem user={item.user} />}
              </MenuGroup>
            </ActionDropdown>
          </div>
        </div>
        {toc && <Share title={item?.title} path={`/items/${item?.id}`} />}
      </div>
      {children && (
        <div className={styles.children} style={{ marginLeft: 'calc(42px + .8rem)' }}>
          <div className='mb-4 flex'>
            <a
              target='_blank' rel='noreferrer' href={isEmail ? `mailto:${item.url}?subject=${encodeURIComponent(item.title)} via Stacker News` : item.url}
              className={buttonClasses()}
            >
              apply {isEmail && <EmailIcon className='ms-1' />}
            </a>
            {isEmail && <div className='ms-4 self-center text-muted font-semibold'>{item.url}</div>}
          </div>
          {children}
        </div>
      )}
    </>
  )
}
