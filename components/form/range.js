import { useEffect, useId } from 'react'
import { useField } from 'formik'
import { Slider as BaseSlider } from '@base-ui/react/slider'
import { NumberField } from '@base-ui/react/number-field'
import { cn } from '@/lib/cn'
import { FormGroup, inputClasses, hintClasses, errorClasses } from './field'
import { InputAddon } from './input-addon'
import styles from './range.module.css'

export function Slider ({ className, ...props }) {
  return (
    <BaseSlider.Root {...props}>
      {/* like a native range: a vertical swipe over the track scrolls the page; horizontal drags and drags on the thumb still slide */}
      <BaseSlider.Control className={cn('flex w-full items-center py-2 touch-pan-y select-none', className)}>
        <BaseSlider.Track className={cn(styles.track, 'w-full relative select-none')}>
          <BaseSlider.Thumb className={cn(styles.thumb, 'touch-none select-none')} />
        </BaseSlider.Track>
      </BaseSlider.Control>
    </BaseSlider.Root>
  )
}

export function Range ({
  label, groupClassName, hint, min, max, step = 1, onChange,
  suffix, allOption, labels, ...props
}) {
  const [field, meta, helpers] = useField(props)
  const labelId = useId()
  const isAll = allOption && field.value == null
  const sliderMin = allOption ? min - step : min

  // Clamp value when min/max changes
  useEffect(() => {
    if (field.value == null) return
    if (field.value < min) {
      helpers.setValue(min)
    } else if (field.value > max) {
      helpers.setValue(max)
    }
  }, [min, max])

  const numberField = (
    <NumberField.Root
      value={field.value}
      min={min}
      max={max}
      step={step}
      format={{ useGrouping: false }}
      onValueChange={(v) => {
        // an empty input is null, which the all option already uses
        if (v == null) return
        helpers.setValue(v)
        onChange && onChange(v)
      }}
    >
      <NumberField.Input
        onBlur={() => helpers.setTouched(true)}
        className={inputClasses({ className: cn('w-16 px-2 text-end', suffix && 'rounded-e-none') })}
      />
    </NumberField.Root>
  )

  return (
    <FormGroup label={label} labelId={labelId} className={groupClassName}>
      <div role='group' aria-labelledby={label ? labelId : undefined} style={{ display: 'grid', gridTemplateColumns: 'auto 1fr auto auto', columnGap: '1rem', alignItems: 'center' }}>
        {allOption
          ? <span className='text-muted' style={{ whiteSpace: 'nowrap' }}>- <span style={{ display: 'inline-block', transform: 'scale(1.4)', transformOrigin: 'center' }}>∞</span></span>
          : <small className='text-muted font-mono'>{min}</small>}
        <Slider
          value={isAll ? sliderMin : field.value}
          min={sliderMin}
          max={max}
          step={step}
          onValueChange={(v) => {
            if (allOption && v <= sliderMin) {
              helpers.setValue(null)
            } else {
              helpers.setValue(v)
            }
            onChange && onChange(v)
          }}
          onBlur={() => helpers.setTouched(true)}
        />
        <small className='text-muted font-mono'>{max}</small>
        {/* NumberField wraps the input, so the .inputGroup sibling corner rules don't apply here */}
        <div className='flex flex-nowrap items-stretch' style={{ width: 'auto' }}>
          {isAll
            ? <span className={inputClasses({ className: cn('flex w-16 items-center justify-end gap-1 px-2 whitespace-nowrap', suffix && 'rounded-e-none') })}>-<span style={{ display: 'inline-block', transform: 'scale(1.4)', transformOrigin: 'center' }}>∞</span></span>
            : numberField}
          {suffix && <InputAddon className='rounded-s-none border-s-0'>{suffix.trim()}</InputAddon>}
        </div>
        {labels?.length > 0 && (
          <div className='relative' style={{ gridColumn: 2, height: '1.2em' }}>
            {labels.map(({ value, label: tickLabel }) => {
              const pct = ((value - sliderMin) / (max - sliderMin)) * 100
              return (
                <span
                  key={value}
                  className='text-muted'
                  style={{
                    position: 'absolute',
                    left: `${pct}%`,
                    transform: 'translateX(-50%)',
                    fontSize: '80%',
                    whiteSpace: 'nowrap'
                  }}
                >
                  {tickLabel}
                </span>
              )
            })}
          </div>
        )}
      </div>
      {hint && <small className={hintClasses()}>{hint}</small>}
      <div className={errorClasses({ className: 'block' })}>
        {meta.touched && meta.error}
      </div>
    </FormGroup>
  )
}
