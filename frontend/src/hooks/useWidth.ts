import { type RefObject, useEffect, useRef, useState } from 'react'

// The width of an element in pixels, kept up to date as the page is resized. A drawing has to be told its size in
// numbers, where a table or a paragraph simply fills its box. Returns a ref to attach to the element
// (<div ref={ref}>) and the width; `fallback` is the width until the element has been measured, and in the tests,
// whose simulated page has no sizes.
export function useWidth<T extends Element>(fallback: number): [RefObject<T | null>, number] {
  const ref = useRef<T>(null) // a ref holds the page's element once React has put it there
  const [width, setWidth] = useState(fallback)

  // useEffect runs after the element is on the page; the function it returns runs when the component leaves
  useEffect(() => {
    const element = ref.current
    if (element === null || typeof ResizeObserver === 'undefined') return
    // a ResizeObserver reports the element's size once right away and again whenever it changes
    const observer = new ResizeObserver(([entry]) => {
      const measured = Math.floor(entry.contentRect.width)
      if (measured > 0) setWidth(measured) // a hidden element measures 0; keep the last real width
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  return [ref, width]
}
