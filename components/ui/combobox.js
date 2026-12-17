import { Combobox as BaseCombobox } from '@base-ui/react/combobox'
import { cn } from '@/lib/cn'
import { menuClasses, itemClasses, groupLabelClasses, DROPDOWN_OFFSET } from './menu'
import popoverStyles from './popover.module.css'
import menuStyles from './menu.module.css'

export const Combobox = BaseCombobox

export function ComboboxPopup ({ side, align, sideOffset = DROPDOWN_OFFSET, className, children, ...props }) {
  return (
    <BaseCombobox.Portal>
      <BaseCombobox.Positioner side={side} align={align} sideOffset={sideOffset} className={popoverStyles.positioner}>
        <BaseCombobox.Popup className={menuClasses({ className: cn('flex flex-col', className) })} {...props}>
          {children}
        </BaseCombobox.Popup>
      </BaseCombobox.Positioner>
    </BaseCombobox.Portal>
  )
}

export function ComboboxList ({ className, ...props }) {
  return <BaseCombobox.List className={cn('list-none ps-0 mb-0 min-h-0 overflow-auto', className)} {...props} />
}

export function ComboboxItem ({ className, ...props }) {
  return <BaseCombobox.Item className={itemClasses({ className })} {...props} />
}

export function ComboboxGroupLabel ({ className, ...props }) {
  return <BaseCombobox.GroupLabel className={groupLabelClasses({ className })} {...props} />
}

export function ComboboxFilter ({ icon, className, ...props }) {
  return (
    <label className={cn(menuStyles.filter, 'flex shrink-0 items-center gap-2 px-4 py-2 text-muted')}>
      {icon}
      <BaseCombobox.Input className={cn('grow min-w-0 max-md:text-touch', className)} {...props} />
    </label>
  )
}
