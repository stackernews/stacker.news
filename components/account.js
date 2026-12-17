import { useCallback } from 'react'
import { useRouter } from 'next/router'
import { USER_ID } from '@/lib/constants'
import { USER } from '@/fragments/users'
import { useQuery } from '@apollo/client/react'
import { UserListRow } from '@/components/user-list'
import useCookie from '@/components/use-cookie'
import { MenuItem } from '@/components/ui/menu'
import Link from 'next/link'
import AddIcon from '@/svgs/add-fill.svg'
import { cookieOptions, MULTI_AUTH_ANON, MULTI_AUTH_LIST, MULTI_AUTH_POINTER } from '@/lib/auth'
import { useBranding } from '@/components/territory-branding'
import UserImage from '@/components/user-image'

const b64Decode = str => Buffer.from(str, 'base64').toString('utf-8')

export const nextAccount = async () => {
  const { status } = await fetch('/api/next-account', { method: 'POST', credentials: 'include' })
  // if status is 302, this means the server was able to switch us to the next available account
  return status === 302
}

export default function SwitchAccountList () {
  const router = useRouter()
  const accounts = useAccounts()
  const [pointerCookie] = useCookie(MULTI_AUTH_POINTER)

  return (
    <>
      <div className='my-2'>
        <div className='flex flex-col flex-wrap mt-2 mb-4'>
          <h4 className='text-muted'>Accounts</h4>
          <AccountListRow
            account={{ id: USER_ID.anon, name: 'anon' }}
            selected={pointerCookie === MULTI_AUTH_ANON}
            showHat={false}
          />
          {
            accounts.map((account) =>
              <AccountListRow
                key={account.id}
                account={account}
                selected={Number(pointerCookie) === account.id}
                showHat={false}
              />)
          }
        </div>
        <Link
          href={{
            pathname: '/login',
            query: { callbackUrl: window.location.origin + router.asPath, multiAuth: true }
          }}
          className='text-reset font-bold'
        >
          <AddIcon height={20} width={20} /> existing account
        </Link>
      </div>
    </>
  )
}

const AccountListRow = ({ account, selected, ...props }) => {
  const user = useAccountProfile(account)
  const switchAccount = useSwitchAccount()

  const onClick = (e) => {
    // prevent navigation
    e.preventDefault()
    switchAccount(account)
  }

  return (
    <div className='flex flex-row'>
      <UserListRow
        user={user}
        className='flex items-center me-2'
        selected={selected}
        {...props}
        onNymClick={onClick}
      />
    </div>
  )
}

export function AccountMenuItem ({ account, ...props }) {
  const { name, photoId } = useAccountProfile(account)

  return (
    <MenuItem icon={<UserImage photoId={photoId} />} {...props}>
      @{name}
    </MenuItem>
  )
}

export function useSwitchAccount () {
  const router = useRouter()
  const [, setPointerCookie] = useCookie(MULTI_AUTH_POINTER)

  return useCallback(account => {
    const anon = account.id === USER_ID.anon
    setPointerCookie(anon ? MULTI_AUTH_ANON : account.id, cookieOptions({ httpOnly: false }))

    // reload whatever page we're on to avoid any bugs due to missing authorization etc.
    router.reload()
  }, [router, setPointerCookie])
}

// names and photos can change after the JWTs were issued
function useAccountProfile (account) {
  const { data, error } = useQuery(USER, { variables: { id: account.id } })
  if (error) console.error(`query for user ${account.id} failed:`, error)

  return {
    ...account,
    name: data?.user?.name || account.name,
    photoId: data?.user?.photoId || account.photoId
  }
}

export const useIsLurker = () => {
  const accounts = useAccounts()
  const branding = useBranding()
  if (branding) return false

  return accounts.length === 0
}

export const useAccounts = () => {
  const [listCookie] = useCookie(MULTI_AUTH_LIST)
  return listCookie ? JSON.parse(b64Decode(listCookie)) : []
}
