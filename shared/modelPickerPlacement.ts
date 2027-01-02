/** Keep a portalled menu within the viewport, including the native title bar. */
export function modelPickerPlacement(anchor:{left:number;right:number;top:number;bottom:number},viewportWidth:number,viewportHeight:number,nativeTop=0) {
  const inset=8, gap=6;
  const width=Math.max(1,Math.min(380,viewportWidth-inset*2));
  const left=Math.max(inset,Math.min(anchor.right-width,viewportWidth-width-inset));
  const above=Math.max(0,anchor.top-nativeTop-inset-gap);
  const below=Math.max(0,viewportHeight-anchor.bottom-inset-gap);
  const up=above>=below;
  const topLimitSpace=up?above:below;
  return {left,width,maxHeight:Math.max(1,Math.min(560,topLimitSpace)),topLimitSpace,
    top:up?undefined:Math.max(nativeTop+inset,anchor.bottom+gap),bottom:up?Math.max(inset,viewportHeight-anchor.top+gap):undefined};
}
