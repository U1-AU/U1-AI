/** Small tools that run beside the chat, without a model and without the internet. */
export interface Tool {
  id: string;
  title: string;
  about: string;
  group: 'Business' | 'Text and code' | 'Pictures' | 'Sound, 3D and focus';
  html: string;
}

const STYLE = `
:root{color-scheme:dark;--bg:#181818;--card:#242424;--well:#101010;--line:#ffffff24;--text:#ecebf3;--dim:#b3b2bf;--accent:#6cb6ff;--on:#06203a;--good:#7fe0b2;--bad:#ff9ba8}
:root[data-theme=light]{color-scheme:light;--bg:#f7f6fa;--card:#fff;--well:#f3f2f7;--line:#1b182833;--text:#1b1a22;--dim:#55535f;--accent:#0b62c4;--on:#fff;--good:#11774c;--bad:#b3263c}
*{box-sizing:border-box;margin:0}
body{padding:18px;background:var(--bg);color:var(--text);font:14px/1.5 -apple-system,BlinkMacSystemFont,Inter,system-ui,sans-serif}
main{display:grid;gap:12px;max-width:880px;margin:auto}
textarea,input[type=text],select{width:100%;padding:9px 11px;border:1px solid var(--line);border-radius:10px;background:var(--well);color:inherit;font:13px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace;resize:vertical}
select{width:auto;max-width:100%;font-family:inherit}
:focus-visible{outline:2px solid var(--accent);outline-offset:1px}
button,.file{display:inline-flex;align-items:center;min-height:34px;padding:0 14px;border:0;border-radius:9px;background:var(--card);box-shadow:inset 0 0 0 1px var(--line);color:inherit;font:600 13px/1 inherit;font-family:inherit;cursor:pointer}
button.main{background:var(--accent);box-shadow:none;color:var(--on)}
button:hover,.file:hover{filter:brightness(1.12)}
button:disabled{opacity:.45;cursor:default}
.file input{position:absolute;opacity:0;width:1px}
.row{display:flex;flex-wrap:wrap;align-items:center;gap:9px}
.two{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(240px,100%),1fr));gap:12px}
label{display:grid;gap:4px;font-size:13px;color:var(--dim)}
label.row{display:flex}
input[type=range]{width:100%;accent-color:var(--accent)}
input[type=color]{width:44px;height:32px;padding:2px;border:1px solid var(--line);border-radius:8px;background:var(--well)}
output,.note{font-size:13px;color:var(--dim)}
.bad{color:var(--bad)}
.box{padding:11px 13px;border:1px solid var(--line);border-radius:12px;background:var(--card)}
pre{margin:0;font:13px/1.6 ui-monospace,SFMono-Regular,Menlo,monospace;white-space:pre-wrap;overflow-wrap:anywhere}
canvas{display:block;max-width:100%;max-height:52vh;margin:auto;border-radius:10px}
.check{background:repeating-conic-gradient(#8883 0 25%,#0000 0 50%) 0/18px 18px}
`;

/** Helpers that every tool can use. */
const HELPERS = `
const $=id=>document.getElementById(id);
const safe=text=>text.replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]));
function copy(id){$(id).select();document.execCommand('copy')}
// Without a type, the file is saved. A picture with one would open in place of the tool.
function saveFile(part,file){const url=URL.createObjectURL(new Blob([part])),a=document.createElement('a');a.href=url;a.download=file;a.click();setTimeout(()=>URL.revokeObjectURL(url),5000)}
const saveCanvas=file=>$('canvas').toBlob(blob=>saveFile(blob,file));
function openPicture(event,done){const file=event.target.files[0];if(!file)return;const url=URL.createObjectURL(file),image=new Image();
image.onload=()=>{URL.revokeObjectURL(url);done(image,file.name.replace(/\\.[^.]+$/,''))};image.onerror=()=>{$('note').textContent='This file is not a picture that U1 can open.'};image.src=url}
`;

const page = (body: string, script: string, style = '') =>
  `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><style>${STYLE}${style}</style></head><body><main>${body}</main><script>${HELPERS}${script}</script></body></html>`;

const pictureButton = '<label class="file">Choose a picture<input id="file" type="file" accept="image/*"></label>';

export const TOOLS: Tool[] = [
  {
    id: 'invoice',
    title: 'Make an invoice',
    about: 'Adds up lines and tax, and saves a page that prints to PDF.',
    group: 'Business',
    html: page(
      `<div class="two"><label>From<textarea id="from" rows="3" placeholder="Your name, address and tax number"></textarea></label><label>To<textarea id="to" rows="3" placeholder="Customer name and address"></textarea></label></div>
<div class="two"><label>Invoice number<input id="number" type="text" value="1"></label><label>Due<input id="due" type="date"></label><label>Currency<select id="currency"><option>AUD<option>USD<option>EUR<option>GBP<option>NZD<option>CAD</select></label><label>Tax, %<input id="tax" type="number" min="0" max="100" step="any" value="10"></label></div>
<div id="lines"></div><div class="row"><button onclick="add()">Add a line</button></div>
<p id="total" class="box"></p><label>Note, such as how to pay<textarea id="pay" rows="2"></textarea></label>
<div class="row"><button class="main" onclick="save()">Save the invoice</button><output id="note">Open the saved page and choose Print to make a PDF. Check with your tax office what an invoice needs.</output></div>`,
      `const when=new Date(Date.now()+12096e5);$('due').value=when.getFullYear()+'-'+String(when.getMonth()+1).padStart(2,'0')+'-'+String(when.getDate()).padStart(2,'0');
const cents=value=>Math.round(value*100)/100,money=value=>new Intl.NumberFormat(undefined,{style:'currency',currency:$('currency').value}).format(value);
function add(){const row=document.createElement('div');row.className='line';row.innerHTML='<input type="text" aria-label="What" placeholder="What"><input type="number" aria-label="How many" min="0" step="any" value="1"><input type="number" aria-label="Price of one" min="0" step="any" placeholder="Price"><button aria-label="Remove this line">Remove</button>';row.lastChild.onclick=()=>{row.remove();sum()};$('lines').append(row);sum()}
const lines=()=>[...document.querySelectorAll('.line')].map(row=>{const[what,count,price]=[...row.querySelectorAll('input')].map(input=>input.value);return{what,count:+count||0,price:+price||0,sum:cents((+count||0)*(+price||0))}});
function sums(){const net=cents(lines().reduce((all,line)=>all+line.sum,0)),tax=cents(net*(+$('tax').value||0)/100);return{net,tax,all:cents(net+tax)}}
function sum(){const s=sums();$('total').textContent=money(s.net)+' plus '+money(s.tax)+' tax is '+money(s.all)}
document.oninput=sum;$('currency').onchange=sum;add();
function save(){const s=sums(),number=safe($('number').value),text=id=>safe($(id).value).replace(/\\n/g,'<br>');
saveFile('<!doctype html><meta charset="utf-8"><title>Invoice '+number+'</title><style>body{max-width:720px;margin:48px auto;padding:0 24px;font:15px/1.5 system-ui;color:#16161a}h1{font-size:30px}table{width:100%;margin:28px 0;border-collapse:collapse}td,th{padding:9px 0;border-bottom:1px solid #ddd;text-align:right}td:first-child,th:first-child{text-align:left}.two{display:flex;justify-content:space-between;gap:24px}</style><h1>Invoice '+number+'</h1><p>Date '+new Date().toLocaleDateString()+($('due').value?'<br>Due '+new Date($('due').value+'T12:00').toLocaleDateString():'')+'</p><div class="two"><p><b>From</b><br>'+text('from')+'</p><p><b>To</b><br>'+text('to')+'</p></div><table><tr><th>What<th>Count<th>Price<th>Total</tr>'+lines().map(line=>'<tr><td>'+safe(line.what)+'<td>'+line.count+'<td>'+money(line.price)+'<td>'+money(line.sum)+'</tr>').join('')+'<tr><td>Before tax<td><td><td>'+money(s.net)+'</tr><tr><td>Tax '+(+$('tax').value||0)+'%<td><td><td>'+money(s.tax)+'</tr><tr><th>To pay<th><th><th>'+money(s.all)+'</tr></table><p>'+text('pay')+'</p>','invoice-'+($('number').value.replace(/[^a-z0-9-]+/gi,'-')||'1')+'.html')}`,
      'input[type=number],input[type=date]{width:100%;padding:9px 11px;border:1px solid var(--line);border-radius:10px;background:var(--well);color:inherit;font:inherit}.line{display:grid;grid-template-columns:3fr 1fr 1.3fr auto;gap:8px;margin-bottom:8px}#total{font-variant-numeric:tabular-nums}@media(max-width:480px){.line{grid-template-columns:1fr 1.4fr auto}.line input:first-child{grid-column:1/-1}}',
    ),
  },
  {
    id: 'price',
    title: 'Work out a price',
    about: 'The lowest price that pays you, and how many sales cover the month.',
    group: 'Business',
    html: page(
      `<div class="two"><label>Costs of one sale<input id="cost" type="number" min="0" step="any" value="12"></label><label>Your hours for one sale<input id="hours" type="number" min="0" step="any" value="1"></label><label>What an hour should pay you<input id="wage" type="number" min="0" step="any" value="45"></label><label>Fixed costs a month<input id="fixed" type="number" min="0" step="any" value="200"></label><label>Card and shop fees, %<input id="fee" type="number" min="0" max="90" step="any" value="3"></label><label>Your price<input id="price" type="number" min="0" step="any" value="80"></label></div><div id="out" class="box"></div>`,
      `const value=id=>Math.max(0,+$(id).value||0),show=number=>number.toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2});
function run(){const keep=1-Math.min(90,value('fee'))/100,floor=(value('cost')+value('hours')*value('wage'))/keep,left=value('price')*keep-value('cost')-value('hours')*value('wage'),sales=left>0?Math.ceil(value('fixed')/left):0;
$('out').innerHTML='<p><b>'+show(floor)+'</b> is the lowest price that covers one sale and pays you for your time.</p>'+(left>0?'<p>At '+show(value('price'))+' you keep '+show(left)+' of each sale after paying yourself. '+(sales?sales+(sales===1?' sale':' sales')+' a month cover your fixed costs.':'You have no fixed costs to cover.')+'</p>':'<p class="bad">At '+show(value('price'))+' you lose '+show(-left)+' on each sale.</p>')}
document.oninput=run;run();`,
      'input[type=number]{width:100%;padding:9px 11px;border:1px solid var(--line);border-radius:10px;background:var(--well);color:inherit;font:inherit}#out{display:grid;gap:8px}',
    ),
  },
  {
    id: 'json',
    title: 'Tidy JSON',
    about: 'Checks JSON, lays it out neatly or makes it short.',
    group: 'Text and code',
    html: page(
      `<textarea id="text" rows="14" aria-label="JSON" spellcheck="false">{"app":"U1","local":true,"models":["qwen3.5:9b","qwen3-coder:30b"]}</textarea>
<div class="row"><button class="main" onclick="tidy(2)">Lay out</button><button onclick="tidy()">Make short</button><button onclick="copy('text')">Copy</button><output id="note"></output></div>`,
      `const keys=v=>v&&typeof v==='object'?Object.values(v).reduce((n,x)=>n+keys(x),Array.isArray(v)?0:Object.keys(v).length):0;
function tidy(space){try{const value=JSON.parse($('text').value);$('text').value=JSON.stringify(value,null,space);$('note').className='';$('note').textContent='Valid. '+keys(value)+' keys.'}catch(error){$('note').className='bad';$('note').textContent=error.message}}
tidy(2);`,
    ),
  },
  {
    id: 'pattern',
    title: 'Test a pattern',
    about: 'Shows what a regular expression finds as you type.',
    group: 'Text and code',
    html: page(
      `<div class="row"><input id="pattern" type="text" aria-label="Pattern" style="flex:1" value="\\b([a-z0-9-]+):(\\w+)" spellcheck="false"><input id="flags" type="text" aria-label="Flags" style="width:74px" value="gi" spellcheck="false"></div>
<textarea id="text" rows="6" aria-label="Text to search">Try qwen3-coder:30b, qwen3.5:9b or gemma3:12b.</textarea>
<pre id="found" class="box"></pre><output id="note"></output>`,
      `function run(){try{const flags=$('flags').value;const re=new RegExp($('pattern').value,flags.includes('g')?flags:flags+'g');const text=$('text').value;let html='',at=0,hits=0;
for(const match of text.matchAll(re)){if(++hits>500)break;html+=safe(text.slice(at,match.index))+'<mark>'+safe(match[0])+'</mark>';at=match.index+match[0].length}
$('found').innerHTML=html+safe(text.slice(at));$('note').className='';$('note').textContent=hits===1?'1 match':(hits>500?'More than 500':hits)+' matches'}catch(error){$('note').className='bad';$('note').textContent=error.message}}
for(const id of['pattern','flags','text'])$(id).oninput=run;run();`,
      'mark{border-radius:4px;background:color-mix(in srgb,var(--accent) 38%,transparent);color:inherit}',
    ),
  },
  {
    id: 'compare',
    title: 'Compare two texts',
    about: 'Marks the lines that were added, removed or kept.',
    group: 'Text and code',
    html: page(
      `<div class="two"><label>Before<textarea id="a" rows="9" spellcheck="false">Pack a bag
Book the train
Feed the cat</textarea></label><label>After<textarea id="b" rows="9" spellcheck="false">Pack a bag
Charge the phone
Book the train
Water the plants</textarea></label></div><output id="note"></output><pre id="out" class="box"></pre>`,
      `function compare(){const a=$('a').value.split('\\n'),b=$('b').value.split('\\n');
if(a.length*b.length>4e6){$('note').textContent='These texts are too long to compare here.';$('out').textContent='';return}
// The longest run of lines that both texts share, found from the end.
const same=Array.from({length:a.length+1},()=>new Uint32Array(b.length+1));
for(let i=a.length;i--;)for(let j=b.length;j--;)same[i][j]=a[i]===b[j]?same[i+1][j+1]+1:Math.max(same[i+1][j],same[i][j+1]);
let i=0,j=0,html='',added=0,removed=0;const line=(kind,text)=>{html+='<div class="'+kind+'">'+({add:'+ ',del:'- ',eq:'  '}[kind])+safe(text)+'</div>'};
while(i<a.length||j<b.length){if(i<a.length&&j<b.length&&a[i]===b[j]){line('eq',a[i++]);j++}else if(i<a.length&&(j===b.length||same[i+1][j]>=same[i][j+1])){line('del',a[i++]);removed++}else{line('add',b[j++]);added++}}
$('out').innerHTML=html;$('note').textContent=added+removed?added+' added, '+removed+' removed':'Both texts are the same.'}
$('a').oninput=$('b').oninput=compare;compare();`,
      '.add{background:color-mix(in srgb,var(--good) 16%,transparent)}.del{background:color-mix(in srgb,var(--bad) 16%,transparent)}.eq{color:var(--dim)}pre div{padding:0 7px;border-radius:4px}',
    ),
  },
  {
    id: 'count',
    title: 'Count words and tokens',
    about: 'Estimates how much of a model’s memory a text needs.',
    group: 'Text and code',
    html: page(
      `<textarea id="text" rows="12" aria-label="Text" placeholder="Paste a text here"></textarea><div class="two" id="out"></div><p class="note">Tokens are an estimate. Each model counts them in its own way.</p>`,
      `function count(){const text=$('text').value,words=(text.match(/\\S+/g)||[]).length,tokens=Math.ceil(text.length/4);
$('out').innerHTML=[['Words',words],['Letters and signs',text.length],['Tokens, about',tokens],['Reading time, minutes',Math.ceil(words/230)]].map(([name,value])=>'<div class="box"><span class="note">'+name+'</span><br><b style="font-size:21px">'+value.toLocaleString()+'</b></div>').join('')}
$('text').oninput=count;count();`,
    ),
  },
  {
    id: 'encode',
    title: 'Encode and decode',
    about: 'Turns text into Base64 or a web address, and back.',
    group: 'Text and code',
    html: page(
      `<label>Text<textarea id="text" rows="6" spellcheck="false">Hello, café ☕</textarea></label>
<div class="row"><button class="main" onclick="turn(toBase64)">To Base64</button><button onclick="turn(fromBase64)">From Base64</button><button onclick="turn(encodeURIComponent)">To web address</button><button onclick="turn(decodeURIComponent)">From web address</button></div>
<label>Result<textarea id="result" rows="6" readonly></textarea></label><div class="row"><button onclick="copy('result')">Copy</button><output id="note" class="bad"></output></div>`,
      `const toBase64=text=>btoa(Array.from(new TextEncoder().encode(text),byte=>String.fromCharCode(byte)).join(''));
const fromBase64=text=>new TextDecoder('utf-8',{fatal:true}).decode(Uint8Array.from(atob(text.trim().replaceAll('-','+').replaceAll('_','/')),char=>char.charCodeAt(0)));
function turn(how){try{$('result').value=how($('text').value);$('note').textContent=''}catch{$('result').value='';$('note').textContent='This text can’t be decoded that way.'}}
turn(toBase64);`,
    ),
  },
  {
    id: 'token',
    title: 'Read a sign-in token',
    about: 'Shows what is inside a JWT without sending it anywhere.',
    group: 'Text and code',
    html: page(
      `<label>Token<textarea id="text" rows="5" spellcheck="false" placeholder="eyJhbGciOi…"></textarea></label><output id="note">It shows what the token says. It does not check that the token is genuine.</output>
<div class="two"><label>Header<pre id="head" class="box"></pre></label><label>Contents<pre id="body" class="box"></pre></label></div>`,
      `const part=text=>JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(text.replaceAll('-','+').replaceAll('_','/')),char=>char.charCodeAt(0))));
$('text').oninput=()=>{const parts=$('text').value.trim().split('.');$('head').textContent=$('body').textContent='';$('note').className='';try{if(parts.length<2)throw 0;const body=part(parts[1]);$('head').textContent=JSON.stringify(part(parts[0]),null,2);$('body').textContent=JSON.stringify(body,null,2);
$('note').textContent=body.exp?(body.exp*1000<Date.now()?'Ended ':'Valid until ')+new Date(body.exp*1000).toLocaleString():'No end date.'}catch{if($('text').value.trim()){$('note').className='bad';$('note').textContent='This is not a whole JWT.'}}};`,
    ),
  },
  {
    id: 'photo',
    title: 'Edit a photo',
    about: 'Changes light, colour and blur, turns it, and saves it at full size.',
    group: 'Pictures',
    html: page(
      `<div class="row">${pictureButton}<button onclick="turnBy()">Turn</button><button onclick="mirror=-mirror;draw()">Mirror</button><button onclick="reset()">Start again</button><button class="main" id="save" disabled onclick="saveCanvas(fileName+'-edited.png')">Save</button></div>
<canvas id="canvas" width="1" height="1" class="check"></canvas><output id="note">Your picture stays on this computer.</output>
<div class="two">${[
        ['light', 'Brightness', 0, 200, 100],
        ['contrast', 'Contrast', 0, 200, 100],
        ['colour', 'Colour', 0, 200, 100],
        ['blur', 'Blur', 0, 20, 0],
      ]
        .map(([id, name, min, max, value]) => `<label>${name}<input id="${id}" type="range" min="${min}" max="${max}" value="${value}"></label>`)
        .join('')}</div>`,
      `const canvas=$('canvas'),ctx=canvas.getContext('2d'),start={light:100,contrast:100,colour:100,blur:0};let picture,fileName='picture',quarter=0,mirror=1;
function draw(){if(!picture)return;const flat=quarter%2===0,w=picture.width,h=picture.height;canvas.width=flat?w:h;canvas.height=flat?h:w;
// The blur follows the size of the picture, so that the saved file looks like the one on the screen.
ctx.filter='brightness('+$('light').value+'%) contrast('+$('contrast').value+'%) saturate('+$('colour').value+'%) blur('+$('blur').value*Math.max(w,h)/1200+'px)';
ctx.translate(canvas.width/2,canvas.height/2);ctx.scale(mirror,1);ctx.rotate(quarter*Math.PI/2);ctx.drawImage(picture,-w/2,-h/2);$('note').textContent=canvas.width+' × '+canvas.height+' pixels'}
function turnBy(){quarter=(quarter+1)%4;draw()}
function reset(){for(const id in start)$(id).value=start[id];quarter=0;mirror=1;draw()}
$('file').onchange=event=>openPicture(event,(image,file)=>{picture=image;fileName=file;$('save').disabled=false;reset()});for(const id in start)$(id).oninput=draw;`,
    ),
  },
  {
    id: 'background',
    title: 'Remove a background',
    about: 'Clears a plain background. Click the colour to remove.',
    group: 'Pictures',
    html: page(
      `<div class="row">${pictureButton}<label class="row">Colour<input id="colour" type="color" value="#ffffff"></label><button class="main" id="save" disabled onclick="saveCanvas(fileName+'-clear.png')">Save</button></div>
<label>How close a colour must be<input id="near" type="range" min="2" max="160" value="45"></label>
<canvas id="canvas" width="1" height="1" class="check" style="cursor:crosshair"></canvas><output id="note">Works best when the background has one colour. Hair and busy backgrounds need a photo app.</output>`,
      `const canvas=$('canvas'),ctx=canvas.getContext('2d',{willReadFrequently:true});let original,fileName='picture';
function draw(){if(!original)return;const copy=new ImageData(new Uint8ClampedArray(original.data),original.width),data=copy.data,near=+$('near').value,soft=near*1.35,colour=parseInt($('colour').value.slice(1),16),r=colour>>16,g=colour>>8&255,b=colour&255;
for(let i=0;i<data.length;i+=4){const far=Math.hypot(data[i]-r,data[i+1]-g,data[i+2]-b);if(far<soft)data[i+3]*=far<near?0:(far-near)/(soft-near)}ctx.putImageData(copy,0,0)}
canvas.onclick=event=>{if(!original)return;const box=canvas.getBoundingClientRect(),x=Math.floor((event.clientX-box.left)/box.width*canvas.width),y=Math.floor((event.clientY-box.top)/box.height*canvas.height),at=(y*canvas.width+x)*4;
$('colour').value='#'+[0,1,2].map(i=>original.data[at+i].toString(16).padStart(2,'0')).join('');draw()};
$('file').onchange=event=>openPicture(event,(image,file)=>{fileName=file;canvas.width=image.width;canvas.height=image.height;ctx.drawImage(image,0,0);original=ctx.getImageData(0,0,image.width,image.height);$('save').disabled=false;$('note').textContent='Click the background in the picture.';draw()});$('near').oninput=$('colour').oninput=draw;`,
    ),
  },
  {
    id: 'enlarge',
    title: 'Enlarge a picture',
    about: 'Makes a picture two to four times larger, with clean edges.',
    group: 'Pictures',
    html: page(
      `<div class="row">${pictureButton}<select id="times" aria-label="How much larger"><option value="2">2 times</option><option value="3">3 times</option><option value="4">4 times</option></select><button class="main" id="save" disabled onclick="saveCanvas(fileName+'-'+$('times').value+'x.png')">Save</button></div>
<canvas id="canvas" width="1" height="1" class="check"></canvas><output id="note">It smooths the picture. It does not invent detail that is not there.</output>`,
      `const canvas=$('canvas'),ctx=canvas.getContext('2d');let picture,fileName='picture';
function draw(){if(!picture)return;const most=Math.min(8192/picture.width,8192/picture.height),times=Math.min(+$('times').value,most);canvas.width=Math.round(picture.width*times);canvas.height=Math.round(picture.height*times);ctx.imageSmoothingQuality='high';ctx.drawImage(picture,0,0,canvas.width,canvas.height);
$('note').textContent=picture.width+' × '+picture.height+' becomes '+canvas.width+' × '+canvas.height+(times<$('times').value?', the largest size U1 can make':'')}
$('file').onchange=event=>openPicture(event,(image,file)=>{picture=image;fileName=file;$('save').disabled=false;draw()});$('times').onchange=draw;`,
    ),
  },
  {
    id: 'gradient',
    title: 'Mix a gradient',
    about: 'Blends colours for a website background and copies the CSS.',
    group: 'Pictures',
    html: page(
      `<div id="show" style="height:min(46vh,320px);border-radius:16px"></div>
<div class="row"><label class="row">From<input id="a" type="color" value="#7b5cff"></label><label class="row">Through<input id="b" type="color" value="#e45fb0"></label><label class="row">To<input id="c" type="color" value="#ffb866"></label><button onclick="surprise()">Surprise me</button></div>
<label>Angle<input id="angle" type="range" min="0" max="360" value="125"></label><input id="css" type="text" readonly aria-label="CSS"><div class="row"><button class="main" onclick="copy('css')">Copy the CSS</button></div>`,
      `function draw(){const value='linear-gradient('+$('angle').value+'deg, '+['a','b','c'].map(id=>$(id).value).join(', ')+')';$('show').style.background=value;$('css').value='background: '+value+';'}
function hex(hue){const part=n=>{const k=(n+hue/30)%12;return Math.round(255*(.62-.33*Math.max(-1,Math.min(k-3,9-k,1)))).toString(16).padStart(2,'0')};return'#'+part(0)+part(8)+part(4)}
function surprise(){const hue=Math.random()*360;['a','b','c'].forEach((id,index)=>{$(id).value=hex((hue+index*48)%360)});$('angle').value=Math.random()*360;draw()}
for(const id of['a','b','c','angle'])$(id).oninput=draw;draw();`,
    ),
  },
  {
    id: 'speak',
    title: 'Read a text aloud',
    about: 'Speaks any text with the voices on this computer.',
    group: 'Sound, 3D and focus',
    html: page(
      `<textarea id="text" rows="8" aria-label="Text">Welcome to U1. This voice comes from your own computer.</textarea><label>Voice<select id="voice"></select></label>
<div class="two"><label>Speed<input id="speed" type="range" min="0.5" max="2" step="0.05" value="1"></label><label>Pitch<input id="pitch" type="range" min="0.5" max="1.5" step="0.05" value="1"></label></div>
<div class="row"><button class="main" onclick="speak()">Speak</button><button onclick="speechSynthesis.cancel()">Stop</button><output id="note"></output></div>`,
      `let voices=[];function load(){voices=speechSynthesis.getVoices();$('voice').replaceChildren(...voices.map((voice,index)=>new Option(voice.name+' ('+voice.lang+')',index,false,voice.default)));$('note').textContent=voices.length?'':'No voices were found on this computer.'}
speechSynthesis.onvoiceschanged=load;load();
function speak(){speechSynthesis.cancel();const words=new SpeechSynthesisUtterance($('text').value);words.voice=voices[$('voice').value]||null;words.rate=+$('speed').value;words.pitch=+$('pitch').value;speechSynthesis.speak(words)}`,
    ),
  },
  {
    id: 'beat',
    title: 'Make a beat',
    about: 'A 16 step drum and tune machine.',
    group: 'Sound, 3D and focus',
    html: page(
      `<div class="row"><button class="main" id="play" onclick="toggle()">Play</button><button onclick="surprise()">Surprise me</button><button onclick="clear_()">Clear</button><label class="row" style="flex:1;min-width:170px"><span>Speed</span><input id="speed" type="range" min="70" max="170" value="112"><output id="bpm" style="min-width:58px"></output></label></div><div id="grid" class="box"></div>`,
      `const rows=[['High',523.3],['Mid',392],['Low',311.1],['Bass',98],['Hat',0],['Snare',0],['Kick',55]],size=16;
let on=rows.map((_,r)=>Array.from({length:size},(_,s)=>r===6?s%4===0:r===5?s%8===4:r===4?s%2===0:r===3?[0,3,8,11].includes(s):r===1&&[2,7,12].includes(s))),audio,timer,step=0,due=0;
const cells=rows.map(([name],r)=>{const line=document.createElement('div');line.className='line';line.append(Object.assign(document.createElement('span'),{textContent:name}));const buttons=on[r].map((_,s)=>{const b=document.createElement('button');b.setAttribute('aria-label',name+' step '+(s+1));b.onclick=()=>{on[r][s]=!on[r][s];draw()};line.append(b);return b});$('grid').append(line);return buttons});
function draw(){cells.forEach((line,r)=>line.forEach((b,s)=>{b.className=(on[r][s]?'on ':'')+(s%4===0?'first ':'');b.setAttribute('aria-pressed',on[r][s])}));$('bpm').textContent=$('speed').value+' bpm'}
function tone(r,at){const [name,pitch]=rows[r],gain=audio.createGain();gain.connect(audio.destination);let source,length=.24;
if(pitch){source=audio.createOscillator();source.type=name==='Kick'?'sine':name==='Bass'?'sawtooth':'triangle';source.frequency.setValueAtTime(name==='Kick'?150:pitch,at);if(name==='Kick')source.frequency.exponentialRampToValueAtTime(42,at+.12)}
else{length=name==='Hat'?.05:.16;source=audio.createBufferSource();const buffer=audio.createBuffer(1,audio.sampleRate*length,audio.sampleRate),data=buffer.getChannelData(0);for(let i=0;i<data.length;i++)data[i]=Math.random()*2-1;source.buffer=buffer;const filter=audio.createBiquadFilter();filter.type='highpass';filter.frequency.value=name==='Hat'?7000:1400;source.connect(filter);filter.connect(gain)}
gain.gain.setValueAtTime(name==='Kick'?.5:name==='Bass'?.12:.13,at);gain.gain.exponentialRampToValueAtTime(.0001,at+length);if(pitch)source.connect(gain);source.start(at);source.stop(at+length)}
// Sounds are planned a little ahead on the audio clock, because a timer alone is not steady.
function plan(){while(due<audio.currentTime+.12){const now=step;on.forEach((line,r)=>line[now]&&tone(r,due));setTimeout(()=>timer&&cells.forEach(line=>line.forEach((b,s)=>b.classList.toggle('now',s===now))),Math.max(0,(due-audio.currentTime)*1000));due+=15/$('speed').value;step=(step+1)%size}}
function toggle(){if(timer){clearInterval(timer);timer=0;step=0;$('play').textContent='Play';draw();return}audio??=new AudioContext();audio.resume();due=audio.currentTime+.06;timer=setInterval(plan,30);$('play').textContent='Stop'}
function surprise(){on=rows.map((_,r)=>Array.from({length:size},(_,s)=>r===6?s%4===0||Math.random()<.1:Math.random()<[.15,.18,.15,.25,.55,s%8===4?1:.05][r]));draw()}
function clear_(){on=on.map(line=>line.map(()=>false));draw()}$('speed').oninput=draw;draw();`,
      '.line{display:grid;grid-template-columns:46px repeat(16,1fr);gap:4px;align-items:center;margin:4px 0;font-size:12px;color:var(--dim)}.line button{min-height:30px;padding:0;border-radius:6px;background:var(--well)}.line .first{box-shadow:inset 0 0 0 1px var(--dim)}.line .on{background:var(--accent)}.line .now{filter:brightness(1.35)}',
    ),
  },
  {
    id: 'shapes',
    title: 'Make a 3D shape',
    about: 'Turn a shape around, then save it for a 3D app or printer.',
    group: 'Sound, 3D and focus',
    html: page(
      `<canvas id="canvas" width="1000" height="620" style="cursor:grab;width:100%;touch-action:none"></canvas>
<div class="row"><label class="row">Shape<select id="shape"><option value="ring">Ring</option><option value="ball">Ball</option><option value="box">Box</option><option value="cone">Cone</option><option value="twist">Twist</option></select></label><label class="row">Colour<input id="colour" type="color" value="#9269ed"></label><label class="row"><input id="spin" type="checkbox" checked>Spin</label><button class="main" onclick="saveShape()">Save as OBJ</button></div>`,
      `const canvas=$('canvas'),ctx=canvas.getContext('2d');let points=[],faces=[],x=.5,y=.6,held;
// Every shape is a grid that is bent around, so each one has real faces that a 3D app can use.
function bend(across,down,place,wrapDown){points=[];faces=[];for(let i=0;i<across;i++)for(let j=0;j<=(wrapDown?down-1:down);j++)points.push(place(i/across*2*Math.PI,j/down));const rows=wrapDown?down:down+1;for(let i=0;i<across;i++)for(let j=0;j<down;j++){const a=i*rows+j,b=(i+1)%across*rows+j,next=wrapDown&&j===down-1?1-down:1;faces.push([a,b,b+next,a+next])}}
function build(){const kind=$('shape').value;if(kind==='ring')bend(36,18,(u,v)=>{const w=v*2*Math.PI,r=1.05+.42*Math.cos(w);return[r*Math.cos(u),.42*Math.sin(w),r*Math.sin(u)]},true);
else if(kind==='ball')bend(32,18,(u,v)=>{const w=v*Math.PI;return[1.25*Math.sin(w)*Math.cos(u),-1.25*Math.cos(w),1.25*Math.sin(w)*Math.sin(u)]});
else if(kind==='cone')bend(36,10,(u,v)=>{const r=v<.1?0:v<.9?1.1*(1-(v-.1)/.8):0;return[r*Math.cos(u),v<.1?-1:-1+2.2*Math.min(1,(v-.1)/.8),r*Math.sin(u)]});
else if(kind==='twist')bend(36,18,(u,v)=>{const w=v*2*Math.PI,s=w+u*2,r=1.05+.55*Math.cos(s)*Math.abs(Math.cos(w)),q=.4;return[(1.05+q*Math.cos(w)*(1+.6*Math.cos(3*u)))*Math.cos(u),q*Math.sin(w)*(1+.6*Math.cos(3*u)),(1.05+q*Math.cos(w)*(1+.6*Math.cos(3*u)))*Math.sin(u)]},true);
else{points=[-1,1].flatMap(a=>[-1,1].flatMap(b=>[-1,1].map(c=>[a*.95,b*.95,c*.95])));faces=[[0,1,3,2],[4,6,7,5],[0,4,5,1],[2,3,7,6],[0,2,6,4],[1,5,7,3]]}}
function draw(){if($('spin').checked&&!held)y+=.008;const value=parseInt($('colour').value.slice(1),16),rgb=[value>>16,value>>8&255,value&255],cx=Math.cos(x),sx=Math.sin(x),cy=Math.cos(y),sy=Math.sin(y);
const at=points.map(([a,b,c])=>{const p=a*cy-c*sy,q=a*sy+c*cy;return[p,b*cx-q*sx,b*sx+q*cx]});ctx.clearRect(0,0,1000,620);
const seen=faces.map(face=>({face,z:face.reduce((sum,i)=>sum+at[i][2],0)/face.length})).sort((a,b)=>b.z-a.z);
for(const{face}of seen){const[a,b,c]=[0,1,2].map(i=>at[face[i]]),d=at[face[3]];const u=[c[0]-a[0],c[1]-a[1],c[2]-a[2]],v=[d[0]-b[0],d[1]-b[1],d[2]-b[2]],n=[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]],size=Math.hypot(...n)||1,light=.3+.7*Math.abs((n[0]*.35-n[1]*.6-n[2]*.72)/size);
ctx.fillStyle=ctx.strokeStyle='rgb('+rgb.map(part=>Math.round(part*light+22*light))+')';ctx.beginPath();for(const i of face){const[p,q,r]=at[i],f=1150/(4.6+r);ctx.lineTo(500+p*f,310-q*f)}ctx.closePath();ctx.fill();ctx.stroke()}requestAnimationFrame(draw)}
canvas.onpointerdown=event=>{held=[event.clientX,event.clientY];canvas.setPointerCapture(event.pointerId)};canvas.onpointerup=()=>{held=null};canvas.onpointermove=event=>{if(!held)return;y-=(event.clientX-held[0])*.01;x+=(event.clientY-held[1])*.01;held=[event.clientX,event.clientY]};
function saveShape(){const text=[...points.map(p=>'v '+p.map(n=>n.toFixed(5)).join(' ')),...faces.map(face=>'f '+face.map(i=>i+1).join(' '))].join('\\n');saveFile(text,$('shape').value+'.obj')}
$('shape').onchange=build;build();draw();`,
    ),
  },
  {
    id: 'timer',
    title: 'Focus timer',
    about: 'Counts down beside your work and plays a sound at the end.',
    group: 'Sound, 3D and focus',
    html: page(
      `<svg viewBox="0 0 120 120" role="img" aria-label="Time left"><circle cx="60" cy="60" r="52"/><circle id="arc" cx="60" cy="60" r="52" pathLength="1" stroke-dasharray="1"/><text id="left" x="60" y="69"></text></svg>
<div class="row" style="justify-content:center"><button onclick="pick(5)">5 min</button><button onclick="pick(25)">25 min</button><button onclick="pick(50)">50 min</button><button class="main" id="go" onclick="toggle()">Start</button></div>`,
      `let total=1500,left=1500,end=0,timer,audio;const show=()=>{$('left').textContent=Math.floor(left/60)+':'+String(left%60).padStart(2,'0');$('arc').style.strokeDashoffset=1-left/total};
function pick(minutes){stop();total=left=minutes*60;$('go').textContent='Start';show()}
function stop(){clearInterval(timer);timer=0}
function toggle(){audio??=new AudioContext();if(timer){stop();$('go').textContent='Go on';return}if(!left)left=total;end=Date.now()+left*1000;$('go').textContent='Pause';
// It reads the clock, because timers run late while a window is in the background.
timer=setInterval(()=>{left=Math.max(0,Math.round((end-Date.now())/1000));show();if(!left){stop();$('go').textContent='Start again';ring()}},250)}
function ring(){[0,.25,.5].forEach((wait,index)=>{const tone=audio.createOscillator(),gain=audio.createGain(),at=audio.currentTime+wait;tone.frequency.value=[523,659,784][index];gain.gain.setValueAtTime(.2,at);gain.gain.exponentialRampToValueAtTime(.0001,at+.7);tone.connect(gain);gain.connect(audio.destination);tone.start(at);tone.stop(at+.7)})}
show();`,
      'svg{width:min(280px,70vw);margin:12px auto}circle{fill:none;stroke:var(--line);stroke-width:6}#arc{stroke:var(--accent);stroke-linecap:round;transform:rotate(-90deg);transform-origin:center;transition:stroke-dashoffset .3s}text{fill:currentColor;font-size:26px;font-weight:650;text-anchor:middle}',
    ),
  },
];

/** Beginnings for the message box. The person finishes the sentence. */
export const STARTERS: Array<{ title: string; about: string; text: string }> = [
  { title: 'Website', about: 'A whole page that opens beside the chat.', text: 'Build a one page website, in a single HTML file, that works on phones. It is for ' },
  { title: 'Game', about: 'A game to play with keys or touch.', text: 'Build a small browser game, in a single HTML file, with keyboard and touch controls, a score and a restart button. The game is ' },
  { title: 'Dashboard', about: 'Charts that react when you point at them.', text: 'Build a dashboard, in a single HTML file, with clear charts and filters. Make up sample data and label it as sample data. It shows ' },
  { title: 'Translation', about: 'Keeps the tone of the original.', text: 'Translate this text and keep its tone. Then explain anything that does not carry over. Translate it into ' },
  { title: 'Summary', about: 'The points, dates and things to do.', text: 'Summarize this text. Give the main points, then dates and names, then what someone has to do:\n\n' },
  { title: 'Plan', about: 'Steps, files and risks before any work.', text: 'Plan this project before anyone builds it. List the steps, the parts, the risks and how to check that it works. The project is ' },
];
