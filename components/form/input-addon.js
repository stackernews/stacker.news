import { cn } from '@/lib/cn'
import styles from './field.module.css'

export function InputAddon ({ className, children, onClick, ...props }) {
  const Component = onClick ? 'button' : 'span'
  return (
    <Component
      type={onClick ? 'button' : undefined}
      className={cn(styles.addon, 'flex items-center px-4 py-1.5 text-base leading-6.5 max-md:text-touch', className)}
      onClick={onClick}
      {...props}
    >
      {children}
    </Component>
  )
}
