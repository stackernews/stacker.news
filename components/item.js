import Link from 'next/link'
import styles from './item.module.css'
import UpVote from './upvote'
import { useRef } from 'react'
import { UNKNOWN_LINK_REL } from '@/lib/constants'
import Pin from '@/svgs/pushpin-fill.svg'
import SearchHighlight from './search-highlight'
import PollIcon from '@/svgs/bar-chart-horizontal-fill.svg'
import BountyIcon from '@/svgs/bounty-bag.svg'
import ActionTooltip from './action-tooltip'
import ImageIcon from '@/svgs/image-fill.svg'
import VideoIcon from '@/svgs/video-on-fill.svg'
import { numWithUnits } from '@/lib/format'
import ItemInfo from './item-info'
import Prism from '@/svgs/prism.svg'
import { commentsViewedAt } from '@/lib/new-comments'
import { useRouter } from 'next/router'
import { DownZap } from './dont-link-this'
import { timeLeft, timeSince } from '@/lib/time'
import classNames from 'classnames'
import removeMd from 'remove-markdown'
import { decodeProxyUrl, IMGPROXY_URL_REGEXP, parseInternalLinks } from '@/lib/url'
import ItemPreviewCard from './item-preview-card'
import { useMe } from './me'
import Boost from './boost-button'
import { SearchText } from './text'

function onItemClick (e, router, item) {
  const viewedAt = commentsViewedAt(item.id)
  if (viewedAt) {
    e.preventDefault()
    if (e.ctrlKey || e.metaKey) {
      window.open(
        `/items/${item.id}`,
        '_blank',
        'noopener,noreferrer'
      )
    } else {
      router.push(
        `/items/${item.id}?commentsViewedAt=${viewedAt}`,
        `/items/${item.id}`)
    }
  }
}

function mediaType ({ url, imgproxyUrls }) {
  const { me } = useMe()
  const src = IMGPROXY_URL_REGEXP.test(url) ? decodeProxyUrl(url) : url
  if (!imgproxyUrls?.[src] ||
    me?.privates?.showImagesAndVideos === false ||
    // we don't proxy videos even if we have thumbnails
    (me?.privates?.imgproxyOnly && imgproxyUrls?.[src]?.video)) return
  return imgproxyUrls?.[src]?.video ? 'video' : 'image'
}

function ItemLink ({ url, rel }) {
  let linkText
  try {
    linkText = parseInternalLinks(url).linkText
  } catch {
    return null
  }

  if (linkText) {
    // the card anchors to its trigger, so the trigger wraps the slot: the absolute link has no in-flow width
    return (
      <ItemPreviewCard id={linkText.replace('#', '').split('/')[0]}>
        <span className={styles.linkSlot} data-text={linkText}>
          <Link href={url} className={styles.link}>{linkText}</Link>
        </span>
      </ItemPreviewCard>
    )
  }

  const text = url.replace(/(^https?:|^)\/\//, '')
  return (
    <span className={styles.linkSlot} data-text={text}>
      {/* eslint-disable-next-line react/jsx-no-target-blank */}
      <a
        className={styles.link} target='_blank' href={url}
        rel={rel ?? UNKNOWN_LINK_REL}
      >
        {text}
      </a>
    </span>
  )
}

export default function Item ({
  item, rank, belowTitle, right, full, compact = false, children, itemClassName,
  onQuoteReply, pinnable, ...props
}) {
  const titleRef = useRef()
  const router = useRouter()

  const media = mediaType({ url: item.url, imgproxyUrls: item.imgproxyUrls })
  const MediaIcon = media === 'video' ? VideoIcon : ImageIcon

  return (
    <>
      {rank
        ? (
          <div className={styles.rank}>
            {rank}
          </div>)
        : <div />}
      <div className={classNames(styles.item, itemClassName)}>
        {!compact && (item.position && (pinnable || !item.subNames)
          ? <Pin width={24} height={24} className={styles.pin} />
          : item.mine || item.meForward
            ? <Boost item={item} className={classNames(styles.upvote, item.bio && 'invisible')} />
            : item.meDontLikeSats > item.meSats
              ? <DownZap width={24} height={24} className={styles.dontLike} item={item} />
              : <UpVote item={item} className={styles.upvote} />)}
        <div className={styles.hunk}>
          <div className={styles.main}>
            <Link
              href={`/items/${item.id}`}
              onClick={(e) => onItemClick(e, router, item)}
              ref={titleRef}
              aria-current={full ? 'page' : undefined}
              className={classNames(styles.title, compact && 'text-sm', 'me-1 inline align-baseline mb-0')}
            >
              {item.searchTitle ? <SearchHighlight text={item.searchTitle} /> : item.title}
              {item.pollCost && <PollIndicator item={item} />}
              {item.bounty > 0 &&
                <span className={styles.icon}>
                  <ActionTooltip notForm overlayText={`${numWithUnits(item.bounty)} ${item.bountyPaidTo?.length ? ' paid' : ' bounty'}`}>
                    <BountyIcon className={classNames(styles.bountyIcon, item.bountyPaidTo?.length ? 'fill-success' : 'fill-muted')} height={16} width={16} />
                  </ActionTooltip>
                </span>}
              {item.forwards?.length > 0 && <span className={styles.icon}><Prism className='fill-muted ms-1' height={14} width={14} /></span>}
              {media && <span className={styles.icon}><MediaIcon className='fill-muted ms-2' height={16} width={16} /></span>}
            </Link>
            {/* the space keeps title and url apart in copied text */}
            {item.url && !media && <>{' '}<ItemLink url={item.url} rel={item.rel} /></>}
          </div>
          {compact
            ? (
              <div className={styles.other}>
                {numWithUnits(item.sats + item.boost + item.cost)}
                <span> \ </span>
                <Link href={`/${item.user.name}`}>@{item.user.name}</Link>
                <span> </span>
                <Link href={`/items/${item.id}`} title={item.paidAt || item.createdAt} className='text-reset' suppressHydrationWarning>
                  {timeSince(new Date(item.paidAt || item.createdAt))}
                </Link>
              </div>
              )
            : (
              <ItemInfo
                full={full} item={item}
                onQuoteReply={onQuoteReply}
                pinnable={pinnable}
                {...props}
              />
              )}
          {belowTitle}
          {item.searchText && (
            <div className={styles.searchSnippet}>
              <SearchText text={item.searchText} />
            </div>
          )}
        </div>
        {right}
      </div>
      {children && (
        <div className={styles.children}>
          {children}
        </div>
      )}
    </>
  )
}

export function ItemSummary ({ item }) {
  const router = useRouter()
  const link = (
    <Link
      href={`/items/${item.id}`}
      onClick={(e) => onItemClick(e, router, item)}
      className={classNames(item.title && styles.title, styles.summaryText, 'me-2')}
    >
      {item.title ?? removeMd(item.text)}
    </Link>
  )
  const info = (
    <ItemInfo
      item={item}
      showUser={false}
      showActionDropdown={false}
    />
  )

  return (
    <div className={classNames(styles.item, 'mb-0 pb-0')}>
      <div className={styles.hunk}>
        {item.title
          ? (
            <>
              {link}
              {info}
            </>
            )
          : (
            <>
              {info}
              {link}
            </>
            )}
      </div>
    </div>
  )
}

export function ItemSkeleton ({ rank, children, compact = false, showUpvote = true }) {
  return (
    <>
      {rank
        ? (
          <div className={styles.rank}>
            {rank}
          </div>)
        : <div />}
      <div className={`${styles.item} ${styles.skeleton}`}>
        {showUpvote && <UpVote className={styles.upvote} />}
        <div className={styles.hunk}>
          <div className={classNames('flex flex-wrap items-baseline', !compact && 'md:flex-nowrap')}>
            <span className={classNames(styles.title, 'clouds md:flex-auto md:min-w-0 me-2')} />
            <span className={`${styles.link} clouds`} />
          </div>
          <div className={styles.other}>
            <span className={`${styles.otherItem} clouds`} />
            <span className={classNames(styles.otherItem, compact && styles.otherItemLonger, 'clouds')} />
            {!compact && (
              <>
                <span className={`${styles.otherItem} ${styles.otherItemLonger} clouds`} />
                <span className={`${styles.otherItem} ${styles.otherItemLonger} clouds`} />
              </>
            )}
          </div>
        </div>
      </div>
      {children && (
        <div className={styles.children}>
          {children}
        </div>
      )}
    </>
  )
}

function PollIndicator ({ item }) {
  const hasExpiration = !!item.pollExpiresAt
  const timeRemaining = timeLeft(new Date(item.pollExpiresAt))
  const isActive = !hasExpiration || !!timeRemaining

  return (
    <span className={styles.icon} title={isActive ? 'active' : 'results in'}>
      <PollIcon
        className={`${isActive
          ? 'fill-success'
          : 'fill-muted'
          } ms-1`} height={14} width={14}
      />
    </span>
  )
}
