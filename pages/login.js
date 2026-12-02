import { getServerSession } from 'next-auth/next'
import { getAuthOptions } from './api/auth/[...nextauth]'
import Link from 'next/link'
import { StaticLayout } from '@/components/layout'
import Login from '@/components/login'
import { isExternal } from '@/lib/url'
import { formatHost, parseSafeHost } from '@/lib/safe-url'
import { getPublicProviders, MULTI_AUTH_ANON, MULTI_AUTH_POINTER } from '@/lib/auth'
import { getDomainBranding } from '@/lib/domains'

export async function getServerSideProps ({ req, res, query: { callbackUrl, multiAuth = false, domain = null, error = null } }) {
  // the ?domain= query param carries the custom domain's host as-is (with its port in local dev);
  // canonicalDomain is the formatted host the client uses when redirecting through /api/auth/sync.
  const parsedDomain = domain ? parseSafeHost(domain) : null
  const branding = parsedDomain ? await getDomainBranding(parsedDomain.hostname) : null
  const canonicalDomain = branding ? formatHost(parsedDomain) : null
  const domainData = branding
    ? { subName: branding.subName, title: branding.title }
    : null

  const authOptions = getAuthOptions(req)
  let session = await getServerSession(req, res, authOptions)

  // required to prevent infinite redirect loops if we switch to anon
  // but are on a page that would redirect us to /signup.
  // without this code, /signup would redirect us back to the callbackUrl.
  // also nullify session if a we come from a custom domain to force fresh auth
  if (req.cookies[MULTI_AUTH_POINTER] === MULTI_AUTH_ANON || domainData) {
    session = null
  }

  // prevent open redirects. See https://github.com/stackernews/stacker.news/issues/264
  // let undefined urls through without redirect ... otherwise this interferes with multiple auth linking
  let external = true
  try {
    external = isExternal(decodeURIComponent(callbackUrl))
  } catch (err) {
    console.error('error decoding callback:', callbackUrl, err)
  }

  if (external) {
    callbackUrl = '/'
  }

  if (session && callbackUrl && !multiAuth) {
    // in the case of auth linking we want to pass the error back to settings
    // in the case of multi auth, don't redirect if there is already a session
    if (error) {
      const url = new URL(callbackUrl, process.env.NEXT_PUBLIC_URL)
      url.searchParams.set('error', error)
      callbackUrl = url.pathname + url.search
    }

    return {
      redirect: {
        destination: callbackUrl,
        permanent: false
      }
    }
  }

  const providers = getPublicProviders(authOptions.providers)

  return {
    props: {
      providers,
      callbackUrl,
      error,
      multiAuth,
      canonicalDomain,
      domainData
    }
  }
}

function LoginFooter ({ callbackUrl, domain }) {
  const query = { ...(domain && { domain }), callbackUrl }

  return (
    <small className='font-semibold text-muted pt-6'>New to town? <Link href={{ pathname: '/signup', query }}>sign up</Link></small>
  )
}

function LoginHeader ({ domainData }) {
  return (
    <>
      <h3 className='w-full pb-2'>
        Log in {domainData && ` to ${domainData.title}`}
      </h3>
      <div className='font-semibold text-muted w-full text-start pb-6 leading-normal'>Nothing wrestles up a smile like a familiar face.</div>
    </>
  )
}

function MultiAuthHeader () {
  return (
    <>
      <h3 className='w-full pb-2'>
        Switch to existing account
      </h3>
      <div className='text-muted w-full text-start pb-6 leading-normal'>Hint: go back and switch to @anon to sign up with a new account.</div>
    </>
  )
}

export default function LoginPage ({ multiAuth, ...props }) {
  const multiAuthBool = multiAuth === 'true'
  return (
    <StaticLayout footerLinks={false}>
      <Login
        Footer={multiAuthBool ? undefined : () => <LoginFooter callbackUrl={props.callbackUrl} domain={props.canonicalDomain} />}
        Header={multiAuthBool ? () => <MultiAuthHeader /> : () => <LoginHeader domainData={props.domainData} />}
        text='Log in'
        signin
        multiAuth={multiAuth}
        {...props}
      />
    </StaticLayout>
  )
}
