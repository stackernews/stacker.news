import { Menu, MenuTrigger, MenuPopup } from '@/components/ui/menu'
import styles from './item.module.css'
import MoreIcon from '@/svgs/more-fill.svg'
import classNames from 'classnames'

export default function ActionDropdown ({ children, positionMethod, sheet = true }) {
  if (!children) {
    return null
  }
  return (
    <Menu sheetTitle={sheet && 'item actions'} className={classNames('pointer', styles.dropdown)}>
      {/* keep the page's text selection for quote reply; preventing pointerdown instead would suppress base ui's mousedown open */}
      <MenuTrigger aria-label='item actions' nativeButton={false} onMouseDown={e => e.preventDefault()} render={<span className='pointer-coarse:hitbox-11'><MoreIcon className='fill-muted ms-1' height={16} width={16} /></span>} />
      <MenuPopup positionMethod={positionMethod}>{children}</MenuPopup>
    </Menu>
  )
}
