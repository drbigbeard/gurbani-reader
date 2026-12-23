import {test} from 'node:test';
import assert from 'node:assert/strict';
import {openGateway} from '../scripts/lib/node-gateway.mjs';
const {gateway,db,close}=await openGateway();
const {offerForHeard,sharedRows,undoMatch}=await import('../src/lib/listen-flow.ts');
const {chosenMeaning}=await import('../src/lib/chosen-meaning.ts');
const {withHeard,withPlace}=await import('../src/lib/personal-changes.ts');
const {defaultPersonalData}=await import('../src/lib/persistence.ts');

test('all 349 repeated five-word groups retain every expected unit without automatic opening',async()=>{
 const groups=new Map<string,Set<string>>();
 for(const r of db.prepare("select l.gurmukhi g,l.text_unit_id u from canonical_line l join display_line d on d.id=l.id where l.source_work_id='source:G' and d.role='text'").all()){
   const words=r.g.replace(/[॥।੦-੯0-9]+/gu,' ').trim().split(/\s+/u);
   if(words.length<5)continue;
   const k=words.join(' '), units=groups.get(k)??new Set<string>(); units.add(r.u); groups.set(k,units);
 }
 let checked=0;
 for(const [k,units] of groups)if(units.size>1){
   const query=k.split(' ').map(w=>w.replace(/[ਿੁ]$/u,'')).join(' ');
   const offer=await offerForHeard([query],async()=>[],true,async ids=>sharedRows(await gateway.linesByIds(ids)));
   const got=new Set(offer.rows.map(r=>r.found.textUnitId));
   assert.notEqual(offer.verdict,'strong');
   for(const id of units)assert.ok(got.has(id),id);
   checked++;
 }
 assert.equal(checked,349);
});
test('a rejection restores both displaced rows at capacity',()=>{
 const history=Array.from({length:100},(_,i)=>({visitedAt:String(900-i),textUnitId:'u'+i,lineId:null}));
 const heard=Array.from({length:200},(_,i)=>({at:String(900-i),textUnitId:'u'+i,lineId:null,id:String(i),where:'',gurmukhi:'',heardText:''}));
 const before={...defaultPersonalData,history,heard};
 const now=withPlace(withHeard(before,{...heard[0],textUnitId:'new'},'999','new'),{kind:'shabad',id:'new',lineId:null,fraction:0,title:'',subtitle:''},'999');
 assert.deepEqual(undoMatch(now,before,'new'),before);
});
test('the search line does not inject English into Panjabi or hidden meanings',async()=>{
 const lines=await gateway.meaningLines(['line:banidb:463']);const p={translationSource:'tggsp',tggspLanguage:'panjabi'};
 assert.equal(chosenMeaning(lines[0],lines,p),'');
 assert.equal(chosenMeaning(lines[0],lines,{...p,tggspLanguage:'english',showMeaning:false}),'');
 assert.ok(chosenMeaning(lines[0],lines,{...p,translationSource:'banidb'}));
});
test('shared sentence resolves to the stored holder in search',async()=>{
 const row=db.prepare("SELECT canonical_line_id AS id FROM owner_line_text WHERE group_anchor_id<>canonical_line_id AND english='' LIMIT 1").get();
 const lines=await gateway.meaningLines([row.id]);assert.ok(lines.length>=2);
 assert.equal(chosenMeaning(lines[0],lines,{translationSource:'tggsp',tggspLanguage:'english'}),lines[1].tggspTranslation);
});
test.after(()=>close());
