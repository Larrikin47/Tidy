type BrandProps = {
  variant?: 'default' | 'onDark';
  size?: 'sm' | 'md' | 'lg';
};

export function Brand({ variant = 'default', size = 'md' }: BrandProps) {
  return (
    <span
      className={`brand brand-${size}${variant === 'onDark' ? ' brand-on-dark' : ''}`}
    >
      <span className="brand-mark" aria-hidden="true">
        <svg viewBox="0 0 32 32" width="100%" height="100%" fill="none">
          <path
            d="M8.5 16.8 13.6 22 23.5 10.5"
            stroke="currentColor"
            strokeWidth="3.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </span>
      <span className="brand-word">
        Tidy<span className="brand-dot" aria-hidden="true">.</span>
      </span>
    </span>
  );
}
