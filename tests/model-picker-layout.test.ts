import assert from 'node:assert/strict';
import {test} from 'node:test';
import * as layout from '../shared/modelPickerPlacement.js';

test('picker stays in viewport with enough room below or above left and right anchors',()=>{
  const choose=layout.modelPickerPlacement;
  const desktop=choose({left:290,right:440,top:680,bottom:712},660,720,44);
  assert.ok(desktop.left>=8 && desktop.left+desktop.width<=652 && desktop.bottom!>=8);
  assert.ok(desktop.maxHeight>0 && desktop.maxHeight<=desktop.topLimitSpace);
  const phone=choose({left:2,right:150,top:48,bottom:80},320,560,0);
  assert.ok(phone.left>=8 && phone.left+phone.width<=312 && phone.top!>=80 && phone.maxHeight<=560-phone.top!-8);
  const code=choose({left:80,right:230,top:265,bottom:297},380,320,44);
  assert.ok(code.left>=8 && code.left+code.width<=372 && code.maxHeight>0);
});
