import { modelOffer,type OfferInput } from '../../shared/modelOffers';
import { useDeviceFitContext } from '../lib/deviceFitContext';

export function ModelOfferBadges(model:OfferInput){
 const offer=modelOffer(model,useDeviceFitContext()?.settings);
 return <span className="model-offer-labels">{offer.labels.map(item=><span key={item.label} className="model-offer-tag" data-offer={item.tone} title={item.detail} aria-label={item.label+'. '+item.detail}>{item.label}</span>)}</span>;
}
