import { modelOffer } from '../../shared/modelOffers';
import { deviceFit } from '../../shared/deviceFit';
import { useDeviceFitContext } from '../lib/deviceFitContext';
import type { InstalledModel } from '../../shared/types';
import { runsOnline, displayModelName } from '../../shared/models';

/** A plain list of models, split by where they run. */
export function ModelSelect({ label, models, value, disabled, onChange }: { label: string; models: InstalledModel[]; value: string; disabled?: boolean; onChange: (name: string) => void }) {
  const online = (model: InstalledModel) => Boolean(model.cloud || model.remote || runsOnline(model.name));
  const context=useDeviceFitContext();
  const options = (list: InstalledModel[]) => list.map((model) => {
    const offer=modelOffer({...model,licenceOrigin:'engine'},context?.settings);
    const fit=deviceFit(context,{name:model.name,sizeBytes:model.sizeBytes,installed:!online(model),remote:online(model)});
    return <option key={model.name} value={model.name} title={offer.labels.map(t=>t.detail).join(' ')+' '+fit.explanation}>{displayModelName(model)} · {offer.labels.map(t=>t.label).join(' · ')} · {fit.label}{fit.state==='estimated'?' estimated':''}</option>;
  });
  const local = models.filter((model) => !online(model));
  const away = models.filter(online);
  return (
    <select aria-label={label} value={value} disabled={disabled || !models.length} onChange={(event) => onChange(event.target.value)}>
      {!models.length && <option value="">No models yet</option>}
      {local.length > 0 && <optgroup label="On this computer">{options(local)}</optgroup>}
      {away.length > 0 && <optgroup label="Online">{options(away)}</optgroup>}
    </select>
  );
}
