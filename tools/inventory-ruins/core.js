/* Model-only UI controller: no drawing, storage, game rule or Sandstar assets. */
function makeBoardState(pages, initial='bag', {categoryPage=initial,categories=['all'],pageSize=6}={}){
 let page=initial,listeners=new Set();
 let category='all',num=1;
 const remembered=new Map();
 function visible(){return page===categoryPage&&category!=='all'?pages[page].filter(o=>o.category===category):pages[page];}
 function key(){return page===categoryPage?page+':'+category:page;}
 function get(){const all=visible(),pages=Math.max(1,Math.ceil(all.length/pageSize)),n=Math.min(num,pages),list=page===categoryPage?all.slice((n-1)*pageSize,n*pageSize):all,keep=remembered.get(key()),id=list.some(o=>o.id===keep)?keep:list[0]?.id??null;return {page,category,id,items:list,entry:list.find(o=>o.id===id)||null,num:n,pages,count:all.length};}
 function step(delta){num=Math.max(1,Math.min(get().pages,num+delta));for(const f of listeners)f(get());}
 function filter(next){if(page!==categoryPage||!categories.includes(next))return false;category=next;num=1;for(const f of listeners)f(get());return true;}
 function select(id){const entry=get().items.find(o=>o.id===id);if(!entry)return false;remembered.set(key(),id);for(const f of listeners)f(get());return true;}
 function open(next){if(!Object.hasOwn(pages,next))return false;page=next;for(const f of listeners)f(get());return true;}
 return {get,open,select,filter,step,watch(f){listeners.add(f);return ()=>listeners.delete(f);}};
}
if(typeof module==='object')module.exports={makeBoardState};
