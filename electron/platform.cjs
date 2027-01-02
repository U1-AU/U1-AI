const os=require('node:os');
const path=require('node:path');
/** Windows uses its own app-data roots; the existing Mac profile path never changes. */
function profilePaths({platform=process.platform,home=os.homedir(),appData,other}={}){
 const p=platform==='win32'?path.win32:path.posix;
 const support=platform==='win32'?p.join(appData||p.join(home,'AppData','Roaming'),'U1 AI'):p.join(home,'Library','Application Support','Aether');
 const data=other?p.resolve(other):p.join(support,'data');
 return {support,data,log:other?p.join(data,'app.log'):platform==='win32'?p.join(support,'Logs','U1 AI.log'):p.join(home,'Library','Logs','Aether.log')};
}
function backendPath({platform=process.platform,home=os.homedir(),inherited='',toolPath=''}={}){
 if(platform==='win32')return inherited;
 return toolPath+home+'/.local/bin:/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin';
}
module.exports={profilePaths,backendPath};
