import { deviceFit, type DeviceFitModel } from '../../shared/deviceFit';
import { useDeviceFitContext } from '../lib/deviceFitContext';

/** A resource estimate shown next to every meaningful local model choice. */
export function DeviceFitBadge(model:DeviceFitModel) {
  const context=useDeviceFitContext();
  const result=deviceFit(context,model);
  return <span className="device-fit-badge" data-device-fit={result.state} data-score={result.score??undefined}
    title={result.explanation} aria-label={result.label+'. '+result.explanation}>
    {result.label}{result.state==='estimated'&&<small> · estimate{context?.engineOnline===false?' · engine offline':''}</small>}
  </span>;
}
