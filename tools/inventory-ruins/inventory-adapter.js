function ssOpen3DInventory(kind){
 const shapeOf = row=>{
  if(row.category==='tool')return {pickaxe:'pick',drill:'drill',hammer:'hammer'}[row.id]||'pick';
  if(row.category==='artifact')return 'relic';
  if(/^river_fish$|^perch$|^carp$/.test(row.id))return 'fish';
  if(/wood|wall/.test(row.id))return 'wood';
  return row.id==='copper'?'copper':row.id==='stone'?'stone':'other';
 };
 showModal('3D 인벤토리','<iframe id="ss3DBoard" title="흙별 3D 인벤토리" style="display:block;border:0;width:100%;height:min(68vh,680px);border-radius:12px;background:#172821"></iframe><button type="button" id="ss3DLegacy">기존 목록으로 보기</button>');
 const f=$('ss3DBoard');
 const closeBoard=()=>{
  if($('ss3DBoard')!==f)return;
  closeModal();f.remove();
 };
 $('backBtn').onclick=closeBoard;
 f.ssInventoryBridge={
  read:()=>({tool:game.tool,items:ssInventoryEntries().map((row,i)=>({id:'g'+i,name:row.id==='copper'?'구리 광석':row.name,qty:row.count,category:row.category==='tool'?'gear':row.category==='artifact'?'relic':'material',note:row.category==='tool'?TOOL_INFO[row.id].tag:row.details,shape:shapeOf(row),tool:row.category==='tool'?row.id:null,tint:({dirt:'#9d7352',iron:'#818c98',crystal:'#9ab8db',starshard:'#a7d4d8',orecoal:'#535a60',amber:'#cb8c3b',opal:'#c0b5d0'})[row.id]||'#a89872'}))}),
  equip:id=>{
   if(!$('overlay').classList.contains('open')||$('ss3DBoard')!==f||!Object.hasOwn(TOOL_INFO,id))return false;
   const ok=safeMarketTransaction(draft=>{if(!draft.unlockedTools.includes(id)||draft.tool===id)return false;draft.tool=id;return true;});
   if(ok){p16ResetTools();flash('장착 완료');}
   return ok;
  },
  close:closeBoard,
  profile:()=>{if($('ss3DBoard')===f)profileMenu();}
 };
 $('ss3DLegacy').onclick=()=>ssOpenItems(kind);
 f.src='/inventory-board.html';
}
function inventoryMenu(){ssOpen3DInventory('inventory');}
function bagMenu(){ssOpen3DInventory('bag');}
