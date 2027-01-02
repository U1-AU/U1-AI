export type SeasonalOccasion = 'christmas' | 'new-year' | 'easter' | 'st-patrick';
export interface HomeGreeting {text:string;occasion?:SeasonalOccasion}

/** Gregorian Easter Sunday (Meeus/Jones/Butcher computus). Pure calendar arithmetic;
 * no UTC conversion, offset, external calendar, or hardcoded year. */
export function gregorianEaster(year:number):{month:number;day:number}{
 const a=year%19,b=Math.floor(year/100),c=year%100,d=Math.floor(b/4),e=b%4;
 const f=Math.floor((b+8)/25),g=Math.floor((b-f+1)/3);
 const h=(19*a+b-d-g+15)%30,i=Math.floor(c/4),k=c%4;
 const l=(32+2*e+2*i-h-k)%7,m=Math.floor((a+11*h+22*l)/451);
 const value=h+l-7*m+114;
 return {month:Math.floor(value/31),day:value%31+1};
}

/** Only the four requested occasions, on their local calendar date. */
export function homeGreeting(now=new Date(),seasonal=true):HomeGreeting{
 if(seasonal){
  const month=now.getMonth()+1,day=now.getDate();
  if(month===12&&day===25)return {text:'Merry Christmas!',occasion:'christmas'};
  if(month===1&&day===1)return {text:'Happy New Year!',occasion:'new-year'};
  if(month===3&&day===17)return {text:'Happy St Patrick’s Day!',occasion:'st-patrick'};
  const easter=gregorianEaster(now.getFullYear());
  if(month===easter.month&&day===easter.day)return {text:'Happy Easter!',occasion:'easter'};
 }
 const hour=now.getHours();
 return {text:hour<5?'Working late':hour<12?'Good morning':hour<18?'Good afternoon':'Good evening'};
}
