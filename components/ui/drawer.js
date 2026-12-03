import { Drawer as BaseDrawer } from '@base-ui/react/drawer'
import { cn } from '@/lib/cn'
import { closeClasses } from './close'
import styles from './drawer.module.css'

export function Drawer ({ show, onHide, placement = 'end', className, children }) {
  return (
    <DrawerRoot placement={placement} open={show} onOpenChange={open => { if (!open) onHide?.() }}>
      <DrawerPopup
        placement={placement}
        // this drawer has no trigger and safari/ios/firefox-mac don't focus the opener on click, so on close
        // leave focus on the body instead of base ui's fallback, an element focused when some earlier popup opened
        finalFocus={false}
        className={className}
      >
        {children}
      </DrawerPopup>
    </DrawerRoot>
  )
}

export function DrawerRoot ({ placement = 'end', ...props }) {
  return <BaseDrawer.Root swipeDirection={placement === 'end' ? 'right' : 'down'} {...props} />
}

export const DrawerTrigger = BaseDrawer.Trigger

export function DrawerPopup ({ placement = 'end', className, children, ...props }) {
  return (
    <BaseDrawer.Portal>
      <BaseDrawer.Backdrop className={styles.backdrop} />
      <BaseDrawer.Viewport className={cn(styles.viewport, placement === 'end' ? 'justify-end' : 'items-end')}>
        <BaseDrawer.Popup
          className={cn(
            styles.popup,
            styles[placement],
            placement === 'end' ? 'h-full w-64' : 'w-full rounded-t-2xl',
            'flex flex-col',
            className
          )}
          {...props}
        >
          {children}
        </BaseDrawer.Popup>
      </BaseDrawer.Viewport>
    </BaseDrawer.Portal>
  )
}

export function DrawerGrip () {
  return <div aria-hidden className={cn(styles.grip, 'mx-auto mt-2 h-1 w-9 shrink-0 rounded-full')} />
}

export function DrawerHeader ({ children }) {
  return (
    <div className='flex items-center p-8'>
      {children}
      <BaseDrawer.Close
        nativeButton={false}
        render={<div role='button' tabIndex={0} aria-label='close' className={closeClasses({ dim: true, className: 'p-2 ms-auto -my-4 -me-3' })} />}
      >
        X
      </BaseDrawer.Close>
    </div>
  )
}

export function DrawerTitle ({ className, children }) {
  return <BaseDrawer.Title className={cn('text-lg font-medium mb-0', className)}>{children}</BaseDrawer.Title>
}

// Content keeps clicks and text selection from starting a swipe
export function DrawerBody ({ className, children }) {
  return <BaseDrawer.Content className={cn('p-8 grow overflow-y-auto', className)}>{children}</BaseDrawer.Content>
}
