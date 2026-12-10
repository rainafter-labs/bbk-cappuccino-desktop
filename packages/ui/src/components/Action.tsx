import { GlassButton, type GlassButtonProps } from '@/upstream/liquid-glass/glass-button';
import { GlassSelect } from '@/upstream/liquid-glass/glass-select';

export function Action({ emphasis, className = '', ...props }: GlassButtonProps & { emphasis?: 'primary' | 'danger' }) {
  return (
    <GlassButton
      material="tinted"
      className={`glass-action bg-[#f4f7fa] ${className}`}
      data-emphasis={emphasis}
      pull={false}
      {...props}
    />
  );
}

export function SettingSelect<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <GlassSelect
      className="glass-setting-select"
      label={label}
      options={[...options]}
      value={value}
      onValueChange={(next) => {
        const option = options.find((item) => item.value === next);
        if (option) onChange(option.value);
      }}
    />
  );
}
