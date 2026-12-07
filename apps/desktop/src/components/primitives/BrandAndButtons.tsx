import React from 'react';
import { MeIcon, type MeIconName } from '../../icons/MeIcon';

export interface MeWordmarkProps {
  size?: 'sm' | 'md' | 'lg';
  showTagline?: boolean;
  taglineColor?: string;
}

export const MeWordmark: React.FC<MeWordmarkProps> = ({
  size = 'md',
  showTagline = false,
  taglineColor = 'var(--ink-secondary)',
}) => {
  const dims =
    size === 'lg'
      ? { boxPad: '14px 20px', fontSize: '2.75rem' }
      : size === 'sm'
      ? { boxPad: '6px 10px', fontSize: '1.125rem' }
      : { boxPad: '10px 14px', fontSize: '1.625rem' };

  return (
    <div style={{ display: 'inline-flex', alignItems: 'center', gap: '14px' }}>
      <div
        style={{
          backgroundColor: 'var(--me-logo-bg)',
          color: 'var(--me-ivory)',
          padding: dims.boxPad,
          border: '1px solid var(--border-strong)',
          borderRadius: 'var(--radius-button)',
          display: 'inline-flex',
          alignItems: 'baseline',
          userSelect: 'none',
        }}
      >
        <span
          className="type-wordmark"
          style={{
            fontSize: dims.fontSize,
            color: 'var(--me-ivory)',
          }}
        >
          ME.
        </span>
      </div>
      {showTagline && (
        <span
          className="type-caption"
          style={{
            color: taglineColor,
            letterSpacing: '0.02em',
            maxWidth: '210px',
          }}
        >
          Become who you intend to be.
        </span>
      )}
    </div>
  );
};

export interface MeButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'learn' | 'ghost' | 'complete';
  size?: 'sm' | 'md' | 'lg';
  icon?: MeIconName;
}

export const MeButton: React.FC<MeButtonProps> = ({
  variant = 'primary',
  size = 'md',
  icon,
  children,
  style,
  disabled,
  ...rest
}) => {
  const palette: Record<NonNullable<MeButtonProps['variant']>, React.CSSProperties> = {
    primary: {
      background: 'var(--me-vermilion)',
      color: 'var(--me-on-vermilion)',
      border: '1px solid var(--me-vermilion)',
      fontWeight: 700,
    },
    secondary: {
      background: 'var(--surface-interactive)',
      color: 'var(--ink-primary)',
      border: '1px solid var(--border-strong)',
      fontWeight: 600,
    },
    learn: {
      background: 'var(--me-cobalt)',
      color: 'var(--me-on-cobalt)',
      border: '1px solid var(--me-cobalt)',
      fontWeight: 700,
    },
    complete: {
      background: 'var(--me-mineral)',
      color: 'var(--me-on-mineral)',
      border: '1px solid var(--me-mineral)',
      fontWeight: 700,
    },
    ghost: {
      background: 'transparent',
      color: 'var(--ink-primary)',
      border: '1px solid var(--border-hairline)',
      fontWeight: 600,
    },
  };

  const sizing: Record<NonNullable<MeButtonProps['size']>, React.CSSProperties> = {
    sm: { padding: '7px 12px', fontSize: '0.75rem' },
    md: { padding: '10px 18px', fontSize: '0.8125rem' },
    lg: { padding: '14px 24px', fontSize: '0.9375rem' },
  };

  return (
    <button
      type="button"
      disabled={disabled}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        gap: '8px',
        borderRadius: 'var(--radius-button)',
        letterSpacing: '0.02em',
        cursor: disabled ? 'not-allowed' : 'pointer',
        opacity: disabled ? 0.45 : 1,
        transition: 'transform 120ms ease, opacity 120ms ease, background-color 140ms ease',
        ...palette[variant],
        ...sizing[size],
        ...style,
      }}
      {...rest}
    >
      {icon && <MeIcon name={icon} size={size === 'sm' ? 14 : 16} />}
      <span>{children}</span>
    </button>
  );
};

export interface MeIconButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  icon: MeIconName;
  label: string;
  active?: boolean;
}

export const MeIconButton: React.FC<MeIconButtonProps> = ({
  icon,
  label,
  active = false,
  style,
  ...rest
}) => (
  <button
    type="button"
    aria-label={label}
    title={label}
    style={{
      width: 38,
      height: 38,
      display: 'inline-flex',
      alignItems: 'center',
      justifyContent: 'center',
      background: active ? 'var(--me-vermilion)' : 'var(--surface-interactive)',
      color: active ? 'var(--me-on-vermilion)' : 'var(--ink-primary)',
      border: `1px solid ${active ? 'var(--me-vermilion)' : 'var(--border-hairline)'}`,
      borderRadius: 'var(--radius-pill)',
      cursor: 'pointer',
      ...style,
    }}
    {...rest}
  >
    <MeIcon name={icon} size={17} label={label} />
  </button>
);
