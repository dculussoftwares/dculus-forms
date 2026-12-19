import * as React from "react"
import { format } from "date-fns"
import { Calendar as CalendarIcon, X } from "lucide-react"

import { cn } from "@dculus/utils"
import { Button } from "./button"
import { Calendar } from "./calendar"
import { Popover, PopoverContent, PopoverTrigger } from "./popover"
import { uiString } from "./lib/ui-strings"

interface DatePickerProps {
  date?: Date
  onDateChange?: (date: Date | undefined) => void
  minDate?: Date
  maxDate?: Date
  placeholder?: string
  disabled?: boolean
  className?: string
  /** Extra classes / inline style for the popup (it renders in a portal, outside any themed wrapper). */
  contentClassName?: string
  contentStyle?: React.CSSProperties
  error?: boolean | string
  /** HTML id attribute for the hidden input (for E2E testing and form labels) */
  id?: string
  /** HTML name attribute for the hidden input (for form submission) */
  name?: string
  /** id for the visible calendar button, so a `<label htmlFor>` can name it */
  triggerId?: string
  /** Names the calendar button (e.g. the field label); its own text, the picked date, is appended */
  "aria-labelledby"?: string
  "aria-describedby"?: string
  /** Ref to the calendar button, so form validation can focus it */
  triggerRef?: React.Ref<HTMLButtonElement>
  /** Called when focus leaves the calendar button, except into its own popup */
  onBlur?: () => void
}

/**
 * DatePicker Component
 *
 * A date picker with calendar popup that provides a better UX than native `<input type="date">`.
 *
 * @example
 * const [date, setDate] = useState<Date>()
 *
 * <DatePicker
 *   date={date}
 *   onDateChange={setDate}
 *   placeholder="Select a date"
 *   minDate={new Date()}
 * />
 */
export function DatePicker({
  date,
  onDateChange,
  minDate,
  maxDate,
  placeholder = uiString("pickDate"),
  disabled = false,
  className,
  contentClassName,
  contentStyle,
  error = false,
  id,
  name,
  triggerId,
  "aria-labelledby": ariaLabelledBy,
  "aria-describedby": ariaDescribedBy,
  triggerRef,
  onBlur,
}: DatePickerProps) {
  const triggerElement = React.useRef<HTMLButtonElement | null>(null)
  const setTriggerRef = React.useCallback(
    (node: HTMLButtonElement | null) => {
      triggerElement.current = node
      if (typeof triggerRef === "function") triggerRef(node)
      else if (triggerRef) (triggerRef as React.MutableRefObject<HTMLButtonElement | null>).current = node
    },
    [triggerRef]
  )

  const handleClear = (e: React.MouseEvent) => {
    e.stopPropagation()
    onDateChange?.(undefined)
  }

  // Handle native input changes (for E2E testing)
  const handleNativeInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value
    if (value) {
      const [y, m, d] = value.split('-').map(Number)
      onDateChange?.(new Date(y, m - 1, d))
    } else {
      onDateChange?.(undefined)
    }
  }

  const valueId = triggerId ? `${triggerId}-value` : undefined

  // Format using local date parts — toISOString() would shift the day in non-UTC timezones
  const dateValue = date ? format(date, 'yyyy-MM-dd') : ''

  return (
    <div className="relative">
      {/* Hidden input for E2E testing and form submission */}
      <input
        type="date"
        id={id}
        name={name}
        value={dateValue}
        onChange={handleNativeInputChange}
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
      />
      <Popover>
        <PopoverTrigger asChild>
          <Button
            variant={"outline"}
            className={cn(
              "flex w-full justify-start text-left font-medium h-12 rounded-xl border-2 border-gray-200 bg-white px-4 hover:border-primary/50 focus:border-primary focus:ring-0 transition-colors duration-150 dark:bg-gray-900 dark:border-gray-700",
              // The placeholder still has to be readable: gray-500 is 4.8:1 on white (gray-400 was 2.5:1); dark mode keeps the outline style's own colour
              !date && "text-gray-500",
              error && "border-red-200 bg-red-50 hover:border-red-300 focus:border-red-400",
              date && "pr-8",
              className
            )}
            disabled={disabled}
            ref={setTriggerRef}
            onBlur={(event) => {
              // Opening the calendar moves focus into it; that is not leaving the field
              if (event.currentTarget.getAttribute("aria-expanded") === "true") return
              onBlur?.()
            }}
            id={triggerId}
            // "Start date, Pick a date": the label first, then the picked date or placeholder
            aria-labelledby={ariaLabelledBy && valueId ? `${ariaLabelledBy} ${valueId}` : ariaLabelledBy}
            aria-describedby={ariaDescribedBy}
            aria-invalid={error ? true : undefined}
          >
            <CalendarIcon className="mr-2 h-4 w-4 shrink-0" aria-hidden="true" />
            <span id={valueId}>{date ? format(date, "PPP") : placeholder}</span>
          </Button>
        </PopoverTrigger>
        <PopoverContent
          className={cn("w-auto p-0", contentClassName)}
          style={contentStyle}
          // Leaving the field while the calendar is open (a click or focus elsewhere) closes it
          // without focus coming back to the button, so the button's own blur never runs.
          // A click on the button itself only toggles the calendar; focus stays in the field.
          onInteractOutside={(event) => {
            const target = event.detail.originalEvent.target
            if (target instanceof Node && triggerElement.current?.contains(target)) return
            onBlur?.()
          }}
        >
          <Calendar
            mode="single"
            captionLayout="dropdown"
            selected={date}
            onSelect={onDateChange}
            defaultMonth={date ?? (() => {
              const today = new Date()
              if (minDate && today < minDate) return minDate
              if (maxDate && today > maxDate) return maxDate
              return today
            })()}
            startMonth={minDate}
            endMonth={maxDate}
            disabled={(d) => {
              if (minDate && d < minDate) return true
              if (maxDate && d > maxDate) return true
              return false
            }}
            initialFocus
          />
        </PopoverContent>
      </Popover>
      {date && !disabled && (
        <button
          type="button"
          onClick={handleClear}
          className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 rounded-full hover:bg-gray-100 dark:hover:bg-gray-800"
          aria-label="Clear date"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      )}
    </div>
  )
}

interface DateRangePickerProps {
  from?: Date
  to?: Date
  onDateRangeChange?: (from: Date | undefined, to: Date | undefined) => void
  minDate?: Date
  maxDate?: Date
  placeholder?: string
  disabled?: boolean
  className?: string
  error?: boolean | string
}

/**
 * DateRangePicker Component
 *
 * A date range picker for selecting start and end dates.
 *
 * @example
 * const [dateRange, setDateRange] = useState<{ from?: Date; to?: Date }>({})
 *
 * <DateRangePicker
 *   from={dateRange.from}
 *   to={dateRange.to}
 *   onDateRangeChange={(from, to) => setDateRange({ from, to })}
 *   placeholder="Select date range"
 * />
 */
export function DateRangePicker({
  from,
  to,
  onDateRangeChange,
  minDate,
  maxDate,
  placeholder = uiString("pickDateRange"),
  disabled = false,
  className,
  error = false,
}: DateRangePickerProps) {
  const handleSelect = (range: { from?: Date; to?: Date } | undefined) => {
    onDateRangeChange?.(range?.from, range?.to)
  }

  const formatDateRange = () => {
    if (from) {
      if (to) {
        return `${format(from, "LLL dd, y")} - ${format(to, "LLL dd, y")}`
      }
      return format(from, "LLL dd, y")
    }
    return placeholder
  }

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant={"outline"}
          className={cn(
            "flex w-full justify-start text-left font-normal",
            !from && "text-muted-foreground",
            error && "border-red-300 bg-red-50 focus:ring-red-500 focus:border-red-500",
            className
          )}
          disabled={disabled}
        >
          <CalendarIcon className="mr-2 h-4 w-4" />
          <span>{formatDateRange()}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-auto p-0" align="start">
        <Calendar
          mode="range"
          selected={{ from, to }}
          onSelect={handleSelect}
          disabled={(date) => {
            if (minDate && date < minDate) return true
            if (maxDate && date > maxDate) return true
            return false
          }}
          numberOfMonths={2}
          initialFocus
        />
      </PopoverContent>
    </Popover>
  )
}
