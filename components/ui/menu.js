import { Menu as BaseMenu } from '@base-ui/react/menu'
import { createContext, useContext, useRef } from 'react'
import Link from 'next/link'
import { cn } from '@/lib/cn'
import ExternalIcon from '@/svgs/link-external.svg'
import useCoarsePointer from '@/components/use-coarse-pointer'
import { DrawerRoot, DrawerTrigger, DrawerPopup, DrawerGrip, DrawerTitle } from './drawer'
import motionStyles from './popup-motion.module.css'
import styles from './menu.module.css'

const InMenuContext = createContext(false)

const CloseContext = createContext(null)
export const MenuCloseProvider = CloseContext.Provider

const SheetContext = createContext(null)

export const menuClasses = ({ className } = {}) =>
  cn(styles.popup, motionStyles.motion, 'min-w-48 max-w-[min(20rem,90vw)] max-h-(--available-height) p-1 text-sm rounded-md shadow-lg dark:shadow-lg/55', className)

export function itemClasses ({ active, tone, plain, className } = {}) {
  return cn(
    styles.item,
    active && styles.active,
    tone && styles[tone],
    plain && styles.plain,
    'flex w-full items-center gap-2 px-3 py-2 pointer-coarse:py-3 rounded-md text-start whitespace-nowrap',
    className
  )
}

export const groupLabelClasses = ({ className } = {}) =>
  cn('block px-3 pt-2 pb-1 text-xs text-muted', className)

function MenuItemContent ({ icon, trailing, children }) {
  return (
    <>
      {icon && <span aria-hidden className={cn(styles.icon, 'inline-flex flex-none size-4')}>{icon}</span>}
      {/* overflow-hidden would clip the active row's text-shadow; the padding makes room for it and the margin cancels it */}
      <span className={cn(styles.label, 'flex-auto min-w-0 overflow-hidden text-ellipsis py-2.5 -my-2.5')}>{children}</span>
      {trailing && <span className={cn(styles.trailing, 'flex-none ps-4 text-xs')}>{trailing}</span>}
    </>
  )
}

// the mention and suggest listboxes track the highlighted row themselves and pass it in
export function ListboxOption ({ highlighted, icon, className, children, ...props }) {
  return (
    <div
      role='option' aria-selected={highlighted}
      data-highlighted={highlighted ? '' : undefined}
      className={itemClasses({ className })} {...props}
    >
      <MenuItemContent icon={icon}>{children}</MenuItemContent>
    </div>
  )
}

export function Menu ({ sheetTitle, className, children, ...props }) {
  const coarse = useCoarsePointer()
  const actionsRef = useRef(null)

  if (sheetTitle && coarse) {
    return (
      <span className={className}>
        <SheetContext.Provider value={{ title: sheetTitle, close: () => actionsRef.current?.close() }}>
          <DrawerRoot placement='bottom' actionsRef={actionsRef} {...props}>{children}</DrawerRoot>
        </SheetContext.Provider>
      </span>
    )
  }
  return (
    <span className={className}>
      <BaseMenu.Root modal={false} {...props}>{children}</BaseMenu.Root>
    </span>
  )
}

export function MenuTrigger (props) {
  const Trigger = useContext(SheetContext) ? DrawerTrigger : BaseMenu.Trigger
  return <Trigger {...props} />
}

// popups with an arrow (popover, preview card, tooltip) don't use this: they sit the arrow's height away
// so its tip touches the trigger
export const DROPDOWN_OFFSET = 6

export function MenuPopup ({ side = 'bottom', align = 'start', sideOffset = DROPDOWN_OFFSET, positionMethod = 'absolute', className, children, ...props }) {
  const sheet = useContext(SheetContext)
  if (sheet) {
    return (
      <DrawerPopup placement='bottom' data-menu-sheet='' className={cn(styles.sheet, 'max-w-lg mx-auto overflow-y-auto')}>
        <DrawerGrip />
        <DrawerTitle className='sr-only'>{sheet.title}</DrawerTitle>
        <MenuCloseProvider value={sheet.close}>
          <div className='flex flex-col p-2 pb-[max(.5rem,env(safe-area-inset-bottom))] text-sm [--sn-menu-bleed:.5rem]'>
            {children}
          </div>
        </MenuCloseProvider>
      </DrawerPopup>
    )
  }
  return (
    <BaseMenu.Portal>
      <BaseMenu.Positioner side={side} align={align} sideOffset={sideOffset} positionMethod={positionMethod} className={styles.positioner}>
        <BaseMenu.Popup className={menuClasses({ className })} {...props}>
          <InMenuContext.Provider value>{children}</InMenuContext.Provider>
        </BaseMenu.Popup>
      </BaseMenu.Positioner>
    </BaseMenu.Portal>
  )
}

// outside a Base UI menu (the mobile drawer, a sheet) items are plain links and buttons
export function MenuItem ({ href, target, rel, active, tone, icon, trailing, className, children, ...props }) {
  const inMenu = useContext(InMenuContext)
  const close = useContext(CloseContext)
  const cls = itemClasses({ active, tone, plain: !inMenu, className })
  const mark = trailing ?? (target === '_blank' && <ExternalIcon width={12} height={12} />)
  const content = <MenuItemContent icon={icon} trailing={mark}>{children}</MenuItemContent>
  if (!inMenu) {
    const onClick = close
      ? e => {
        close()
        props.onClick?.(e)
      }
      : props.onClick
    if (href) {
      return <Link href={href} target={target} rel={rel} aria-current={active ? 'page' : undefined} className={cls} {...props} onClick={onClick}>{content}</Link>
    }
    return <button type='button' className={cls} {...props} onClick={onClick}>{content}</button>
  }
  if (href) {
    const link = target ? <a href={href} target={target} rel={rel} /> : <Link href={href} />
    return <BaseMenu.LinkItem closeOnClick render={link} aria-current={active ? 'page' : undefined} className={cls} {...props}>{content}</BaseMenu.LinkItem>
  }
  return <BaseMenu.Item className={cls} {...props}>{content}</BaseMenu.Item>
}

export function MenuGroup ({ className, children, ...props }) {
  const inMenu = useContext(InMenuContext)
  const cls = cn(styles.group, className)
  return inMenu
    ? <BaseMenu.Group className={cls} {...props}>{children}</BaseMenu.Group>
    : <div role='group' className={cls} {...props}>{children}</div>
}

export function MenuGroupLabel ({ className, ...props }) {
  const inMenu = useContext(InMenuContext)
  const cls = groupLabelClasses({ className })
  return inMenu ? <BaseMenu.GroupLabel className={cls} {...props} /> : <div className={cls} {...props} />
}
