import { useEffect, useMemo, useState } from 'react'
import { Combobox, ComboboxPopup, ComboboxList, ComboboxItem, ComboboxGroupLabel } from '@/components/ui/combobox'
import ArrowDownSFill from '@/svgs/arrow-down-s-fill.svg'
import CloseIcon from '@/svgs/close-line.svg'
import CheckIcon from '@/svgs/check-line.svg'
import Info from '@/components/info'
import styles from './multi-select.module.css'
import { cn } from '@/lib/cn'
import { FormGroup, hintClasses, errorClasses, inputClasses } from './field'
import { useFormikField } from './use-formik-field'

const ICONS = { sm: { trigger: 16, clear: 14 }, md: { trigger: 20, clear: 16 } }

export function MultiSelect ({ label, items, size = 'md', info, groupClassName, className, onChange, noForm, overrideValue, hint, placeholder, emptyText = 'no matches', onValueClick, onSearch, itemIcon, ...props }) {
  const { field, meta, helpers, formik, invalid } = useFormikField(props, { noForm })
  // base ui keeps a multiple popup open across picks, react-select closed it
  const [open, setOpen] = useState(false)

  useEffect(() => {
    if (overrideValue) {
      helpers.setValue(overrideValue)
    }
  }, [overrideValue])

  // base ui wants all options or all groups, so plain options go in an unlabeled group
  const options = useMemo(() => {
    const flat = []; const groups = []
    for (const item of items) {
      if (item && typeof item === 'object' && item.items) groups.push(item)
      else flat.push(item)
    }
    return [{ items: flat }, ...groups]
  }, [items])

  const currentValue = field.value || props.value || []
  const id = props.id || props.name
  const icons = ICONS[size]

  const onKeyDown = e => {
    // base ui keeps the popup open and the typed text in the field when Tab moves on
    if (e.key === 'Tab') setOpen(false)
    // with no row highlighted base ui lets Enter submit the form; react-select kept Enter while open.
    // a search never submits, because Enter is pressed after every name
    if (e.key === 'Enter' && (open || onSearch)) e.preventDefault()
  }

  return (
    <FormGroup label={label} htmlFor={id} className={groupClassName}>
      <span className='flex items-center'>
        <Combobox.Root
          multiple autoHighlight name={field.name} items={options} value={currentValue}
          open={open} onOpenChange={setOpen}
          // with onSearch the items are already the matches for the typed text
          filter={onSearch ? null : undefined} onInputValueChange={onSearch}
          onValueChange={(vals, { reason }) => {
            // base ui clears every chip on escape while the popup is closed
            if (reason === 'escape-key') return
            setOpen(false); helpers.setValue?.(vals); onChange?.(formik, vals)
          }}
        >
          <Combobox.InputGroup className={cn(inputClasses({ size, className }), 'flex items-center gap-1.5 cursor-text w-auto min-w-50 bg-none', styles.control)} data-invalid={invalid ? '' : undefined}>
            <Combobox.Chips className='flex flex-wrap items-center gap-1.5 flex-1 min-w-0'>
              <Combobox.Value>
                {vals => (
                  <>
                    {vals.map(v => (
                      <Combobox.Chip key={v} className={styles.chip}>
                        {onValueClick
                          ? (
                            <button
                              type='button'
                              className='font-semibold text-xs px-1.5 py-0.5'
                              onMouseDown={e => { e.preventDefault(); e.stopPropagation() }}
                              onClick={e => { e.stopPropagation(); onValueClick(v) }}
                            >
                              {v}
                            </button>
                            )
                          : <span className='font-semibold text-xs px-1.5 py-0.5'>{v}</span>}
                        <Combobox.ChipRemove aria-label={`remove ${v}`} className='flex items-center px-1 max-md:px-2 max-md:py-1.5'>
                          <CloseIcon width={14} height={14} className='fill-muted' />
                        </Combobox.ChipRemove>
                      </Combobox.Chip>
                    ))}
                    {/* size=1 so the input grows with the row instead of its default 20ch */}
                    <Combobox.Input id={id} size={1} placeholder={vals.length ? '' : placeholder} className='flex-1 min-w-16 outline-none' onKeyDown={onKeyDown} />
                  </>
                )}
              </Combobox.Value>
            </Combobox.Chips>
            <Combobox.Clear
              aria-label='clear selection'
              className='flex items-center px-1 pointer-coarse:min-w-11 pointer-coarse:justify-center pointer-coarse:hitbox-11'
            >
              <CloseIcon width={icons.clear} height={icons.clear} className='fill-muted' />
            </Combobox.Clear>
            <Combobox.Trigger
              aria-label='open popup'
              className='flex items-center px-2 pointer-coarse:min-w-11 pointer-coarse:justify-center pointer-coarse:hitbox-11'
            >
              <ArrowDownSFill width={icons.trigger} height={icons.trigger} className='fill-muted' />
            </Combobox.Trigger>
          </Combobox.InputGroup>
          <ComboboxPopup className='max-w-none w-(--anchor-width)'>
            <Combobox.Empty className='not-empty:py-2 not-empty:px-3 text-muted'>{emptyText}</Combobox.Empty>
            <ComboboxList className={styles.list}>
              {group => (
                <Combobox.Group key={group.label ?? 'all'} items={group.items}>
                  {group.label && <ComboboxGroupLabel>{group.label}</ComboboxGroupLabel>}
                  <Combobox.Collection>
                    {sub => (
                      <ComboboxItem key={sub} value={sub}>
                        <Combobox.ItemIndicator render={<CheckIcon width={16} height={16} className='shrink-0' />} />
                        {itemIcon?.(sub)}
                        <span className='truncate' title={sub}>{sub}</span>
                      </ComboboxItem>
                    )}
                  </Combobox.Collection>
                </Combobox.Group>
              )}
            </ComboboxList>
          </ComboboxPopup>
        </Combobox.Root>
        {info && <Info>{info}</Info>}
      </span>
      {invalid &&
        <div className={errorClasses()}>
          {meta.error}
        </div>}
      {hint &&
        <small className={hintClasses()}>
          {hint}
        </small>}
    </FormGroup>
  )
}
