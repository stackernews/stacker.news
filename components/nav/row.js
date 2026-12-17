import { useRouter } from 'next/router'
import { Nav, Navbar, navLinkClasses } from '@/components/ui/nav'
import { Back, Brand, PostItem, RightCorner, Sorts } from './common'
import SearchBar, { MobileSearch } from './search'
import { useBranding } from '@/components/territory-branding'
import { CommentsNavigator, useCommentsNavigatorContext } from '@/components/use-comments-navigator'
import { isSearchPath } from '@/lib/search'
import { cn } from '@/lib/cn'
import Price from '@/components/price'
import styles from '../header.module.css'

export default function NavigationRow ({ prefix, topNavKey, dropNavKey }) {
  const router = useRouter()
  const branding = useBranding()
  const searchPage = isSearchPath(router.pathname)
  const { commentCount } = useCommentsNavigatorContext()

  return (
    <Navbar>
      <Nav className={cn(styles.navbarNav, 'min-w-0 gap-1 md:gap-3 lg:gap-6')} activeKey={topNavKey}>
        {/* -ms-1 lines the arrow up with the edge of the content */}
        <Back className='-ms-1 me-0 flex shrink-0 md:hidden' />
        <Brand className={cn('shrink-0', !branding && 'hidden md:block')} />
        {/* on search pages phones show the search bar in place of the sorts. */}
        <div className={cn('flex shrink-0 max-md:me-auto md:-mx-1.5', searchPage && 'max-md:hidden')}>
          <Sorts prefix={prefix} linkClassName='px-1 md:px-1.5' />
        </div>
        <div className='hidden min-w-0 flex-1 md:block'>
          <SearchBar className='mx-auto max-w-xl' />
        </div>
        <div className='max-md:contents md:flex md:items-center md:gap-3'>
          <CommentsNavigator />
          {/* phones show the price until there are new comments, then the navigator takes its place */}
          {!searchPage && !commentCount && (
            <div className='min-w-0 md:hidden'>
              <Price className={navLinkClasses({ className: 'max-w-full truncate px-1 py-2 font-mono text-sm' })} />
            </div>
          )}
          <MobileSearch bar={searchPage} className='md:hidden' />
          <PostItem prefix={prefix} className='hidden h-8 shrink-0 items-center justify-center whitespace-nowrap px-3 text-sm md:inline-flex' />
        </div>
        <div className='hidden min-w-0 md:block'>
          <RightCorner dropNavKey={dropNavKey} />
        </div>
      </Nav>
    </Navbar>
  )
}
