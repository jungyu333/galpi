import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type RefObject,
} from 'react'
import { createPortal } from 'react-dom'
import { Button } from './Button'
import './tooltip.css'

function placeTooltip(button: HTMLElement, tooltip: HTMLElement) {
  const anchor = button.getBoundingClientRect()
  const { width, height } = tooltip.getBoundingClientRect()
  const gap = 6
  const inset = 8
  const above = anchor.top >= inset + gap + height
  const x = anchor.left + (anchor.width - width) / 2
  const y = above ? anchor.top - height - gap : anchor.bottom + gap

  tooltip.style.left = `${Math.max(inset, Math.min(x, window.innerWidth - width - inset))}px`
  tooltip.style.top = `${Math.max(inset, Math.min(y, window.innerHeight - height - inset))}px`
  tooltip.dataset.side = above ? 'above' : 'below'
}

type Props = Omit<ComponentProps<typeof Button>, 'ref'> & {
  buttonRef?: RefObject<HTMLButtonElement | null>
  tooltip?: string
}

export function TooltipButton({
  buttonRef: externalRef,
  tooltip,
  'aria-describedby': describedBy,
  onFocus,
  onBlur,
  onClick,
  onPointerEnter,
  onPointerLeave,
  ...props
}: Props) {
  const id = useId()
  const internalRef = useRef<HTMLButtonElement>(null)
  const buttonRef = externalRef ?? internalRef
  const tip = useRef<HTMLSpanElement>(null)
  const interaction = useRef({ focused: false, triggerHovered: false, tooltipHovered: false })
  const closeTimer = useRef<number>(undefined)
  const [open, setOpen] = useState(false)

  useEffect(() => () => window.clearTimeout(closeTimer.current), [])

  useLayoutEffect(() => {
    if (!open || !buttonRef.current || !tip.current) return
    placeTooltip(buttonRef.current, tip.current)

    function dismiss() {
      window.clearTimeout(closeTimer.current)
      interaction.current.tooltipHovered = false
      setOpen(false)
    }

    function onEscape(event: KeyboardEvent) {
      if (event.key === 'Escape' && !event.isComposing) dismiss()
    }

    function onScroll(event: Event) {
      if (event.target instanceof Node && event.target.contains(buttonRef.current)) dismiss()
    }

    document.addEventListener('keydown', onEscape, true)
    document.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', dismiss)
    window.addEventListener('blur', dismiss)
    return () => {
      document.removeEventListener('keydown', onEscape, true)
      document.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', dismiss)
      window.removeEventListener('blur', dismiss)
    }
  }, [buttonRef, tooltip, open])

  function show() {
    window.clearTimeout(closeTimer.current)
    setOpen(true)
  }

  function hideAfterPointerTransfer() {
    const { focused, triggerHovered, tooltipHovered } = interaction.current
    if (focused || triggerHovered || tooltipHovered) return
    window.clearTimeout(closeTimer.current)
    closeTimer.current = window.setTimeout(() => setOpen(false), 140)
  }

  return (
    <>
      <Button
        {...props}
        ref={buttonRef}
        onClick={(event) => {
          setOpen(false)
          onClick?.(event)
        }}
        aria-describedby={tooltip ? (describedBy ? `${describedBy} ${id}` : id) : describedBy}
        onFocus={(event) => {
          interaction.current.focused = true
          show()
          onFocus?.(event)
        }}
        onBlur={(event) => {
          interaction.current.focused = false
          const { triggerHovered, tooltipHovered } = interaction.current
          if (!triggerHovered && !tooltipHovered) setOpen(false)
          onBlur?.(event)
        }}
        onPointerEnter={(event) => {
          if (event.pointerType !== 'touch') {
            interaction.current.triggerHovered = true
            show()
          }
          onPointerEnter?.(event)
        }}
        onPointerLeave={(event) => {
          interaction.current.triggerHovered = false
          hideAfterPointerTransfer()
          onPointerLeave?.(event)
        }}
      />
      {tooltip &&
        createPortal(
          <span
            ref={tip}
            id={id}
            role="tooltip"
            className="tooltip"
            hidden={!open}
            onPointerEnter={() => {
              interaction.current.tooltipHovered = true
              window.clearTimeout(closeTimer.current)
            }}
            onPointerLeave={() => {
              interaction.current.tooltipHovered = false
              hideAfterPointerTransfer()
            }}
          >
            {tooltip}
          </span>,
          document.body,
        )}
    </>
  )
}
