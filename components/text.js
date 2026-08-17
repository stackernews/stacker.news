import styles from './text.module.css'
import React, { useState, useRef, useCallback, useMemo, useEffect } from 'react'
import reactStringReplace from 'react-string-replace'
import Button from '@/components/ui/button'
import { useRouter } from 'next/router'
import classNames from 'classnames'
import { CarouselProvider, useCarousel } from './carousel'
import { SNReader } from './editor'
import { snTextClasses } from '@/lib/lexical/theme'

export function SearchText ({ text }) {
  return (
    <div className={styles.text}>
      <p className={styles.p}>
        {reactStringReplace(text, /\*\*\*([^*]+)\*\*\*/g, (match, i) => {
          return <mark key={`strong-${match}-${i}`}>{match}</mark>
        })}
      </p>
    </div>
  )
}

export function useOverflow ({ containerRef }) {
  const router = useRouter()
  // is the text clipped by its max-height on the current screen size?
  const [overflowing, setOverflowing] = useState(false)
  // should we show the full text?
  const [show, setShow] = useState(false)
  const showOverflow = useCallback(() => setShow(true), [setShow])

  // if we are navigating to a hash, show the full text
  useEffect(() => {
    setShow(router.asPath.includes('#'))
    const handleRouteChange = (url, { shallow }) => {
      setShow(url.includes('#'))
    }

    router.events.on('hashChangeStart', handleRouteChange)

    return () => {
      router.events.off('hashChangeStart', handleRouteChange)
    }
  }, [router.asPath, router.events])

  // give the text a `show more` button if its max-height is clipping it
  useEffect(() => {
    const node = containerRef.current
    if (!node) return

    // governed by --sn-text-max-height, so we only ask if it's clipping
    // 1px added for sub-pixel rounding
    function checkOverflow () {
      setOverflowing(node.scrollHeight > node.clientHeight + 1)
    }

    let resizeObserver
    if ('ResizeObserver' in window) {
      resizeObserver = new window.ResizeObserver(checkOverflow)
      resizeObserver.observe(node)
    }

    // when media is loaded from autolinks, scrollHeight changes but box size may not
    // which ResizeObserver doesn't detect, so we need to capture load events from media
    // and recheck overflow when media loads.
    function handleMediaLoad (e) {
      if (e.target.tagName === 'IMG' || e.target.tagName === 'VIDEO') {
        checkOverflow()
      }
    }
    node.addEventListener('load', handleMediaLoad, true)

    window.addEventListener('resize', checkOverflow)
    checkOverflow()
    return () => {
      window.removeEventListener('resize', checkOverflow)
      node.removeEventListener('load', handleMediaLoad, true)
      resizeObserver?.disconnect()
    }
  }, [containerRef, setOverflowing])

  const Overflow = useMemo(() => {
    if (overflowing && !show) {
      return (
        <Button
          variant='link'
          className='sn-text__show-full p-0 font-bold text-muted'
          aria-expanded='false'
          onClick={showOverflow}
        >
          show more
        </Button>
      )
    }
    return null
  }, [showOverflow, overflowing, show, setShow])

  return { overflowing, show, setShow, Overflow }
}

/**
 * Renders rich content from Markdown or Lexical state
 *
 * @param {object} props - props object
 * @param {boolean} props.topLevel - whether to render as top-level content
 * @param {string} props.children - Markdown text
 * @param {string} props.className - container class name
 * @param {string} props.innerClassName - Lexical contenteditable className
 * @param {string} props.state - serialized Lexical state
 * @param {string} props.html - pre-Lexical SSR HTML content
 * @param {object} props.imgproxyUrls - imgproxy data object
 * @param {string} props.rel - link rel attribute
 * @param {string} props.name - link name attribute
 * @param {object} props.readerRef - reader ref
 */
export default function Text (props) {
  // if we don't have anything to render, bail
  if (!props.state && !props.children?.trim()) return null
  return <TextBody {...props} />
}

export function TextBody ({ topLevel, children, className, innerClassName, state, html, imgproxyUrls, rel, name, readerRef }) {
  const containerRef = useRef(null)
  const { overflowing, show, Overflow } = useOverflow({ containerRef })
  const carousel = useCarousel()

  const textClassNames = useMemo(() => {
    return classNames(
      snTextClasses({ topLevel }),
      show ? 'sn-text--uncontained' : overflowing && 'sn-text--contained',
      className
    )
  }, [topLevel, show, overflowing, className])

  const lexicalContent = useMemo(() => {
    return (
      <SNReader
        topLevel={topLevel}
        state={state}
        text={children} // if children is provided, markdown will be parsed and rendered
        html={html}
        imgproxyUrls={imgproxyUrls}
        rel={rel}
        readerRef={readerRef}
        name={name}
        innerClassName={innerClassName}
      />
    )
  }, [children, topLevel, state, html, imgproxyUrls, rel, readerRef, name, innerClassName])

  return (
    <div className={textClassNames} ref={containerRef}>
      {carousel
        ? lexicalContent
        : <CarouselProvider>{lexicalContent}</CarouselProvider>}
      {Overflow}
    </div>
  )
}
