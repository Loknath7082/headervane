import { useCallback } from 'react';
import type {
  ButtonHTMLAttributes,
  FocusEvent,
  PointerEvent,
  ReactNode,
} from 'react';

export interface HoverFillButtonProps
  extends ButtonHTMLAttributes<HTMLButtonElement> {
  children: ReactNode;
  /**
   * `solid` = ink pill (primary), `outline` = surface pill with hairline
   * border (secondary). Both fill with Cobalt on hover/focus.
   */
  variant?: 'solid' | 'outline';
  /** Renders the sliding `→` arrow after the label. */
  withArrow?: boolean;
}

/**
 * Pointer-anchored Cobalt fill button.
 *
 * The fill disc is clipped to a circle whose origin is the pointer position,
 * so the sweep always starts where the user actually clicked. Text flips to
 * `#FFFFFF` on hover/focus while the fill is `--hv-accent-solid` (#2563EB),
 * which keeps white text at 5.17:1 — WCAG AA in both themes.
 */
export function HoverFillButton({
  children,
  variant = 'solid',
  withArrow = true,
  className = '',
  type = 'button',
  onPointerEnter,
  onFocus,
  ...rest
}: HoverFillButtonProps) {
  const anchorToPointer = useCallback(
    (event: PointerEvent<HTMLButtonElement>) => {
      const rect = event.currentTarget.getBoundingClientRect();
      event.currentTarget.style.setProperty(
        '--hv-fill-x',
        `${event.clientX - rect.left}px`
      );
      event.currentTarget.style.setProperty(
        '--hv-fill-y',
        `${event.clientY - rect.top}px`
      );
    },
    []
  );

  const anchorToCenter = useCallback((event: FocusEvent<HTMLButtonElement>) => {
    // Keyboard focus has no pointer position — sweep out from the middle.
    event.currentTarget.style.setProperty('--hv-fill-x', '50%');
    event.currentTarget.style.setProperty('--hv-fill-y', '50%');
  }, []);

  // Only add `inline-flex` when the caller hasn't already set a display
  // utility (e.g. `hidden lg:inline-flex` in AppHeader). An unconditional
  // `inline-flex` would override `hidden` and reveal elements that should
  // be collapsed below the `lg` breakpoint (Bug #3: inline-flex overrides hidden).
  const hasDisplayUtility = /\b(hidden|flex|inline-flex|block|inline-block|grid|inline-grid|contents|flow-root|table|inline-table)\b/.test(className);
  const displayClass = hasDisplayUtility ? '' : 'inline-flex';

  return (
    <button
      type={type}
      className={`hover-fill ${
        variant === 'solid' ? 'hover-fill-solid' : 'hover-fill-outline'
      } ${displayClass} min-h-[44px] sm:min-h-auto cursor-pointer items-center justify-center gap-2 rounded-full border px-4 py-2 text-sm font-semibold whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cobalt focus-visible:ring-offset-2 focus-visible:ring-offset-canvas disabled:cursor-not-allowed ${className}`}
      onPointerEnter={(event) => {
        anchorToPointer(event);
        onPointerEnter?.(event);
      }}
      onFocus={(event) => {
        anchorToCenter(event);
        onFocus?.(event);
      }}
      {...rest}
    >
      {children}
      {withArrow ? (
        <span
          aria-hidden="true"
          className="hover-fill-arrow inline-flex items-center overflow-hidden"
        >
          <svg
            className="h-4 w-4 shrink-0"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M5 12h14" />
            <path d="m13 6 6 6-6 6" />
          </svg>
        </span>
      ) : null}
    </button>
  );
}
