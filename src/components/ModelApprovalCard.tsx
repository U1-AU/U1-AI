import { motion } from 'framer-motion';
import { ArrowRight, ShieldCheck } from 'lucide-react';
import { BrandIcon } from './BrandIcon';
import type { ModelApprovalScope } from '../lib/modelApprovals';

export function ModelApprovalCard({ before, after, reason, prompt, project, onDecision, onCancel }: {
  before: string; after: string; reason: string; prompt: string; project?: string; onDecision: (scope: ModelApprovalScope) => void; onCancel: () => void;
}) {
  return (
    <motion.section className="chat-approval model-route-approval" aria-label="Approve model change" initial={{ opacity: 0, y: 7 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: .18 }}>
      <header><span className="chat-approval-icon" aria-hidden="true"><ShieldCheck /></span><div><h3>Switch models?</h3><p>U1 recommends a different model for {reason}. Your message is waiting.</p></div></header>
      <div className="model-route-choice"><span><BrandIcon of={before} size={17} /> {before}</span><ArrowRight aria-hidden="true" /><span><BrandIcon of={after} size={17} /> {after}</span></div>
      {prompt && <p className="model-route-prompt">{prompt}</p>}
      <div className="model-route-actions">
        <button className="btn primary" type="button" onClick={() => onDecision('once')}>Approve once</button>
        <button className="btn" type="button" onClick={() => onDecision('chat')}>Allow in this chat</button>
        {project && <button className="btn" type="button" title={`Allow this exact model in ${project}`} onClick={() => onDecision('project')}>Allow in this project</button>}
        <button className="btn quiet" type="button" onClick={() => onDecision('keep')}>Keep current model</button>
        <button className="btn quiet" type="button" onClick={onCancel}>Cancel message</button>
      </div>
    </motion.section>
  );
}
