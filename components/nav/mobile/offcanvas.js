import { useState } from 'react'
import { Drawer, DrawerHeader, DrawerTitle, DrawerBody } from '@/components/ui/drawer'
import { MenuCloseProvider } from '@/components/ui/menu'
import { avatarSrc } from '@/lib/user'
import { cn } from '@/lib/cn'
import Link from 'next/link'
import { Indicator, LoginButtons, MeMenuItems, NavWalletSummary } from '../common'
import AnonIcon from '@/svgs/spy-fill.svg'
import styles from './footer.module.css'
import { useWalletIndicator } from '@/wallets/client/hooks'

function MeImage ({ me }) {
  if (!me) {
    return (
      <span className='text-muted'>
        <AnonIcon width='22' height='22' />
      </span>
    )
  }
  return (
    <img
      src={avatarSrc(me.photoId)} width='28' height='28'
      className={styles.meimg}
    />
  )
}

export default function OffCanvas ({ me, dropNavKey }) {
  const [show, setShow] = useState(false)

  const handleClose = () => setShow(false)
  const handleShow = () => setShow(true)

  const profileIndicator = me && !me.bioId
  const walletIndicator = useWalletIndicator()
  const indicator = profileIndicator || walletIndicator

  return (
    <>
      <Indicator show={indicator}>
        <button
          type='button'
          aria-label='open profile menu'
          onClick={handleShow}
        >
          <MeImage me={me} />
        </button>
      </Indicator>
      <Drawer show={show} onHide={handleClose} placement='end'>
        <DrawerHeader>
          <DrawerTitle><NavWalletSummary /></DrawerTitle>
        </DrawerHeader>
        <DrawerBody className='pb-0'>
          <div className='h-full flex flex-col'>
            {me
              ? (
                // the negative margin cancels the rows' padding so their text lines up with the title
                <div className='-mx-3'>
                  <MenuCloseProvider value={handleClose}>
                    <MeMenuItems me={me} dropNavKey={dropNavKey} showProfile={false} />
                  </MenuCloseProvider>
                </div>
                )
              : <LoginButtons handleClose={handleClose} className='px-0' />}
            <div className={cn(styles.footerPadding, 'mt-auto')}>
              <div className='flex items-center py-2 text-muted'>
                <Link href={`/${me?.name || 'anon'}`} className='flex p-2 mt-auto text-muted'>
                  <MeImage me={me} />
                  <div className='ms-2'>
                    <Indicator show={indicator} top='2px' right='-5px'>@{me?.name || 'anon'}</Indicator>
                  </div>
                </Link>
              </div>
            </div>
          </div>
        </DrawerBody>
      </Drawer>
    </>
  )
}
