import React from 'react';
import { MeIcon, type MeIconName } from '../../icons/MeIcon';

const fieldBase: React.CSSProperties = {
  width: '100%',
  background: 'var(--surface-sunken)',
  color: 'var(--ink-primary)',
  border: '1px solid var(--border-strong)',
  borderRadius: 'var(--radius-xs)',
  padding: '10px 12px',
  fontSize: '0.875rem',
  lineHeight: 1.4,
};

export interface MeTextInputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label: string;
  hint?: string;
}

export const MeTextInput: React.FC<MeTextInputProps> = ({ label, hint, id, ...rest }) => {
  const inputId = id ?? `me-input-${label.toLowerCase().replace(/\s+/g, '-')}`;
  return (
    <label htmlFor={inputId} style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
      <span className="type-label" style={{ color: 'var(--ink-secondary)' }}>
        {label}
      </span>
      <input id={inputId} style={fieldBase} {...rest} />
      {hint && (
        <span className="type-caption" style={{ color: 'var(--ink-muted)' }}>
          {hint}
        </span>
      )}
    </label>
  );
};

export interface MeSearchInputProps {
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
  label?: string;
}

export const MeSearchInput: React.FC<MeSearchInputProps> = ({
  value,
  onChange,
  placeholder = 'Search design tokens, icons, or spikes…',
  label = 'Search',
}) => (
  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
    <span className="type-label" style={{ color: 'var(--ink-secondary)' }}>
      {label}
    </span>
    <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
      <span
        aria-hidden="true"
        style={{
          position: 'absolute',
          left: 12,
          color: 'var(--ink-muted)',
          display: 'inline-flex',
          pointerEvents: 'none',
        }}
      >
        <MeIcon name="search" size={16} />
      </span>
      <input
        type="search"
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        style={{
          ...fieldBase,
          paddingLeft: 38,
          paddingRight: value ? 38 : 12,
        }}
      />
      {value && (
        <button
          type="button"
          onClick={() => onChange('')}
          aria-label="Clear search"
          style={{
            position: 'absolute',
            right: 8,
            background: 'transparent',
            border: 'none',
            cursor: 'pointer',
            color: 'var(--ink-muted)',
            display: 'inline-flex',
            padding: 4,
          }}
        >
          <MeIcon name="close" size={14} label="Clear search" />
        </button>
      )}
    </div>
  </div>
);

export interface MeSelectOption {
  value: string;
  label: string;
}

export const MeSelect: React.FC<{
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: MeSelectOption[];
}> = ({ label, value, onChange, options }) => (
  <label style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
    <span className="type-label" style={{ color: 'var(--ink-secondary)' }}>
      {label}
    </span>
    <div style={{ position: 'relative' }}>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        style={{
          ...fieldBase,
          appearance: 'none',
          paddingRight: 36,
          cursor: 'pointer',
        }}
      >
        {options.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>
      <span
        aria-hidden="true"
        style={{
          position: 'absolute',
          right: 10,
          top: '50%',
          transform: 'translateY(-50%)',
          pointerEvents: 'none',
          color: 'var(--ink-muted)',
          display: 'inline-flex',
        }}
      >
        <MeIcon name="chevronDown" size={16} />
      </span>
    </div>
  </label>
);

export const MeCheckbox: React.FC<{
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}> = ({ label, checked, onChange }) => (
  <button
    type="button"
    role="checkbox"
    aria-checked={checked}
    onClick={() => onChange(!checked)}
    style={{
      display: 'inline-flex',
      alignItems: 'center',
      gap: '10px',
      background: 'transparent',
      border: 'none',
      padding: '4px 0',
      cursor: 'pointer',
      textAlign: 'left',
    }}
  >
    <span
      aria-hidden="true"
      style={{
        width: 18,
        height: 18,
        border: `2px solid ${checked ? 'var(--me-mineral)' : 'var(--border-strong)'}`,
        background: checked ? 'var(--me-mineral)' : 'transparent',
        color: 'var(--me-on-mineral)',
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {checked && <MeIcon name="check" size={12} strokeWidth={2.5} />}
    </span>
    <span className="type-body" style={{ fontSize: '0.875rem' }}>
      {label}
    </span>
  </button>
);

export const MeRadioGroup: React.FC<{
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: MeSelectOption[];
}> = ({ label, value, onChange, options }) => (
  <fieldset style={{ border: 'none', padding: 0, margin: 0 }}>
    <legend className="type-label" style={{ color: 'var(--ink-secondary)', marginBottom: 8 }}>
      {label}
    </legend>
    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
      {options.map((opt) => {
        const selected = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onChange(opt.value)}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '10px',
              background: 'transparent',
              border: 'none',
              padding: '3px 0',
              cursor: 'pointer',
              textAlign: 'left',
            }}
          >
            <span
              aria-hidden="true"
              style={{
                width: 18,
                height: 18,
                borderRadius: '50%',
                border: `2px solid ${selected ? 'var(--me-vermilion)' : 'var(--border-strong)'}`,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              {selected && (
                <span
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: '50%',
                    background: 'var(--me-vermilion)',
                  }}
                />
              )}
            </span>
            <span className="type-body" style={{ fontSize: '0.875rem' }}>
              {opt.label}
            </span>
          </button>
        );
      })}
    </div>
  </fieldset>
);

export const MeToggle: React.FC<{
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  icon?: MeIconName;
}> = ({ label, checked, onChange, icon }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    onClick={() => onChange(!checked)}
    style={{
      display: 'inline-flex',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: '12px',
      padding: '8px 12px',
      background: 'var(--surface-elevated)',
      border: `1px solid ${checked ? 'var(--border-strong)' : 'var(--border-hairline)'}`,
      cursor: 'pointer',
      width: '100%',
      minWidth: 0,
    }}
  >
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
      {icon && <MeIcon name={icon} size={15} />}
      <span className="type-caption" style={{ fontWeight: 600 }}>
        {label}
      </span>
    </span>
    <span
      aria-hidden="true"
      style={{
        width: 36,
        height: 20,
        padding: 2,
        background: checked ? 'var(--me-vermilion)' : 'var(--surface-sunken)',
        border: '1px solid var(--border-strong)',
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: checked ? 'flex-end' : 'flex-start',
      }}
    >
      <span
        style={{
          width: 14,
          height: 14,
          background: checked ? '#111111' : 'var(--ink-secondary)',
        }}
      />
    </span>
  </button>
);

export const MeSlider: React.FC<{
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  onChange: (value: number) => void;
}> = ({ label, value, min, max, step = 1, unit = '', onChange }) => (
  <label style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
      <span className="type-label" style={{ color: 'var(--ink-secondary)' }}>
        {label}
      </span>
      <span className="type-timer" style={{ fontSize: '0.875rem', color: 'var(--ink-primary)' }}>
        {value}
        {unit}
      </span>
    </div>
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(e) => onChange(Number(e.target.value))}
      style={{ width: '100%', accentColor: 'var(--me-vermilion)', cursor: 'pointer' }}
    />
  </label>
);

export const MeSegmentedControl: React.FC<{
  label: string;
  value: string;
  onChange: (val: string) => void;
  options: MeSelectOption[];
}> = ({ label, value, onChange, options }) => (
  <div role="group" aria-label={label} style={{ display: 'inline-flex', border: '1px solid var(--border-strong)' }}>
    {options.map((opt) => {
      const active = opt.value === value;
      return (
        <button
          key={opt.value}
          type="button"
          aria-pressed={active}
          onClick={() => onChange(opt.value)}
          style={{
            padding: '8px 14px',
            border: 'none',
            borderRight: '1px solid var(--border-hairline)',
            background: active ? 'var(--ink-primary)' : 'var(--surface-elevated)',
            color: active ? 'var(--ink-inverse)' : 'var(--ink-secondary)',
            fontSize: '0.75rem',
            fontWeight: 700,
            letterSpacing: '0.06em',
            textTransform: 'uppercase',
            cursor: 'pointer',
          }}
        >
          {opt.label}
        </button>
      );
    })}
  </div>
);
