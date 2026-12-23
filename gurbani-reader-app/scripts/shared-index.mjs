import {DatabaseSync} from 'node:sqlite';
import {writeFileSync} from 'node:fs';
import {deepStrictEqual} from 'node:assert';
import {signatures, approved} from './protect-v18.mjs';
const db=new DatabaseSync(process.env.GURBANI_DB,{readOnly:true});
deepStrictEqual(signatures(db),approved().signatures);
const groups=new Map();
for(const {id,unit,g} of db.prepare("SELECT l.id, l.text_unit_id unit, l.gurmukhi g FROM canonical_line l JOIN display_line d ON d.id=l.id WHERE d.role='text' ORDER BY l.ang,l.line_order,l.id").all()){
 const key=g.normalize('NFC').replace(/[॥।੦-੯0-9]+/gu,' ').trim().split(/\s+/u).map(w=>w.replace(/[ਿੁ]$/u,'')).join(' ');
 if(!key)continue;
 const group=groups.get(key)??new Map();
 if(!group.has(unit))group.set(unit,id);
 groups.set(key,group);
}
const rows=[...groups].filter(([,g])=>g.size>1).map(([k,g])=>[k,[...g.values()]]);
writeFileSync('src/lib/shared-v18.json',JSON.stringify(Object.fromEntries(rows))+'\n');
console.log(rows.length,Math.max(...rows.map(([,ids])=>ids.length)));
db.close();
