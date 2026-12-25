import { FieldArray, useFormikContext } from 'formik'
import { useContext, useEffect, useId } from 'react'
import AddIcon from '@/svgs/add-fill.svg'
import { getArrayDraftLength } from '@/lib/form-draft'
import { StorageKeyPrefixContext } from './form'
import { FormGroup, hintClasses, errorClasses } from './field'
import { InputInner } from './input'
import classNames from 'classnames'

const cloneEmptyItem = (item) => item && typeof item === 'object' ? { ...item } : item

export function VariableInput ({ label, groupClassName, name, hint, max, min, readOnlyLen, children, emptyItem = '', ...props }) {
  const labelId = useId()
  const formik = useFormikContext()
  const storageKeyPrefix = useContext(StorageKeyPrefixContext)

  useEffect(() => {
    const draftLen = getArrayDraftLength(storageKeyPrefix, name, { max })
    if (draftLen <= 0) return
    formik?.setFormikState(prev => {
      const current = prev.values?.[name]
      if (!Array.isArray(current) || current.length >= draftLen) return prev
      const extra = Array.from({ length: draftLen - current.length }, () => cloneEmptyItem(emptyItem))
      return {
        ...prev,
        values: {
          ...prev.values,
          [name]: [...current, ...extra]
        }
      }
    })
  }, [storageKeyPrefix, name, max])

  return (
    <FormGroup label={label} labelId={labelId} className={groupClassName}>
      <div role='group' aria-labelledby={label ? labelId : undefined}>
        <FieldArray name={name} hasValidation>
          {({ form, ...fieldArrayHelpers }) => {
            const options = form.values[name]

            return (
              <>
                {options?.map((_, i) => {
                  const AppendColumn = ({ className }) => (
                    <div className={classNames('flex', className)}>
                      {options.length - 1 === i && options.length !== max
                        // onMouseDown is used to prevent the blur event on text inputs from overriding the click event
                        ? (
                          <button
                            type='button'
                            aria-label='add another'
                            className='self-center justify-self-center'
                            onMouseDown={e => e.preventDefault()}
                            onClick={() => fieldArrayHelpers.push(cloneEmptyItem(emptyItem))}
                          >
                            <AddIcon className='fill-muted' />
                          </button>
                          )
                        // filler div for col alignment across rows
                        : <div style={{ width: '24px', height: '24px' }} />}
                    </div>
                  )
                  return (
                    <div key={i} className='mb-2'>
                      {children
                        ? children({ index: i, readOnly: i < readOnlyLen, placeholder: i >= min ? 'optional' : undefined, AppendColumn })
                        : <InputInner name={`${name}[${i}]`} {...props} readOnly={i < readOnlyLen} placeholder={i >= min ? 'optional' : undefined} AppendColumn={AppendColumn} />}

                      {options.length - 1 === i &&
                        <>
                          {hint && <small className={hintClasses()}>{hint}</small>}
                          {form.touched[name] && typeof form.errors[name] === 'string' &&
                            <div className={errorClasses()}>{form.errors[name]}</div>}
                        </>}
                    </div>
                  )
                })}
              </>
            )
          }}
        </FieldArray>
      </div>
    </FormGroup>
  )
}
