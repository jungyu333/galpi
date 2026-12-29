import type { ComponentProps } from 'react'
import { cva, type VariantProps } from 'class-variance-authority'

const variants = cva('inline-flex items-center justify-center gap-2', {
  variants: { variant: { primary: 'primary', secondary: 'secondary' } },
  defaultVariants: { variant: 'primary' },
})
export function Button({
  variant,
  className,
  ...props
}: ComponentProps<'button'> & VariantProps<typeof variants>) {
  return (
    <button
      type="button"
      data-slot="button"
      className={variants({ variant, className })}
      {...props}
    />
  )
}
