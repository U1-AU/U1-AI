/** Conservative public-query gate. It is not a general PII detector; ambiguous
 * or private requests stay local, and a user can deliberately use Research mode. */
export function publicResearchQuery(message:string):string|undefined {
 const clean=message.trim();
 if(clean.length<5||clean.length>180||/[\n\r@/\\:`"<>]/.test(clean))return;
 if(/\b(?:my|me|mine|our|ours|your|client|customer|private|confidential|internal|attached|attachment|password|secret|token|api key|account|address|email|phone|patient|this file|this document|this project|this chat|this conversation|this repo)\b/i.test(clean))return;
 if(/\b(?:sk-|ghp_|gho_|AKIA)[\w-]+/i.test(clean)||/\b\d{6,}\b/.test(clean))return;
 const explicit=/^(?:please\s+)?(?:search (?:the web|online)(?: for)?|look up|find online)\s+(.+?)[?.!]?$/i.exec(clean);
 if(explicit)return explicit[1].trim();
 const current= /^(?:(?:what (?:is|are|was|were)|give me|show me)\s+(?:the\s+)?)?((?:latest|current|today(?:'s)?|recent|live)\s+.+?)[?.!]?$/i.exec(clean);
 if(!current)return;
 // Automatic intent is restricted to well-defined public facts and standard subjects.
 if(!/\b(?:weather|news|version|release|exchange rate|price of|market price|forecast|score|results|public holidays|population|time zone|interest rate|inflation rate|election result)\b/i.test(current[1]))return;
 return current[1].trim();
}

export function researchQueryForTurn(params:{content:string; enabled:boolean; globalEnabled:boolean; blocked:boolean; localOnly:boolean; askBeforeRead:boolean; planning:boolean; unattended:boolean; workspace:boolean; attached:boolean}):string|undefined {
 if(!params.enabled||!params.globalEnabled||params.blocked||params.localOnly||params.askBeforeRead||params.planning||params.unattended||params.workspace||params.attached)return;
 return publicResearchQuery(params.content);
}
