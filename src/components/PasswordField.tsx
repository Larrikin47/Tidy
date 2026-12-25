import { forwardRef, useId, useState, type ReactNode } from 'react';
import { EyeIcon, EyeOffIcon } from './Icons';

type PasswordFieldProps = {
  id?: string;
  name?: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string | null;
  hint?: string;
  autoComplete: string;
  placeholder?: string;
  disabled?: boolean;
  /** Optional control rendered beside the label, e.g. a “Forgot password?” link. */
  labelAction?: ReactNode;
};

export const PasswordField = forwardRef<HTMLInputElement, PasswordFieldProps>(
  function PasswordField(
    {
      id,
      name,
      label,
      value,
      onChange,
      error,
      hint,
      autoComplete,
      placeholder,
      disabled = false,
      labelAction,
    },
    ref,
  ) {
    const generatedId = useId();
    const inputId = id ?? generatedId;
    const [visible, setVisible] = useState(false);

    const hintId = `${inputId}-hint`;
    const errorId = `${inputId}-error`;
    const describedBy = error ? errorId : hint ? hintId : undefined;

    return (
      <div className="field">
        <div className="field-label-row">
          <label htmlFor={inputId}>{label}</label>
          {labelAction}
        </div>
        <div className="password-wrap">
          <input
            ref={ref}
            id={inputId}
            name={name}
            type={visible ? 'text' : 'password'}
            value={value}
            onChange={(event) => onChange(event.target.value)}
            autoComplete={autoComplete}
            placeholder={placeholder}
            disabled={disabled}
            required
            aria-invalid={error ? true : undefined}
            aria-describedby={describedBy}
            className={error ? 'has-error' : undefined}
          />
          <button
            type="button"
            className="password-toggle"
            onClick={() => setVisible((current) => !current)}
            aria-label={visible ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`}
            aria-pressed={visible}
            title={visible ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`}
            disabled={disabled}
          >
            {visible ? <EyeOffIcon size={19} /> : <EyeIcon size={19} />}
          </button>
        </div>
        {hint && !error ? (
          <p id={hintId} className="field-hint">
            {hint}
          </p>
        ) : null}
        {error ? (
          <p id={errorId} className="field-error" role="alert">
            {error}
          </p>
        ) : null}
      </div>
    );
  },
);
