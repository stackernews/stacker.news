import { avatarSrc } from '@/lib/user'
import { cn } from '@/lib/cn'
import styles from './user-header.module.css'

export default function UserImage ({ photoId, className }) {
  return <img src={avatarSrc(photoId)} width='16' height='16' alt='' className={cn(styles.userimg, className)} />
}
