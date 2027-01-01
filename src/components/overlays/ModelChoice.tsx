import { ChevronDown, Cpu } from 'lucide-react';
import type { InstalledModel } from '../../../shared/types';
import { BrandIcon } from '../BrandIcon';
import { ModelSelect } from '../ModelSelect';

/** A model menu dressed for a sheet: the chosen model's logo, the menu, and a chevron. */
export function ModelChoice(props: { label: string; models: InstalledModel[]; value: string; disabled?: boolean; onChange: (name: string) => void }) {
  const model = props.models.find((item) => item.name === props.value);
  return (
    <span className="ov-select" data-disabled={props.disabled || undefined}>
      <BrandIcon of={[props.value, model?.label, model?.family, model?.cloud]} size={16} fallback={<Cpu aria-hidden="true" />} />
      <ModelSelect {...props} />
      <ChevronDown className="ov-select-chevron" aria-hidden="true" />
    </span>
  );
}
