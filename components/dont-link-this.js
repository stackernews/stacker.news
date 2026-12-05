import { MenuItem } from '@/components/ui/menu'
import { useShowModal } from './modal'
import { useToast } from '@/components/ui/toast'
import ItemAct from './item-act'
import AccordionItem from './accordion-item'
import Flag from '@/svgs/flag-fill.svg'
import { useMemo } from 'react'
import getColor from '@/lib/rainbow'
import styles from './upvote.module.css'

export function DownZap ({ item, ...props }) {
  const { meDontLikeSats } = item
  const style = useMemo(() => (meDontLikeSats
    ? {
        fill: getColor(meDontLikeSats),
        filter: `drop-shadow(0 0 6px ${getColor(meDontLikeSats)}90)`
      }
    : undefined), [meDontLikeSats])
  return (
    <DownZapper
      item={item} As={({ ...oprops }) =>
        <div className='upvoteParent'>
          <div className={styles.upvoteWrapper}>
            <Flag {...props} {...oprops} style={style} />
          </div>
        </div>}
    />
  )
}

function DownZapper ({ item, As, children, ...props }) {
  const toaster = useToast()
  const showModal = useShowModal()

  return (
    <As
      {...props}
      onClick={async () => {
        try {
          showModal(onClose =>
            <ItemAct
              onClose={onClose} item={item} act='DONT_LIKE_THIS'
            >
              <AccordionItem
                header='what is a downzap?' body={
                  <ul>
                    <li>downzaps are just like zaps but cause items to lose ranking position</li>
                    <li>downzaps also reduce trust between you and whoever zaps it so you'll see less of what they zap in the future</li>
                    <li>all sats from downzaps go to rewards</li>
                  </ul>
              }
              />
            </ItemAct>)
        } catch (error) {
          toaster.danger('failed to downzap item')
        }
      }}
    >
      {children}
    </As>
  )
}

export default function DontLikeThisDropdownItem ({ item }) {
  return (
    <DownZapper
      As={MenuItem}
      item={item}
      tone='danger'
    >
      downzap
    </DownZapper>
  )
}
